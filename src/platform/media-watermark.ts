import {randomUUID} from 'crypto';
import {createWriteStream} from 'fs';
import {Transform} from 'stream';
import {mkdir,mkdtemp,copyFile,stat,rename,rm,readdir} from 'fs/promises';
import {join,resolve} from 'path';
import {pipeline} from 'stream/promises';
import {watermarkImage,watermarkVideo,watermarkText,WATERMARK_VERSION} from './media-watermark-render';
import {managedMediaKey,PlatformMediaStorage} from './media-storage';
import {reject} from './http';
import {noticeMediaFailed} from './post-notices';

import {franchiseFields} from './franchise-costume';
import {isLibraryOriginal,libraryPostScope} from './media-library-policy';
export const WATERMARK_PENDING='watermark:v1';
const LEASE_MS=25*60000,MAX_ATTEMPTS=3;
/** Caller locks the source media row. The unique source key makes enqueue/repeated saves idempotent. */
export async function ensureWatermarkedMedia(tx:any,sourceId:string,creatorId:string,postId?:string){
 const source=await tx.media.findUnique({where:{id:sourceId}});
 if(!source||source.is_deleted||source.user_sub!==creatorId)reject(403,'INVALID_MEDIA','미디어 소유자를 확인해주세요.');
 const sourceScope=libraryPostScope(source.metadata);
 if(sourceScope&&sourceScope===postId)return sourceId;
 const privateOriginal=isLibraryOriginal(source.metadata);
 if(privateOriginal&&!postId)reject(409,'LIBRARY_POST_REQUIRED','게시물에서 보관함 파일을 첨부해주세요.');
 const postScope=(privateOriginal||sourceScope)?postId||'':'';
 const ownJob=await tx.mediaWatermarkJob.findUnique({where:{target_id:sourceId}});
 if(ownJob&&!postScope)return sourceId;
 const branded=source.metadata?.watermarkEligible===WATERMARK_VERSION;
 if(!branded&&!postScope)return sourceId;
 const handle=branded?source.metadata.watermarkHandle:'';
 if(branded)watermarkText(handle);
 const existing=await tx.mediaWatermarkJob.findUnique({where:{source_id_post_scope:{source_id:sourceId,post_scope:postScope}}});
 if(existing){
  if(postScope&&existing.status==='failed'){
   await tx.media.update({where:{id:existing.target_id},data:{processing_status:'PROCESSING'}});
   await tx.mediaWatermarkJob.update({where:{id:existing.id},data:{status:'pending',attempts:0,next_attempt_at:new Date(),locked_until:null,error_code:null}});
  }
  return existing.target_id;
 }
 const id=randomUUID(),remote=managedMediaKey(source.s3_upload_key);
 if(!postScope&&!remote&&!source.s3_upload_key.startsWith('local/'))reject(409,'MEDIA_MIGRATION_REQUIRED','이 미디어는 다시 업로드해주세요.');
 const mime=branded?(source.type==='IMAGE'?'image/webp':'video/mp4'):source.mime_type;
 await tx.media.create({data:{id,user_sub:creatorId,type:source.type,original_name:source.original_name,file_name:id,file_size:0,mime_type:mime,original_url:`/api/v1/media/${id}/file`,s3_upload_key:`${remote?'platform':'local'}/${id}`,processing_status:'PROCESSING',processing_job_id:WATERMARK_PENDING,metadata:{...(branded?{watermark:{version:WATERMARK_VERSION,handle,sourceId}}:{}),...(postScope?{libraryPostCopy:{postId:postScope}}:{}),...(source.metadata?.aiGenerated===true?{aiGenerated:true}:{}),...(source.metadata?.christmasCostume===true?{christmasCostume:true}:{}),...franchiseFields(source.metadata)}}});
 await tx.mediaWatermarkJob.create({data:{source_id:sourceId,post_scope:postScope,target_id:id,creator_id:creatorId,handle,version:branded?WATERMARK_VERSION:0}});
 return id;
}
/** Worker start (2026-11-02 user decision): a killed worker (memory limit, deploy) leaves job folders and partial MP4s behind
 * on the disk shared with the database. Only leftovers older than a lease are removed, so a running job is never touched. */
