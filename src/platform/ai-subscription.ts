import {refreshMemberBalance} from './member-balance-summary';
import {Injectable} from '@nestjs/common';
import {PlatformService} from './service';
import {appendAudit} from './audit';
import {reject} from './http';
import {AI_SHOP_MIN_UNIT_KRW,AI_SUBSCRIPTION_TERMS,subscriptionTerms,remainingRefund} from './ai-shop';
import {aiPhotoAllowed} from './ai-photo-grants';
import {enqueueOperation} from './operations-events';
import {ConfigService} from '@nestjs/config';
import {PaymentProvider} from './payment-provider';
import {billingPrefix,chargeBilling,devBillingEnabled,refundBillingPart} from './portone-dev-billing';
import {InicisBillingProvider} from './inicis-billing';

// 2026-11-16 user decision: AI 이용권 구독형 (monthly card billing) next to 횟수형 (one payment).
// - The member registers a card in the PG billing window; the first month is charged right away from the server with the billing key.
// - Every paid period creates an ai_shop_orders row (paid, remaining = monthly uses, expires at the period end): no carry-over,
//   and generation keeps using the existing paid-use path (reservePaidPhoto / finishPaidPhoto).
// - Renewal on the same day each month; a failed renewal is retried every 24 hours up to 3 times, then the subscription ends.
// - Cancel stops the next renewal (uses stay until the period end). A refund returns the unused uses × unit price of the current
//   period (same rule as 횟수형) and ends the subscription immediately.
export const AI_SUBSCRIPTION_RETRIES=3,AI_SUBSCRIPTION_RETRY_MS=24*3600000;
export type BillingCharge={tid:string;paidAt:Date};
/** The PG side of AI subscriptions. KG이니시스 빌링 implements it; tests use a fake. */
export interface AiBillingProvider{
 readonly name:string;
 environment():'test'|'live'|'unavailable';
 /** Charges an issued billing key; throws on refusal (code in getResponse().code) or returns the PG transaction id. */
 charge(input:{billingKey:string;moid:string;amount:number;goodName:string;buyerName:string;buyerEmail?:string}):Promise<BillingCharge>;
 /** Full or partial cancel of a paid charge. */
 cancel(input:{tid:string;amount:number;remainingAmount:number;reason:string;moid:string}):Promise<void>;
}
export const AI_BILLING_PROVIDER='AI_BILLING_PROVIDER';
const KST_OFFSET=9*3600000;
function monthlyBillingDate(anchor:Date,monthOf:Date,monthOffset:number){
 const date=new Date(anchor.getTime()+KST_OFFSET),month=new Date(monthOf.getTime()+KST_OFFSET);
 const year=month.getUTCFullYear(),m=month.getUTCMonth()+monthOffset;
 const day=Math.min(date.getUTCDate(),new Date(Date.UTC(year,m+1,0)).getUTCDate());
 return new Date(Date.UTC(year,m,day,date.getUTCHours(),date.getUTCMinutes(),date.getUTCSeconds(),date.getUTCMilliseconds())-KST_OFFSET);
}
/** First monthly billing boundary strictly after approval, with a full renewal cycle from the prior scheduled date. */
export function nextSubscriptionCharge(anchor:Date,paidAt:Date,previousEnd?:Date){
 if(previousEnd){
  const nextScheduled=monthlyBillingDate(anchor,previousEnd,1);
  if(nextScheduled>paidAt)return nextScheduled;
 }
 const thisMonth=monthlyBillingDate(anchor,paidAt,0);
 return thisMonth>paidAt?thisMonth:monthlyBillingDate(anchor,paidAt,1);
}
export function addMonth(at:Date){return monthlyBillingDate(at,at,1);}
const statusLabels:Record<string,string>={pending:'카드 등록 대기',active:'구독 중',cancel_scheduled:'해지 예약',past_due:'결제 재시도 중',ended:'구독 종료',refunded:'환불 후 종료'};
export function subscriptionView(row:any,remaining?:number){const p=row.product_snapshot||{};return{id:row.id,productId:row.product_id,name:p.name,amount:p.amount,quantity:p.quantity,unitPrice:p.amount&&p.quantity?Math.floor(p.amount/p.quantity):null,status:row.status,statusLabel:statusLabels[row.status]||row.status,cardLabel:row.card_label,currentPeriodStart:row.current_period_start,currentPeriodEnd:row.current_period_end,nextChargeAt:row.status==='active'||row.status==='past_due'?row.next_charge_at:null,remaining:remaining??null,lastFailureCode:row.last_failure_code,environment:row.environment,createdAt:row.created_at};}

