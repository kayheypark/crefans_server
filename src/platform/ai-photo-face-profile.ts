import {appendAudit} from './audit';
import {reject} from './http';
import {faceReferenceIds} from './ai-photo-face-references';
import {libraryAsset} from './ai-photo-library';
const key=(sub:string)=>`ai-photo-face-profile:${sub}`;
const archive=(row:any)=>row?.metadata?.aiStandardFace?.historyCopy===true&&row.metadata.aiStandardFace.active===true&&row.metadata?.aiFaceHistory?.retained===true&&Array.isArray(row.metadata.aiStandardFace.sourceIds)&&!row.is_deleted;
const archiveAsset=(row:any)=>({...libraryAsset(row),url:`/api/v1/media/${row.id}/file`});
const valid=(row:any)=>row?.metadata?.aiLibrary?.active===true&&row.metadata.aiLibrary.category==='face'&&!row.metadata.aiLibrary.deleted;
async function ownPhotos(db:any,sub:string,ids:string[]){const rows=ids.length?await db.media.findMany({where:{id:{in:ids},user_sub:sub,type:'IMAGE',is_deleted:false,processing_status:'COMPLETED'}}):[];return ids.flatMap(id=>{const row=rows.find((r:any)=>r.id===id);return valid(row)?[libraryAsset(row)]:[];});}
export async function readFaceProfile(db:any,sub:string){const row=await db.platformSetting.findUnique({where:{key:key(sub)}});const value=row?.value as any;const ids=Array.isArray(value?.ids)?value.ids.filter((id:unknown)=>typeof id==='string').slice(0,5):[];const standardRow=typeof value?.standardId==='string'?await db.media.findFirst({where:{id:value.standardId,user_sub:sub,type:'IMAGE',is_deleted:false,processing_status:'COMPLETED'}}):null;const standard=archive(standardRow)?archiveAsset(standardRow):valid(standardRow)?libraryAsset(standardRow):null;const items=await ownPhotos(db,sub,ids);return {items,slotIndices:items.map(item=>Array.isArray(value?.slotIndices)?value.slotIndices[ids.indexOf(item.id)]:ids.indexOf(item.id)),standard,savedAt:typeof value?.savedAt==='string'?value.savedAt:null};}
export async function saveFaceProfile(db:any,sub:string,input:any){
 const ids=Array.isArray(input?.ids)&&input.ids.length===0?[]:faceReferenceIds(input?.ids,null);if(ids.length>5)reject(400,'INVALID_FACE_REFERENCES','최대 5장까지 등록할 수 있어요.');if(input?.ids===undefined)reject(400,'INVALID_FACE_REFERENCES','등록할 얼굴 사진을 골라 주세요.');
 if(!ids.length){return db.$transaction(async(tx:any)=>{await tx.$queryRaw`SELECT id FROM members WHERE id=${sub} FOR UPDATE`;const current=await tx.platformSetting.findUnique({where:{key:key(sub)}});if((current?.value as any)?.standardId)await appendAudit(tx,{category:'business',action:'standard-face.deactivated',entityId:sub,data:{mediaId:(current.value as any).standardId}});await tx.platformSetting.deleteMany({where:{key:key(sub)}});return {items:[],savedAt:null};});}
 if(input?.consent!==true)reject(400,'CONSENT_REQUIRED','성인인 본인 얼굴 사진 사용에 동의해 주세요.');
 return db.$transaction(async(tx:any)=>{await tx.$queryRaw`SELECT id FROM members WHERE id=${sub} FOR UPDATE`;const items=await ownPhotos(tx,sub,ids);if(items.length!==ids.length)reject(404,'FACE_PROFILE_PHOTO_NOT_FOUND','내 보관함의 사용 가능한 얼굴 사진만 등록할 수 있어요.');const current=await tx.platformSetting.findUnique({where:{key:key(sub)}});if((current?.value as any)?.standardId)await appendAudit(tx,{category:'business',action:'standard-face.deactivated',entityId:sub,data:{mediaId:(current.value as any).standardId,operation:'legacy-replaced'}});const value={ids,savedAt:new Date().toISOString(),consentVersion:'2026-11-29.face-reference.1'};await tx.platformSetting.upsert({where:{key:key(sub)},create:{key:key(sub),value,updated_by:sub},update:{value,updated_by:sub}});return {items,savedAt:value.savedAt};});
}

