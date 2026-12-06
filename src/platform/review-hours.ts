// 2026-12-06 user request: while the PG reviews the site in the daytime, a post an operator flags in the console
// (postings.review_hours_hidden) is shown only to its author and the official crefans account. Hours: every day
// 08:00–20:00 KST (user choice). Everyone else, signed in or not, gets nothing in feeds, profiles, search or detail.
export const REVIEW_HOURS={startHour:8,endHour:20};
export function reviewHoursActive(now=new Date()){const hour=(now.getUTCHours()+9)%24;return hour>=REVIEW_HOURS.startHour&&hour<REVIEW_HOURS.endHour;}
/** True when this viewer must not see the post right now. */
export function reviewHoursHidden(post:{review_hours_hidden?:boolean|null;user_sub:string},viewer:string|undefined,officialId:string|null,now=new Date()){
 return !!post.review_hours_hidden&&reviewHoursActive(now)&&viewer!==post.user_sub&&!(!!viewer&&viewer===officialId);
}
/** The owner and the official account see a notice on a flagged post (any time of day). */
export function reviewHoursNotice(post:{review_hours_hidden?:boolean|null;user_sub:string},viewer:string|undefined,officialId:string|null){
 return !!post.review_hours_hidden&&!!viewer&&(viewer===post.user_sub||viewer===officialId);
}

/** Console checkbox (content.update): sets or clears the review-hours flag. Audited; nothing else about the post changes. */
export async function setReviewHoursHidden(db:any,admin:{id:string},id:string,input:any){
 const {appendAudit}=await import('./audit'),{reject}=await import('./http');
 if(typeof input?.hidden!=='boolean')reject(400,'INVALID_INPUT','심사 시간 숨김 여부를 확인해주세요.');
 return db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT id FROM postings WHERE id=${id} FOR UPDATE`;
  const post=await tx.posting.findUnique({where:{id},select:{id:true,user_sub:true,is_deleted:true,review_hours_hidden:true}});
  if(!post||post.is_deleted)reject(404,'POST_NOT_FOUND','게시물을 찾을 수 없습니다.');
  if(post.review_hours_hidden!==input.hidden){
   await tx.posting.update({where:{id},data:{review_hours_hidden:input.hidden}});
   await appendAudit(tx,{category:'admin',action:input.hidden?'admin.post_review_hours_hidden':'admin.post_review_hours_shown',entityId:id,data:{postId:id,memberId:post.user_sub,adminId:admin.id}});
  }
  return{reviewHoursHidden:input.hidden};
 });
}
