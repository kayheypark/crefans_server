import {enqueueOperation} from './operations-events';
import {reject} from './http';
import {isFranchiseMedia} from './franchise-costume';
import {libraryPostScope} from './media-library-policy';
// 2026-11-24 user request: categories 내 얼굴(face)·포즈·배경·옷(outfit)·거울샷(mirror)·셀카(selfie)·뒷모습(back_view).
// camera·lens·makeup·expression stay valid so saved photos and older clients keep working.
// Same day (user: "카메라 뒷면은 모델의 뒷모습을 말하는 것"): rear_camera (카메라 뒷면) meant the model's back view, so it is merged
// into back_view. It can no longer be saved or filtered; a photo saved as rear_camera before reads as back_view (dev data only).
export const PHOTO_LIBRARY_CATEGORIES=['face','pose','background','outfit','mirror','selfie','back_view','camera','lens','makeup','expression'] as const;
const LEGACY_CATEGORY:Record<string,string>={rear_camera:'back_view'};
const libraryCategory=(value:any):any=>typeof value==='string'?LEGACY_CATEGORY[value]||value:value;
// The edit kind a library photo applies to. One photo per kind: the shooting-method photos (lens·mirror·selfie) exclude
// each other, and a back-view photo is a pose reference, so it replaces a pose photo.
export const LIBRARY_KIND:Record<string,string>={face:'face',pose:'pose',background:'background',outfit:'outfit',mirror:'lens',selfie:'lens',back_view:'pose',camera:'camera',lens:'lens',makeup:'makeup',expression:'expression'};
// Distinct kinds a request can combine (8) but each photo is one more moderated provider image; Seedream 5.5 takes at most 10 input
// images (BytePlus ModelArk docs, checked 2026-11-24): source + clothing guide + 6 library + 1 public background = 9.
export const LIBRARY_REFERENCE_MAX=6;
export const LIBRARY_REFERENCE_RULES:Record<string,string>={pose:'Copy only the body pose and gesture. Do not copy the reference person, face, clothing or background.',background:'Use only the environment and lighting as a background reference. Do not copy people or text from the reference.',camera:'Use only the camera angle, framing and subject placement. Preserve the source person and requested appearance.',lens:'Use only the photographic concept, lighting and photographic texture. Preserve the source identity and requested appearance.',// 2026-11-24 user request: the outfit keeps its design and how much it covers (exposure level) in the result.
 outfit:'Use the visible clothing, wig, headwear, shoes and accessories as the outfit reference and reproduce the outfit exactly: the same garment types, cut, length, neckline, sleeves, fit, colors, patterns, fabric, trims and accessories, and the same coverage, meaning exactly the same skin areas covered and exposed as in the reference. Do not make the outfit more revealing or more covering, do not shorten, lengthen, open, close or layer it, and do not add or remove garments. Do not copy the reference face, body shape, pose or background.',makeup:'Use only the makeup colors and technique. Preserve source facial identity and age.',expression:'Use only the facial expression. Preserve source facial identity and age.',
 mirror:'Use this reference only for the mirror-selfie setup: how the phone is held in front of the mirror, the mirror framing, the body angle toward the mirror and the reflection composition. Show the person of image 1 in the mirror. Do not copy the reference person, face, clothing or background.',
 selfie:'Use this reference only for the front-camera selfie shot: arm-length distance, the high or eye-level selfie angle, close framing and wide front-camera perspective, with the phone held by the person outside the frame or partly visible. Do not copy the reference person, face, clothing or background.',
 back_view:'Use this reference only for the back view of the model: show the person of image 1 from behind, with their back turned toward the camera, in the same body direction, head turn, camera angle and framing as the reference. Keep the hair, clothing and body of image 1 as they would look from behind. Do not copy the reference person, clothing or background.',
 // 2026-11-22 user decision: a personal face reference transfers its facial features to the source person (no extra confirmation; output moderation still applies).
 face:'Use this face reference for the facial features of the person in image 1: eye shape, nose, lips, eyebrows and face shape. Keep the pose, body, clothing, hair and background of image 1 unless other edits are requested. Keep the person an adult. Do not copy the reference clothing, hair or background.'};
