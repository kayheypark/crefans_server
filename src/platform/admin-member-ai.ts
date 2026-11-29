import {ConfigService} from '@nestjs/config';
import {appendAudit} from './audit';
import {can} from './admin-permissions';
import {reject} from './http';
import {REPLAY_URL,costumes,decrypt,list} from './admin-ai-trials';

// 2026-11-24 user request: a console view of one member's AI photos like the "AI 체험관리" history — the photos the member uploaded,
// the AI results, and every generation (success/failure) with its options, oldest first. Any member, creator or not (members.view).
// The request text needs logs.view too (same rule as the trial history and the AI request log). Private originals are streamed only
// through memberAiMedia (operator session, no public URL). Every view and every photo opened is written to the admin audit log.
export const MEMBER_AI_LIMIT=200;
const isUuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f-]{36}$/i.test(v);
function requireView(admin:any){if(!can(admin,'members','view'))reject(403,'ADMIN_FORBIDDEN','회원 조회 권한이 필요합니다.');}
async function memberOf(db:any,id:string){
 const member=typeof id==='string'&&id.length<=191?await db.member.findUnique({where:{id},select:{id:true,nickname:true,enabled:true}}):null;
 if(!member)reject(404,'MEMBER_NOT_FOUND','회원을 찾을 수 없습니다.');
 return member;
}
// Images fetched per view (newest first) before they are split into uploads and AI results, each capped at MEMBER_AI_LIMIT.
const IMAGE_SCAN=MEMBER_AI_LIMIT*3;

/** One member's uploads, AI results and generations (latest MEMBER_AI_LIMIT of each, shown oldest first). Logged as an admin access.
 * Watermarked delivery copies (media-watermark.ts, metadata.watermark) repeat an original and are left out. */
