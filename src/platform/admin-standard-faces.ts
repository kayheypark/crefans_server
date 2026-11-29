import {appendAudit} from './audit';
import {requirePermission} from './admin-permissions';
import {reject} from './http';
export const STANDARD_FACE_EVENTS=['standard-face.archived','standard-face.applied','standard-face.deactivated','standard-face.deleted','standard-face.migrated'];
const size=20;
const canonical=(row:any)=>Array.isArray(row?.metadata?.aiStandardFace?.sourceIds)&&(row.metadata.aiStandardFace.historyCopy===true||!row.metadata.aiStandardFace.archiveId);
const pageNumber=(value:unknown)=>{const n=Number(value??1);if(!Number.isSafeInteger(n)||n<1||n>100000)reject(400,'INVALID_PAGE','페이지를 확인해 주세요.');return n;};
async function memberOf(db:any,id:string){const member=typeof id==='string'&&id.length<=191?await db.member.findUnique({where:{id},select:{id:true,nickname:true,enabled:true,purged_at:true}}):null;if(!member)reject(404,'MEMBER_NOT_FOUND','회원을 찾을 수 없습니다.');return member;}
/** No member-side deletion filter or fixed newest-N cap: every retained version is reachable by page. */
export async function adminStandardFaces(db:any,admin:any,id:string,query:any){
 requirePermission(admin,'members','view');const page=pageNumber(query?.page),eventPage=pageNumber(query?.eventPage),member=await memberOf(db,id);
 const eventWhere={entity_id:id,action:{in:STANDARD_FACE_EVENTS}};
 const [rows,current,events,eventTotal]=await Promise.all([
  db.media.findMany({where:{user_sub:id,type:'IMAGE',OR:[{metadata:{path:'$.aiStandardFace.historyCopy',equals:true}},{metadata:{path:'$.aiStandardFace.active',equals:true}}]},orderBy:[{created_at:'desc'},{id:'desc'}],select:{id:true,metadata:true,is_deleted:true,deleted_at:true,created_at:true,processing_status:true}}),
  db.platformSetting.findUnique({where:{key:`ai-photo-face-profile:${id}`}}),
  db.platformAuditLog.findMany({where:eventWhere,orderBy:[{occurred_at:'desc'},{id:'desc'}],skip:(eventPage-1)*size,take:size,select:{id:true,action:true,occurred_at:true,metadata:true}}),db.platformAuditLog.count({where:eventWhere}),
 ]);
 const stamp=(row:any)=>new Date(row.metadata.aiStandardFace.createdAt||row.created_at).getTime()||new Date(row.created_at).getTime();
 const versions=member.purged_at?[]:rows.filter(canonical).sort((a:any,b:any)=>stamp(b)-stamp(a)||b.id.localeCompare(a.id)),activeId=(current?.value as any)?.standardId;
 const items=versions.slice((page-1)*size,page*size).map((row:any)=>{const meta=row.metadata as any,face=meta.aiStandardFace,deleted=row.is_deleted||face.active===false;return{id:row.id,libraryId:meta.aiFaceHistory?.libraryId||row.id,createdAt:face.createdAt||row.created_at,deletedAt:row.deleted_at||null,status:deleted?'deleted':activeId===row.id?'applied':'available',sourceCount:face.sourceIds.length,appliedAt:activeId===row.id?(current?.value as any)?.appliedAt||null:null,archived:face.historyCopy===true,ready:row.processing_status==='COMPLETED'};});
 await appendAudit(db,{category:'admin',action:'admin.standard_faces_viewed',entityId:id,data:{changedBy:admin.id}});
 return{member:{id:member.id,nickname:member.nickname,enabled:member.enabled},items,total:versions.length,page,pageSize:size,events:events.map((e:any)=>({id:e.id,action:e.action,at:e.occurred_at,mediaId:e.metadata?.mediaId||null,operation:e.metadata?.operation||null})),eventTotal,eventPage};
}
/** Logical history deletion does not erase the operator's record. Bytes remain readable only while the existing retention job keeps them. */
export async function adminStandardFaceMedia(db:any,admin:any,id:string,mediaId:string){
 requirePermission(admin,'members','view');const member=await memberOf(db,id);
 if(member.purged_at||!/^[0-9a-f-]{36}$/i.test(mediaId))reject(404,'MEDIA_NOT_FOUND','사진을 찾을 수 없어요.');
 const row=await db.media.findFirst({where:{id:mediaId,user_sub:id,type:'IMAGE',processing_status:'COMPLETED'}});
 if(!canonical(row))reject(404,'MEDIA_NOT_FOUND','이 회원의 표준 얼굴만 열람할 수 있어요.');
 await appendAudit(db,{category:'admin',action:'admin.standard_face_media_viewed',entityId:id,data:{changedBy:admin.id,mediaId}});
 return row;
}
