import {reject} from './http';
import {faceReferenceIds} from './ai-photo-face-references';
import {libraryAsset} from './ai-photo-library';
const key=(sub:string)=>`ai-photo-face-profile:${sub}`;
const valid=(row:any)=>row?.metadata?.aiLibrary?.active===true&&row.metadata.aiLibrary.category==='face'&&!row.metadata.aiLibrary.deleted;
async function ownPhotos(db:any,sub:string,ids:string[]){const rows=ids.length?await db.media.findMany({where:{id:{in:ids},user_sub:sub,type:'IMAGE',is_deleted:false,processing_status:'COMPLETED'}}):[];return ids.flatMap(id=>{const row=rows.find((r:any)=>r.id===id);return valid(row)?[libraryAsset(row)]:[];});}
export async function readFaceProfile(db:any,sub:string){const row=await db.platformSetting.findUnique({where:{key:key(sub)}});const value=row?.value as any;const ids=Array.isArray(value?.ids)?value.ids.filter((id:unknown)=>typeof id==='string').slice(0,10):[];return {items:await ownPhotos(db,sub,ids),savedAt:typeof value?.savedAt==='string'?value.savedAt:null};}
export async function saveFaceProfile(db:any,sub:string,input:any){
 const ids=Array.isArray(input?.ids)&&input.ids.length===0?[]:faceReferenceIds(input?.ids,null);if(input?.ids===undefined)reject(400,'INVALID_FACE_REFERENCES','등록할 얼굴 사진을 골라 주세요.');
 if(!ids.length){await db.platformSetting.deleteMany({where:{key:key(sub)}});return {items:[],savedAt:null};}
 if(input?.consent!==true)reject(400,'CONSENT_REQUIRED','성인인 본인 얼굴 사진 사용에 동의해 주세요.');
 return db.$transaction(async(tx:any)=>{const items=await ownPhotos(tx,sub,ids);if(items.length!==ids.length)reject(404,'FACE_PROFILE_PHOTO_NOT_FOUND','내 보관함의 사용 가능한 얼굴 사진만 등록할 수 있어요.');const value={ids,savedAt:new Date().toISOString(),consentVersion:'2026-11-29.face-reference.1'};await tx.platformSetting.upsert({where:{key:key(sub)},create:{key:key(sub),value,updated_by:sub},update:{value,updated_by:sub}});return {items,savedAt:value.savedAt};});
}
