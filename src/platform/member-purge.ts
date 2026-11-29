import {Prisma} from '@prisma/client';
import {randomBytes} from 'crypto';
import {appendAudit} from './audit';

// Decision 2026-10-29 (briefly off on 2026-11-24, back on the same day, see AUTO_PURGE_WITHDRAWN): 30 days after withdrawal, delete the member's posts and personal data.
// Comments stay but show "탈퇴한 사용자"; orders, subscriptions, payouts and consents stay for legal retention (member ID only).
export const PURGE_GRACE_DAYS=30;
export const WITHDRAWN_NAME='탈퇴한 사용자';
export const INQUIRY_RETENTION_DAYS=3*365;
export const INVITE_RETENTION_DAYS=5*365;
// 2026-11-24 user decision ("탈퇴는 DB에서 삭제하지 않고 플래그만"): the 30-day automatic purge is OFF. Withdrawal keeps only the
// withdrawn_at/enabled=false flags. To restore the 30-day purge, set this back to true (the code below is unchanged).
// The console's immediate erase (purgeMember, SUPER_ADMIN) still works, and the 3/5-year follow-ups below still apply to
// members erased that way (they key on purged_at, which only purgeMember sets).
// 2026-11-24 later the same day the user reversed it ("탈퇴 회원 자동 파기는 그냥 해라"): the 30-day purge runs again.
export const AUTO_PURGE_WITHDRAWN=true;
export async function purgeWithdrawnMembers(db:any,now=new Date()){
 const due=AUTO_PURGE_WITHDRAWN?await db.member.findMany({where:{withdrawn_at:{lte:new Date(now.getTime()-PURGE_GRACE_DAYS*86400000)},purged_at:null,enabled:false},select:{id:true,email:true},take:50,orderBy:{withdrawn_at:'asc'}}):[];
 for(const m of due)await db.$transaction((tx:any)=>purgeMember(tx,m.id,m.email,now));
 // Inquiries of purged members are consumer-dispute records: kept 3 years after purge (전자상거래법 시행령 제6조), then deleted.
 const expired=await db.member.findMany({where:{purged_at:{lte:new Date(now.getTime()-INQUIRY_RETENTION_DAYS*86400000)}},select:{id:true},take:200});
 if(expired.length)await db.supportTicket.deleteMany({where:{member_id:{in:expired.map((m:any)=>m.id)}}});
 // Invite lists and friend-invite records of purged members are kept 5 years as the basis of settlement terms and reward
 // reclaim disputes, then deleted (2026-11-02 user decision, privacy policy §7).
 const aged=(await db.member.findMany({where:{purged_at:{lte:new Date(now.getTime()-INVITE_RETENTION_DAYS*86400000)}},select:{id:true}})).map((m:any)=>m.id);
 if(aged.length){await db.signupInvite.deleteMany({where:{member_id:{in:aged}}});await db.referralSignup.deleteMany({where:{OR:[{member_id:{in:aged}},{referrer_id:{in:aged}}]}});await db.referral.deleteMany({where:{member_id:{in:aged}}});}
 return due.length;
}
// Also the console's immediate erase (SUPER_ADMIN, 2026-10-30): the same scope without the 30-day wait, so the email is free at once.
export async function purgeMember(tx:any,id:string,email:string,now=new Date()){
  await tx.posting.updateMany({where:{user_sub:id,is_deleted:false},data:{is_deleted:true,deleted_at:now}});
  // Unlinking the attachments lets the daily media cleanup delete the originals (MEDIA_DELETE_ENABLED, 7-day grace).
  const posts=await tx.posting.findMany({where:{user_sub:id},select:{id:true}});
  if(posts.length)await tx.postingMedia.updateMany({where:{posting_id:{in:posts.map((p:any)=>p.id)},is_deleted:false},data:{is_deleted:true,deleted_at:now}});
  // 2026-11-18 user decision: AI photo library (내 보관함) photos are skipped by the media cleanup while saved. Clearing the
  // marker makes them ordinary unused photos, so the same daily cleanup deletes them (privacy policy §7). Unsaved AI results
  // were never exempt and already go through that cleanup. 2026-11-24: photos the member soft-deleted from the library are cleared too.
  for(const m of await tx.media.findMany({where:{user_sub:id,OR:[{metadata:{path:'$.aiLibrary.active',equals:true}},{metadata:{path:'$.aiLibrary.deleted',equals:true}},{metadata:{path:'$.aiFaceHistory.retained',equals:true}}]},select:{id:true,metadata:true}}))await tx.media.update({where:{id:m.id},data:{metadata:{...m.metadata,aiLibrary:{active:false},aiFaceHistory:{retained:false},aiStandardFace:{active:false}}}});
  for(const m of await tx.media.findMany({where:{user_sub:id,type:'VIDEO',metadata:{path:'$.aiLibraryVideo.retained',equals:true}},select:{id:true,metadata:true}})){
   const metadata={...m.metadata};delete metadata.aiLibraryVideo;
   await tx.media.update({where:{id:m.id},data:{metadata}});
  }
  await tx.media.updateMany({where:{user_sub:id,origin_guest_trial:{not:null}},data:{origin_guest_trial:null}});
  await tx.platformSetting.deleteMany({where:{key:{in:[`ai-photo-source:${id}`,`photo-prompts:${id}`,`ai-photo-face-profile:${id}`]}}}); // Remembered edit target, saved prompts and private face profile.
  // 2026-11-23 user decision: AI request records (prompt + options) and AI photo reviews are kept 10 years but go with the account
  // (privacy policy 7조), together with those of guest trials this member linked by signing in (guest.claimed).
  const guests=(await tx.platformAuditLog.findMany({where:{action:'guest.claimed',entity_id:id},select:{metadata:true}})).map((r:any)=>r.metadata?.guest).filter((g:unknown):g is string=>typeof g==='string');
  await tx.aiPhotoEditJob.deleteMany({where:{owner_id:{in:[id,...guests]}}});
  await tx.aiPhotoFailureDetail.deleteMany({where:{actor_id:{in:[id,...guests]}}});
  await tx.aiPhotoReview.deleteMany({where:{user_id:{in:[id,...guests]}}});
  // 2026-11-24: AI guide questions asked while signed in or from those linked trials go with the account too (guide-advisor.ts).
  await tx.guideAdvisorLog.deleteMany({where:{OR:[{member_id:id},{guest_id:{in:guests}}]}});
  await tx.creator.updateMany({where:{user_id:id},data:{display_name:WITHDRAWN_NAME,handle:null,about:null,links:Prisma.DbNull,avatar:null,cover:null}});
  await tx.userProfile.deleteMany({where:{user_id:id}});
  await tx.settlementAccount.updateMany({where:{creator_id:id},data:{account_encrypted:null,holder_alias:'',verified:false}});
  await tx.withdrawalCredential.deleteMany({where:{creator_id:id}});
  // 2026-11-16: phone-number check (OCTOMO) keyed hash and pending codes go with the account.
  await tx.memberPhone.deleteMany({where:{member_id:id}});await tx.phoneVerification.deleteMany({where:{member_id:id}});
  // 2026-11-23: the signup's first visit source (utm_*, first page, time) goes with the account.
  await tx.memberEntrySource.deleteMany({where:{member_id:id}});
  await tx.memberBalanceSummary.deleteMany({where:{member_id:id}});
  // Watermarks keep printing old addresses, so the handle text stays reserved but no longer points to anyone (2026-11-02).
  const handle=(await tx.member.findUnique({where:{id},select:{preferred_username:true}}))?.preferred_username;
  await tx.retiredHandle.updateMany({where:{member_id:id},data:{member_id:null}});
  if(handle&&/^[a-z0-9_]{3,24}$/.test(handle))await tx.retiredHandle.upsert({where:{handle},create:{handle,member_id:null},update:{member_id:null}});
  // D8 (2026-10-30): the CI-derived duplicate-signup hash goes with the rest. Messages stay for the other person (the sender
  // now reads as 탈퇴한 사용자) and inquiries stay as dispute records for 3 years (/pilot-work 2026-10-30).
  for(const proof of await tx.identityProof.findMany({where:{member_id:id},select:{id:true}}))await tx.identityProof.update({where:{id:proof.id},data:{verified_name:null,identity_hash:randomBytes(32).toString('hex')}});
  await tx.signupChallenge.deleteMany({where:{email}});
  await tx.memberSession.deleteMany({where:{member_id:id}});
  await tx.member.update({where:{id},data:{email:`withdrawn-${id}@deleted.invalid`,name:'',nickname:WITHDRAWN_NAME,preferred_username:`withdrawn-${id}`,phone_number:'',picture:null,password_hash:null,identity_hash:null,released_email:null,released_identity_hash:null,cognito_username:null,media_favorite:false,purged_at:now}});
  await appendAudit(tx,{category:'admin',action:'member.purged',entityId:id,data:{memberId:id}});
}