export async function validateStandardFaceSources(db:any,sub:string,input:any){
 const ids=faceReferenceIds(input?.ids,null);
 if(!ids.length||ids.length>5)reject(400,'INVALID_FACE_REFERENCES','본인 얼굴 사진을 1~5장 골라 주세요.');
 if(input?.consent!==true)reject(400,'CONSENT_REQUIRED','성인인 본인 얼굴 사진 사용에 동의해 주세요.');
 if(input?.slotIndices!==undefined&&(!Array.isArray(input.slotIndices)||input.slotIndices.length!==ids.length||input.slotIndices.some((n:unknown)=>!Number.isInteger(n)||Number(n)<0||Number(n)>4)||new Set(input.slotIndices).size!==ids.length))reject(400,'INVALID_FACE_REFERENCES','사진 각도를 다시 선택해 주세요.');
 const items=await ownPhotos(db,sub,ids);
 if(items.length!==ids.length)reject(404,'FACE_PROFILE_PHOTO_NOT_FOUND','내 보관함의 얼굴 사진만 사용할 수 있어요.');
 return ids;
}
export async function standardFaceHistory(db:any,sub:string){
 const rows=await db.media.findMany({where:{user_sub:sub,type:'IMAGE',is_deleted:false,processing_status:'COMPLETED',AND:[{metadata:{path:'$.aiStandardFace.active',equals:true}},{metadata:{path:'$.aiStandardFace.historyCopy',equals:true}}]},orderBy:[{created_at:'desc'},{id:'desc'}]});
 return rows.filter((row:any)=>archive(row)).map((row:any)=>({...archiveAsset(row),createdAt:row.metadata.aiStandardFace.createdAt,sourceCount:row.metadata.aiStandardFace.sourceIds.length}));
}
export async function activateStandardFace(db:any,sub:string,id:unknown,reason:'selected'|'generated'='selected'){
 if(typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id))reject(400,'INVALID_STANDARD_FACE','적용할 표준 얼굴을 선택해 주세요.');
 return db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT id FROM medias WHERE id=${id} AND user_sub=${sub} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM members WHERE id=${sub} FOR UPDATE`;
  const row=await tx.media.findFirst({where:{id,user_sub:sub,type:'IMAGE',is_deleted:false,processing_status:'COMPLETED'}});
  if(!archive(row))reject(404,'STANDARD_FACE_NOT_FOUND','내 표준 얼굴만 적용할 수 있어요.');
  const value={ids:row.metadata.aiStandardFace.sourceIds.slice(0,5),standardId:id,slotIndices:row.metadata.aiStandardFace.slotIndices||row.metadata.aiStandardFace.sourceIds.map((_,i)=>i),savedAt:row.metadata.aiStandardFace.createdAt,appliedAt:new Date().toISOString(),consentVersion:'2026-11-29.standard-face.1'};
  await tx.platformSetting.upsert({where:{key:key(sub)},create:{key:key(sub),value,updated_by:sub},update:{value,updated_by:sub}});
  await appendAudit(tx,{category:'business',action:'standard-face.applied',entityId:sub,data:{mediaId:id,operation:reason}});
  return readFaceProfile(tx,sub);
 });
}

/** Archive the generated standard into an independent private object once, including legacy library entries. */
export async function archiveStandardFace(db:any,sub:string,id:string,copy:(row:any,tx:any)=>Promise<any>){
 return db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT id FROM medias WHERE id=${id} AND user_sub=${sub} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM members WHERE id=${sub} FOR UPDATE`;
  const original=await tx.media.findFirst({where:{id,user_sub:sub,type:'IMAGE',is_deleted:false,processing_status:'COMPLETED'}});
  const meta=original?.metadata as any,standard=meta?.aiStandardFace;
  if(!original||!standard?.active||standard.historyCopy||!Array.isArray(standard.sourceIds))return null;
  // A deleted archive must not be recreated by a later profile read.
  if(typeof standard.archiveId==='string')return standard.archiveId;
  const copied=await copy(original,tx);
  await appendAudit(tx,{category:'business',action:'standard-face.archived',entityId:sub,data:{mediaId:copied.id,targetId:id,count:standard.sourceIds.length}});
  await tx.media.update({where:{id},data:{metadata:{...meta,aiStandardFace:{...standard,archiveId:copied.id}}}});
  const current=await tx.platformSetting.findUnique({where:{key:key(sub)}});
  if((current?.value as any)?.standardId===id){await appendAudit(tx,{category:'business',action:'standard-face.migrated',entityId:sub,data:{mediaId:copied.id,targetId:id}});const value={...(current.value as any),standardId:copied.id};await tx.platformSetting.upsert({where:{key:key(sub)},create:{key:key(sub),value,updated_by:sub},update:{value,updated_by:sub}});}
  return copied.id;
 },{timeout:60000});
}
export async function removeStandardFaceHistory(db:any,sub:string,id:unknown){
 if(typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id))reject(400,'INVALID_STANDARD_FACE','삭제할 표준 얼굴을 선택해 주세요.');
 return db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT id FROM medias WHERE id=${id} AND user_sub=${sub} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM members WHERE id=${sub} FOR UPDATE`;
  const row=await tx.media.findFirst({where:{id,user_sub:sub,type:'IMAGE',is_deleted:false,processing_status:'COMPLETED'}});
  if(!archive(row))reject(404,'STANDARD_FACE_NOT_FOUND','내 표준 얼굴 이력만 삭제할 수 있어요.');
  const metadata=row.metadata as any;
  await tx.media.update({where:{id},data:{is_deleted:true,deleted_at:new Date(),metadata:{...metadata,aiStandardFace:{...metadata.aiStandardFace,active:false},aiFaceHistory:{...metadata.aiFaceHistory,retained:false}}}});
  const current=await tx.platformSetting.findUnique({where:{key:key(sub)}});
  const wasActive=(current?.value as any)?.standardId===id;
  if(wasActive)await tx.platformSetting.deleteMany({where:{key:key(sub)}});
  await appendAudit(tx,{category:'business',action:'standard-face.deleted',entityId:sub,data:{mediaId:id,operation:wasActive?'deleted-active':'deleted'}});
  return {removed:true,wasActive,profile:await readFaceProfile(tx,sub)};
 });
}
