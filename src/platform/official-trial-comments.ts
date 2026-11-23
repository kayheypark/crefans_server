import {ConfigService} from '@nestjs/config';
import {appendAudit} from './audit';
import {requirePermission} from './admin-permissions';
import {reject,text} from './http';
import {GUEST_PREFIX,isGuestId} from './guest-policy';

// 2026-11-24 user request: "AI 체험 게시글은 운영자는 댓글 달 수 있도록 … 크레팬스 공식 계정으로 댓글 달 수 있어야 된다."
// - Trial posts keep comments closed (allow_comments=false): members and visitors still cannot comment, reply or like there.
// - From the console trial view an operator (content.update) writes or deletes a comment on one of that trial's posts in the
//   name of the official member account (env CREFANS_OFFICIAL_ACCOUNT_ID). Unset or disabled account = the feature is off.
// - comments.official_by keeps the operator; the admin audit log records the operator too. Public views only say "official".
// - Notice: none while the author is a visitor (guest:…); a post already linked to an account notifies its member the way a
//   normal comment does ('내 게시물에 새 댓글이 달렸습니다.'), unless one of them blocked the other.
export const OFFICIAL_ACCOUNT_ENV='CREFANS_OFFICIAL_ACCOUNT_ID';
export function officialAccountId(config:ConfigService):string|null{return String(config.get(OFFICIAL_ACCOUNT_ENV)||'').trim()||null;}
/** The configured official account when it is an enabled member, else null. */
export async function officialAccount(db:any,config:ConfigService){
 const id=officialAccountId(config);if(!id)return null;
 const m=await db.member.findUnique({where:{id},select:{id:true,nickname:true,enabled:true}});
 return m?.enabled?{id:m.id,name:m.nickname as string}:null;
}
const isTrialId=(id:unknown):id is string=>typeof id==='string'&&id.startsWith(GUEST_PREFIX)&&/^guest:[0-9a-f]{40}$/.test(id);

/** Which posts belong to a trial: the visitor's own and, after a signup, the member's posts made before the link (same rule as the trial view). */
async function trialPost(db:any,trialId:string,postId:unknown){
 if(!isTrialId(trialId)||typeof postId!=='string'||!postId)reject(404,'AI_TRIAL_POST_NOT_FOUND','체험 게시물을 찾을 수 없어요.');
 const first=await db.platformAuditLog.findFirst({where:{action:'guest.consented',entity_id:trialId},orderBy:{occurred_at:'asc'},select:{occurred_at:true}});
 const claim=first?await db.platformAuditLog.findFirst({where:{action:'guest.claimed',metadata:{path:'$.guest',equals:trialId}},select:{occurred_at:true,entity_id:true}}):null;
 const post=first?await db.posting.findFirst({where:{id:postId,user_sub:{in:[trialId,...(claim?.entity_id?[claim.entity_id]:[])]},created_at:{gte:first.occurred_at,...(claim?{lte:claim.occurred_at}:{})}}}):null;
 if(!post||post.is_deleted)reject(404,'AI_TRIAL_POST_NOT_FOUND','체험 게시물을 찾을 수 없어요.');
 return post;
}

export async function addOfficialTrialComment(db:any,config:ConfigService,admin:any,trialId:string,postId:string,input:any){
 requirePermission(admin,'content','update');
 const body=text(input?.body);
 const account=await officialAccount(db,config);if(!account)reject(503,'OFFICIAL_ACCOUNT_UNAVAILABLE','공식 계정이 설정되지 않았어요.');
 const post=await trialPost(db,trialId,postId);
 return db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT id FROM postings WHERE id=${post.id} FOR UPDATE`;
  const comment=await tx.comment.create({data:{posting_id:post.id,author_id:account.id,content:body,parent_id:null,mentions:[],official_by:String(admin.id)}});
  await tx.$executeRaw`UPDATE postings SET comment_count=comment_count+1 WHERE id=${post.id}`/* keeps 최근 수정 */;
  const author=post.user_sub;
  if(!isGuestId(author)&&author!==account.id&&await tx.member.findFirst({where:{id:author,enabled:true},select:{id:true}})&&!await tx.memberBlock.findFirst({where:{OR:[{member_id:author,target_id:account.id},{member_id:account.id,target_id:author}]}}))
   await tx.memberNotification.create({data:{member_id:author,actor_id:account.id,type:'comment',text:'내 게시물에 새 댓글이 달렸습니다.',path:`/post/${post.id}`}});
  await appendAudit(tx,{category:'admin',action:'admin.official_comment_created',entityId:comment.id,data:{changedBy:String(admin.id),postId:post.id,memberId:account.id,guest:trialId}});
  return{id:comment.id,message:'공식 계정으로 댓글을 등록했어요.'};
 });
}

export async function deleteOfficialTrialComment(db:any,admin:any,trialId:string,postId:string,commentId:string){
 requirePermission(admin,'content','update');
 const post=await trialPost(db,trialId,postId);
 return db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT id FROM comments WHERE id=${commentId} FOR UPDATE`;
  const comment=await tx.comment.findFirst({where:{id:commentId,posting_id:post.id,official_by:{not:null},is_deleted:false}});
  if(!comment)reject(404,'COMMENT_NOT_FOUND','댓글을 찾을 수 없습니다.');
  await tx.comment.update({where:{id:comment.id},data:{is_deleted:true,deleted_at:new Date()}});
  // A hidden comment was already taken off the count (moderation.ts).
  if(!comment.hidden)await tx.$executeRaw`UPDATE postings SET comment_count=comment_count-1 WHERE id=${post.id}`/* keeps 최근 수정 */;
  await appendAudit(tx,{category:'admin',action:'admin.official_comment_deleted',entityId:comment.id,data:{changedBy:String(admin.id),postId:post.id,guest:trialId}});
  return{message:'공식 댓글을 삭제했어요.'};
 });
}

// 2026-11-24: written by the official account itself on the service page (official_by = that member id, no operator).
export const SERVICE_WRITER='공식 계정(서비스 화면)';
/** For the trial view: the official comments on the given posts (deleted ones left out), oldest first. */
export async function officialCommentsByPost(db:any,postIds:string[]){
 const rows=postIds.length?await db.comment.findMany({where:{posting_id:{in:postIds},official_by:{not:null},is_deleted:false},orderBy:[{created_at:'asc'},{id:'asc'}],select:{id:true,posting_id:true,author_id:true,content:true,created_at:true,official_by:true,hidden:true}}):[];
 const admins=new Map<string,string>((await db.admin.findMany({where:{id:{in:[...new Set(rows.map((r:any)=>r.official_by))]}},select:{id:true,name:true}})).map((a:any)=>[a.id,a.name]));
 const by=new Map<string,any[]>();
 for(const r of rows)by.set(r.posting_id,[...(by.get(r.posting_id)||[]),{id:r.id,body:r.content,at:r.created_at,hidden:r.hidden,by:{id:r.official_by,name:admins.get(r.official_by)??(r.official_by===r.author_id?SERVICE_WRITER:null)}}]);
 return by;
}
