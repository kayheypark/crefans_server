import {setReviewHoursHidden} from './review-hours';
import {Body,Query,Controller,Get,Param,Post,Put,Req,UseGuards} from '@nestjs/common';
import {appendAudit} from './audit';
import {PlatformAdminGuard} from './admin.controller';
import {Permit} from './admin-permissions';
import {reject,text} from './http';
import {PlatformService} from './service';
import {SUSPENSION_DAYS} from './suspension';
import {notifyMember} from './member-notices';
import {purgeMember} from './member-purge';
import {setPostVisibility} from './post-visibility';

// Operator moderation promised by terms §8: hide a post, restrict an account. Every action is kept in moderation_actions.
// reason is internal; publicReason is what the affected member reads in the app notice and mail (D11, 2026-10-30).
const record=(tx:any,target_type:'POST'|'MEMBER'|'COMMENT'|'CHAT_MESSAGE',target_id:string,action:string,reason:string,admin:any,until:Date|null=null,public_reason:string|null=null)=>tx.moderationAction.create({data:{target_type,target_id,action,reason,public_reason,until,admin_id:admin.id}});
const reasons=(input:any)=>({reason:text(input.reason,500),publicReason:text(input.publicReason,500)});
const kst=(d:Date)=>d.toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false});
async function tell(tx:any,row:any,memberId:string,text:string,path:string,rows:Array<[string,string]>,publicReason:string){
 await notifyMember(tx,{dedupeKey:`moderation:${row.id}`,memberId,kind:'moderation',text,path,rows:[...rows,['사유',publicReason]],note:'이의가 있으면 고객센터에 설명과 자료를 제출해 주세요.'});
}