export function libraryAsset(row:any){const saved=row.metadata?.aiLibrary;return {id:row.id,type:row.type==='VIDEO'?'video' as const:'image' as const,url:`/api/v1/media/${row.id}/library-file`,aiGenerated:row.metadata?.aiGenerated===true,...(row.metadata?.aiStandardFace?.active===true&&Array.isArray(row.metadata.aiStandardFace.sourceIds)?{standardFace:true}:{}),...(isFranchiseMedia(row.metadata)?{franchiseCostume:true}:{}),title:saved.title,category:libraryCategory(saved.category),...(row.type==='VIDEO'?{processing:row.processing_status==='PROCESSING',failed:row.processing_status==='FAILED',...(row.processing_status==='COMPLETED'?{thumbnailUrl:`/api/v1/media/${row.id}/thumbnail`}:{})}:{})};}
export async function listPhotoLibrary(db:any,sub:string,query:any){
 const category=query?.category||'',q=typeof query?.q==='string'?query.q.trim():'';const page=Number(query?.page??0);
 const video=category==='video';
 if((category&&!video&&!PHOTO_LIBRARY_CATEGORIES.includes(category))||q.length>60||!Number.isSafeInteger(page)||page<0||page>10000)reject(400,'INVALID_LIBRARY_FILTER','검색 조건을 다시 확인해 주세요.');
 const AND:any[]=[{metadata:{path:'$.aiLibrary.active',equals:true}}];if(category)AND.push(category==='back_view'?{OR:[{metadata:{path:'$.aiLibrary.category',equals:'back_view'}},{metadata:{path:'$.aiLibrary.category',equals:'rear_camera'}}]}:{metadata:{path:'$.aiLibrary.category',equals:category}});if(q)AND.push({metadata:{path:'$.aiLibrary.title',string_contains:q}});
 const where={user_sub:sub,type:video?'VIDEO':'IMAGE',is_deleted:false,...(!video?{processing_status:'COMPLETED'}:{}),AND};
 // total (2026-11-15): the studio library shows "{category} {total}" per row; older clients ignore it.
 const [rows,total]=await Promise.all([db.media.findMany({where,orderBy:[{created_at:'desc'},{id:'desc'}],skip:page*24,take:25}),db.media.count({where})]);
 return {items:rows.slice(0,24).map(libraryAsset),hasMore:rows.length>24,total};
}
// The signup transaction adopts only the selected generated result. Other trial media and posts retain their owner.
export async function saveGuestSignupPhoto(tx:any,member:string,guest:string,id:unknown){
 if(typeof id!=='string'||!/^[0-9a-f-]{36}$/.test(id))return false;
 const where={id,user_sub:guest,type:'IMAGE',processing_status:'COMPLETED',is_deleted:false,metadata:{path:'$.aiGenerated',equals:true}};
 const row=await tx.media.findFirst({where,select:{metadata:true}});
 if(!row||libraryPostScope(row.metadata)||row.metadata.aiLibrary?.deleted)return false;
 const changed=await tx.media.updateMany({where:{...where,metadata:{equals:row.metadata}},data:{user_sub:member,origin_guest_trial:guest,metadata:{...row.metadata,aiLibrary:{active:true,title:'AI로 만든 사진',category:'pose',savedAt:new Date().toISOString()}}}});
 if(!changed.count)return false;
 await enqueueOperation(tx,'library.photo_added',{memberId:member},`library-upload:${id}`);
 return true;
}
export async function savePhotoLibrary(db:any,sub:string,input:any){
 const id=input?.id,title=typeof input?.title==='string'?input.title.trim():'',category=input?.category,remove=input?.remove===true,sourceVideoId=input?.sourceVideoId;
 const standaloneVideo=category==='video';
 if(typeof id!=='string'||!/^[0-9a-f-]{36}$/.test(id))reject(400,'INVALID_LIBRARY_ASSET','사진을 다시 선택해 주세요.');
 if(!remove&&(!title||title.length>60||(!standaloneVideo&&!PHOTO_LIBRARY_CATEGORIES.includes(category))))reject(400,'INVALID_LIBRARY_ASSET','이름과 분류를 확인해 주세요.');
 if(sourceVideoId!==undefined&&(remove||standaloneVideo||typeof sourceVideoId!=='string'||!/^[0-9a-f-]{36}$/.test(sourceVideoId)||sourceVideoId===id))reject(400,'INVALID_LIBRARY_VIDEO','원본 동영상을 확인해 주세요.');
 return db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT id FROM medias WHERE id=${id} FOR UPDATE`;
  const row=await tx.media.findFirst({where:{id,user_sub:sub,is_deleted:false,...(!remove?{type:standaloneVideo?'VIDEO':'IMAGE',...(!standaloneVideo?{processing_status:'COMPLETED'}:{})}:{})}});
  if(!row)reject(404,'MEDIA_NOT_FOUND','내가 올린 파일만 보관할 수 있어요.');
  if(row.metadata?.aiStandardFace?.historyCopy===true)reject(400,'STANDARD_FACE_HISTORY_ONLY','표준 얼굴 이력은 변경 이력 화면에서 관리해 주세요.');
  const metadata=typeof row.metadata==='object'&&row.metadata!==null?row.metadata:{};
  const current=metadata.aiLibrary;
  // 2026-11-24 user decision: removing is a soft delete. The row and the original file stay (the daily media cleanup skips
  // deleted:true, jobs.service.ts) with the deletion time for the console; the member's list and generation no longer see it.
  if(remove){if(current?.active!==true)return {removed:true};await tx.media.update({where:{id},data:{metadata:{...metadata,aiLibrary:{...current,active:false,deleted:true,deletedAt:new Date().toISOString()}}}});return {removed:true};}
  if(libraryPostScope(metadata))reject(409,'POST_MEDIA_COPY','게시물 첨부 사본은 보관함에 저장할 수 없어요.');
  if(current?.deleted===true)reject(404,'LIBRARY_ASSET_NOT_FOUND','보관함에서 삭제되었거나 사용할 수 없는 사진이에요. 다시 골라 주세요.');
  if(standaloneVideo&&(metadata.aiLibraryVideo?.retained===true||(current?.active!==true&&!['COMPLETED','PROCESSING'].includes(row.processing_status))))reject(400,'INVALID_LIBRARY_VIDEO','보관할 동영상을 확인해 주세요.');
  if(sourceVideoId!==undefined&&sourceVideoId!==current?.sourceVideoId){
   if(current?.active===true)reject(400,'INVALID_LIBRARY_VIDEO','이미 보관한 사진의 원본 동영상은 변경할 수 없어요.');
   await tx.$queryRaw`SELECT id FROM medias WHERE id=${sourceVideoId} AND user_sub=${sub} AND type='VIDEO' FOR UPDATE`;
   const video=await tx.media.findFirst({where:{id:sourceVideoId,user_sub:sub,type:'VIDEO',is_deleted:false,processing_status:{in:['COMPLETED','PROCESSING']}}});
   if(!video||libraryPostScope(video.metadata)||video.metadata?.aiLibraryVideo?.retained===true||video.metadata?.aiLibrary?.category==='video')reject(400,'INVALID_LIBRARY_VIDEO','내가 올린 원본 동영상을 확인해 주세요.');
   await tx.media.update({where:{id:sourceVideoId},data:{metadata:{...video.metadata,aiLibraryVideo:{retained:true,photoId:id}}}});
  }
  const source=sourceVideoId??current?.sourceVideoId;
  const saved=await tx.media.update({where:{id},data:{metadata:{...metadata,aiLibrary:{active:true,title,category,savedAt:current?.active===true&&current.savedAt?current.savedAt:new Date().toISOString(),...(source?{sourceVideoId:source}:{})}}}});
  if(current?.active!==true){
   const type=standaloneVideo?'library.video_added':source?'library.frame_added':'library.photo_added';
   await enqueueOperation(tx,type,{memberId:sub},`library-upload:${id}`);
  }
  return libraryAsset(saved);
 });
}
export async function photoLibraryReferences(db:any,sub:string,raw:unknown,kinds:string[]){
 if(raw===undefined)return [];
 let ids:unknown;try{ids=typeof raw==='string'?JSON.parse(raw):raw;}catch{reject(400,'INVALID_LIBRARY_REFERENCES','참고 사진을 다시 골라 주세요.');}
 if(!Array.isArray(ids)||ids.length>LIBRARY_REFERENCE_MAX||ids.some(id=>typeof id!=='string'||!/^[0-9a-f-]{36}$/.test(id))||new Set(ids).size!==ids.length)reject(400,'INVALID_LIBRARY_REFERENCES',`내 보관함 사진은 최대 ${LIBRARY_REFERENCE_MAX}개까지 선택해 주세요.`);
 const rows=await db.media.findMany({where:{id:{in:ids as string[]},user_sub:sub,type:'IMAGE',is_deleted:false,processing_status:'COMPLETED'}}),used=new Set<string>();
 return (ids as string[]).map(id=>{const row=rows.find((r:any)=>r.id===id),asset=row&&row.metadata?.aiLibrary;
  const category=libraryCategory(asset?.category);
  if(!asset?.active||!PHOTO_LIBRARY_CATEGORIES.includes(category))reject(404,'LIBRARY_ASSET_NOT_FOUND','보관함에서 삭제되었거나 사용할 수 없는 사진이에요. 다시 골라 주세요.');
  const kind=LIBRARY_KIND[category];
  if(used.has(kind)||!kinds.includes(kind))reject(400,'INVALID_LIBRARY_REFERENCES','편집 항목마다 사진 한 장을 선택하고 편집 항목을 확인해 주세요.');used.add(kind);return libraryAsset(row);
 });
}
// 2026-11-22 user request: the library photo last chosen with "이 사진 편집하기" opens as the AI edit target next time.
// Kept per member in platform_settings (any device, no schema change); only the media id is stored and it is re-checked on read.
const sourceKey=(sub:string)=>`ai-photo-source:${sub}`;
const libraryMedia=(db:any,sub:string,id:string)=>db.media.findFirst({where:{id,user_sub:sub,type:'IMAGE',is_deleted:false,processing_status:'COMPLETED',AND:[{metadata:{path:'$.aiLibrary.active',equals:true}}]}});
export async function recentLibrarySource(db:any,sub:string){
 const id=((await db.platformSetting.findUnique({where:{key:sourceKey(sub)}}))?.value as any)?.id;
 const row=typeof id==='string'?await libraryMedia(db,sub,id):null;return {item:row?libraryAsset(row):null};
}
export async function rememberLibrarySource(db:any,sub:string,input:any){
 const id=input?.id,key=sourceKey(sub);
 if(id===null){await db.platformSetting.deleteMany({where:{key}});return {item:null};}
 if(typeof id!=='string'||!/^[0-9a-f-]{36}$/.test(id))reject(400,'INVALID_LIBRARY_ASSET','사진을 다시 선택해 주세요.');
 const row=await libraryMedia(db,sub,id);if(!row)reject(404,'LIBRARY_ASSET_NOT_FOUND','보관함에서 삭제되었거나 사용할 수 없는 사진이에요. 다시 골라 주세요.');
 await db.platformSetting.upsert({where:{key},create:{key,value:{id},updated_by:sub},update:{value:{id},updated_by:sub}});return {item:libraryAsset(row)};
}
