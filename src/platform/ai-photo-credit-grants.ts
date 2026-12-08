import {refreshMemberBalance} from './member-balance-summary';
import {recordRewardLot,takeRewardLots} from './ai-reward-lots';
// Operator-sent AI photo 이용권 (2026-11-24 user request: "운영 콘솔에서 특정 회원에게 크리에이터든 아니든 이용권 전송").
// Which balance: the member's '○장 보유' (AiPhotoService.quota remaining) is free daily left + paid shop orders + reward credits
// (ai_heart_wallets.credits). Free daily resets every day and the shop orders are the paid ledger (refunds pro rata to the price
// paid), so a free grant goes to the reward credits, the same place review rewards already credit (ai-photo-reviews). It is spent
// after the daily free count and before paid uses, has no expiry, and is never refunded or settled.
// Reset tickets (ai-photo-tickets) are a different thing: they clear today's usage and are not part of '○장 보유'.
// The member gets an in-app notification; the internal reason is never shown, only the optional member message.
// Revocation takes back at most what is still in the reward balance: credits are fungible, so used units cannot be taken back.
import {PrismaClient} from '@prisma/client';
import {appendAudit,contentDigest} from './audit';
import {requirePermission} from './admin-permissions';
import {reject} from './http';
import {heartBalance,lockHeartUser} from './ai-photo-hearts';

export const AI_CREDIT_GRANT_MAX=100,AI_CREDIT_NOTIFICATION_TYPE='ai_credit',AI_CREDIT_NOTIFICATION_PATH='/studio/content/new';
const units=(n:number)=>Number.isInteger(n)?String(n):n.toFixed(1);
const reasonOf=(value:unknown,label='사유')=>{const v=typeof value==='string'?value.trim():'';if(v.length<5||v.length>200)reject(400,'INVALID_REASON',`${label}를 5~200자로 입력해주세요.`);return v;};
const quantityOf=(value:unknown)=>{const q=Number(value);if(typeof value!=='number'||!Number.isFinite(q)||q<0.5||q>AI_CREDIT_GRANT_MAX||!Number.isInteger(q*2))reject(400,'INVALID_QUANTITY',`수량은 0.5장 단위로 0.5~${AI_CREDIT_GRANT_MAX}장 입력해주세요.`);return q;};
const messageOf=(value:unknown)=>{if(value===undefined||value===null||value==='')return null;const v=typeof value==='string'?value.trim():'';if(!v||v.length>100)reject(400,'INVALID_MESSAGE','회원에게 보일 메시지는 100자 이내로 입력해주세요.');return v;};
const requestIdOf=(value:unknown)=>{if(typeof value!=='string'||!/^[A-Za-z0-9_-]{8,100}$/.test(value))reject(400,'INVALID_REQUEST','요청 번호를 확인해주세요.');return value;};
export const creditNotificationText=(quantity:number,message:string|null)=>`운영자가 AI 사진 이용권 ${units(quantity)}장을 보냈어요.${message?` “${message}”`:''}`;

const view=(r:any,names:Map<string,string>)=>({id:r.id,quantity:r.quantity,revokedQuantity:r.revoked_quantity,status:r.revoked_at?'revoked':'granted',reason:r.reason,memberMessage:r.member_message,grantedByName:names.get(r.granted_by)||'삭제된 운영자',createdAt:r.created_at,revokedAt:r.revoked_at,revokedByName:r.revoked_by?names.get(r.revoked_by)||'삭제된 운영자':null,revokeReason:r.revoke_reason});

export async function listAiCreditGrants(db:PrismaClient,admin:any,memberId:string){
 requirePermission(admin,'members','view');
 const member=await db.member.findUnique({where:{id:memberId},select:{id:true,nickname:true,enabled:true}});
 if(!member)reject(404,'MEMBER_NOT_FOUND','회원을 찾을 수 없습니다.');
 const rows=await db.aiPhotoCreditGrant.findMany({where:{member_id:memberId},orderBy:{created_at:'desc'},take:50});
 const ids=[...new Set(rows.flatMap(r=>[r.granted_by,r.revoked_by]).filter((v):v is string=>!!v))];
 const names=new Map((ids.length?await db.admin.findMany({where:{id:{in:ids}},select:{id:true,name:true}}):[]).map(a=>[a.id,a.name]));
 const wallet=await heartBalance(db,memberId);
 const sums=await db.aiPhotoCreditGrant.aggregate({where:{member_id:memberId},_count:true,_sum:{quantity:true,revoked_quantity:true}});
 return{total:sums._count,quantity:sums._sum.quantity??0,revoked:sums._sum.revoked_quantity??0,member:{id:member.id,nickname:member.nickname,enabled:member.enabled},rewardCredits:wallet.credits,max:AI_CREDIT_GRANT_MAX,items:rows.map(r=>view(r,names))};
}

