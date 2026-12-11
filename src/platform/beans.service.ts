import {maskPhone} from './phone-verification';
import {beanVisibility} from './bean-visibility';
import {BEAN_EXCHANGE,exchangeAvailableAt,exchangeView} from './bean-exchange';
import {eventIsVisible} from './event-visibility';
import {refreshMemberBalance} from './member-balance-summary';
import {previousAccounts} from './member-rejoin';
import {BankTransferService,BANK_TRANSFER_HOURS} from './bank-transfer';
import {PhoneVerificationService} from './phone-verification';
import {attributeTips,attributePayouts,tipSourceTotals,payoutFundingGroups} from './bean-attribution';
import {TIP_PROVISION} from './creator-provision';
import {AdminAction,requirePermission,requireSuperAdmin} from './admin-permissions';
import {postSupporterCount} from './post-supporters';
import {beanHistoryFilter} from './bean-history';
import {Injectable,Optional} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {randomUUID} from 'crypto';
import {verifyPassword,digest} from '../auth/local/credentials';
import {PlatformService} from './service';
import {rejectFranchiseTip} from './franchise-costume';
import {CLOSING_PAYOUT_MESSAGES,PlatformFinanceService} from './finance.service';
import {PaymentProvider,acceptedPaymentMethod} from './payment-provider';
import {BankProvider} from './bank-provider';
import {clawBackReferralReward,qualifyReferralReward,requireBeanPayoutMember} from './referrals';
import {isPartnerCreator,PARTNER_REQUIRED_MESSAGE,requirePartnerCreator,type PartnerCheck} from './partner-policy';
import {beanPolicy} from './bean-policy';
// 2026-11-18: the advertising-consent reward is a 30-day lot like the open event, so it uses the same 7-day expiry notice. Its notice text names the consent reward, not the event (2026-11-18 /pilot-work).
import {MARKETING_REWARD_ACTOR} from './marketing-reward';
import {ensureBeanWallet,postBeanMovement,beanCashQuote,beanWithdrawalQuote} from './bean-ledger';
import {withdrawalTerms} from './signup-invites';
import {isBeta,inPayoutBatch,payoutQueue,PAYOUT_SCHEDULE_MESSAGE,manualPayouts,paymentEnvironment} from './beta-policy';
import {appendAudit,contentDigest} from './audit';
import {enqueueOperation} from './operations-events';
import {reject,text,dateOnly} from './http';
import {notifyMember} from './member-notices';
import {checkWithdrawalPin,pinCheckMessage,pinCheckStatus} from './withdrawal-pin';
// Purchased and promotion beans stay valid validityYears from payment or grant (D6).
const validUntil=(from:Date)=>{const d=new Date(from);d.setFullYear(d.getFullYear()+beanPolicy.validityYears);return d;};

// Operator promotion grants (2026-11-02 user decision): SUPER_ADMIN only, at most 10,000 beans per grant and 10,000 per KST day
// across all operators. Automatic friend-invite rewards (actor system:*) are not operator grants and are not counted.
export const PROMOTION_DAILY_LIMIT=10000;
// Open event: one claim per active member; only these grants expire 30 days after receipt.
// Their expiry notice goes out 7 days ahead (2026-11-03): the default 30-day notice would fire right after the claim.
const EVENT_ACTOR='system:event:promotion-beans-v1',EVENT_PREFIX='event:promotion-beans-v1:',EVENT_VALID_DAYS=30,EVENT_QUANTITY=100,EVENT_NOTICE_DAYS=7;
const quantity=(v:any)=>{if(!Number.isSafeInteger(v)||v<1||v>100000)reject(400,'INVALID_BEAN_QUANTITY','1~100,000콩 사이의 정수로 입력해주세요.');return v as number;};
const view=(v:any):any=>JSON.parse(JSON.stringify(v,(_k,x)=>typeof x==='bigint'?x.toString():x));
const pageOf=(v:any)=>{const p=Number(v||1);if(!Number.isSafeInteger(p)||p<1||p>10000)reject(400,'INVALID_PAGE','페이지를 확인해주세요.');return p;};
// 2026-11-09 충전 누적 한도: KST 오늘 0시·이번 달 1일 0시부터 만든 주문의 결제 금액을 더한다.
export const chargeWindowStarts=(now:Date)=>{const day=dateOnly(now);return{day:new Date(`${day}T00:00:00+09:00`),month:new Date(`${day.slice(0,7)}-01T00:00:00+09:00`)};};
const chargeLimit=(v:number|null|undefined)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0?v:null;
const won=(n:number)=>`${n.toLocaleString('ko-KR')}원`;
const BEAN_NOTE_MAX=500,BEAN_REJECT_PREFIX='수동 이체 반려 · ';
// Contract article 9(4): review date announced with a hold (operator re-checks by then).
export const BEAN_HOLD_REVIEW_DAYS=30;
@Injectable()
export class BeansService {
 constructor(private service:PlatformService,private finance:PlatformFinanceService,private provider:PaymentProvider,private bank:BankProvider,private config:ConfigService,private transfers:BankTransferService,@Optional() private phones?:PhoneVerificationService){
  // 2026-11-16: bean charges paid by bank transfer (environment 'bank') are settled by an operator's deposit confirmation.
  transfers?.register('bean',{confirm:(tx,id,at)=>this.confirmBankCharge(tx,id,at),cancel:id=>this.releaseCharge(id,'cancelled'),refunded:id=>this.finishRefund(id),refundRejected:id=>this.restoreRefund(id,'MANUAL_REFUND_REJECTED')});
 }
 get db(){return this.service.db;}
 // Read from beanPolicy; null or 0 disables a limit. Kept on the instance only so isolated tests can switch limits on.
 chargeLimits={daily:beanPolicy.dailyChargeLimitKrw,monthly:beanPolicy.monthlyChargeLimitKrw};
 // Single-charge cap from beanPolicy; on the instance for the same reason, so ledger fixtures can buy more than one payment allows.
 maxChargeQuantity=beanPolicy.maxChargeQuantity;
 // Counts orders that took or may still take money: paid (refunds included, gross amount), disputed, processing and unexpired pending.
 // Failed, cancelled and expired pending orders can no longer be paid and are not counted. null when both limits are off.
 private async chargeUsage(db:any,member:string,now=new Date()){
  const daily=chargeLimit(this.chargeLimits.daily),monthly=chargeLimit(this.chargeLimits.monthly);if(daily===null&&monthly===null)return null;
  const starts=chargeWindowStarts(now),sum=async(from:Date)=>(await db.beanCharge.aggregate({_sum:{amount:true},where:{member_id:member,created_at:{gte:from},OR:[{status:{in:['processing','paid','disputed']}},{status:'pending',expires_at:{gt:now}}]}}))._sum.amount||0;
  return{dailyLimitKrw:daily,monthlyLimitKrw:monthly,dailyRemainingKrw:daily===null?null:Math.max(0,daily-await sum(starts.day)),monthlyRemainingKrw:monthly===null?null:Math.max(0,monthly-await sum(starts.month))};
 }
 available(){return this.config.get('BEAN_LEDGER_ENABLED')==='true';}
 enabled(){if(!this.available())reject(503,'BEANS_DISABLED','콩 후원을 준비 중입니다.');}
 private admin(a:any,action:AdminAction){requirePermission(a,'beans',action);}
 private async promotionUsedToday(db:any){return(await db.beanPromotion.aggregate({_sum:{quantity:true},where:{created_at:{gte:new Date(`${dateOnly(new Date())}T00:00:00+09:00`)},NOT:{actor_id:{startsWith:'system:'}}}}))._sum.quantity||0;}
 private environment(){const env=paymentEnvironment(this.provider.configForClient().clientKey);if(!['test','live'].includes(env))reject(503,'INVALID_PAYMENT_ENVIRONMENT','결제 키를 확인해주세요.');if(env==='live'&&this.config.get('BEAN_LIVE_PAYMENTS_APPROVED')!=='true')reject(503,'BEAN_LIVE_APPROVAL_REQUIRED','콩 충전 판매 승인을 확인 중입니다.');return env;}
 // Refunds and their reconciliation follow the key's environment only: stopping new sales must not block refunds owed.
 private keyEnvironment(){const env=paymentEnvironment(this.provider.configForClient().clientKey);if(!['test','live'].includes(env))reject(503,'INVALID_PAYMENT_ENVIRONMENT','결제 키를 확인해주세요.');return env;}
 private async lock(tx:any,members:string[],company=true,recovery=false){
  const wallets=[];if(company){await tx.$queryRaw`SELECT id FROM bean_wallets WHERE id=${'bean-company'} FOR UPDATE`;wallets.push('bean-company');}
  for(const member of [...new Set(members)].sort()){const user=await tx.member.findUnique({where:{id:member}});if(!user||!recovery&&!user.enabled)reject(403,'MEMBER_INACTIVE','이용할 수 없는 계정입니다.');wallets.push((await ensureBeanWallet(tx,member)).id);}
  for(const id of [...new Set(wallets)].sort((a,b)=>a==='bean-company'?-1:b==='bean-company'?1:a.localeCompare(b))){await tx.$queryRaw`SELECT id FROM bean_wallets WHERE id=${id} FOR UPDATE`;const w=await tx.beanWallet.findUniqueOrThrow({where:{id}});if(w.status!=='active')reject(409,'BEAN_WALLET_FROZEN','콩 지갑이 보류 중입니다.');}
 }
 private async account(tx:any,member:string,bucket:string){const w=member==='company'?{id:'bean-company'}:await tx.beanWallet.findUniqueOrThrow({where:{owner_key:`member:${member}`}});return tx.beanAccount.upsert({where:{wallet_id_bucket:{wallet_id:w.id,bucket}},create:{id:randomUUID(),wallet_id:w.id,bucket},update:{}});}
 private async move(tx:any,key:string,kind:string,actorId:string,reason:string,referenceId:string,items:{member:string;bucket:string;delta:number}[]){
  const combined=new Map<string,number>();for(const i of items){const a=await this.account(tx,i.member,i.bucket);combined.set(a.id,(combined.get(a.id)||0)+i.delta);}
  const entries=[...combined].filter(([_id,n])=>n).map(([accountId,delta])=>({accountId,delta}));
  if(entries.length)await postBeanMovement({$transaction:(fn:any)=>fn(tx),beanMovement:tx.beanMovement},{requestKey:key,kind,actorId,reason,referenceId,entries});
 }
 private transaction<T>(fn:(tx:any)=>Promise<T>):Promise<T>{return this.db.$transaction(fn,{isolationLevel:'ReadCommitted',timeout:20000});}
 private async event(tx:any,type:string,id:string,member:string,amount?:number){await enqueueOperation(tx,type,{memberId:member,targetId:id},`${type}:${id}`,{amount});}
 private async promotionEventStatus(db:any,member:string){
  const user=await db.member.findUnique({where:{id:member}});
  if(!user?.enabled||user.withdrawn_at||!user.email_verified||user.suspended_at&&(!user.suspended_until||user.suspended_until>new Date()))reject(403,'MEMBER_INACTIVE','이용할 수 없는 계정입니다.');
  const old=await db.beanPromotion.findUnique({where:{request_key:EVENT_PREFIX+digest(member)}});
  if(old){if(old.member_id!==member||old.quantity!==EVENT_QUANTITY||old.actor_id!==EVENT_ACTOR)reject(409,'BEAN_REQUEST_CONFLICT','지급 이력 확인이 필요합니다. 고객센터로 문의해주세요.');const lot=await db.beanLot.findFirst({where:{member_id:member,bucket:'promotion',grant_id:old.id}});return{status:'claimed',quantity:EVENT_QUANTITY,claimedAt:old.created_at.toISOString(),expiresAt:lot?.expires_at?.toISOString()||null};}
  // 2026-11-24 (탈퇴 후 재가입 허용): once per person — an earlier account of the same email / CI / phone already received it.
  if(!await eventIsVisible(db,'promotion-beans'))return{status:'unavailable',quantity:EVENT_QUANTITY,claimedAt:null,expiresAt:null};
  const prior=await previousAccounts(db,member);
  if(prior.length&&await db.beanPromotion.findFirst({where:{request_key:{in:prior.map(id=>EVENT_PREFIX+digest(id))}},select:{id:true}}))return{quantity:EVENT_QUANTITY,claimedAt:null,expiresAt:null,status:'ineligible'};
  return{quantity:EVENT_QUANTITY,claimedAt:null,expiresAt:null,status:this.available()?'available':'unavailable',...(this.phones?.enabled()?{phoneRequired:true,phoneVerified:await this.phones.verified(member)}:{})};
 }
 async promotionEvent(member:string){return this.promotionEventStatus(this.db,member);}
 async claimPromotionEvent(member:string,input:any={}){
  if(!input||Array.isArray(input)||typeof input!=='object'||Object.keys(input).length)reject(400,'INVALID_EVENT_CLAIM','지급 수량과 대상은 서버에서 확인합니다.');
  const initial=await this.promotionEventStatus(this.db,member);
  if(initial.status!=='available')return initial;
  // 2026-11-16: once OCTOMO is configured, the 100콩 needs a verified phone number (one account per number).
  if(this.phones?.enabled()&&!await this.phones.verified(member))reject(409,'PHONE_VERIFICATION_REQUIRED','휴대폰 번호를 확인하면 받을 수 있어요.');
  return this.transaction(async tx=>{
   // Same company-first locking order as all other bean grants and transfers.
   await this.lock(tx,[member],true);
   const status=await this.promotionEventStatus(tx,member);
   if(status.status!=='available')return status;
   const now=new Date(),reason='프로모션 100콩 이벤트',grant=await tx.beanPromotion.create({data:{request_key:EVENT_PREFIX+digest(member),member_id:member,quantity:EVENT_QUANTITY,reason,actor_id:EVENT_ACTOR,created_at:now}});
   await this.move(tx,`promotion:${grant.id}`,'promotion',EVENT_ACTOR,reason,grant.id,[{member:'company',bucket:'stock',delta:-EVENT_QUANTITY},{member,bucket:'promotion',delta:EVENT_QUANTITY}]);
   const lot=await tx.beanLot.create({data:{member_id:member,bucket:'promotion',grant_id:grant.id,available:EVENT_QUANTITY,release_at:now,expires_at:new Date(now.getTime()+EVENT_VALID_DAYS*86400000)}});await refreshMemberBalance(tx,member,['beans']);
   await appendAudit(tx,{category:'finance',action:'beans.event_claimed',entityId:grant.id,data:{memberId:member}});
   await this.event(tx,'beans.promotion',grant.id,member);
   return{status:'claimed',quantity:EVENT_QUANTITY,claimedAt:now.toISOString(),expiresAt:lot.expires_at.toISOString()};
  });
 }
 private chargeView(o:any){return{id:o.id,quantity:o.quantity,amount:o.amount,environment:o.environment,method:o.environment==='bank'?'bank_transfer':'card',status:o.status,createdAt:o.created_at,expiresAt:o.expires_at,paidAt:o.paid_at,failureCode:o.failure_code,refundedQuantity:o.refunded_quantity,refundedAmount:o.refunded_amount};}
 async wallet(member:string,page:any=1,query:any={}){
  this.enabled();const p=pageOf(page),filter=beanHistoryFilter(query);
  await this.transaction(tx=>this.lock(tx,[member]));
  const w=await this.db.beanWallet.findUniqueOrThrow({where:{owner_key:`member:${member}`}}),accounts=await this.db.beanAccount.findMany({where:{wallet_id:w.id}});
  const entryWhere={account_id:{in:accounts.map(a=>a.id)},created_at:filter.created_at,...(filter.direction?{delta:filter.direction==='in'?{gt:BigInt(0)}:{lt:BigInt(0)}}:{})};
  const chargeWhere={member_id:member,created_at:filter.created_at,status:filter.status};
  const entries=await this.db.beanEntry.findMany({where:entryWhere,orderBy:[{created_at:'desc'},{id:'desc'}],take:20,skip:(p-1)*20});
  const movements=await this.db.beanMovement.findMany({where:{id:{in:entries.map(e=>e.movement_id)}}});
  const tipIds=movements.filter(m=>m.kind==='tip'&&m.reference_id).map(m=>m.reference_id!);
  const linkedTips=await attributeTips(this.db,await this.db.beanTip.findMany({where:{id:{in:tipIds},OR:[{sender_id:member},{creator_id:member}]}}));
  const movementViews=movements.map(m=>({...m,tip:linkedTips.find(t=>t.id===m.reference_id)}));
  const charges=await this.db.beanCharge.findMany({where:chargeWhere,orderBy:[{created_at:'desc'},{id:'desc'}],take:20,skip:(p-1)*20});
  const spendable=await this.db.beanLot.groupBy({by:['bucket'],where:{member_id:member,bucket:{in:['purchased','promotion']},frozen:false,OR:[{expires_at:null},{expires_at:{gt:new Date()}}]},_sum:{available:true}}),spendableBreakdown={purchased:spendable.find(row=>row.bucket==='purchased')?._sum.available||0,promotion:spendable.find(row=>row.bucket==='promotion')?._sum.available||0},eligible=await this.eligible(this.db,member);
  return view({walletId:w.id,status:w.status,spendableBeans:spendableBreakdown.purchased+spendableBreakdown.promotion,spendableBreakdown,withdrawableBeans:eligible.reduce((sum,lot)=>sum+lot.available,0),withdrawableBreakdown:{paid:eligible.filter(l=>l.bucket==='earned-paid').reduce((n,l)=>n+l.available,0),promotion:eligible.filter(l=>l.bucket==='earned-promotion').reduce((n,l)=>n+l.available,0)},accounts,charges:charges.map(o=>this.chargeView(o)),expiringSoon:await this.expiringSoon(member),chargesTotal:await this.db.beanCharge.count({where:chargeWhere}),entries:entries.map(e=>({...e,movement:movementViews.find(m=>m.id===e.movement_id)})),entriesTotal:await this.db.beanEntry.count({where:entryWhere}),page:p,policy:beanPolicy,chargeLimits:await this.chargeUsage(this.db,member)});
 }