@Injectable()
export class AiSubscriptionService{
 provider?:AiBillingProvider;
 private cardCrypto:PaymentProvider;
 constructor(private service:PlatformService,config:ConfigService){
  this.cardCrypto=new PaymentProvider(config);
  this.provider=devBillingEnabled(config)?{
    name:'portone-dev',environment:()=>'test',
    charge:async input=>{
      const method=await this.db.billingMethod.findUnique({where:{id:input.billingKey}});
      if(!method||method.deleted_at||method.unavailable_at)reject(402,'INICIS_CARD_UNAVAILABLE','등록한 카드를 확인해주세요.');
      const key=this.cardCrypto.decrypt(method.billing_key_encrypted);
      if(!key.startsWith(billingPrefix))reject(402,'INICIS_CARD_UNAVAILABLE','개발 테스트 카드가 필요합니다.');
      const paid=await chargeBilling(config,key.slice(billingPrefix.length),method.customer_key,input.moid,{amount:input.amount,snapshot:{name:input.goodName}});
      if(paid?.status==='ABORTED')reject(402,'INICIS_CARD_DECLINED','카드 결제가 승인되지 않았어요.');
      if(paid?.status!=='DONE')reject(503,'BILLING_UNCERTAIN','카드 승인 결과를 확인해주세요.');
      const paidAt=new Date(paid.approvedAt);
      if(typeof paid.approvedAt!=='string'||!Number.isFinite(paidAt.getTime()))reject(503,'BILLING_UNCERTAIN','결제 승인 일시를 확인해야 해요.');
      return {tid:input.moid,paidAt};
    },
    cancel:input=>refundBillingPart(config,input.moid,input.amount+input.remainingAmount,input.amount,input.reason)
  }:new InicisBillingProvider(config);
 }
 get db(){return this.service.db;}
 setProvider(provider:AiBillingProvider){this.provider=provider;}
 private requireProvider(){const p=this.provider;if(!p||p.environment()==='unavailable')reject(503,'BILLING_UNAVAILABLE','구독 결제를 준비 중이에요.');return p!;}
 private async allowed(member:string){await this.service.member(member);if(!await aiPhotoAllowed(this.db,member))reject(403,'AI_PHOTO_NOT_ALLOWED','AI 사진 편집을 사용할 수 있는 계정만 구독할 수 있어요.');}
 available(){return !!this.provider&&this.provider.environment()!=='unavailable';}
 async list(member:string){await this.service.member(member);const rows=await this.db.aiSubscription.findMany({where:{creator_id:member,status:{not:'pending'}},orderBy:{created_at:'desc'},take:20});
  return{available:this.available(),usesSavedCard:this.provider?.name==='portone-dev',items:await Promise.all(rows.map(row=>this.view(row)))};}
 private async view(row:any){
  const charge=await this.db.aiSubscriptionCharge.findFirst({where:{subscription_id:row.id,status:'paid'},orderBy:{period_start:'desc'},select:{order_id:true}});
  const order=charge?.order_id?await this.db.aiShopOrder.findUnique({where:{id:charge.order_id},select:{paid_at:true,expires_at:true,status:true,remaining:true}}):null;
  const now=new Date(),usable=order?.status==='paid'&&order.paid_at&&order.paid_at<=now&&order.expires_at>now;
  return subscriptionView({...row,current_period_start:order?.paid_at??null,current_period_end:order?.expires_at??null},usable?order.remaining:0);
 }
 /** Step 1: a pending subscription for the chosen plan; the PG window then issues the billing key for it. */
 async start(member:string,input:any){await this.allowed(member);this.requireProvider();if(input?.termsVersion!==AI_SUBSCRIPTION_TERMS)reject(400,'PAYMENT_TERMS_REQUIRED','구독 조건을 다시 확인해 주세요.');
  const result=await this.db.$transaction(async(tx:any)=>{await tx.$queryRaw`SELECT id FROM members WHERE id=${member} FOR UPDATE`;
   const p=await tx.aiShopProduct.findUnique({where:{id:String(input?.productId)}});if(!p||p.deleted_at||!p.visible||!p.on_sale||p.kind!=='subscription')reject(409,'PRODUCT_UNAVAILABLE','판매 중인 구독 상품이 아닙니다.');if(p.version!==input.version)reject(409,'PRODUCT_CHANGED','상품 조건이 변경되었습니다. 다시 확인해 주세요.');if(p.amount/p.quantity<AI_SHOP_MIN_UNIT_KRW)reject(409,'PRODUCT_UNAVAILABLE','판매 조건을 확인 중인 상품입니다.');
   if(await tx.aiSubscription.count({where:{creator_id:member,status:{in:['active','past_due','cancel_scheduled']}}}))reject(409,'SUBSCRIPTION_EXISTS','이미 이용 중인 AI 이용권 구독이 있어요. 해지 예약 후 기간이 끝나면 다시 신청할 수 있어요.');
   await tx.aiSubscription.deleteMany({where:{creator_id:member,status:'pending',created_at:{lt:new Date(Date.now()-3600000)}}});
   const saved=this.provider.name==='portone-dev';
   const method=saved?await tx.billingMethod.findFirst({where:{member_id:member,is_default:true,deleted_at:null,unavailable_at:null}}):null;
   if(saved&&(!method||!this.cardCrypto.decrypt(method.billing_key_encrypted).startsWith(billingPrefix)))
     reject(409,'PAYMENT_METHOD_REQUIRED','결제수단에서 개발 테스트 카드를 등록한 뒤 구독을 신청해 주세요.');
   if(saved&&input.useSavedCard!==true)reject(400,'PAYMENT_TERMS_REQUIRED','기본 카드 자동결제를 확인해 주세요.');
   const now=new Date();
   const row=await tx.aiSubscription.create({data:{...(saved?{status:'active',billing_key_encrypted:this.cardCrypto.encrypt(method.id),card_label:method.label,next_charge_at:now}:{}),creator_id:member,product_id:p.id,product_snapshot:{name:p.name,amount:p.amount,quantity:p.quantity,terms:subscriptionTerms,termsVersion:AI_SUBSCRIPTION_TERMS,acceptedAt:new Date().toISOString()},provider:this.provider!.name,environment:this.provider!.environment()}});
   await appendAudit(tx,{category:'finance',action:'ai_subscription.started',entityId:row.id,data:{amount:p.amount,count:p.quantity}});
   const buyer=await tx.member.findUnique({where:{id:member}});
   const window=this.provider instanceof InicisBillingProvider?this.provider.windowForm({orderId:row.id.replace(/-/g,''),price:p.amount,goodName:p.name.slice(0,40),buyerName:(buyer?.nickname||'크레팬스 회원').slice(0,30),buyerEmail:buyer?.email||'',buyerTel:'',returnUrl:'https://crefans.com/api/v1/payments/inicis/billing-return'}):null;
   return{id:row.id,amount:p.amount,name:p.name,window,usesSavedCard:saved};
  });
  if(result.usesSavedCard)await this.chargePeriod(result.id,true,v=>this.cardCrypto.decrypt(v));
  return result;}
 /** Step 2 (after the PG issued the billing key): store it encrypted and charge the first month right away. */
 async activate(subscriptionId:string,billingKeyEncrypted:string,cardLabel:string){const row=await this.db.aiSubscription.findUnique({where:{id:subscriptionId}});if(!row)reject(404,'SUBSCRIPTION_NOT_FOUND','구독 신청을 찾을 수 없어요.');if(row.status!=='pending')return this.view(row);
  const activated=await this.db.aiSubscription.updateMany({where:{id:subscriptionId,status:'pending'},data:{billing_key_encrypted:billingKeyEncrypted,card_label:cardLabel.slice(0,60),status:'active',next_charge_at:new Date()}});
  if(activated.count)await this.chargePeriod(subscriptionId,true);
  return this.view(await this.db.aiSubscription.findUniqueOrThrow({where:{id:subscriptionId}}));}
 /** Charges the period starting at next_charge_at; on success grants that month's uses. First charge failure ends the signup. */
 async chargePeriod(subscriptionId:string,first=false,decrypt:(v:string)=>string=v=>v,now=new Date()){const provider=this.requireProvider();
  const claimed=await this.db.aiSubscription.updateMany({where:{id:subscriptionId,status:{in:['active','past_due']},next_charge_at:{lte:now},OR:[{locked_until:null},{locked_until:{lt:new Date()}}]},data:{locked_until:new Date(Date.now()+120000)}});if(!claimed.count)return;
  const row=await this.db.aiSubscription.findUniqueOrThrow({where:{id:subscriptionId}});if(row.provider!==provider.name||row.environment!==provider.environment()){await this.db.aiSubscription.update({where:{id:subscriptionId},data:{locked_until:null}});return;}const p=row.product_snapshot as any,due=row.next_charge_at!;
  const moid=`aisub_${row.id.replace(/-/g,'').slice(0,16)}_${due.getTime()}`.slice(0,64);
  let charge=await this.db.aiSubscriptionCharge.findUnique({where:{moid}});
  if(charge?.status==='paid'){await this.db.aiSubscription.update({where:{id:row.id},data:{locked_until:null}});return;}
  // 2026-11-16 user decision (night-work #1): a charge whose result is unknown is never charged again, here or with a new order number.
  // It stays 'uncertain' with the same moid and schedule until an operator reconciles it with the KG이니시스 transaction (거래조회).
  if(charge?.status==='uncertain'){await this.db.aiSubscription.update({where:{id:row.id},data:{locked_until:null}});if(first)reject(503,'BILLING_UNCERTAIN','결제 결과를 확인하고 있어요. 같은 결제가 두 번 청구되지는 않아요.');return;}
  if(!charge)charge=await this.db.aiSubscriptionCharge.create({data:{subscription_id:row.id,moid,period_start:due,period_end:addMonth(due),amount:p.amount}});
  try{const member=await this.db.member.findUnique({where:{id:row.creator_id}});
   const result=await provider.charge({billingKey:decrypt(row.billing_key_encrypted),moid,amount:p.amount,goodName:`${p.name}`.slice(0,40),buyerName:(member?.nickname||member?.name||'크레팬스 회원').slice(0,30),buyerEmail:member?.email||undefined});
   const paidAt=result.paidAt;
   if(!Number.isFinite(paidAt.getTime()))reject(503,'BILLING_UNCERTAIN','결제 승인 일시를 확인해야 해요.');
   await this.db.$transaction(async(tx:any)=>{await tx.$queryRaw`SELECT id FROM members WHERE id=${row.creator_id} FOR UPDATE`;
    const [current]=await tx.$queryRaw`SELECT cancel_requested_at FROM ai_subscriptions WHERE id=${row.id} FOR UPDATE`;
    const firstPaid=await tx.aiSubscriptionCharge.findFirst({where:{subscription_id:row.id,status:'paid'},orderBy:{created_at:'asc'},select:{paid_at:true,period_start:true}});
    const end=firstPaid?nextSubscriptionCharge(firstPaid.paid_at??firstPaid.period_start,paidAt,row.current_period_end??due):addMonth(paidAt);
    const order=await tx.aiShopOrder.create({data:{creator_id:row.creator_id,product_id:row.product_id,request_key:moid,name:p.name,amount:p.amount,quantity:p.quantity,validity_days:30,terms:JSON.stringify({version:p.termsVersion,text:p.terms,subscriptionId:row.id}),environment:row.environment==='live'?'live':'test',status:'paid',remaining:p.quantity,paid_at:paidAt,expires_at:end,payment_key:`${provider.name}:${result.tid}`.slice(0,200)}});await refreshMemberBalance(tx,row.creator_id,['paid']);
    await tx.aiSubscriptionCharge.update({where:{id:charge!.id},data:{status:'paid',provider_tid:result.tid,order_id:order.id,paid_at:paidAt,period_start:paidAt,period_end:end,failure_code:null}});
    await tx.aiSubscription.update({where:{id:row.id},data:{status:current.cancel_requested_at?'cancel_scheduled':'active',ended_at:null,current_period_start:paidAt,current_period_end:end,next_charge_at:end,retry_count:0,last_failure_code:null,locked_until:null}});
    await enqueueOperation(tx,'ai_subscription.paid',{paymentEnvironment:row.environment,orderId:order.id,amount:p.amount,productName:p.name,...(firstPaid?{kind:'renewal'}:{subscriptionId:row.id})},'ai_subscription.paid:'+order.id);
    await appendAudit(tx,{category:'finance',action:'ai_subscription.charged',entityId:row.id,data:{amount:p.amount,count:p.quantity,orderId:order.id}});});
  }catch(error:any){const code=String(error?.getResponse?.()?.code||error?.code||'BILLING_FAILED').slice(0,100),retries=row.retry_count+1,give=first||retries>AI_SUBSCRIPTION_RETRIES;
   // Only a received refusal (402 INICIS_<resultCode>) is a failure. A timeout, BILLING_UNCERTAIN or a DB error after approval may mean the
   // card was charged: keep the moid and next_charge_at, mark the charge uncertain, alert operators and never retry it automatically.
   if(!(error?.getStatus?.()===402&&code.startsWith('INICIS_'))){
    await this.db.$transaction(async(tx:any)=>{await tx.aiSubscriptionCharge.update({where:{id:charge!.id},data:{status:'uncertain',failure_code:code}});
     await tx.aiSubscription.update({where:{id:row.id},data:{last_failure_code:'BILLING_UNCERTAIN',locked_until:null}});
     await enqueueOperation(tx,'ai_subscription.charge_uncertain',{subscriptionId:row.id,memberId:row.creator_id,orderId:moid,status:'uncertain'},`ai_subscription.charge_uncertain:${moid}`,{amount:p.amount,errorCode:code});});
    if(first)reject(503,'BILLING_UNCERTAIN','결제 결과를 확인하고 있어요. 같은 결제가 두 번 청구되지는 않아요.');return;}
   await this.db.$transaction(async(tx:any)=>{
    const [current]=await tx.$queryRaw`SELECT cancel_requested_at FROM ai_subscriptions WHERE id=${row.id} FOR UPDATE`;
    const endSubscription=give||!!current.cancel_requested_at;
    await tx.aiSubscriptionCharge.update({where:{id:charge.id},data:{status:'failed',failure_code:code}});
    await tx.aiSubscription.update({where:{id:row.id},data:endSubscription?{status:'ended',ended_at:new Date(),last_failure_code:code,next_charge_at:null,locked_until:null}:{status:'past_due',retry_count:retries,last_failure_code:code,next_charge_at:new Date(Date.now()+AI_SUBSCRIPTION_RETRY_MS),locked_until:null}});
    await appendAudit(tx,{category:'finance',action:endSubscription?'ai_subscription.ended':'ai_subscription.charge_failed',entityId:row.id,data:{errorCode:code,count:retries}});
   });
   if(first)throw error;
  }}
 async cancel(member:string,id:string){
  const updated=await this.db.$transaction(async(tx:any)=>{
   await tx.$queryRaw`SELECT id FROM ai_subscriptions WHERE id=${id} AND creator_id=${member} FOR UPDATE`;
   const row=await tx.aiSubscription.findFirst({where:{id,creator_id:member}});
   if(!row)reject(404,'SUBSCRIPTION_NOT_FOUND','구독을 찾을 수 없어요.');
   if(['ended','refunded','cancel_scheduled'].includes(row.status))return row;
   const now=new Date(),activePeriod=row.current_period_end&&row.current_period_end>now&&row.status!=='past_due';
   const data=activePeriod?{status:'cancel_scheduled',cancel_requested_at:now}:{status:'ended',ended_at:now,next_charge_at:null,cancel_requested_at:now};
   const result=await tx.aiSubscription.update({where:{id},data});
   await appendAudit(tx,{category:'finance',action:'ai_subscription.cancel_requested',entityId:id,data:{status:result.status}});
   return result;
  });
  return this.view(updated);}
 /** Refund of the current period: unused uses × unit price via PG partial cancel; the subscription ends immediately. */
 async refund(member:string,id:string){const provider=this.requireProvider();const row=await this.db.aiSubscription.findFirst({where:{id,creator_id:member}});if(!row)reject(404,'SUBSCRIPTION_NOT_FOUND','구독을 찾을 수 없어요.');
  if(row.provider!==provider.name||row.environment!==provider.environment())reject(503,'BILLING_UNAVAILABLE','구독 결제사 설정을 확인해주세요.');
  const charge=await this.db.aiSubscriptionCharge.findFirst({where:{subscription_id:id,status:'paid'},orderBy:{period_start:'desc'}});if(!charge?.order_id)reject(409,'NO_REFUNDABLE_USES','환불할 남은 횟수가 없어요.');
  const reserved=await this.db.$transaction(async(tx:any)=>{await tx.$queryRaw`SELECT id FROM members WHERE id=${member} FOR UPDATE`;await tx.$queryRaw`SELECT id FROM ai_shop_orders WHERE id=${charge!.order_id} FOR UPDATE`;const o=await tx.aiShopOrder.findUniqueOrThrow({where:{id:charge!.order_id}});
   if(provider.name==='portone-dev'&&o.status==='refunding'&&o.refund_amount>0)return{o,amount:o.refund_amount};if(o.status!=='paid'||o.remaining<=0||o.expires_at<=new Date())reject(409,'NO_REFUNDABLE_USES','환불할 남은 횟수가 없어요.');if(await tx.aiShopUse.count({where:{order_id:o.id,status:'reserved'}}))reject(409,'GENERATION_IN_PROGRESS','사진 생성이 끝난 뒤 환불해 주세요.');
   const amount=remainingRefund(o.amount,o.quantity,o.remaining);await tx.aiShopOrder.update({where:{id:o.id},data:{status:'refunding',refund_quantity:o.remaining,refund_amount:amount}});await refreshMemberBalance(tx,member,['paid']);return{o,amount};});
  try{await provider.cancel({tid:charge!.provider_tid!,amount:reserved.amount,remainingAmount:charge!.amount-reserved.amount,reason:'AI 이용권 구독 남은 횟수 환불',moid:charge!.moid});}
  catch(error){if(provider.name==='portone-dev')throw error;await this.db.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM members WHERE id=${member} FOR UPDATE`;const changed=await tx.aiShopOrder.updateMany({where:{id:reserved.o.id,status:'refunding'},data:{status:'paid',refund_quantity:null,refund_amount:null}});if(changed.count)await refreshMemberBalance(tx,member,['paid']);});throw error;}
  await this.db.$transaction(async(tx:any)=>{await tx.aiShopOrder.update({where:{id:reserved.o.id},data:{status:'refunded',remaining:0,refunded_at:new Date()}});await tx.aiSubscriptionCharge.update({where:{id:charge!.id},data:{refund_amount:reserved.amount}});await tx.aiSubscription.update({where:{id},data:{status:'refunded',ended_at:new Date(),next_charge_at:null}});
   await appendAudit(tx,{category:'finance',action:'ai_subscription.refunded',entityId:id,data:{amount:reserved.amount,count:reserved.o.remaining}});});
  return subscriptionView(await this.db.aiSubscription.findUnique({where:{id}}),0);}
 /** Worker: renew due subscriptions and end scheduled cancellations at their period end. */
 async tick(decrypt:(v:string)=>string,now=new Date()){if(!this.provider||this.provider.environment()==='unavailable')return 0;let count=0;
  await this.db.aiSubscription.updateMany({where:{status:'cancel_scheduled',current_period_end:{lte:now}},data:{status:'ended',ended_at:now,next_charge_at:null}});
  const due=await this.db.aiSubscription.findMany({where:{status:{in:['active','past_due']},next_charge_at:{lte:now},environment:this.provider.environment()},orderBy:{next_charge_at:'asc'},take:30});
  for(const row of due){try{await this.chargePeriod(row.id,false,decrypt,now);count++;}catch{/* recorded on the row */}}
  return count;}
}