export async function cleanMediaTemp(root=resolve(process.env.MEDIA_ROOT||'.local/media'),now=new Date()){
 let removed=0;const old=async(path:string)=>{try{return +now-+(await stat(path)).mtime>LEASE_MS;}catch{return false;}};
 const jobs=join(root,'.watermark');
 for(const name of await readdir(jobs).catch(()=>[] as string[]))if(/^job-/.test(name)&&await old(join(jobs,name))){await rm(join(jobs,name),{recursive:true,force:true});removed++;}
 for(const name of await readdir(root).catch(()=>[] as string[]))if(/\.mp4\.tmp$/.test(name)&&await old(join(root,name))){await rm(join(root,name),{force:true});removed++;}
 return removed;
}
/** Single bounded conversion, separate from billing ticks; only a finished derivative becomes readable. */
export async function watermarkNextMedia(db:any,storage:PlatformMediaStorage,root=resolve(process.env.MEDIA_ROOT||'.local/media'),render={image:watermarkImage,video:watermarkVideo},now=new Date()){
 const job=await db.mediaWatermarkJob.findFirst({where:{OR:[{status:'pending',next_attempt_at:{lte:now}},{status:'processing',locked_until:{lt:now}}]},orderBy:{created_at:'asc'}});if(!job)return 0;
 const source=await db.media.findUnique({where:{id:job.source_id}}),target=await db.media.findUnique({where:{id:job.target_id}});
 if(source?.processing_status==='PROCESSING'){
  await db.mediaWatermarkJob.updateMany({where:{id:job.id,status:job.status,attempts:job.attempts,locked_until:job.locked_until},data:{status:'pending',locked_until:null,next_attempt_at:new Date(now.getTime()+15000)}});return 1;
 }
 const claim=await db.mediaWatermarkJob.updateMany({where:{id:job.id,status:job.status,attempts:job.attempts,locked_until:job.locked_until},data:{status:'processing',attempts:{increment:1},locked_until:new Date(now.getTime()+LEASE_MS)}});if(!claim.count)return 0;
 const attempts=job.attempts+1;let directory:string|undefined;
 try{
  if(attempts>MAX_ATTEMPTS||!source||source.is_deleted||!target||target.is_deleted||source.processing_status!=='COMPLETED'||source.user_sub!==job.creator_id||target.user_sub!==job.creator_id)throw new Error('WATERMARK_SOURCE_UNAVAILABLE');
  await mkdir(join(root,'.watermark'),{recursive:true});directory=await mkdtemp(join(root,'.watermark','job-'));
  const input=join(directory,'input'),output=join(directory,'output');
  let sourceMime=source.mime_type;
  if(source.s3_upload_key===`local/${source.id}`&&source.file_name===source.id)await copyFile(join(root,source.id),input);
  else if(managedMediaKey(source.s3_upload_key)||job.post_scope&&!source.s3_upload_key.startsWith('local/')){
   const abort=AbortSignal.timeout(120000);
   let object,close:undefined|(()=>void);
   if(managedMediaKey(source.s3_upload_key))object=await storage.read(source.s3_upload_key,{signal:abort});
   else{
    const legacy=await storage.readLegacy(source,{signal:abort});
    object=legacy.object;
    sourceMime=legacy.mime;
    close=legacy.close;
   }
   try{
    let bytes=0;
    const limit=new Transform({transform(chunk,_encoding,done){bytes+=chunk.length;done(bytes>300*1024*1024?new Error('WATERMARK_SOURCE_TOO_LARGE'):null,chunk);}});
    await pipeline(object.Body as any,limit,createWriteStream(input,{mode:0o600}),{signal:abort});
   }finally{close?.();}
  }else throw new Error('WATERMARK_SOURCE_UNSUPPORTED');
  if((await stat(input)).size>300*1024*1024)throw new Error('WATERMARK_SOURCE_TOO_LARGE');
  if(job.version===0)await rename(input,output);
  else if(source.type==='IMAGE')await render.image(input,output,job.handle);
  else await render.video(input,output,job.handle,sourceMime);
  const size=(await stat(output)).size,mime=job.version===0?sourceMime:source.type==='IMAGE'?'image/webp':'video/mp4';
  if(managedMediaKey(target.s3_upload_key))await storage.put(target.id,output,mime,size,AbortSignal.timeout(120000));else await rename(output,join(root,target.id));
  await db.$transaction(async(tx:any)=>{
   await tx.$queryRaw`SELECT id FROM medias WHERE id=${source.id} FOR UPDATE`;
   const current=await tx.media.findUnique({where:{id:target.id}});if(!current||current.is_deleted)throw new Error('WATERMARK_TARGET_DELETED');
   await tx.media.update({where:{id:target.id},data:{file_size:size,mime_type:mime,processing_status:'COMPLETED',processed_at:new Date()}});
   await tx.mediaWatermarkJob.update({where:{id:job.id},data:{status:'completed',completed_at:new Date(),locked_until:null,error_code:null}});
  });
 }catch(error){
  const failed=attempts>=MAX_ATTEMPTS;
  await db.$transaction(async(tx:any)=>{await tx.mediaWatermarkJob.update({where:{id:job.id},data:{status:failed?'failed':'pending',locked_until:null,next_attempt_at:new Date(now.getTime()+120000),error_code:'WATERMARK_CONVERSION_FAILED'}});if(failed&&target&&!target.is_deleted)await tx.media.update({where:{id:target.id},data:{processing_status:'FAILED'}});});
  if(failed&&target&&!target.is_deleted)await noticeMediaFailed(db,target.id).catch(()=>{});
  // No original bytes/handles/provider response in operations logs.
  throw new Error('WATERMARK_CONVERSION_FAILED');
 }finally{if(directory)await rm(directory,{recursive:true,force:true});}
 return 1;
}