 async createCharge(member:string,input:any){this.enabled();if(!(await beanVisibility(this.db)).visible)reject(503,'BEANS_PAUSED','콩 충전을 잠시 멈췄어요.');const q=quantity(input.quantity);if(q>this.maxChargeQuantity)reject(400,'INVALID_BEAN_QUANTITY',`한 번에 ${this.maxChargeQuantity.toLocaleString('ko-KR')}콩까지 충전할 수 있습니다.`);const key=text(input.requestId,100);if(input.method!=='bank_transfer')reject(400,'BEAN_BANK_TRANSFER_ONLY','콩 충전은 국민은행 무통장입금으로만 결제할 수 있어요.');const account=await this.transfers.requireOpen('bean');return this.transaction(async tx=>{
  await this.lock(tx,[member],true);const old=await tx.beanCharge.findUnique({where:{request_key:key}});if(old){if(old.member_id!==member||old.quantity!==q||old.environment!=='bank')reject(409,'BEAN_REQUEST_CONFLICT','다른 충전에 사용한 요청입니다.');return this.chargeView(old);}
  if(await tx.beanCharge.count({where:{member_id:member,status:{in:['pending','processing']}}})>=5)reject(429,'BEAN_OPEN_CHARGE_LIMIT','진행 중인 충전을 먼저 완료하거나 만료 후 다시 시도해주세요.');
  // The member wallet row is locked above, so concurrent orders of one member are summed one at a time.
  const amount=q*beanPolicy.chargeKrwPerBean,limits=await this.chargeUsage(tx,member);
  if(limits?.dailyRemainingKrw!=null&&amount>limits.dailyRemainingKrw)reject(429,'BEAN_DAILY_LIMIT',`하루 충전 한도는 ${won(limits.dailyLimitKrw!)}입니다. 오늘 더 충전할 수 있는 금액은 ${won(limits.dailyRemainingKrw)}입니다.`);
  if(limits?.monthlyRemainingKrw!=null&&amount>limits.monthlyRemainingKrw)reject(429,'BEAN_MONTHLY_LIMIT',`한 달 충전 한도는 ${won(limits.monthlyLimitKrw!)}입니다. 이번 달 더 충전할 수 있는 금액은 ${won(limits.monthlyRemainingKrw)}입니다.`);
  // The bank-transfer tick releases the reservation if the deposit deadline passes.
  const o=await tx.beanCharge.create({data:{member_id:member,request_key:key,quantity:q,amount,environment:'bank',expires_at:new Date(Date.now()+BANK_TRANSFER_HOURS*3600000)}});
  await this.move(tx,`charge-reserve:${o.id}`,'charge.reserve',member,'충전 주문 재고 예약',o.id,[{member:'company',bucket:'stock',delta:-q},{member:'company',bucket:'charge-reserved',delta:q}]);await this.transfers.open(tx,'bean',o.id,member,amount,input,account,`콩 ${q.toLocaleString('ko-KR')}개`);await this.event(tx,'beans.charge_created',o.id,member,o.amount);return this.chargeView(o);
 });}
 async charge(member:string,id:string){this.enabled();const o=await this.db.beanCharge.findFirst({where:{id,member_id:member}});if(!o)reject(404,'BEAN_CHARGE_NOT_FOUND','충전 주문이 없습니다.');return this.chargeView(o);}
 async paymentWindow(member:string,id:string,_terms?:unknown){await this.charge(member,id);reject(409,'BEAN_BANK_TRANSFER_ONLY','콩 충전은 국민은행 무통장입금으로만 결제할 수 있어요.');}
 async confirm(member:string,id:string,input:any){this.enabled();const paymentKey=text(input.paymentKey,200),env=this.environment();const order=await this.db.beanCharge.findFirst({where:{id,member_id:member}});
  if(!order)reject(404,'BEAN_CHARGE_NOT_FOUND','충전 주문이 없습니다.');
  if(input.orderId!==id||input.amount!==order.amount||order.environment!==env||(order.payment_key&&order.payment_key!==paymentKey))reject(400,'PAYMENT_MISMATCH','충전 주문과 결제 정보가 다릅니다.');
  if(order.status==='paid')return this.chargeView(order);
  await this.reconcileCharge(id);
  const updated=await this.db.beanCharge.findUniqueOrThrow({where:{id}});
  if(updated.status==='paid')return this.chargeView(updated);
  reject(409,'BEAN_BANK_TRANSFER_ONLY','콩 충전은 국민은행 무통장입금으로만 결제할 수 있어요.');
 }
 private async applyProvider(id:string,result:any){
  const first=await this.db.beanCharge.findUniqueOrThrow({where:{id}});
  // An abandoned payment can expire before the browser returns its key. Only an unapproved terminal order may release that reservation.
  const unapprovedTerminal=first.status==='pending'&&first.payment_key===null&&['EXPIRED','ABORTED'].includes(result?.status)&&result.approvedAt===null&&typeof result.paymentKey==='string'&&result.paymentKey.length>0;
  if(result?.orderId!==id||result.totalAmount!==first.amount||result.currency!=='KRW'||(!unapprovedTerminal&&result.paymentKey!==first.payment_key))reject(502,'PAYMENT_MISMATCH','PG 결제 정보를 확인해야 합니다.');
  if(result.status==='DONE'){if(result.balanceAmount!==first.amount)reject(502,'PAYMENT_MISMATCH','PG 결제 잔액을 확인해야 합니다.');if(!acceptedPaymentMethod(result))reject(503,'PAYMENT_UNCERTAIN','결제수단 확인이 필요합니다.');if(first.status==='paid')return;const paidAt=new Date(result.approvedAt);if(!Number.isFinite(paidAt.getTime())||paidAt>new Date(Date.now()+60000))reject(502,'PAYMENT_MISMATCH','PG 승인 시각이 올바르지 않습니다.');
   await this.transaction(async tx=>{await this.lock(tx,[first.member_id],true);await tx.$queryRaw`SELECT id FROM bean_charges WHERE id=${id} FOR UPDATE`;const o=await tx.beanCharge.findUniqueOrThrow({where:{id}});if(o.status==='paid')return;if(o.status!=='processing')reject(409,'INVALID_CHARGE_STATE','충전 상태 대사가 필요합니다.');await this.move(tx,`charge-paid:${id}`,'charge.paid',o.member_id,'PG 승인 충전',id,[{member:'company',bucket:'charge-reserved',delta:-o.quantity},{member:o.member_id,bucket:'purchased',delta:o.quantity}]);await tx.beanLot.create({data:{member_id:o.member_id,bucket:'purchased',charge_id:id,available:o.quantity,release_at:new Date(paidAt.getTime()+7*86400000),expires_at:validUntil(paidAt)}});await refreshMemberBalance(tx,o.member_id,['beans']);await tx.beanCharge.update({where:{id},data:{status:'paid',paid_at:paidAt,locked_until:null,failure_code:null}});await enqueueOperation(tx,'beans.charge_paid',{memberId:o.member_id,targetId:id,amount:o.amount,paymentEnvironment:o.environment},'beans.charge_paid:'+id);await qualifyReferralReward(tx,o.member_id,'bean_charge',id,o.environment==='live');});return;
  }
  // Our own refunds leave the payment PARTIAL_CANCELED/CANCELED. Only cancels beyond what we refunded (done or in flight) are a dispute.
  if(['CANCELED','PARTIAL_CANCELED'].includes(result.status)&&first.status==='paid'){const canceled=Number(result.totalAmount)-Number(result.balanceAmount),inFlight=(await this.db.beanRefund.findMany({where:{charge_id:id,status:'processing'}})).reduce((n:number,r:any)=>n+r.amount,0);if(Number.isFinite(canceled)&&canceled<=first.refunded_amount+inFlight)return;await this.freezeCharge(id);return;}
  if(['ABORTED','EXPIRED','CANCELED'].includes(result.status)&&['pending','processing'].includes(first.status))await this.releaseCharge(id,'failed');
  else if(!['paid','cancelled','failed','disputed'].includes(first.status))reject(503,'PAYMENT_UNCERTAIN','PG 승인 결과를 확인 중입니다.');
 }
 // Deposit confirmed by an operator (inside BankTransferService.confirm's transaction): the same ledger steps as a PG approval, and
 // the confirmed deposit is also the receipt reconciliation (입금 대사), so the beans become withdrawable for creators after the hold.
 private async confirmBankCharge(tx:any,id:string,receivedAt:Date){const first=await tx.beanCharge.findUnique({where:{id}});if(!first||first.environment!=='bank')reject(409,'INVALID_CHARGE_STATE','무통장입금 충전이 아닙니다.');
  await this.lock(tx,[first.member_id],true,true);await tx.$queryRaw`SELECT id FROM bean_charges WHERE id=${id} FOR UPDATE`;const o=await tx.beanCharge.findUniqueOrThrow({where:{id}});if(o.status==='paid')return;if(o.status!=='pending')reject(409,'INVALID_CHARGE_STATE','입금 대기 중인 충전이 아니에요. 기한이 지나 취소됐다면 새 주문을 받아 주세요.');
  await this.move(tx,`charge-paid:${id}`,'charge.paid',o.member_id,'무통장입금 충전',id,[{member:'company',bucket:'charge-reserved',delta:-o.quantity},{member:o.member_id,bucket:'purchased',delta:o.quantity}]);
  await tx.beanLot.create({data:{member_id:o.member_id,bucket:'purchased',charge_id:id,available:o.quantity,release_at:new Date(receivedAt.getTime()+7*86400000),expires_at:validUntil(receivedAt)}});await refreshMemberBalance(tx,o.member_id,['beans']);
  await tx.beanCharge.update({where:{id},data:{status:'paid',paid_at:receivedAt,locked_until:null,failure_code:null,receipt_confirmed_at:receivedAt,receipt_reference:'bank-transfer',received_amount:o.amount}});
  await this.event(tx,'beans.charge_paid',id,o.member_id,o.amount);await qualifyReferralReward(tx,o.member_id,'bean_charge',id,true);}
 private async releaseCharge(id:string,status:string){const initial=await this.db.beanCharge.findUniqueOrThrow({where:{id}});await this.transaction(async tx=>{await this.lock(tx,[],true);await tx.$queryRaw`SELECT id FROM bean_charges WHERE id=${id} FOR UPDATE`;const o=await tx.beanCharge.findUniqueOrThrow({where:{id}});if(!['pending','processing'].includes(o.status))return;await this.move(tx,`charge-release:${id}`,'charge.release',initial.member_id,'미승인 충전 재고 반환',id,[{member:'company',bucket:'charge-reserved',delta:-o.quantity},{member:'company',bucket:'stock',delta:o.quantity}]);await tx.beanCharge.update({where:{id},data:{status,locked_until:null}});});}
 async reconcileCharge(id:string){this.enabled();const o=await this.db.beanCharge.findUnique({where:{id}});if(!o||['failed','cancelled'].includes(o.status)||o.locked_until>new Date())return;const env=this.keyEnvironment();if(o.environment!==env)return;const result=await this.provider.lookup(id);if(!result&&o.status==='paid')reject(503,'PAYMENT_UNCERTAIN','출처 결제를 PG에서 다시 확인하지 못했습니다.');if(result){if(!o.payment_key&&result.paymentKey&&result.status==='DONE'){// Authentication alone never approves; only reconcile an already approved server-side order.
   await this.db.beanCharge.updateMany({where:{id,payment_key:null,status:'pending'},data:{payment_key:result.paymentKey,status:'processing'}});
  }await this.applyProvider(id,result);}else if(o.status==='pending'&&o.expires_at<new Date())await this.releaseCharge(id,'cancelled');}
 async tip(member:string,creator:string,input:any){this.enabled();const q=quantity(input.quantity),key=text(input.requestId,100),message=text(input.message||'',500,false),postId=input.postId?text(input.postId,191):null;if(member===creator)reject(400,'SELF_TIP','본인에게 후원할 수 없습니다.');// 2026-11-15: members who are not creators can post but never take tips; only an active creator may receive one.
if(!(await this.db.creator.findUnique({where:{user_id:creator},select:{is_active:true}}))?.is_active)reject(400,'TIP_CREATOR_REQUIRED','크리에이터에게만 후원할 수 있어요.');if(input.creatorProvision!==TIP_PROVISION.version)reject(400,'TIP_PROVISION_CONSENT_REQUIRED','크리에이터에게 후원자 정보를 제공하는 데 동의해야 후원할 수 있습니다. 화면을 새로고침한 뒤 다시 확인해주세요.');return this.transaction(async tx=>{
  await this.lock(tx,[member,creator]);const old=await tx.beanTip.findUnique({where:{request_key:key}});if(old){if(old.sender_id!==member||old.creator_id!==creator||old.quantity!==q||old.message!==message||old.post_id!==postId)reject(409,'BEAN_REQUEST_CONFLICT','다른 후원에 사용한 요청입니다.');return {...view((await attributeTips(tx,[old]))[0]),supporterCount:postId?await postSupporterCount(tx,postId):undefined};}
  const c=await tx.creator.findUnique({where:{user_id:creator}});if(!c?.is_active)reject(409,'CREATOR_INACTIVE','후원할 수 없는 크리에이터입니다.');let postTitle:string|null=null;if(postId){await tx.$queryRaw`SELECT id FROM postings WHERE id=${postId} FOR UPDATE`;const post=await tx.posting.findFirst({where:{id:postId,user_sub:creator,status:'PUBLISHED',is_deleted:false,hidden_at:null}});if(!post)reject(404,'POST_NOT_FOUND','게시물이 없습니다.');await rejectFranchiseTip(tx,postId);if(!post.allow_tips)reject(409,'POST_TIPS_DISABLED','후원을 받지 않는 게시물입니다.');// A tip never unlocks a post, so members can only tip posts they can already see (guide fans/beans, /pilot-work 2026-10-30).
if(!await this.service.access(post,member,tx))reject(403,'POST_ACCESS_REQUIRED','볼 수 있는 게시물에만 후원할 수 있습니다. 멤버십 가입 후 후원해주세요.');postTitle=post.title;}
  const lots=await tx.beanLot.findMany({where:{member_id:member,bucket:{in:['promotion','purchased']},frozen:false,available:{gt:0},OR:[{expires_at:null},{expires_at:{gt:new Date()}}]},orderBy:[{created_at:'asc'},{id:'asc'}]});lots.sort((a:any,b:any)=>a.bucket!==b.bucket?(a.bucket==='promotion'?-1:1):a.bucket==='promotion'?(a.expires_at?.getTime()??Infinity)-(b.expires_at?.getTime()??Infinity):0);if(lots.reduce((n:any,l:any)=>n+l.available,0)<q)reject(409,'INSUFFICIENT_BEANS','사용할 수 있는 콩이 부족합니다.');// Received beans wait tipHoldDays from the tip itself; a tip always follows its charge, so this also covers the charge's own 7 days.
  const releaseAt=new Date(Date.now()+beanPolicy.tipHoldDays*86400000);let left=q,promo=0;const used=[];for(const lot of lots){const count=Math.min(lot.available,left);if(!count)continue;used.push({lot,count});if(lot.bucket==='promotion')promo+=count;left-=count;}
  const t=await tx.beanTip.create({data:{request_key:key,sender_id:member,creator_id:creator,post_id:postId,post_title_snapshot:postTitle,quantity:q,paid_quantity:q-promo,promotion_quantity:promo,message}}),moves=[];
  await tx.memberConsent.create({data:{member_id:member,kind:'tip-provision',document_id:`code:tip-provision:${TIP_PROVISION.version}`,document_snapshot:{...TIP_PROVISION,creatorId:creator,tipId:t.id}}});
  for(const {lot,count} of used){await tx.beanLot.update({where:{id:lot.id},data:{available:{decrement:count}}});const bucket=lot.bucket==='promotion'?'earned-promotion':'earned-paid',target=await tx.beanLot.create({data:{member_id:creator,bucket,charge_id:lot.charge_id,grant_id:lot.grant_id,available:count,release_at:releaseAt}});await tx.beanTipAllocation.create({data:{tip_id:t.id,source_lot_id:lot.id,target_lot_id:target.id,quantity:count}});moves.push({member,bucket:lot.bucket,delta:-count},{member:creator,bucket,delta:count});}
  await this.move(tx,`tip:${t.id}`,'tip',member,postId?'게시물 후원':'프로필 후원',t.id,moves);await refreshMemberBalance(tx,member,['beans']);await this.event(tx,'beans.tip',t.id,member,q*100);return {...view((await attributeTips(tx,[t]))[0]),supporterCount:postId?await postSupporterCount(tx,postId):undefined};
 });}
 async tips(member:string,received=false,page:any=1,query:any={}){this.enabled();if(received)await requireBeanPayoutMember(this.db,member);const p=pageOf(page),filter=beanHistoryFilter(query);
  const search=filter.q.replace(/[\\%_]/g,'\\$&');
  const members=filter.q?await this.db.member.findMany({where:{nickname:{contains:search}},select:{id:true}}):[];
  const matches=filter.q?await this.db.creator.findMany({where:{OR:[{display_name:{contains:search}},{display_name:null,user_id:{in:members.map(m=>m.id)}},{display_name:'',user_id:{in:members.map(m=>m.id)}}]},select:{user_id:true}}):[];
  const where={...(received?{creator_id:member}:{sender_id:member}),created_at:filter.created_at,...(filter.sourceType?{post_id:filter.sourceType==='post'?{not:null}:null}:{}),...(filter.q?{OR:[{message:{contains:search}},{post_title_snapshot:{contains:search}},{creator_id:{in:matches.map(c=>c.user_id)}}]}:{})},items=await this.db.beanTip.findMany({where,orderBy:[{created_at:'desc'},{id:'desc'}],take:20,skip:(p-1)*20}),ids=[...new Set(items.flatMap(t=>[t.sender_id,t.creator_id]))],people=await this.db.member.findMany({where:{id:{in:ids}},select:{id:true,nickname:true}}),creators=await this.db.creator.findMany({where:{user_id:{in:ids}},select:{user_id:true,display_name:true,avatar:true,handle:true,is_verified:true}});const name=(id:string)=>creators.find(c=>c.user_id===id)?.display_name||people.find(m=>m.id===id)?.nickname||'탈퇴한 회원';return view({items:(await attributeTips(this.db,items)).map(t=>({...t,senderName:name(t.sender_id),creatorName:name(t.creator_id),creatorAvatar:creators.find(c=>c.user_id===t.creator_id)?.avatar||null,creatorHandle:creators.find(c=>c.user_id===t.creator_id)?.handle||null,creatorIsVerified:creators.find(c=>c.user_id===t.creator_id)?.is_verified===true})),total:await this.db.beanTip.count({where}),page:p});}
 async grant(admin:any,input:any){this.enabled();this.admin(admin,'create');requireSuperAdmin(admin);const member=text(input.memberId,191),q=quantity(input.quantity),key=text(input.requestId,100),reason=text(input.reason,500);if(q>PROMOTION_DAILY_LIMIT)reject(400,'PROMOTION_GRANT_TOO_LARGE',`프로모션콩은 한 번에 ${PROMOTION_DAILY_LIMIT.toLocaleString('ko-KR')}콩까지 지급할 수 있습니다.`);return this.transaction(async tx=>{await this.lock(tx,[member],true);const old=await tx.beanPromotion.findUnique({where:{request_key:key}});if(old){if(old.member_id!==member||old.quantity!==q||old.reason!==reason)reject(409,'BEAN_REQUEST_CONFLICT','다른 지급 요청입니다.');return old;}
  // The company wallet lock above serializes every grant, so two operators cannot both pass the daily check.
  const used=await this.promotionUsedToday(tx);
  if(used+q>PROMOTION_DAILY_LIMIT)reject(409,'PROMOTION_DAILY_LIMIT',`오늘 남은 프로모션콩 지급 한도는 ${Math.max(0,PROMOTION_DAILY_LIMIT-used).toLocaleString('ko-KR')}콩입니다(하루 ${PROMOTION_DAILY_LIMIT.toLocaleString('ko-KR')}콩).`);
  const g=await tx.beanPromotion.create({data:{request_key:key,member_id:member,quantity:q,reason,actor_id:admin.user_sub}});await this.move(tx,`promotion:${g.id}`,'promotion',admin.user_sub,reason,g.id,[{member:'company',bucket:'stock',delta:-q},{member,bucket:'promotion',delta:q}]);await tx.beanLot.create({data:{member_id:member,bucket:'promotion',grant_id:g.id,available:q,release_at:new Date(),expires_at:validUntil(new Date())}});await refreshMemberBalance(tx,member,['beans']);await tx.memberNotification.create({data:{
   member_id:member,type:'bean-promotion',text:`운영자가 프로모션콩 ${q.toLocaleString('ko-KR')}개를 보냈어요.${input.showReasonToMember===true?'\n지급 사유: '+reason:''}`,path:'/beans'
  }});
  await this.event(tx,'beans.promotion',g.id,member);return g;});}
 // Both earned types remain separate lots. Promotional grants are company funded, never PG receipts.
 private async fundedLots(tx:any,lots:any[]){
  const charges=await tx.beanCharge.findMany({where:{id:{in:[...new Set(lots.map(l=>l.charge_id).filter(Boolean))]},status:'paid',environment:{in:['live','bank']},receipt_confirmed_at:{not:null}}});
  const promotional=lots.filter(l=>l.bucket==='earned-promotion'&&l.grant_id&&!l.charge_id);
  const grants=await tx.beanPromotion.findMany({where:{id:{in:[...new Set(promotional.map(l=>l.grant_id))]}}});
  const allocations=await tx.beanTipAllocation.findMany({where:{target_lot_id:{in:promotional.map(l=>l.id)}}});
  const tips=await tx.beanTip.findMany({where:{id:{in:[...new Set(allocations.map(a=>a.tip_id))]}}});
  const sources=await tx.beanLot.findMany({where:{id:{in:allocations.map(a=>a.source_lot_id)},bucket:'promotion'}});
  return lots.filter(l=>{
   if(l.bucket==='earned-paid')return !l.grant_id&&charges.some(c=>c.id===l.charge_id&&c.received_amount>=Math.floor(c.amount*.8));
   if(l.bucket!=='earned-promotion'||l.charge_id)return false;
   const grant=grants.find(g=>g.id===l.grant_id),a=allocations.find(a=>a.target_lot_id===l.id),tip=tips.find(t=>t.id===a?.tip_id),source=sources.find(s=>s.id===a?.source_lot_id);
   return !!grant&&!!tip&&!!source&&tip.creator_id===l.member_id&&tip.sender_id!==tip.creator_id&&grant.member_id===tip.sender_id&&source.member_id===tip.sender_id&&source.grant_id===grant.id&&a.quantity>0&&a.quantity<=tip.promotion_quantity&&l.available+l.reserved<=a.quantity;
  });
 }
 private async eligible(tx:any,member:string,now=new Date()){
  const lots=await tx.beanLot.findMany({where:{member_id:member,bucket:{in:[...beanPolicy.withdrawableBuckets]},frozen:false,available:{gt:0},release_at:{lte:now}},orderBy:[{created_at:'asc'},{id:'asc'}]});
  return this.fundedLots(tx,lots);
 }
 // reserved-paid is the existing pooled payout reserve. Allocation lots retain their original bucket.
 private async payoutSources(tx:any,p:any){
  const allocations=await tx.beanPayoutAllocation.findMany({where:{payout_id:p.id}}),lots=await tx.beanLot.findMany({where:{id:{in:allocations.map(a=>a.lot_id)}}});
  if(allocations.reduce((n,a)=>n+a.quantity,0)!==p.quantity||allocations.some(a=>{const l=lots.find(l=>l.id===a.lot_id);return !l||l.member_id!==p.creator_id||!beanPolicy.withdrawableBuckets.some(b=>b===l.bucket)||a.quantity<=0||l.reserved<a.quantity;}))reject(409,'PAYOUT_SOURCE_MISMATCH','출금 원장 대조가 필요합니다.');
  return {allocations,lots};
 }