export async function memberAiHistory(db:any,admin:any,id:string,config:ConfigService){
 requireView(admin);
 const member=await memberOf(db,id);
 const select={id:true,metadata:true,is_deleted:true,created_at:true,processing_status:true};
 const [images,events,replays]=await Promise.all([
  db.media.findMany({where:{user_sub:id,type:'IMAGE'},orderBy:{created_at:'desc'},take:IMAGE_SCAN,select}),
  db.platformAuditLog.findMany({where:{actor_id:id,action:{in:['ai-photo.succeeded','ai-photo.failed']}},orderBy:{occurred_at:'desc'},take:MEMBER_AI_LIMIT+1,select:{occurred_at:true,action:true,request_id:true,metadata:true}}),
  // 2026-11-24: PostHog replays the member's browser reported (member-replay.ts), newest MEMBER_AI_LIMIT, shown oldest first.
  db.platformAuditLog.findMany({where:{action:'member.replay_session',entity_id:id},orderBy:{occurred_at:'desc'},take:MEMBER_AI_LIMIT,select:{occurred_at:true,source_id:true}}),
 ]);
 const shown=<T,>(rows:T[])=>rows.slice(0,MEMBER_AI_LIMIT).reverse();
 const originals=images.filter((m:any)=>!(m.metadata as any)?.watermark&&!(m.metadata as any)?.aiStandardFace?.historyCopy),results=originals.filter((m:any)=>(m.metadata as any)?.aiGenerated===true),uploads=originals.filter((m:any)=>(m.metadata as any)?.aiGenerated!==true);
 const details=new Map((await db.aiPhotoFailureDetail.findMany({where:{request_id:{in:events.map((e:any)=>e.request_id).filter(Boolean)},expires_at:{gt:new Date()}}})).map((r:any)=>[r.request_id,r]));
 const showPrompt=can(admin,'logs','view');
 const resultsBySource=new Map<string,string[]>();
 for(const m of results){const meta=m.metadata as any;if(typeof meta?.aiSourceId==='string')resultsBySource.set(meta.aiSourceId,[...(resultsBySource.get(meta.aiSourceId)||[]),m.id]);}
 const generations=shown(events).map((e:any)=>{
  const payload=details.has(e.request_id)?decrypt(config,details.get(e.request_id)):null,options=payload?.options||{};
  return{at:e.occurred_at,outcome:e.action==='ai-photo.succeeded'?'succeeded':'failed',requestId:e.request_id,
   errorCode:e.action==='ai-photo.failed'?(e.metadata?.errorCode||payload?.errorCode||null):null,
   resultId:payload?.targetId||e.metadata?.targetId||null,detail:payload?'available':'expired',
   options:payload?{mode:options.mode??null,kind:options.kind??null,editKinds:list(options.editKinds),targetGender:options.targetGender??null,costumes:costumes(options),backgroundId:options.backgroundId??null,presets:Array.isArray(options.presets)?options.presets:[],aspectRatio:options.aspectRatio??null,generationMethod:options.generationMethod??null}:null,
   prompt:payload&&showPrompt?payload.prompt??null:undefined};
 });
 await appendAudit(db,{category:'admin',action:'admin.member_ai_viewed',entityId:id,data:{changedBy:admin.id}});
 return{
  member:{id:member.id,nickname:member.nickname,enabled:member.enabled},promptVisible:showPrompt,limit:MEMBER_AI_LIMIT,
  truncated:{uploads:uploads.length>MEMBER_AI_LIMIT||images.length===IMAGE_SCAN,results:results.length>MEMBER_AI_LIMIT||images.length===IMAGE_SCAN,generations:events.length>MEMBER_AI_LIMIT},
  uploads:shown(uploads).map((m:any)=>({id:m.id,at:m.created_at,deleted:m.is_deleted,ready:m.processing_status==='COMPLETED',results:resultsBySource.get(m.id)||[]})),
  results:shown(results).map((m:any)=>{const meta=m.metadata as any;return{id:m.id,at:m.created_at,sourceId:meta?.aiSourceId??null,croppedFrom:meta?.croppedFrom??null,standardFace:meta?.aiStandardFace?.active===true&&Array.isArray(meta.aiStandardFace.sourceIds),deleted:m.is_deleted,ready:m.processing_status==='COMPLETED'};}),
  generations,
  replays:replays.reverse().map((r:any)=>{const sessionId=String(r.source_id||'').split(':').pop()||'';return{sessionId,at:r.occurred_at,url:REPLAY_URL+encodeURIComponent(sessionId)};}).filter((r:any)=>/^[0-9a-f-]{36}$/.test(r.sessionId)),
 };
}

/** A photo an operator may open from the member AI view: that member's own image, not deleted. */
export async function memberAiMedia(db:any,admin:any,id:string,mediaId:string){
 requireView(admin);
 if(!isUuid(mediaId))reject(404,'MEDIA_NOT_FOUND','사진을 찾을 수 없어요.');
 await memberOf(db,id);
 const m=await db.media.findFirst({where:{id:mediaId,user_sub:id,type:'IMAGE',is_deleted:false}});
 if(!m)reject(404,'MEDIA_NOT_FOUND','사진을 찾을 수 없어요.');
 await appendAudit(db,{category:'admin',action:'admin.member_ai_media_viewed',entityId:id,data:{changedBy:admin.id,mediaId}});
 return m;
}

export async function memberAiLibraryVideo(db:any,admin:any,id:string,photoId:string){
 requireView(admin);
 if(!isUuid(photoId))reject(404,'MEDIA_NOT_FOUND','원본 동영상을 찾을 수 없어요.');
 await memberOf(db,id);
 const asset=await db.media.findFirst({where:{id:photoId,user_sub:id,is_deleted:false}});
 const saved=asset?.metadata?.aiLibrary;
 if(saved?.active!==true&&saved?.deleted!==true)reject(404,'MEDIA_NOT_FOUND','원본 동영상을 찾을 수 없어요.');
 const standalone=asset.type==='VIDEO'&&saved.category==='video';
 const video=standalone?asset:asset.type==='IMAGE'&&isUuid(saved.sourceVideoId)?await db.media.findFirst({where:{id:saved.sourceVideoId,user_sub:id,type:'VIDEO',is_deleted:false,processing_status:'COMPLETED'}}):null;
 if(!video||video.processing_status!=='COMPLETED'||(!standalone&&(video.metadata?.aiLibraryVideo?.retained!==true||video.metadata.aiLibraryVideo.photoId!==photoId)))reject(404,'MEDIA_NOT_FOUND','원본 동영상을 찾을 수 없어요.');
 await appendAudit(db,{category:'admin',action:'admin.member_ai_media_viewed',entityId:id,data:{changedBy:admin.id,mediaId:video.id}});
 return video;
}