export async function grantAiCredits(db:PrismaClient,admin:any,memberId:string,input:any){
 requirePermission(admin,'members','update');
 const quantity=quantityOf(input?.quantity),reason=reasonOf(input?.reason),memberMessage=messageOf(input?.memberMessage),requestId=requestIdOf(input?.requestId);
 return db.$transaction(async tx=>{
  await lockHeartUser(tx,memberId);// same member-row lock as every credit reservation and settlement
  const member=await tx.member.findUnique({where:{id:memberId},select:{enabled:true}});
  if(!member)reject(404,'MEMBER_NOT_FOUND','회원을 찾을 수 없습니다.');
  const old=await tx.aiPhotoCreditGrant.findUnique({where:{request_id:requestId}});
  if(old){
   if(old.member_id!==memberId||old.quantity!==quantity||old.granted_by!==admin.id)reject(409,'REQUEST_REUSED','이미 다른 지급에 쓰인 요청입니다. 화면을 새로고침한 뒤 다시 시도해주세요.');
   return{id:old.id,duplicate:true,message:`이미 처리된 요청입니다. 이용권 ${units(old.quantity)}장은 한 번만 지급되었습니다.`};
  }
  if(!member.enabled)reject(409,'MEMBER_DISABLED','비활성 회원에게는 보낼 수 없습니다.');
  const g=await tx.aiPhotoCreditGrant.create({data:{member_id:memberId,request_id:requestId,quantity,reason,member_message:memberMessage,granted_by:admin.id}});
  await tx.aiHeartWallet.upsert({where:{user_id:memberId},create:{user_id:memberId,hearts:0,credits:quantity},update:{credits:{increment:quantity}}});await recordRewardLot(tx,memberId,quantity,'operator');
  await refreshMemberBalance(tx,memberId,['rewards']);
  await tx.memberNotification.create({data:{member_id:memberId,type:AI_CREDIT_NOTIFICATION_TYPE,text:creditNotificationText(quantity,memberMessage),path:AI_CREDIT_NOTIFICATION_PATH}});
  await appendAudit(tx,{category:'admin',action:'admin.ai_credits_granted',entityId:memberId,data:{changedBy:admin.id,memberId,count:quantity,targetId:g.id,after:{contentHash:contentDigest(reason)}}});
  return{id:g.id,duplicate:false,message:`이용권 ${units(quantity)}장을 보냈습니다. 회원 알림센터에 안내가 표시됩니다.`};
 });
}

export async function revokeAiCredits(db:PrismaClient,admin:any,memberId:string,grantId:string,input:any){
 requirePermission(admin,'members','update');const reason=reasonOf(input?.reason,'회수 사유');
 return db.$transaction(async tx=>{
  await lockHeartUser(tx,memberId);
  const g=await tx.aiPhotoCreditGrant.findUnique({where:{id:grantId}});
  if(!g||g.member_id!==memberId)reject(404,'GRANT_NOT_FOUND','지급 내역을 찾을 수 없습니다.');
  if(g.revoked_at)reject(409,'GRANT_REVOKED','이미 회수한 지급입니다.');
  const available=(await heartBalance(tx,memberId)).credits,amount=Math.min(g.quantity,Math.floor(available*2)/2);
  if(amount<=0)reject(409,'NOTHING_TO_REVOKE','회원이 이미 모두 사용해 회수할 이용권이 없습니다.');
  await tx.aiHeartWallet.update({where:{user_id:memberId},data:{credits:{decrement:amount}}});await takeRewardLots(tx,memberId,amount);
  await refreshMemberBalance(tx,memberId,['rewards']);
  await tx.aiPhotoCreditGrant.update({where:{id:g.id},data:{revoked_quantity:amount,revoked_at:new Date(),revoked_by:admin.id,revoke_reason:reason}});
  await appendAudit(tx,{category:'admin',action:'admin.ai_credits_revoked',entityId:memberId,data:{changedBy:admin.id,memberId,count:amount,targetId:g.id,after:{contentHash:contentDigest(reason)}}});
  return{revoked:amount,message:amount<g.quantity?`남아 있던 ${units(amount)}장만 회수했습니다(지급 ${units(g.quantity)}장 중 사용분은 회수 불가).`:`이용권 ${units(amount)}장을 회수했습니다.`};
 });
}

// A zero-price operator lot participates in the same expiry, reservation and restoration logic as a pack.
export async function grantSharedCredits(db:PrismaClient,admin:any,memberId:string,input:any){
 requirePermission(admin,'members','update');
 const quantity=quantityOf(input?.quantity),reason=reasonOf(input?.reason),days=input?.validityDays;
 if(!Number.isInteger(days)||days<1||days>365)reject(400,'INVALID_VALIDITY','유효기간은 1~365일로 입력해주세요.');
 const requestId=requestIdOf(input?.requestId);
 const key='admin_lot_'+contentDigest([admin.id,memberId,requestId]);
 return db.$transaction(async tx=>{
  await lockHeartUser(tx,memberId);
  const member=await tx.member.findUnique({where:{id:memberId},select:{enabled:true,purged_at:true}});
  if(!member?.enabled||member.purged_at)reject(409,'MEMBER_DISABLED','활성 회원에게만 지급할 수 있어요.');
  const previous=await tx.aiShopOrder.findUnique({where:{request_key:key}});
  if(previous){
   if(previous.quantity!==quantity||previous.validity_days!==days||previous.terms!==reason)reject(409,'REQUEST_REUSED','다른 내용으로 처리된 요청입니다.');
   return {message:'이미 지급된 요청입니다.'};
  }
  const now=new Date();
  const order=await tx.aiShopOrder.create({data:{creator_id:memberId,product_id:'admin-shared-credit',request_key:key,name:'사진·영상 공용 이용권 지급',quantity,remaining:quantity,amount:0,validity_days:days,terms:reason,environment:'admin',status:'paid',paid_at:now,expires_at:new Date(now.getTime()+days*86400000)}});
  await refreshMemberBalance(tx,memberId,['paid']);
  await appendAudit(tx,{category:'admin',action:'admin.shared_ai_credits_granted',entityId:memberId,data:{changedBy:admin.id,orderId:order.id,count:quantity,after:{duration_days:days,contentHash:contentDigest(reason)}}});
  return {message:`AI 이용권 ${units(quantity)}장을 지급했습니다.`};
 });
}