/** Replace prior posting links without changing their order, visibility or free-preview settings. */
export async function queueLegacyLibraryPostCopies(db:any){
 const links=await db.postingMedia.findMany({
  where:{is_deleted:false,posting:{is_deleted:false},media:{
   is_deleted:false,processing_status:'COMPLETED',
   AND:[
    {OR:[
     {metadata:{path:'$.aiLibrary.active',equals:true}},
     {metadata:{path:'$.aiLibrary.active',equals:false}},
     {metadata:{path:'$.aiLibrary.deleted',equals:true}},
     {metadata:{path:'$.aiLibraryVideo.retained',equals:true}},
    ]},
   ],
  }},
  select:{id:true,posting_id:true,media_id:true},orderBy:{id:'asc'},take:20,
 });
 for(const link of links)await db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT id FROM postings WHERE id=${link.posting_id} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM medias WHERE id=${link.media_id} FOR UPDATE`;
  const current=await tx.postingMedia.findUnique({where:{id:link.id},include:{posting:true,media:true}});
  if(!current||current.is_deleted||current.posting.is_deleted||current.media_id!==link.media_id||
   current.media.is_deleted||!isLibraryOriginal(current.media.metadata)||current.posting.user_sub!==current.media.user_sub)return;
  const copy=await ensureWatermarkedMedia(tx,link.media_id,current.posting.user_sub,link.posting_id);
  const existing=await tx.postingMedia.findFirst({where:{posting_id:link.posting_id,media_id:copy}});
  if(existing&&!existing.is_deleted)await tx.postingMedia.delete({where:{id:link.id}});
  else{
   if(existing)await tx.postingMedia.delete({where:{id:existing.id}});
   await tx.postingMedia.update({where:{id:link.id},data:{media_id:copy}});
  }
 });
 return links.length;
}