// 2026-11-24 user request: every photo the member put in the AI photo library (내 보관함), kept or deleted. Deleting is a soft delete
// (ai-photo-library.ts), so deleted photos still open through memberAiMedia while the original file exists. Same permission and
// photo route as the AI history; each view is audit-logged.
export const MEMBER_LIBRARY_LIMIT=500;
const iso=(v:unknown)=>typeof v==='string'&&!Number.isNaN(Date.parse(v))?v:null;
export async function memberAiLibrary(db:any,admin:any,id:string){
 requireView(admin);
 const member=await memberOf(db,id);
 const scanned=await db.media.findMany({where:{user_sub:id,OR:[{metadata:{path:'$.aiLibrary.active',equals:true}},{metadata:{path:'$.aiLibrary.active',equals:false}}]},orderBy:[{created_at:'desc'},{id:'desc'}],select:{id:true,type:true,metadata:true,is_deleted:true,deleted_at:true,created_at:true,processing_status:true}});
 const rows=scanned.filter((row:any)=>row.metadata?.aiStandardFace?.historyCopy!==true);
 const shown=rows.slice(0,MEMBER_LIBRARY_LIMIT);
 const sourceIds=shown.map((m:any)=>m.metadata?.aiLibrary?.sourceVideoId).filter(isUuid);
 const videos=sourceIds.length?await db.media.findMany({where:{id:{in:sourceIds},user_sub:id,type:'VIDEO',is_deleted:false},select:{id:true,metadata:true,processing_status:true}}):[];
 const sources=new Map<string,any>(videos.map((video:any)=>[video.id,video]));
 const items=shown.map((m:any)=>{const saved=(m.metadata as any)?.aiLibrary||{},active=saved.active===true,standalone=m.type==='VIDEO'&&saved.category==='video';
  const video=standalone?m:sources.get(saved.sourceVideoId);
  const linked=!m.is_deleted&&(standalone||(video?.metadata?.aiLibraryVideo?.retained===true&&video.metadata.aiLibraryVideo.photoId===m.id));
  const sourceVideo=standalone||isUuid(saved.sourceVideoId)?(linked&&video.processing_status==='COMPLETED'?'ready':linked&&video.processing_status==='PROCESSING'?'processing':'unavailable'):null;
  return{id:m.id,category:typeof saved.category==='string'?(saved.category==='rear_camera'?'back_view':saved.category):null,title:typeof saved.title==='string'?saved.title:null,status:active?'active':'deleted',
   uploadedAt:m.created_at,savedAt:iso(saved.savedAt),deletedAt:active?null:iso(saved.deletedAt),sourceVideo,
   // Removed before 2026-11-24 (no deleted flag) or after a withdrawal: the daily cleanup may have removed the file.
   fileDeleted:m.is_deleted,fileDeletedAt:m.deleted_at??null,aiGenerated:(m.metadata as any)?.aiGenerated===true,standardFace:(m.metadata as any)?.aiStandardFace?.active===true&&Array.isArray((m.metadata as any).aiStandardFace.sourceIds),ready:m.processing_status==='COMPLETED'};});
 await appendAudit(db,{category:'admin',action:'admin.member_ai_library_viewed',entityId:id,data:{changedBy:admin.id}});
 return{member:{id:member.id,nickname:member.nickname,enabled:member.enabled},limit:MEMBER_LIBRARY_LIMIT,truncated:rows.length>MEMBER_LIBRARY_LIMIT,
  counts:{total:items.length,active:items.filter((i:any)=>i.status==='active').length,deleted:items.filter((i:any)=>i.status==='deleted').length},items};
}
