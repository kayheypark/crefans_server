import {GUEST_PREFIX} from './guest-policy';
// 2026-11-23 user decision ("10년 보관으로 하자"): AI photo request records (prompt + options), guest trial photos and posts, and AI
// photo reviews are kept 10 calendar years from creation (privacy policy 7조, generic.4). A member's withdrawal purge and deletion
// requests remove them earlier (member-purge.ts).
export const AI_RECORD_RETENTION_YEARS=10;
const addYears=(at:Date|number,years:number)=>{const d=new Date(at);d.setUTCFullYear(d.getUTCFullYear()+years);return d;};
/** expires_at of a record created at `created`. */
export const aiRecordExpiry=(created:Date|number=Date.now())=>addYears(created,AI_RECORD_RETENTION_YEARS);
/** Records created before this are past retention. */
export const aiRecordCutoff=(now:Date|number=Date.now())=>addYears(now,-AI_RECORD_RETENTION_YEARS);

/** Guest trial posts not linked to an account, 10 years after posting; their photos then become unused and the daily media
 * cleanup removes them (jobs.service.ts cleanup). */
export async function expireGuestPosts(db:any,now=new Date()){
 const posts=await db.posting.findMany({where:{user_sub:{startsWith:GUEST_PREFIX},is_deleted:false,created_at:{lt:aiRecordCutoff(now)}},select:{id:true},take:500});
 if(!posts.length)return 0;const ids=posts.map((p:any)=>p.id);
 await db.$transaction([db.postingMedia.updateMany({where:{posting_id:{in:ids},is_deleted:false},data:{is_deleted:true,deleted_at:now}}),db.posting.updateMany({where:{id:{in:ids}},data:{is_deleted:true,deleted_at:now}})]);
 return ids.length;
}
/** AI photo reviews (members and guests), 10 years after they were written. */
export async function pruneAiReviews(db:any,now=new Date()){return (await db.aiPhotoReview.deleteMany({where:{created_at:{lt:aiRecordCutoff(now)}}})).count;}