export async function moderatePost(db:any,admin:any,id:string,input:any){
 if(typeof input?.hidden!=='boolean')reject(400,'INVALID_INPUT','숨김 여부를 확인해주세요.');
 const {reason,publicReason}=reasons(input);
 return db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT id FROM postings WHERE id=${id} FOR UPDATE`;
  const post=await tx.posting.findUnique({where:{id}});
  if(!post||post.is_deleted)reject(404,'POST_NOT_FOUND','게시물을 찾을 수 없습니다.');
  if(!!post.hidden_at===input.hidden)return{message:input.hidden?'이미 숨긴 게시물입니다.':'숨기지 않은 게시물입니다.'};
  // Hiding is itself a review decision, so the post leaves the review queue.
  /* 2026-11-22: an operator hide/unhide is not the author's edit, so 최근 수정 (updated_at) stays */if(input.hidden){const at=new Date();await tx.$executeRaw`UPDATE postings SET hidden_at=${at},hidden_reason=${reason},hidden_by=${admin.id},reviewed_at=${at},reviewed_by=${admin.id} WHERE id=${id}`;}else await tx.$executeRaw`UPDATE postings SET hidden_at=NULL,hidden_reason=NULL,hidden_by=NULL WHERE id=${id}`;
  const row=await record(tx,'POST',id,input.hidden?'post.hidden':'post.unhidden',reason,admin,null,publicReason);
  await tell(tx,row,post.user_sub,input.hidden?'운영 정책에 따라 게시물이 숨겨졌습니다.':'게시물 숨김이 해제되었습니다.',`/post/${id}`,[['조치',input.hidden?'게시물 숨김':'게시물 숨김 해제'],['게시물',post.title||'(제목 없음)']],publicReason);
  await appendAudit(tx,{category:'admin',action:input.hidden?'admin.post_hidden':'admin.post_unhidden',entityId:id,data:{targetId:id,memberId:post.user_sub}});
  return{message:input.hidden?'게시물을 숨겼습니다. 작성자에게만 보입니다.':'게시물 숨김을 해제했습니다.'};
 });
}
// A hidden comment leaves every list (its replies go with a hidden parent) and no longer counts on the post.
export async function moderateComment(db:any,admin:any,id:string,input:any){
 if(typeof input?.hidden!=='boolean')reject(400,'INVALID_INPUT','숨김 여부를 확인해주세요.');
 const {reason,publicReason}=reasons(input);
 return db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT id FROM comments WHERE id=${id} FOR UPDATE`;
  const comment=await tx.comment.findUnique({where:{id}});
  if(!comment||comment.is_deleted)reject(404,'COMMENT_NOT_FOUND','댓글을 찾을 수 없습니다.');
  if(comment.hidden===input.hidden)return{message:input.hidden?'이미 숨긴 댓글입니다.':'숨기지 않은 댓글입니다.'};
  await tx.comment.update({where:{id},data:{hidden:input.hidden}});
  await tx.$executeRaw`UPDATE postings SET comment_count=comment_count+${input.hidden?-1:1} WHERE id=${comment.posting_id}`/* 2026-11-22: keeps 최근 수정 */;
  const row=await record(tx,'COMMENT',id,input.hidden?'comment.hidden':'comment.unhidden',reason,admin,null,publicReason);
  await tell(tx,row,comment.author_id,input.hidden?'운영 정책에 따라 댓글이 숨겨졌습니다.':'댓글 숨김이 해제되었습니다.',`/post/${comment.posting_id}`,[['조치',input.hidden?'댓글 숨김':'댓글 숨김 해제'],['댓글',String(comment.content).slice(0,60)]],publicReason);
  await appendAudit(tx,{category:'admin',action:input.hidden?'admin.comment_hidden':'admin.comment_unhidden',entityId:id,data:{targetId:id,memberId:comment.author_id,postId:comment.posting_id}});
  return{message:input.hidden?'댓글을 숨겼습니다.':'댓글 숨김을 해제했습니다.'};
 });
}
// 2026-12-09: anonymous chat messages have no account to notify, so an operator removal is a soft delete kept in moderation_actions.
export async function adminChatMessages(db:any,query:any){
 const creatorId=query?.creatorId===undefined?'':text(query.creatorId,191,false),nickname=query?.nickname===undefined?'':text(query.nickname,32,false),search=query?.search===undefined?'':text(query.search,100,false);
 const rows=await db.creatorChatMessage.findMany({where:{...(creatorId?{creator_id:creatorId}:{}),...(nickname?{nickname}:{}),...(search?{body:{contains:search}}:{})},orderBy:[{created_at:'desc'},{id:'desc'}],take:200});
 const creators=await db.creator.findMany({where:{user_id:{in:[...new Set(rows.map((r:any)=>r.creator_id))]}},select:{user_id:true,display_name:true}});
 return{items:rows.map((r:any)=>({id:r.id,creatorId:r.creator_id,creatorName:creators.find((c:any)=>c.user_id===r.creator_id)?.display_name||null,nickname:r.is_creator?null:r.nickname,isCreator:r.is_creator,body:r.body,isPrivate:r.is_private,deleted:r.is_deleted,createdAt:r.created_at}))};
}
export async function removeChatMessage(db:any,admin:any,id:string,input:any){
 const reason=text(input?.reason,500);
 return db.$transaction(async(tx:any)=>{
  const message=await tx.creatorChatMessage.findUnique({where:{id}});
  if(!message)reject(404,'CHAT_NOT_FOUND','메시지를 찾을 수 없습니다.');
  if(message.is_deleted)return{message:'이미 삭제된 메시지입니다.'};
  await tx.creatorChatMessage.update({where:{id},data:{is_deleted:true}});
  await record(tx,'CHAT_MESSAGE',id,'chat.removed',reason,admin);
  await appendAudit(tx,{category:'admin',action:'admin.chat_message_removed',entityId:id,data:{targetId:id,creatorId:message.creator_id}});
  return{message:'메시지를 삭제했습니다.'};
 });
}
// Beta review queue: published posts nobody has checked since the author's last save.
export async function reviewPost(db:any,admin:any,id:string){
 return db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT id FROM postings WHERE id=${id} FOR UPDATE`;
  const post=await tx.posting.findUnique({where:{id}});
  if(!post||post.is_deleted)reject(404,'POST_NOT_FOUND','게시물을 찾을 수 없습니다.');
  if(post.reviewed_at)return{message:'이미 검수한 게시물입니다.'};
  await tx.$executeRaw`UPDATE postings SET reviewed_at=${new Date()},reviewed_by=${admin.id} WHERE id=${id}`/* 2026-11-22: keeps 최근 수정 */;
  await record(tx,'POST',id,'post.reviewed','검수 완료',admin);
  return{message:'검수 완료로 표시했습니다.'};
 });
}
export async function moderateMember(db:any,admin:any,id:string,input:any){
 if(typeof input?.suspended!=='boolean'||input.suspended&&input.days!==null&&!SUSPENSION_DAYS.includes(input.days))reject(400,'INVALID_INPUT','제한 여부와 기간(7일·30일·무기한)을 확인해주세요.');
 const {reason,publicReason}=reasons(input);
 return db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT id FROM members WHERE id=${id} FOR UPDATE`;
  const member=await tx.member.findUnique({where:{id}});
  if(!member)reject(404,'MEMBER_NOT_FOUND','회원을 찾을 수 없습니다.');
  if(input.suspended){
   const now=new Date(),until=input.days===null?null:new Date(now.getTime()+input.days*86400000);
   await tx.member.update({where:{id},data:{suspended_at:now,suspended_until:until,suspension_reason:reason,suspension_from:null}});
   // Existing sessions end immediately; login is refused while the restriction lasts.
   await tx.memberSession.deleteMany({where:{member_id:id}});
   const row=await record(tx,'MEMBER',id,'member.suspended',reason,admin,until,publicReason);
   await tell(tx,row,id,'계정 이용이 제한되었습니다.','/support',[['조치','이용 제한'],['기간',until?`${kst(until)}까지`:'운영자가 해제할 때까지']],publicReason);
   await appendAudit(tx,{category:'admin',action:'admin.member_suspended',entityId:id,data:{memberId:id}});
   return{message:'회원 이용을 제한했습니다. 로그인 세션을 종료했습니다.'};
  }
  if(!member.suspended_at)return{message:'이용 제한 중인 회원이 아닙니다.'};
  await tx.member.update({where:{id},data:{suspended_at:null,suspended_until:null,suspension_reason:null,suspension_from:null}});
  const row=await record(tx,'MEMBER',id,'member.unsuspended',reason,admin,null,publicReason);
  await tell(tx,row,id,'계정 이용 제한이 해제되었습니다.','/support',[['조치','이용 제한 해제']],publicReason);
  await appendAudit(tx,{category:'admin',action:'admin.member_unsuspended',entityId:id,data:{memberId:id}});
  return{message:'회원 이용 제한을 해제했습니다.'};
 });
}
// Console erase (SUPER_ADMIN, 2026-10-30): the self-withdrawal checks apply (subscriptions, beans, earnings, receivables),
// then personal data is purged at once instead of 30 days later. Payment/settlement rows stay for legal retention (member ID only).
export async function eraseMember(service:PlatformService,admin:any,id:string,input:any){
 const reason=text(input?.reason,500),confirmEmail=text(input?.confirmEmail,320).toLowerCase();
 return service.db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT id FROM members WHERE id=${id} FOR UPDATE`;
  const member=await tx.member.findUnique({where:{id}});
  if(!member)reject(404,'MEMBER_NOT_FOUND','회원을 찾을 수 없습니다.');
  if(member.purged_at)reject(409,'MEMBER_ALREADY_PURGED','이미 파기된 회원입니다.');
  // 2026-11-24: a withdrawn account's email moved to released_email at withdrawal (member-rejoin.ts).
  const email=member.released_email||member.email;
  if(confirmEmail!==String(email).toLowerCase())reject(400,'CONFIRMATION_MISMATCH','확인용 이메일이 회원 이메일과 다릅니다.');
  // A member who already withdrew passed these checks then; anyone else is checked now.
  if(!member.withdrawn_at)await service.closeAccount(tx,id);
  await record(tx,'MEMBER',id,'member.erased',reason,admin);
  await purgeMember(tx,id,email);
  await appendAudit(tx,{category:'admin',action:'admin.member_erased',entityId:id,data:{memberId:id}});
  return{message:'회원을 삭제했습니다. 같은 이메일로 다시 초대·가입할 수 있습니다.'};
 },{isolationLevel:'ReadCommitted'});
}
export async function moderationHistory(db:any,type:'POST'|'MEMBER'|'COMMENT',id:string){
 const rows=await db.moderationAction.findMany({where:{target_type:type,target_id:id},orderBy:{created_at:'desc'},take:100});
 const admins=await db.admin.findMany({where:{id:{in:[...new Set(rows.filter((r:any)=>r.actor_type!=='CREATOR').map((r:any)=>r.admin_id))]}},select:{id:true,name:true}});
 // A creator's own visibility change names the creator (activity name, else nickname); they give no reason.
 const creatorIds=[...new Set(rows.filter((r:any)=>r.actor_type==='CREATOR').map((r:any)=>r.admin_id))];
 const [creators,members]=creatorIds.length?await Promise.all([db.creator.findMany({where:{user_id:{in:creatorIds}},select:{user_id:true,display_name:true}}),db.member.findMany({where:{id:{in:creatorIds}},select:{id:true,nickname:true,enabled:true}})]):[[],[]];
 const creatorName=(memberId:string)=>{const m=members.find((x:any)=>x.id===memberId);return m?.enabled?creators.find((c:any)=>c.user_id===memberId)?.display_name||m.nickname:null;};
 return rows.map((r:any)=>{const creator=r.actor_type==='CREATOR';return{action:r.action,reason:r.reason||null,publicReason:r.public_reason,until:r.until,actorType:creator?'creator':'admin',actorId:r.admin_id,actorName:creator?creatorName(r.admin_id):admins.find((a:any)=>a.id===r.admin_id)?.name??null,adminName:creator?null:admins.find((a:any)=>a.id===r.admin_id)?.name??null,createdAt:r.created_at};});
}

@Controller('admin') @UseGuards(PlatformAdminGuard)
export class ModerationAdminController {
 constructor(private service:PlatformService){}
 @Post('posts/:id/moderation') @Permit(['content','update']) post(@Req() r:any,@Param('id') id:string,@Body() body:any){return moderatePost(this.service.db,r.admin,id,body);}
 // 2026-12-06: PG review-hours hiding checkbox (review-hours.ts).
 @Put('posts/:id/review-hours') @Permit(['content','update']) reviewHours(@Req() r:any,@Param('id') id:string,@Body() body:any){return setReviewHoursHidden(this.service.db,{id:r.admin.id},id,body);}
 @Post('posts/:id/visibility') @Permit(['content','update']) visibility(@Req() r:any,@Param('id') id:string,@Body() body:any){return setPostVisibility(this.service.db,{type:'ADMIN',id:r.admin.id},id,body);}
 @Post('posts/:id/review') @Permit(['content','update']) review(@Req() r:any,@Param('id') id:string){return reviewPost(this.service.db,r.admin,id);}
 @Get('posts/:id/moderation') @Permit(['content','view']) async postHistory(@Param('id') id:string,@Query('totals') totals?:string){const items=await moderationHistory(this.service.db,'POST',id);return totals==='1'?{items,total:await this.service.db.moderationAction.count({where:{target_type:'POST',target_id:id}})}:items;}
 @Get('chat-messages') @Permit(['content','view']) chatMessages(@Query() q:any){return adminChatMessages(this.service.db,q);}
 @Post('chat-messages/:id/remove') @Permit(['content','update']) removeChat(@Req() r:any,@Param('id') id:string,@Body() body:any){return removeChatMessage(this.service.db,r.admin,id,body);}
 @Post('comments/:id/moderation') @Permit(['content','update']) comment(@Req() r:any,@Param('id') id:string,@Body() body:any){return moderateComment(this.service.db,r.admin,id,body);}
 @Get('comments/:id/moderation') @Permit(['content','view']) async commentHistory(@Param('id') id:string,@Query('totals') totals?:string){const items=await moderationHistory(this.service.db,'COMMENT',id);return totals==='1'?{items,total:await this.service.db.moderationAction.count({where:{target_type:'COMMENT',target_id:id}})}:items;}
 @Post('members/:id/suspension') @Permit(['members','update']) member(@Req() r:any,@Param('id') id:string,@Body() body:any){return moderateMember(this.service.db,r.admin,id,body);}
 @Post('members/:id/erase') @Permit('super') erase(@Req() r:any,@Param('id') id:string,@Body() body:any){return eraseMember(this.service,r.admin,id,body);}
 @Get('members/:id/suspension') @Permit(['members','view']) async memberHistory(@Param('id') id:string,@Query('totals') totals?:string){const items=await moderationHistory(this.service.db,'MEMBER',id);return totals==='1'?{items,total:await this.service.db.moderationAction.count({where:{target_type:'MEMBER',target_id:id}})}:items;}
}