 async studio(member:string,page:any=1){this.enabled();await requireBeanPayoutMember(this.db,member);await this.transaction(tx=>this.lock(tx,[member]));const [wallet,tip,payouts,lots]=await Promise.all([this.wallet(member),this.tips(member,true,page),this.db.beanPayout.findMany({where:{creator_id:member},orderBy:{created_at:'desc'},take:50}),this.eligible(this.db,member)]);const sum=await this.db.beanTip.aggregate({where:{creator_id:member},_sum:{paid_quantity:true,promotion_quantity:true}});const pin=await this.db.withdrawalCredential.count({where:{creator_id:member}}),accounts=await this.db.settlementAccount.findMany({where:{creator_id:member,verified:true}});return view({wallet,tips:tip,payouts:await attributePayouts(this.db,payouts),receivedByType:await tipSourceTotals(this.db,member),availableBeans:lots.reduce((n:any,l:any)=>n+l.available,0),receivedPaid:sum._sum.paid_quantity||0,receivedPromotion:sum._sum.promotion_quantity||0,pinConfigured:pin>0,payoutPartner:await isPartnerCreator(this.db,member),accounts:accounts.map(a=>({id:a.id,bank:a.bank,lastFour:a.last_four,label:`${a.bank} · •••• ${a.last_four}`})),policy:(w=>({...beanPolicy,withdrawalFeeBps:w.beanWithdrawalFeeBps,minimumWithdrawalKrw:w.minimumWithdrawalKrw,minimumWithdrawalBeans:w.minimumWithdrawalBeans}))(await withdrawalTerms(this.db,member))});}
 private async quote(tx:any,member:string,input:any){const q=quantity(input.quantity),terms=await withdrawalTerms(tx,member);
  // Only a bean receivable stops bean payouts; a membership one is taken from later membership income (2026-10-30).
  if(await tx.creatorReceivable.count({where:{creator_id:member,kind:'beans',status:'open'}}))reject(409,'RECEIVABLE_OPEN','미수금 정산이 끝난 뒤 출금할 수 있습니다.');
  // Leaving creators may cash out the whole remainder below the minimum (2026-10-30), once nothing is still on hold.
  if(input.closing===true){await this.service.assertClosingReady(tx,member);const all=(await this.eligible(tx,member)).reduce((n:any,l:any)=>n+l.available,0);if(q!==all)reject(409,'CLOSING_WITHDRAWAL_ALL','탈퇴 전 출금은 남은 후원콩 전체로 신청해주세요.');if(await tx.beanLot.count({where:{member_id:member,bucket:{in:[...beanPolicy.withdrawableBuckets]},available:{gt:0},release_at:{gt:new Date()}}}))reject(409,'EARNINGS_PENDING','보류 중인 후원콩이 있어 아직 전액 출금할 수 없습니다.');terms.minimumWithdrawalBeans=1;}
  const quote=beanWithdrawalQuote(q,'earned-paid',terms),account=await tx.settlementAccount.findFirst({where:{id:input.accountId,creator_id:member,verified:true}});if(!account)reject(409,'ACCOUNT_NOT_VERIFIED','확인된 본인 계좌를 선택해주세요.');const lots=await this.eligible(tx,member);if(lots.reduce((n:any,l:any)=>n+l.available,0)<q)reject(409,'INSUFFICIENT_SETTLED_BEANS','출금 조건을 충족한 후원콩이 부족합니다.');return{quote,account,lots};}
 async review(member:string,input:any){this.enabled();await requireBeanPayoutMember(this.db,member);const {quote,account}=await this.quote(this.db,member,input);return{...quote,accountId:account.id,accountLabel:`${account.bank} · •••• ${account.last_four}`};}
 async authorize(member:string,input:any){this.enabled();await requireBeanPayoutMember(this.db,member);await requirePartnerCreator(this.db,member);const result=await this.transaction(async tx=>{await this.lock(tx,[member]);await tx.$queryRaw`SELECT id FROM creators WHERE user_id=${member} FOR UPDATE`;const error=await checkWithdrawalPin(tx,member,input.pin);if(error)return{error};await this.lock(tx,[member]);const {account}=await this.quote(tx,member,input);const auth=await tx.beanWithdrawalAuthorization.create({data:{creator_id:member,account_id:account.id,account_version:account.version,quantity:input.quantity,expires_at:new Date(Date.now()+120000)}});return{authorizationId:auth.id};});if(result.error)reject(pinCheckStatus(result.error),result.error,pinCheckMessage[result.error as keyof typeof pinCheckMessage]);return result;}
 async requestPayout(member:string,input:any){this.enabled();await requireBeanPayoutMember(this.db,member);const key=text(input.requestId,100);return this.transaction(async tx=>{
  await this.lock(tx,[member]);await tx.$queryRaw`SELECT id FROM creators WHERE user_id=${member} FOR UPDATE`;const old=await tx.beanPayout.findUnique({where:{request_key:key}});if(old){if(old.creator_id!==member||old.quantity!==input.quantity||old.account_id!==input.accountId)reject(409,'BEAN_REQUEST_CONFLICT','다른 출금 요청입니다.');return view(old);}
  await requirePartnerCreator(tx,member);
  const {quote,account,lots}=await this.quote(tx,member,input),auth=await tx.beanWithdrawalAuthorization.findFirst({where:{id:input.authorizationId,creator_id:member,account_id:account.id,quantity:input.quantity,account_version:account.version,consumed_at:null,expires_at:{gt:new Date()}}});if(!auth)reject(403,'AUTHORIZATION_EXPIRED','출금 인증이 만료되었거나 계좌가 변경되었습니다.');await tx.beanWithdrawalAuthorization.update({where:{id:auth.id},data:{consumed_at:new Date()}});
  const p=await tx.beanPayout.create({data:{request_key:key,creator_id:member,account_id:account.id,account_version:account.version,account_label:`${account.bank} · •••• ${account.last_four}`,quantity:input.quantity,gross:Number(quote.grossKrw),fee:Number(quote.feeKrw),net:Number(quote.netKrw),fee_bps:quote.feeBps,environment:'live'}});let left=p.quantity;const debits:{member:string;bucket:string;delta:number}[]=[];for(const lot of lots){const n=Math.min(left,lot.available);if(!n)continue;await tx.beanLot.update({where:{id:lot.id},data:{available:{decrement:n},reserved:{increment:n}}});await tx.beanPayoutAllocation.create({data:{payout_id:p.id,lot_id:lot.id,quantity:n}});debits.push({member,bucket:lot.bucket,delta:-n});left-=n;}await this.move(tx,`payout-reserve:${p.id}`,'payout.reserve',member,'후원콩 출금 예약',p.id,[...debits,{member,bucket:'reserved-paid',delta:p.quantity}]);await this.event(tx,'beans.payout_requested',p.id,member,p.net);return view(p);
 });}
 async payout(id:string,admin?:any,now=new Date(),partner:PartnerCheck='quiet'){
  this.enabled();if(admin){this.admin(admin,'update');requireSuperAdmin(admin);}if((isBeta(this.config)||this.config.get('BANK_PAYOUTS_ENABLED')!=='true')&&!manualPayouts(this.config))reject(409,'BETA_PAYOUT_DISABLED','실제 출금이 비활성화되어 있습니다.');
  const first=await this.db.beanPayout.findUniqueOrThrow({where:{id}});
  if(first.status==='requested'&&partner!=='off'&&!await isPartnerCreator(this.db,first.creator_id)){if(partner==='strict')reject(403,'PARTNER_CONTRACT_REQUIRED',PARTNER_REQUIRED_MESSAGE);return;}
  if(first.status==='requested'){const allocations=await this.db.beanPayoutAllocation.findMany({where:{payout_id:id}}),lots=await this.db.beanLot.findMany({where:{id:{in:allocations.map(a=>a.lot_id)}}});if(lots.some(l=>l.bucket==='earned-paid')&&this.keyEnvironment()!=='live'&&await this.db.beanCharge.count({where:{id:{in:[...new Set(lots.filter(l=>l.bucket==='earned-paid').map(l=>l.charge_id).filter(Boolean))] as string[]},environment:{not:'bank'}}}))reject(409,'PAYMENT_ENVIRONMENT_CHANGED','실제 일반콩 출금에는 운영 결제 환경이 필요합니다.');for(const chargeId of [...new Set(lots.map(l=>l.charge_id).filter(Boolean))])await this.reconcileCharge(chargeId);}const claimed=await this.transaction(async tx=>{await this.lock(tx,[first.creator_id],true,true);await tx.$queryRaw`SELECT id FROM bean_payouts WHERE id=${id} FOR UPDATE`;const p=await tx.beanPayout.findUniqueOrThrow({where:{id}});if(['paid','rejected','blocked'].includes(p.status))return null;if(p.locked_until>now)reject(409,'PAYOUT_IN_PROGRESS','은행 결과를 확인 중입니다.');if(p.status==='requested'&&!p.request_key.startsWith('closing:')&&!inPayoutBatch(p.created_at,now))reject(409,'PAYOUT_SCHEDULED',PAYOUT_SCHEDULE_MESSAGE);const account=await tx.settlementAccount.findUniqueOrThrow({where:{id:p.account_id}});if(!account.verified||account.version!==p.account_version)reject(409,'ACCOUNT_CHANGED','계좌가 변경되어 운영 확인이 필요합니다.');const {lots}=await this.payoutSources(tx,p);if(p.status==='requested'&&(lots.some(l=>l.frozen||l.release_at>now)||(await this.fundedLots(tx,lots)).length!==lots.length))reject(409,'PAYOUT_BLOCKED','출처 결제 또는 프로모션 지급 확인이 필요합니다.');await tx.beanPayout.update({where:{id},data:{status:'processing',approved_by:admin?.user_sub||p.approved_by||'system:worker',locked_until:new Date(now.getTime()+90000)}});return{p,account};});if(!claimed)return;
  const {p,account}=claimed;try{const result=await this.bank.transfer(account.bank,this.provider.decrypt(account.account_encrypted),(await this.db.member.findUniqueOrThrow({where:{id:p.creator_id}})).name,p.net,p.id);if(!['paid','pending','rejected'].includes(result?.status))reject(502,'INVALID_PROVIDER_RESPONSE','은행 결과가 올바르지 않습니다.');if(result.status==='pending'){await this.db.beanPayout.updateMany({where:{id,status:'processing'},data:{locked_until:null,note:'은행 처리 중'}});return;}
   await this.finishPayout(id,result.status==='paid'?'paid':'rejected');
  }catch(error){await this.db.beanPayout.updateMany({where:{id,status:'processing'},data:{locked_until:null,note:'은행 결과 확인 필요'}});throw error;}
 }
 // 2026-12-06 (user decision 12-02, re-confirmed 12-06): the closing payout of contract article 12(2) also covers supporter beans.
 // 30 days after the partnership ended the operator starts one bean payout (request key closing:) for every released, funded
 // lot, net of the usual withdrawal fee and without the minimum. The manual payout list then claims it with the usual checks
 // (frozen/funded lots, account version) and records the transfer; only the partner badge and the payout day are not required.
 private async closingState(tx:any,creatorId:string,now:Date){
  const {ended,due}=await this.finance.closingWindow(creatorId,tx),lots=await this.eligible(tx,creatorId,now),quantity=lots.reduce((n:number,l:any)=>n+l.available,0);
  const held=await tx.beanLot.aggregate({_sum:{available:true},where:{member_id:creatorId,bucket:{in:[...beanPolicy.withdrawableBuckets]},available:{gt:0},release_at:{gt:now}}});
  const open=await tx.beanPayout.count({where:{creator_id:creatorId,status:{in:['requested','processing']}}}),receivable=await tx.creatorReceivable.count({where:{creator_id:creatorId,kind:'beans',status:'open'}});
  const account=await tx.settlementAccount.findFirst({where:{creator_id:creatorId,verified:true},orderBy:[{is_default:'desc'},{created_at:'desc'}]});
  const quote=quantity>0?beanWithdrawalQuote(quantity,'earned-paid',{...await withdrawalTerms(tx,creatorId),minimumWithdrawalBeans:1}):null;
  const blocker=!ended?'PARTNER_NOT_ENDED':now<due!?'CLOSING_PAYOUT_NOT_DUE':open?'WITHDRAWAL_OPEN':receivable?'RECEIVABLE_OPEN':!quote?'NOTHING_TO_PAY':!account?'ACCOUNT_NOT_VERIFIED':null;
  return{endedAt:ended?.occurred_at??null,dueAt:due,quantity,gross:quote?Number(quote.grossKrw):0,fee:quote?Number(quote.feeKrw):0,net:quote?Number(quote.netKrw):0,heldBeans:held._sum.available??0,account:account?this.finance.accountView(account):null,accountRow:account,lots,quote,blocker};
 }
 private closingMessage(blocker:string){return blocker==='RECEIVABLE_OPEN'?'콩 미수금 정산이 끝난 뒤 지급할 수 있습니다.':blocker==='NOTHING_TO_PAY'?'지급할 확정 후원콩이 없습니다.':blocker==='WITHDRAWAL_OPEN'?'처리 중인 콩 출금이 있습니다. 수동 지급 목록에서 먼저 마무리하세요.':CLOSING_PAYOUT_MESSAGES[blocker];}
 async closingPayoutPreview(admin:any,creatorId:string,now=new Date()){
  this.enabled();this.admin(admin,'update');requireSuperAdmin(admin);
  const {accountRow,lots,quote,...state}=await this.closingState(this.db,creatorId,now);return{...state,message:state.blocker?this.closingMessage(state.blocker):null};
 }
 async startClosingPayout(admin:any,creatorId:string,input:any,now=new Date()){
  this.enabled();this.admin(admin,'update');requireSuperAdmin(admin);if(!manualPayouts(this.config))reject(409,'MANUAL_PAYOUTS_DISABLED','수동 지급이 활성화되어 있지 않습니다.');
  return this.transaction(async tx=>{
   await this.lock(tx,[creatorId],true,true);await tx.$queryRaw`SELECT id FROM creators WHERE user_id=${creatorId} FOR UPDATE`;
   const s=await this.closingState(tx,creatorId,now);if(s.blocker)reject(409,s.blocker,this.closingMessage(s.blocker));
   // The operator confirms the amount shown in the console; a new tip release or a chargeback in between needs a fresh look.
   if(input?.expectedNet!==s.net)reject(409,'AMOUNT_CHANGED','지급할 금액이 바뀌었습니다. 새로고침 후 다시 확인해주세요.');
   const a=s.accountRow!,quote=s.quote!,p=await tx.beanPayout.create({data:{request_key:`closing:${creatorId}:${randomUUID()}`,creator_id:creatorId,account_id:a.id,account_version:a.version,account_label:`${a.bank} · •••• ${a.last_four}`,quantity:s.quantity,gross:Number(quote.grossKrw),fee:Number(quote.feeKrw),net:Number(quote.netKrw),fee_bps:quote.feeBps,environment:'live',note:'종료 정산 지급(계약 제12조)'}});
   const debits:{member:string;bucket:string;delta:number}[]=[];
   for(const lot of s.lots){await tx.beanLot.update({where:{id:lot.id},data:{available:{decrement:lot.available},reserved:{increment:lot.available}}});await tx.beanPayoutAllocation.create({data:{payout_id:p.id,lot_id:lot.id,quantity:lot.available}});debits.push({member:creatorId,bucket:lot.bucket,delta:-lot.available});}
   await this.move(tx,`payout-reserve:${p.id}`,'payout.reserve',admin.user_sub||admin.id,'종료 정산 후원콩 출금 예약',p.id,[...debits,{member:creatorId,bucket:'reserved-paid',delta:p.quantity}]);
   await tx.memberNotification.create({data:{member_id:creatorId,type:'settlement',text:`파트너 계약 종료 후 30일 동안 합의가 없어 계약 제12조에 따라 확정된 후원콩 ${p.quantity.toLocaleString('ko-KR')}콩(출금 수수료 뺀 ${p.net.toLocaleString('ko-KR')}원)을 등록한 정산 계좌(${a.bank} •••• ${a.last_four})로 보내 드려요. 이체가 끝나면 출금 내역에 지급 완료로 표시돼요.`.slice(0,191),path:'/studio/revenue'}});
   await appendAudit(tx,{category:'finance',action:'bean.payout_closing_started',entityId:p.id,data:{creatorId,quantity:p.quantity,net:p.net,status:'requested',adminId:admin.id}});
   await this.event(tx,'beans.payout_requested',p.id,creatorId,p.net);
   return{payout:{id:p.id,quantity:p.quantity,net:p.net,status:p.status},message:'종료 정산 후원콩 지급을 시작했습니다. 수동 지급 목록에서 계좌를 확인해 이체한 뒤 결과를 기록하세요.'};
  });
 }
 // Manual payout mode: a requested payout is claimed by payout() (same checks, parked as processing), then the operator's
 // transfer result is applied once through the same ledger path as a bank result.
 async manualResult(admin:any,id:string,input:any,now=new Date()){
  this.enabled();this.admin(admin,'update');requireSuperAdmin(admin);if(!manualPayouts(this.config))reject(409,'MANUAL_PAYOUTS_DISABLED','수동 지급이 활성화되어 있지 않습니다.');
  // bean_payouts.note is VARCHAR(500) and stores the reason after its prefix, so the reason fits what is left (2026-11-07).
  const result=input?.result,reference=text(input?.reference??'',100,false),reason=text(input?.reason??'',BEAN_NOTE_MAX-BEAN_REJECT_PREFIX.length,false),at=new Date(input?.transferredAt??now);
  if(!['paid','rejected'].includes(result)||(result==='paid'&&!reference)||(result==='rejected'&&!reason)||!Number.isFinite(at.getTime())||at>now)reject(400,'INVALID_MANUAL_RESULT','이체 결과·참조번호·이체 시각을 확인해주세요.');
  const first=await this.db.beanPayout.findUnique({where:{id}});if(!first)reject(404,'PAYOUT_NOT_FOUND','출금 신청을 찾을 수 없습니다.');
  const closing=first.request_key.startsWith('closing:');
  if(result==='paid'&&!closing)await requirePartnerCreator(this.db,first.creator_id);
  if(first.status==='requested')await this.payout(id,admin,now,result==='paid'&&!closing?'strict':'off');
  const current=await this.db.beanPayout.findUniqueOrThrow({where:{id}});if(current.status!=='processing')reject(409,'PAYOUT_NOT_PROCESSING','처리 중인 출금만 이체 결과를 기록할 수 있습니다.');
  await this.finishPayout(id,result);
  await this.transaction(async tx=>{await tx.beanPayout.update({where:{id},data:{note:result==='paid'?`수동 이체 완료 · ${reference}`:BEAN_REJECT_PREFIX+reason}});await appendAudit(tx,{category:'finance',action:'bean.payout_manual_result',entityId:id,data:{creatorId:first.creator_id,net:first.net,status:result,adminId:admin.id,reference:reference||null,transferredAt:at.toISOString()}});});
  return{message:result==='paid'?'이체 완료를 기록했습니다.':'출금을 반려했습니다.'};
 }
 private async finishPayout(id:string,status:string){const first=await this.db.beanPayout.findUniqueOrThrow({where:{id}});await this.transaction(async tx=>{await this.lock(tx,[first.creator_id],true,true);await tx.$queryRaw`SELECT id FROM bean_payouts WHERE id=${id} FOR UPDATE`;const p=await tx.beanPayout.findUniqueOrThrow({where:{id}});if(p.status!=='processing')return;const {allocations,lots}=await this.payoutSources(tx,p);for(const a of allocations)await tx.beanLot.update({where:{id:a.lot_id},data:{reserved:{decrement:a.quantity},...(status==='rejected'?{available:{increment:a.quantity}}:{})}});await this.move(tx,`payout-result:${id}`,'payout.result',p.creator_id,status==='paid'?'은행 지급 완료·회사 콩 회수':'은행 반려·출금 예약 반환',id,[{member:p.creator_id,bucket:'reserved-paid',delta:-p.quantity},...(status==='paid'?[{member:'company',bucket:'stock',delta:p.quantity}]:allocations.map(a=>({member:p.creator_id,bucket:lots.find(l=>l.id===a.lot_id).bucket,delta:a.quantity})))]);await tx.beanPayout.update({where:{id},data:{status,locked_until:null,note:status==='paid'?'은행 지급 완료':'은행 반려'}});
  // A chargeback can land while the payout is processing (bank or manual transfer already under way): freezeCharge only stops
  // requested payouts and counts paid ones, so a payout paid out of frozen lots becomes a receivable here (terms 6, D4).
  if(status==='paid')for(const chargeId of new Set<string>(lots.filter((l:any)=>l.frozen&&l.charge_id).map((l:any)=>l.charge_id)))await this.recordReceivables(tx,chargeId,allocations.filter((a:any)=>lots.find((l:any)=>l.id===a.lot_id)?.charge_id===chargeId),`${chargeId}:${id}`);
  await this.event(tx,'beans.payout_'+status,id,p.creator_id,p.net);});}
 async rejectPayout(admin:any,id:string,input:any){this.enabled();this.admin(admin,'update');const reason=text(input.reason,500),first=await this.db.beanPayout.findUniqueOrThrow({where:{id}});await this.transaction(async tx=>{await this.lock(tx,[first.creator_id],true,true);await tx.$queryRaw`SELECT id FROM bean_payouts WHERE id=${id} FOR UPDATE`;const p=await tx.beanPayout.findUniqueOrThrow({where:{id}});if(p.status==='rejected')return;if(!['requested','blocked'].includes(p.status))reject(409,'PAYOUT_IN_PROGRESS','은행 처리 중인 출금은 임의 반려할 수 없습니다.');const {allocations,lots}=await this.payoutSources(tx,p);for(const a of allocations)await tx.beanLot.update({where:{id:a.lot_id},data:{reserved:{decrement:a.quantity},available:{increment:a.quantity}}});await this.move(tx,`payout-result:${id}`,'payout.result',admin.user_sub,'운영자 출금 반려',id,[{member:p.creator_id,bucket:'reserved-paid',delta:-p.quantity},...allocations.map(a=>({member:p.creator_id,bucket:lots.find(l=>l.id===a.lot_id).bucket,delta:a.quantity}))]);await tx.beanPayout.update({where:{id},data:{status:'rejected',note:reason,approved_by:admin.user_sub}});await appendAudit(tx,{category:'admin',action:'beans.payout_rejected',entityId:id,data:{changedBy:admin.user_sub,fingerprint:contentDigest(reason)}});});return{message:'출금 신청을 반려하고 예약콩을 반환했습니다.'};}
 async receipt(admin:any,id:string,input:any){this.enabled();this.admin(admin,'create');const reference=text(input.reference,191),reason=text(input.reason,500),at=new Date(input.receivedAt);return this.transaction(async tx=>{await tx.$queryRaw`SELECT id FROM bean_charges WHERE id=${id} FOR UPDATE`;const o=await tx.beanCharge.findUniqueOrThrow({where:{id}});if(o.status!=='paid'||o.environment!=='live')reject(409,'RECEIPT_NOT_ELIGIBLE','실제 승인된 결제만 입금 대사할 수 있습니다.');if(!Number.isSafeInteger(input.amount)||input.amount<o.amount*.8||input.amount>o.amount||!Number.isFinite(at.getTime())||at<o.paid_at||at>new Date())reject(400,'INVALID_RECEIPT','실제 입금 금액과 시각을 확인해주세요.');if(o.receipt_confirmed_at){if(o.receipt_reference===reference&&o.received_amount===input.amount&&o.receipt_confirmed_at.getTime()===at.getTime())return{message:'이미 기록된 대사입니다.'};reject(409,'RECEIPT_ALREADY_CONFIRMED','대사가 이미 기록되었습니다.');}await tx.beanCharge.update({where:{id},data:{receipt_confirmed_at:at,receipt_reference:reference,received_amount:input.amount}});await appendAudit(tx,{category:'finance',action:'beans.receipt',entityId:id,data:{amount:input.amount,changedBy:admin.user_sub,fingerprint:contentDigest({reference,reason})}});return{message:'실제 입금 대사를 기록했습니다.'};});}
 async freezeCharge(id:string){await this.transaction(async tx=>{await this.lock(tx,[],true);await tx.$queryRaw`SELECT id FROM bean_charges WHERE id=${id} FOR UPDATE`;const charge=await tx.beanCharge.findUniqueOrThrow({where:{id}});if(charge.status==='disputed')return;await tx.beanCharge.update({where:{id},data:{status:'disputed'}});await clawBackReferralReward(tx,'bean_charge',id);await tx.beanLot.updateMany({where:{charge_id:id},data:{frozen:true}});await refreshMemberBalance(tx,charge.member_id,['beans']);const lots=await tx.beanLot.findMany({where:{charge_id:id}}),allocs=await tx.beanPayoutAllocation.findMany({where:{lot_id:{in:lots.map((l:any)=>l.id)}}});await tx.beanPayout.updateMany({where:{id:{in:allocs.map((a:any)=>a.payout_id)},status:'requested'},data:{status:'blocked',note:'출처 충전 취소/차지백 확인 필요'}});await this.recordReceivables(tx,id,allocs);await this.noticeHold(tx,charge,lots,allocs);await this.event(tx,'beans.charge_disputed',id,charge.member_id,charge.amount);});}
 // 2026-11-17 user decision (signed contract article 9(4)): a hold for a disputed charge tells each affected creator the scope,
 // the reason and when it is reviewed, and keeps the undisputed balance usable. Operators get the review date (dueAt) as well.
 private async noticeHold(tx:any,charge:any,lots:any[],allocs:any[]){
  const review=new Date(Date.now()+BEAN_HOLD_REVIEW_DAYS*86400000),held=new Map<string,number>();
  for(const l of lots)if(l.member_id!==charge.member_id&&l.available>0)held.set(l.member_id,(held.get(l.member_id)||0)+l.available);
  const blocked=await tx.beanPayout.findMany({where:{id:{in:allocs.map((a:any)=>a.payout_id)},status:'blocked'}});
  for(const p of blocked){const q=allocs.filter((a:any)=>a.payout_id===p.id).reduce((n:number,a:any)=>n+a.quantity,0);held.set(p.creator_id,(held.get(p.creator_id)||0)+q);}
  for(const [creator,quantity] of held){
   await tx.memberNotification.create({data:{member_id:creator,type:'settlement',text:`팬 결제 취소·이의제기 확인으로 받은 콩 ${quantity.toLocaleString('ko-KR')}콩의 출금을 보류했어요(해당 결제분만). ${dateOnly(review)}까지 다시 검토해 알려 드리며, 나머지 콩은 그대로 출금할 수 있어요.`.slice(0,191),path:'/studio/beans'}});
   await enqueueOperation(tx,'beans.hold_review',{creatorId:creator,orderId:charge.id,status:'held',dueAt:review.toISOString()},`beans.hold_review:${charge.id}:${creator}`,{quantity});
  }
 }
 // D4: income from this charge that a creator already received in a paid payout becomes a receivable (net KRW), with a notice.
 // sourceId is charge:payout when a payout still processing at the dispute is paid afterwards (finishPayout).
 private async recordReceivables(tx:any,chargeId:string,allocs:any[],sourceId=chargeId){const paid=await tx.beanPayout.findMany({where:{id:{in:allocs.map((a:any)=>a.payout_id)},status:'paid'}});const owed=new Map<string,number>(),paidOn=new Map<string,Set<string>>();for(const a of allocs){const p=paid.find((x:any)=>x.id===a.payout_id);if(p){owed.set(p.creator_id,(owed.get(p.creator_id)||0)+Math.floor(a.quantity*p.net/p.quantity));paidOn.set(p.creator_id,(paidOn.get(p.creator_id)||new Set()).add(dateOnly(p.created_at)));}}
  for(const [creator,amount] of owed){if(!amount)continue;const existing=await tx.creatorReceivable.findUnique({where:{kind_source_id_creator_id:{kind:'beans',source_id:sourceId,creator_id:creator}}});if(existing)continue;await tx.creatorReceivable.create({data:{creator_id:creator,kind:'beans',source_id:sourceId,amount}});await tx.memberNotification.create({data:{member_id:creator,type:'settlement',text:`팬 결제 취소로 이미 지급된 후원 수익 ${amount.toLocaleString('ko-KR')}원이 미수금으로 기록되었습니다(원거래: ${[...paidOn.get(creator)!].sort().join(', ')} 신청 콩 출금). 정산이 끝날 때까지 콩 출금이 멈춥니다. 이의가 있으면 고객센터로 알려 주세요.`,path:'/studio/beans'}});}}
 private async expiringSoon(member:string){const now=new Date(),until=new Date(now.getTime()+beanPolicy.expiryNoticeDays*86400000),lots=await this.db.beanLot.findMany({where:{member_id:member,bucket:{in:['purchased','promotion']},frozen:false,available:{gt:0},expires_at:{gt:now,lte:until}},orderBy:{expires_at:'asc'}});return lots.length?{quantity:lots.reduce((n:any,l:any)=>n+l.available,0),expiresAt:lots[0].expires_at}:null;}
 // Refundable part of a charge: what is left unspent on its purchased lot. Within refundFullDays of payment it is refunded in full,
 // afterwards refundDeductionBps is kept (none when the operator marks the company at fault).
 private refundTerms(o:any,lot:any,waived:boolean,now=new Date()){const q=lot&&!lot.frozen&&(!lot.expires_at||lot.expires_at>now)?lot.available:0,gross=Math.floor(o.amount*q/o.quantity),full=!!o.paid_at&&now.getTime()-o.paid_at.getTime()<=beanPolicy.refundFullDays*86400000,deduction=full||waived?0:Math.floor(gross*beanPolicy.refundDeductionBps/10000);return{quantity:q,gross,deduction,amount:gross-deduction,fullRefundWindow:full,waived:!full&&waived};}
 private async refundSource(tx:any,id:string,member?:string){const o=await tx.beanCharge.findFirst({where:{id,...(member?{member_id:member}:{})}});if(!o)reject(404,'BEAN_CHARGE_NOT_FOUND','충전 내역을 찾을 수 없습니다.');if(o.status!=='paid'||!o.payment_key&&o.environment!=='bank')reject(409,'BEAN_REFUND_UNAVAILABLE','환불할 수 있는 충전이 아닙니다.');const lot=await tx.beanLot.findFirst({where:{charge_id:id,member_id:o.member_id,bucket:'purchased'}});return{o,lot};}
 async refundQuote(member:string,id:string){this.enabled();const {o,lot}=await this.refundSource(this.db,id,member);return{chargeId:o.id,...this.refundTerms(o,lot,false)};}
 async refundCharge(member:string|null,id:string,input:any,admin?:any){this.enabled();if(admin)this.admin(admin,'update');const key=text(input.requestId,100),waived=!!admin&&input.waived===true,reason=admin?text(input.reason,200):'사용자 콩 환불 요청';
  const reserved=await this.transaction(async tx=>{const owner=member||(await tx.beanCharge.findUnique({where:{id}}))?.member_id;if(!owner)reject(404,'BEAN_CHARGE_NOT_FOUND','충전 내역을 찾을 수 없습니다.');await this.lock(tx,[owner],true);await tx.$queryRaw`SELECT id FROM bean_charges WHERE id=${id} FOR UPDATE`;
   const prior=await tx.beanRefund.findUnique({where:{request_key:key}});if(prior){if(prior.charge_id!==id)reject(409,'BEAN_REQUEST_CONFLICT','다른 환불에 사용한 요청입니다.');if(prior.status==='failed')reject(409,'BEAN_REFUND_FAILED','결제사가 환불을 거절했습니다. 다시 신청해주세요.');return{refund:prior,done:true};}
   const {o,lot}=await this.refundSource(tx,id,member||undefined);if(o.environment!=='bank'&&o.environment!==this.keyEnvironment())reject(409,'BEAN_REFUND_UNAVAILABLE','현재 결제 환경의 충전만 환불할 수 있습니다.');if(await tx.beanRefund.count({where:{charge_id:id,status:'processing'}}))reject(409,'BEAN_REFUND_IN_PROGRESS','처리 중인 환불이 있습니다.');
   const t=this.refundTerms(o,lot,waived);if(!t.quantity||t.amount<1)reject(409,'NO_REFUNDABLE_BEANS','환불할 수 있는 미사용 콩이 없습니다.');
   await tx.beanLot.update({where:{id:lot.id},data:{available:{decrement:t.quantity},reserved:{increment:t.quantity}}});
   await refreshMemberBalance(tx,o.member_id,['beans']);
   const refund=await tx.beanRefund.create({data:{request_key:key,charge_id:id,member_id:o.member_id,lot_id:lot.id,quantity:t.quantity,gross:t.gross,deduction:t.deduction,amount:t.amount,waived:t.waived,actor_id:admin?.user_sub||o.member_id}});
   // Bank-transfer charges: the operator transfers the refund to the account the member gives (encrypted) within 3 business days.
   if(o.environment==='bank'){await this.transfers.openRefund(tx,'bean',refund.id,o.id,o.member_id,t.amount,input?.refundAccount,admin?.user_sub||o.member_id);return{refund,payment:null,done:true};}
   return{refund,payment:o.payment_key,done:false};});
  if(reserved.done)return this.refundView(reserved.refund);
  return this.sendRefund(reserved.refund,reserved.payment,reason);}
 // Toss partial cancel with the refund's own idempotency key: a retry can never refund twice. A definite refusal puts the beans back;
 // an unknown outcome stays processing and the tick reconciles it.
 private async sendRefund(r:any,paymentKey:string,reason:string){try{await this.provider.cancel(paymentKey,reason,`bean-refund-${r.id}`,r.amount);}catch(error:any){const uncertain=error?.getResponse?.()?.code==='PAYMENT_UNCERTAIN'||(error?.getStatus?.()||500)>=500;if(!uncertain)await this.restoreRefund(r.id,String(error?.getResponse?.()?.code||'PROVIDER_REJECTED'));throw error;}
  await this.finishRefund(r.id);return this.refundView({...r,status:'done'});}
 // Both endings re-read the refund row under a lock, so the request path and the reconciliation tick cannot apply it twice.
 private async finishRefund(id:string){const r=await this.db.beanRefund.findUniqueOrThrow({where:{id}});await this.transaction(async tx=>{await this.lock(tx,[r.member_id],true,true);await tx.$queryRaw`SELECT id FROM bean_refunds WHERE id=${id} FOR UPDATE`;const current=await tx.beanRefund.findUniqueOrThrow({where:{id}});if(current.status!=='processing')return;await tx.$queryRaw`SELECT id FROM bean_charges WHERE id=${r.charge_id} FOR UPDATE`;await tx.beanLot.update({where:{id:r.lot_id},data:{reserved:{decrement:r.quantity}}});await this.move(tx,`bean-refund:${r.id}`,'refund',r.actor_id,r.waived?'콩 환불(회사 귀책 공제 면제)':'콩 환불',r.id,[{member:r.member_id,bucket:'purchased',delta:-r.quantity},{member:'company',bucket:'stock',delta:r.quantity}]);await clawBackReferralReward(tx,'bean_charge',r.charge_id);await tx.beanCharge.update({where:{id:r.charge_id},data:{refunded_quantity:{increment:r.quantity},refunded_amount:{increment:r.amount}}});await tx.beanRefund.update({where:{id},data:{status:'done'}});await this.event(tx,'beans.refunded',r.id,r.member_id,r.amount);});}
 private async restoreRefund(id:string,code:string){const r=await this.db.beanRefund.findUniqueOrThrow({where:{id}});await this.transaction(async tx=>{await this.lock(tx,[r.member_id],true,true);await tx.$queryRaw`SELECT id FROM bean_refunds WHERE id=${id} FOR UPDATE`;const current=await tx.beanRefund.findUniqueOrThrow({where:{id}});if(current.status!=='processing')return;await tx.beanLot.update({where:{id:r.lot_id},data:{available:{increment:r.quantity},reserved:{decrement:r.quantity}}});await refreshMemberBalance(tx,r.member_id,['beans']);await tx.beanRefund.update({where:{id},data:{status:'failed',failure_code:code.slice(0,100)}});});}
 // An unknown-outcome refund: if the PG already shows our cancel, finish it; otherwise resend with the same idempotency key.
 async reconcileRefund(id:string){const r=await this.db.beanRefund.findUnique({where:{id}});if(!r||r.status!=='processing')return;const o=await this.db.beanCharge.findUniqueOrThrow({where:{id:r.charge_id}});if(o.environment==='bank')return;const result=await this.provider.lookup(o.id);const canceled=result?Number(result.totalAmount)-Number(result.balanceAmount):NaN;
  if(Number.isFinite(canceled)&&canceled>=o.refunded_amount+r.amount){await this.finishRefund(r.id);return;}
  await this.sendRefund(r,o.payment_key,'콩 환불 재확인');}
 // Open receivables of both kinds for the console; bean ones are closed by an operator after recovery, membership ones settle themselves.
 async receivables(admin:any,totals?:string){this.admin(admin,'view');const rows=await this.db.creatorReceivable.findMany({where:{status:'open'},orderBy:{created_at:'asc'},take:200});const items=rows.map(r=>({id:r.id,creatorId:r.creator_id,kind:r.kind,sourceId:r.source_id,amount:r.amount,createdAt:r.created_at}));if(totals!=='1')return items;const all=await this.db.creatorReceivable.aggregate({where:{status:'open'},_count:true,_sum:{amount:true}});return{items,total:all._count,amount:all._sum.amount??0};}
 async settleReceivable(admin:any,id:string,input:any){this.admin(admin,'update');const note=text(input?.note,500);return this.transaction(async tx=>{const r=await tx.creatorReceivable.findUnique({where:{id}});if(!r)reject(404,'RECEIVABLE_NOT_FOUND','미수금을 찾을 수 없습니다.');if(r.kind!=='beans')reject(409,'RECEIVABLE_AUTOMATIC','멤버십 미수금은 이후 정산에서 자동으로 차감됩니다.');if(r.status!=='open')return{message:'이미 정산된 미수금입니다.'};await tx.creatorReceivable.update({where:{id},data:{status:'settled',settled_by:admin.user_sub,settled_at:new Date(),note}});await appendAudit(tx,{category:'admin',action:'admin.receivable_settled',entityId:id,data:{memberId:r.creator_id,amount:r.amount}});return{message:'미수금을 정산 완료로 표시했습니다.'};});}
 private refundView(r:any){return{id:r.id,chargeId:r.charge_id,quantity:r.quantity,gross:r.gross,deduction:r.deduction,amount:r.amount,waived:r.waived,status:r.status};}
 // D6: 30 days ahead a member hears that beans will expire; at expiry the unspent rest leaves the wallet for the company's expired account.
 // 2026-12-11 user decision: 프로모션콩 13개 → 네이버페이 포인트 1,000원. Only promotion beans are used
 // (paid beans are never cashed out). The beans leave the member at request time into company 'exchanged'; the operator buys
 // the coupon and types its code in the console (fulfil), or rejects and the beans go back to the same lots.
 private async exchangeRecipient(db:any,member:string){
  const [account,phone]=await Promise.all([
   db.member.findUniqueOrThrow({where:{id:member},select:{name:true,identity_hash:true}}),
   db.memberPhone.findUnique({where:{member_id:member},select:{last_four:true,phone_encrypted:true}})
  ]);
  return{name:account.name,verified:!!account.identity_hash,phone:phone?.phone_encrypted&&phone.last_four?maskPhone(phone.last_four):null};
 }
 async exchangeStatus(member:string){this.enabled();const rows=await this.db.beanExchange.findMany({where:{member_id:member},orderBy:{created_at:'desc'},take:20});const promotion=(await this.db.beanLot.aggregate({_sum:{available:true},where:{member_id:member,bucket:'promotion',frozen:false,available:{gt:0},OR:[{expires_at:null},{expires_at:{gt:new Date()}}]}}))._sum.available??0;
  return{recipient:await this.exchangeRecipient(this.db,member),estimatedAvailableAt:exchangeAvailableAt(new Date()),quantity:BEAN_EXCHANGE.quantity,pointWon:BEAN_EXCHANGE.pointWon,promotionBeans:promotion,used:false,exchanges:rows.map(exchangeView)};}
 async requestExchange(member:string,input:any){this.enabled();if(!(await beanVisibility(this.db)).visible)reject(503,'BEANS_PAUSED','콩 교환을 잠시 멈췄어요.');const key=text(input?.requestId,100),pointWon=input?.pointWon===undefined?1000:input.pointWon;
  if(![1000,2000,3000,5000,10000].includes(pointWon))reject(400,'INVALID_DENOMINATION','교환할 금액권을 선택해 주세요.');
  const q=pointWon/1000*13;return this.transaction(async tx=>{
  await this.lock(tx,[member]);const old=await tx.beanExchange.findUnique({where:{request_key:key}});if(old){if(old.member_id!==member||old.point_won!==pointWon)reject(409,'BEAN_REQUEST_CONFLICT','다른 교환에 사용한 요청입니다.');return exchangeView(old);}
  const recipient=await this.exchangeRecipient(tx,member);
  if(!recipient.verified)reject(403,'IDENTITY_REQUIRED','본인인증 후 교환할 수 있어요.');
  if(!recipient.phone)reject(409,'PHONE_REQUIRED','쿠폰을 받을 휴대폰 번호를 확인해 주세요.');
  const lots=await tx.beanLot.findMany({where:{member_id:member,bucket:'promotion',frozen:false,available:{gt:0},OR:[{expires_at:null},{expires_at:{gt:new Date()}}]},orderBy:[{expires_at:'asc'},{created_at:'asc'},{id:'asc'}]});
  if(lots.reduce((n:number,l:any)=>n+l.available,0)<q)reject(409,'INSUFFICIENT_BEANS',`프로모션콩이 ${q}개 이상 있어야 교환할 수 있어요.`);
  let left=q;const allocations:{lotId:string;count:number}[]=[];for(const lot of lots){if(!left)break;const count=Math.min(lot.available,left);await tx.beanLot.update({where:{id:lot.id},data:{available:{decrement:count}}});allocations.push({lotId:lot.id,count});left-=count;}
  const requestedAt=new Date();
  if(!exchangeAvailableAt(requestedAt))reject(503,'BEAN_EXCHANGE_CALENDAR','교환 일정을 확인 중입니다.');
  const row=await tx.beanExchange.create({data:{created_at:requestedAt,request_key:key,member_id:member,quantity:q,point_won:pointWon,allocations}});
  await this.move(tx,`bean-exchange:${row.id}`,'exchange',member,'네이버페이 포인트 교환 신청',row.id,[{member,bucket:'promotion',delta:-q},{member:'company',bucket:'exchanged',delta:q}]);
  await refreshMemberBalance(tx,member,['beans']);await enqueueOperation(tx,'beans.exchange_requested',{memberId:member,targetId:row.id,amount:pointWon},'beans.exchange_requested:'+row.id);return exchangeView(row);
 });}
 async adminExchanges(admin:any,status?:string){this.admin(admin,'view');const where=['requested','fulfilled','rejected'].includes(status||'')?{status}:{};const rows=await this.db.beanExchange.findMany({where,orderBy:{created_at:'desc'},take:200});const members=await this.db.member.findMany({where:{id:{in:[...new Set(rows.map((r:any)=>r.member_id))]}},select:{id:true,nickname:true,email:true}});const byId=new Map(members.map((m:any)=>[m.id,m]));
  return{items:rows.map((r:any)=>({...exchangeView(r),memberId:r.member_id,nickname:(byId.get(r.member_id) as any)?.nickname??null,email:(byId.get(r.member_id) as any)?.email??null,adminId:r.admin_id}))};}
 async fulfillExchange(admin:any,id:string,input:any){this.enabled();this.admin(admin,'update');const code=text(input?.couponCode,200);return this.transaction(async tx=>{await tx.$queryRaw`SELECT id FROM bean_exchanges WHERE id=${id} FOR UPDATE`;const row=await tx.beanExchange.findUnique({where:{id}});if(!row)reject(404,'NOT_FOUND','교환 신청이 없습니다.');if(row.status!=='requested')reject(409,'BEAN_EXCHANGE_DONE','이미 처리한 교환 신청입니다.');
  const availableAt=exchangeAvailableAt(row.created_at),now=new Date();
  if(!availableAt||now<availableAt)reject(409,'BEAN_EXCHANGE_NOT_READY','쿠폰은 신청 후 1영업일이 지난 뒤 지급할 수 있습니다.');
  const done=await tx.beanExchange.update({where:{id},data:{status:'fulfilled',coupon_code:code,admin_id:admin.id,fulfilled_at:now}});
  await appendAudit(tx,{category:'admin',action:'admin.bean_exchange_fulfilled',entityId:id,data:{adminId:admin.id,memberId:row.member_id,pointWon:row.point_won}});
  await notifyMember(tx,{dedupeKey:`bean-exchange:${id}`,memberId:row.member_id,kind:'bean-exchange',text:`네이버페이 포인트 ${row.point_won.toLocaleString('ko-KR')}원 쿠폰이 도착했어요.`,path:'/studio/shop?exchange=1',rows:[['교환',`프로모션콩 ${row.quantity}개 → 네이버페이 포인트 ${row.point_won.toLocaleString('ko-KR')}원`],['쿠폰번호','상점 › 콩 교환 내역에서 확인']],note:'쿠폰번호는 네이버페이에서 등록해 사용하세요.'});
  return exchangeView(done);});}
 async rejectExchange(admin:any,id:string,input:any){this.enabled();this.admin(admin,'update');const reason=text(input?.reason,500);return this.transaction(async tx=>{await tx.$queryRaw`SELECT id FROM bean_exchanges WHERE id=${id} FOR UPDATE`;const row=await tx.beanExchange.findUnique({where:{id}});if(!row)reject(404,'NOT_FOUND','교환 신청이 없습니다.');if(row.status!=='requested')reject(409,'BEAN_EXCHANGE_DONE','이미 처리한 교환 신청입니다.');
  await this.lock(tx,[row.member_id],true,true);for(const a of row.allocations as any[])await tx.beanLot.update({where:{id:a.lotId},data:{available:{increment:a.count}}});
  await this.move(tx,`bean-exchange-reject:${id}`,'exchange-reject',admin.id,'네이버페이 포인트 교환 반려',id,[{member:'company',bucket:'exchanged',delta:-row.quantity},{member:row.member_id,bucket:'promotion',delta:row.quantity}]);
  const done=await tx.beanExchange.update({where:{id},data:{status:'rejected',active_key:null,reject_reason:reason,admin_id:admin.id,rejected_at:new Date()}});
  await refreshMemberBalance(tx,row.member_id,['beans']);await appendAudit(tx,{category:'admin',action:'admin.bean_exchange_rejected',entityId:id,data:{adminId:admin.id,memberId:row.member_id}});
  await notifyMember(tx,{dedupeKey:`bean-exchange-reject:${id}`,memberId:row.member_id,kind:'bean-exchange',text:'네이버페이 포인트 교환 신청이 반려되어 프로모션콩을 돌려드렸어요.',path:'/studio/shop?exchange=1',rows:[['돌려받은 콩',`${row.quantity}콩`],['사유',reason]],note:'다시 신청할 수 있어요.'});
  return exchangeView(done);});}
 async expireLots(now=new Date()){if(!this.available())return 0;let count=0;const until=(days:number)=>new Date(now.getTime()+days*86400000);const eventRows=await this.db.$queryRaw<{id:string;actor:string}[]>`SELECT l.id,g.actor_id AS actor FROM bean_lots l JOIN bean_promotions g ON g.id=l.grant_id AND g.actor_id IN (${EVENT_ACTOR},${MARKETING_REWARD_ACTOR}) WHERE l.bucket='promotion' AND l.frozen=false AND l.available>0 AND l.expiry_noticed_at IS NULL AND l.expires_at>${now} AND l.expires_at<=${until(EVENT_NOTICE_DAYS)} LIMIT 200`,eventIds=eventRows.map(r=>r.id),rewardIds=new Set(eventRows.filter(r=>r.actor===MARKETING_REWARD_ACTOR).map(r=>r.id));const otherIds=(await this.db.$queryRaw<{id:string}[]>`SELECT l.id FROM bean_lots l LEFT JOIN bean_promotions g ON g.id=l.grant_id WHERE (g.id IS NULL OR g.actor_id NOT IN (${EVENT_ACTOR},${MARKETING_REWARD_ACTOR})) AND l.bucket IN ('purchased','promotion') AND l.frozen=false AND l.available>0 AND l.expiry_noticed_at IS NULL AND l.expires_at>${now} AND l.expires_at<=${until(beanPolicy.expiryNoticeDays)} LIMIT 200`).map(r=>r.id);const events=new Set(eventIds),soon=await this.db.beanLot.findMany({where:{id:{in:[...eventIds,...otherIds]}}});
  for(const lot of soon)await this.transaction(async tx=>{const changed=await tx.beanLot.updateMany({where:{id:lot.id,expiry_noticed_at:null},data:{expiry_noticed_at:now}});if(!changed.count)return;const day=lot.expires_at.toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'}),n=lot.available.toLocaleString('ko-KR');if(events.has(lot.id)&&rewardIds.has(lot.id)){const at=(d:Date)=>d.toLocaleString('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit'});await notifyMember(tx,{dedupeKey:`event-bean-expiry:${lot.id}`,memberId:lot.member_id,kind:'event-bean-expiry',text:`광고성 정보 수신 동의 혜택으로 받은 콩 ${n}개의 사용기한이 ${day}에 끝납니다.`,path:'/beans',rows:[['콩',`${n}개 (광고성 정보 수신 동의 혜택 프로모션콩)`],['받은 시각',at(lot.created_at)],['사용기한',at(lot.expires_at)]],note:'사용기한이 지나면 남은 혜택 콩은 소멸합니다. 혜택 콩은 후원에만 쓸 수 있고 출금·환불되지 않습니다.'});count++;return;}if(events.has(lot.id)){const at=(d:Date)=>d.toLocaleString('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit'});await notifyMember(tx,{dedupeKey:`event-bean-expiry:${lot.id}`,memberId:lot.member_id,kind:'event-bean-expiry',text:`이벤트로 받은 콩 ${n}개의 사용기한이 ${day}에 끝납니다.`,path:'/beans',rows:[['콩',`${n}개 (이벤트 프로모션콩)`],['받은 시각',at(lot.created_at)],['사용기한',at(lot.expires_at)]],note:'사용기한이 지나면 남은 프로모션콩은 소멸합니다. 프로모션콩은 후원에만 쓸 수 있고 출금·환불되지 않습니다.'});count++;return;}await notifyMember(tx,{dedupeKey:`bean-expiry:${lot.id}`,memberId:lot.member_id,kind:'bean-expiry',text:`콩 ${lot.available.toLocaleString('ko-KR')}개가 ${day}에 유효기간이 끝납니다.`,path:'/beans',rows:[['콩',`${lot.available.toLocaleString('ko-KR')}개 (${lot.bucket==='promotion'?'프로모션콩':'충전콩'})`],['만료일',day]],note:'안내된 만료일이 지나면 해당 콩의 미사용 잔액이 소멸합니다.'});count++;});
  const due=await this.db.beanLot.findMany({where:{bucket:{in:['purchased','promotion']},frozen:false,available:{gt:0},expires_at:{lte:now}},take:200});
  for(const lot of due)await this.transaction(async tx=>{await this.lock(tx,[lot.member_id],true,true);const current=await tx.beanLot.findUniqueOrThrow({where:{id:lot.id}});if(current.frozen||current.available<1)return;await tx.beanLot.update({where:{id:lot.id},data:{available:0}});await this.move(tx,`bean-expire:${lot.id}`,'expire','system','콩 유효기간 만료',lot.id,[{member:lot.member_id,bucket:lot.bucket,delta:-current.available},{member:'company',bucket:'expired',delta:current.available}]);await refreshMemberBalance(tx,lot.member_id,['beans']);count++;});
  return count;}
 // Console warning (2026-11-07): a requested/processing payout that draws on lots frozen by a chargeback, so the operator checks
 // before transferring (a processing one is not stopped by freezeCharge; paid out of frozen lots it becomes a receivable).
 private async withChargebackHold(payouts:any[]){
  const open=payouts.filter(p=>['requested','processing'].includes(p.status)),allocs=open.length?await this.db.beanPayoutAllocation.findMany({where:{payout_id:{in:open.map(p=>p.id)}}}):[];
  const frozen=new Set(allocs.length?(await this.db.beanLot.findMany({where:{id:{in:allocs.map(a=>a.lot_id)},frozen:true},select:{id:true}})).map(l=>l.id):[]),held=new Set(allocs.filter(a=>frozen.has(a.lot_id)).map(a=>a.payout_id));
  return payouts.map(p=>({...p,chargebackHold:held.has(p.id)}));
 }
 async adminData(admin:any,page:any=1){this.enabled();this.admin(admin,'view');const p=pageOf(page),[stock,charges,tips,payouts,counts,paidCharges,tipTotals,paidPayouts,liabilities]=await Promise.all([this.db.beanAccount.findMany({where:{wallet_id:'bean-company'}}),this.db.beanCharge.findMany({orderBy:{created_at:'desc'},take:20,skip:(p-1)*20}),this.db.beanTip.findMany({orderBy:{created_at:'desc'},take:20,skip:(p-1)*20}),this.db.beanPayout.findMany({orderBy:{created_at:'desc'},take:20,skip:(p-1)*20}),this.db.beanCharge.count(),this.db.beanCharge.groupBy({by:['environment','status'],_sum:{amount:true,quantity:true},_count:true}),this.db.beanTip.aggregate({_count:true,_sum:{paid_quantity:true,promotion_quantity:true}}),this.db.beanPayout.groupBy({by:['environment','status'],_count:true,_sum:{gross:true,fee:true,net:true,quantity:true}}),this.db.beanAccount.groupBy({by:['bucket'],where:{bucket:{notIn:['stock','charge-reserved','issued']}},_sum:{balance:true}})]);const tipSourceGroups=await this.db.$queryRaw<any[]>`SELECT COALESCE(c.environment,'promotion') AS environment, IF(t.post_id IS NULL,'profile','post') AS sourceType, SUM(a.quantity) AS quantity FROM bean_tip_allocations a JOIN bean_tips t ON t.id=a.tip_id JOIN bean_lots l ON l.id=a.target_lot_id LEFT JOIN bean_charges c ON c.id=l.charge_id GROUP BY COALESCE(c.environment,'promotion'), IF(t.post_id IS NULL,'profile','post')`;
  const tipGroups=Array.from(new Set(tipSourceGroups.map(g=>g.environment))).map(environment=>({environment,quantity:tipSourceGroups.filter(g=>g.environment===environment).reduce((sum,g)=>sum+Number(g.quantity),0)}));
  const promotionUsed=await this.promotionUsedToday(this.db);
  const funding=await payoutFundingGroups(this.db);
  const rollup=(groups:any[],keys:string[])=>Object.fromEntries(keys.map(k=>[k,groups.reduce((n,g)=>n+Number((g._sum??g)[k]??0),0)]));
  const totals={charges:{count:counts,...rollup(paidCharges,['quantity','amount'])},tips:{count:tipTotals._count,paid:Number(tipTotals._sum.paid_quantity??0),promotion:Number(tipTotals._sum.promotion_quantity??0)},
   payouts:{count:paidPayouts.reduce((n,g)=>n+g._count,0),...rollup(paidPayouts,['quantity','gross','fee','net'])},funding:rollup(funding,['quantity','gross','fee','net']),
   tipSources:Object.fromEntries(tipGroups.map(g=>[g.environment,g.quantity]))};
  return view({totals,promotionToday:{used:promotionUsed,limit:PROMOTION_DAILY_LIMIT},stock,charges:charges.map(o=>({...this.chargeView(o),memberId:o.member_id,receiptConfirmedAt:o.receipt_confirmed_at})),tips:await attributeTips(this.db,tips),payouts:await this.withChargebackHold(await attributePayouts(this.db,payouts)),page:p,totalCharges:counts,summary:{payoutFundingGroups:funding,tipSourceGroups:tipSourceGroups.map(g=>({...g,quantity:Number(g.quantity)})),tipGroups:tipGroups.map(g=>({environment:g.environment,quantity:Number(g.quantity)})),chargeGroups:paidCharges,payoutGroups:paidPayouts,tipPaidBeans:tipTotals._sum.paid_quantity||0,tipPromotionBeans:tipTotals._sum.promotion_quantity||0,liabilities},notice:'충전 현금유입·후원 사용액·출금확정 수수료는 서로 다른 지표입니다. 합산하여 매출로 중복 계산하지 않습니다.'});}
 async adminWallet(admin:any,member:string,page:any=1){this.admin(admin,'view');const wallet=await this.wallet(member,page),lots=await this.db.beanLot.findMany({where:{member_id:member},orderBy:{created_at:'desc'},take:100}),charges=await this.db.beanCharge.findMany({where:{id:{in:lots.map(l=>l.charge_id).filter(Boolean)}}});const delta=await this.db.beanEntry.aggregate({where:{account_id:{in:wallet.accounts.map(a=>a.id)}},_sum:{delta:true}});return view({...wallet,entryDelta:String(delta._sum.delta??0),sourceLots:lots,sourceCharges:charges.map(o=>({...this.chargeView(o),receiptConfirmedAt:o.receipt_confirmed_at})),allocations:await this.db.beanTipAllocation.findMany({where:{OR:[{source_lot_id:{in:lots.map(l=>l.id)}},{target_lot_id:{in:lots.map(l=>l.id)}}]},take:100})});}
 // Each item is isolated: one provider or bank error is reported and the rest of the queue still runs.
 // Ledger reconciliation (2026-11-07, run daily by the worker): every account equals the sum of its entries, every movement nets to
 // zero, and each member bucket equals its lots (purchase/promotion: available plus refund reserve; earned: available; reserved-paid:
 // the payout reserve on earned lots). Each check is one statement, so it reads one consistent snapshot. Returns up to 100 ids each.
 async reconcileLedger(){
  const accounts=await this.db.$queryRaw<{id:string}[]>`SELECT a.id FROM bean_accounts a LEFT JOIN (SELECT account_id,SUM(delta) AS total FROM bean_entries GROUP BY account_id) e ON e.account_id=a.id WHERE a.balance<>COALESCE(e.total,0) ORDER BY a.id LIMIT 100`;
  const movements=await this.db.$queryRaw<{id:string}[]>`SELECT movement_id AS id FROM bean_entries GROUP BY movement_id HAVING SUM(delta)<>0 ORDER BY movement_id LIMIT 100`;
  // bean_lots and the ledger tables were created with different collations, so ids and buckets are compared as bytes.
  const lots=await this.db.$queryRaw<{id:string}[]>`SELECT a.id FROM bean_accounts a JOIN bean_wallets w ON w.id=a.wallet_id LEFT JOIN (SELECT member_id,target,SUM(expected) AS expected FROM (SELECT member_id,bucket AS target,SUM(IF(bucket IN ('purchased','promotion'),available+reserved,available)) AS expected FROM bean_lots GROUP BY member_id,bucket UNION ALL SELECT member_id,'reserved-paid',SUM(reserved) FROM bean_lots WHERE bucket IN ('earned-paid','earned-promotion') GROUP BY member_id) x GROUP BY member_id,target) l ON BINARY l.member_id=BINARY SUBSTRING(w.owner_key,8) AND BINARY l.target=BINARY a.bucket WHERE w.owner_key LIKE 'member:%' AND a.bucket IN ('purchased','promotion','earned-paid','earned-promotion','reserved-paid') AND a.balance<>COALESCE(l.expected,0) ORDER BY a.id LIMIT 100`;
  return{accounts:accounts.map(r=>r.id),movements:movements.map(r=>r.id),lots:lots.map(r=>r.id)};
 }
 async tick(report:(job:string,error:unknown)=>Promise<void>=async()=>{}){if(this.config.get('BEAN_LEDGER_ENABLED')!=='true')return 0;let count=0;const attempt=async(job:string,work:()=>Promise<void>,touch:()=>Promise<unknown>)=>{try{await work();}catch(error){await report(job,error);}finally{try{await touch();}catch(error){await report(job,error);}}};
  const orders=await this.db.beanCharge.findMany({where:{OR:[{status:'processing'},{status:'pending',expires_at:{lt:new Date()}}]},orderBy:{updated_at:'asc'},take:30});for(const o of orders)await attempt('beans-charge',async()=>{await this.reconcileCharge(o.id);const next=await this.db.beanCharge.findUnique({where:{id:o.id},select:{status:true}});if(next?.status!==o.status)count++;},()=>this.db.beanCharge.update({where:{id:o.id},data:{updated_at:new Date()}}));
  const refunds=await this.db.beanRefund.findMany({where:{status:'processing',updated_at:{lt:new Date(Date.now()-60000)}},orderBy:{updated_at:'asc'},take:20});for(const r of refunds)await attempt('beans-refund',()=>this.reconcileRefund(r.id),()=>this.db.beanRefund.updateMany({where:{id:r.id,status:'processing'},data:{updated_at:new Date()}}));
  const monitor=await this.db.beanCharge.findMany({where:{status:'paid'},orderBy:{updated_at:'asc'},take:10});for(const o of monitor)await attempt('beans-charge-monitor',()=>this.reconcileCharge(o.id),()=>this.db.beanCharge.update({where:{id:o.id},data:{updated_at:new Date()}}));
  if((!isBeta(this.config)&&this.config.get('BANK_PAYOUTS_ENABLED')==='true')||manualPayouts(this.config)){const payouts=await this.db.beanPayout.findMany({where:payoutQueue(),orderBy:{updated_at:'asc'},take:20});for(const p of payouts)await attempt('beans-payout',()=>this.payout(p.id),()=>this.db.beanPayout.updateMany({where:{id:p.id,status:{in:['requested','processing']}},data:{updated_at:new Date()}}));}return count;}
}
