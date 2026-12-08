import {billingPrefix} from './portone-dev-billing';
import {devSavedCard,portOneShopProduct,portOneWindow,portOneLookup,portOneRefund,portOneCardEnabled,CARD_PAUSED_MESSAGE} from './portone-shop';
import {refreshMemberBalance} from './member-balance-summary';
import {foldExpiries} from './ai-reward-lots';
import {Injectable} from '@nestjs/common';
import {randomUUID} from 'crypto';
import {PlatformService} from './service';
import {PlatformFinanceService} from './finance.service';
import {PaymentProvider,acceptedPaymentMethod} from './payment-provider';
import {BankTransferService} from './bank-transfer';
import {aiPhotoAllowed} from './ai-photo-grants';
import {enqueueOperation} from './operations-events';
import {appendAudit} from './audit';
import {reject,text} from './http';
import {sendXConversion,X_EVENT_PURCHASE} from './x-conversions';
export const AI_SHOP_PACK_MAX_DAYS=90;
export const AI_SHOP_TERMS='2026-12-03.pack.1';
export const AI_SUBSCRIPTION_TERMS='2026-12-03.subscription.1';
const usageTerms='무료 횟수와 하트 보상 횟수를 먼저 사용하며, 부족한 만큼 AI 이용권을 사용합니다. 선택한 생성 방식에 따라 사진 1장에 이용권 0.5개, 1개 또는 2개가 필요합니다. 생성 실패 시 유료 횟수는 복구됩니다. 남은 이용권은 구매 당시 1개 단가에 비례해 환불하며 1원 미만은 버립니다. 생성 중에는 완료 후 환불할 수 있습니다.';
export const shopTerms=usageTerms+` 개별 구매 이용권은 결제 완료 시각부터 상품에 표시된 기간(최대 ${AI_SHOP_PACK_MAX_DAYS}일) 동안 사용할 수 있습니다. 만료 후에는 생성에 사용할 수 없지만 미사용분 환불은 요청할 수 있습니다.`;
// 2026-12-08 첫구매 특가(user decisions): one purchase per member; paid credits are used before the bonus; within 7 days of payment the
// unused paid credits are refunded at the purchase unit price and the bonus left is withdrawn; after that only a fully unused order is refunded.
export const AI_SHOP_FIRST_TERMS='2026-12-08.first-pack.1';
export const FIRST_PACK_REFUND_DAYS=7;
const firstPackUsage='무료 횟수와 하트 보상 횟수를 먼저 사용하며, 부족한 만큼 AI 이용권을 사용합니다. 선택한 생성 방식에 따라 사진 1장에 이용권 0.5개, 1개 또는 2개가 필요합니다. 생성 실패 시 유료 횟수는 복구됩니다. 생성 중에는 완료 후 환불할 수 있습니다.';
export const firstPackTerms=(quantity:number,bonus:number)=>`${firstPackUsage} 첫구매 특가 상품은 회원당 한 번만 구매할 수 있습니다. 구매 이용권 ${quantity}장과 보너스 이용권 ${bonus}장을 함께 지급하며 구매 이용권을 먼저 사용합니다. 결제 완료 후 ${FIRST_PACK_REFUND_DAYS}일 안에는 사용하지 않은 구매 이용권을 구매 당시 1개 단가로 환불할 수 있으며(1원 미만 버림), 이때 남은 보너스 이용권은 함께 회수됩니다. ${FIRST_PACK_REFUND_DAYS}일이 지나면 이용권을 한 장도 사용하지 않은 경우에만 결제 금액 전액을 환불할 수 있습니다. 결제 완료 시각부터 상품에 표시된 기간(최대 ${AI_SHOP_PACK_MAX_DAYS}일) 동안 사용할 수 있습니다.`;
const productTerms=(p:any)=>p.bonus_quantity>0?{terms:firstPackTerms(p.quantity,p.bonus_quantity),termsVersion:AI_SHOP_FIRST_TERMS}:{terms:shopTerms,termsVersion:AI_SHOP_TERMS};
export const subscriptionValidityLabel='결제 완료 시각부터 다음 정기결제 예정 시각 직전까지';
export const subscriptionTerms=usageTerms+' 구독 회차 이용권은 '+subscriptionValidityLabel+' 사용할 수 있으며 이월되지 않습니다. 매달 최초 결제일과 같은 날에 갱신되며 해당 일이 없는 달은 말일에 갱신됩니다. 해지 예약 후에도 이미 결제한 회차가 끝날 때까지 사용할 수 있습니다. 현재 결제 회차의 미사용분은 환불을 요청할 수 있으며 환불이 완료되면 구독이 종료됩니다.';
// 2026-11-16 loss guard (user decision): worst-case Seedream cost USD 0.059/photo × 1,450 KRW ≈ 86원, kept after VAT (÷1.1) and PG fee
// (~3.5%) → at least 98원 per generation. Products below it cannot be saved (admin) or sold.
export const AI_SHOP_MIN_UNIT_KRW=98;
export function productView(p:any,portOneOn=true){
 const subscription=p.kind==='subscription';
 return {portOneCard:portOneOn&&portOneShopProduct(p),id:p.id,kind:p.kind||'pack',kindLabel:subscription?'월 구독':'개별 구매',
  unitPrice:Math.floor(p.amount/p.quantity),name:p.name,description:p.description,amount:p.amount,quantity:p.quantity,validityDays:p.validity_days,
  benefit:subscription?`회차당 AI 이용권 ${p.quantity}장`:p.bonus_quantity>0?`AI 이용권 ${p.quantity}장 + 보너스 ${p.bonus_quantity}장`:`AI 이용권 ${p.quantity}장`,
  bonusQuantity:p.bonus_quantity||0,oncePerMember:!!p.once_per_member,
  validityLabel:subscription?subscriptionValidityLabel:`결제 완료 후 ${p.validity_days}일`,
  ...(subscription?{terms:subscriptionTerms,termsVersion:AI_SUBSCRIPTION_TERMS}:productTerms(p)),
  visible:p.visible,onSale:p.on_sale,version:p.version,deletedAt:p.deleted_at};
}
export const orderView=(o:any)=>({id:o.id,subscription:String(o.request_key||'').startsWith('aisub_'),name:o.name,amount:o.amount,quantity:o.quantity,bonusQuantity:o.bonus_quantity||0,remaining:o.remaining,refundableAmount:o.status==='paid'&&o.environment!=='admin'?packRefund(o)?.amount??0:0,refundDeadline:o.bonus_quantity>0&&o.paid_at?new Date(o.paid_at.getTime()+FIRST_PACK_REFUND_DAYS*86400000):null,benefit:o.bonus_quantity>0?`AI 이용권 ${o.quantity}장 + 보너스 ${o.bonus_quantity}장`:`AI 이용권 ${o.quantity}장`,status:o.status,method:o.environment==='admin'?'admin_grant':o.environment==='bank'?'bank_transfer':'card',statusLabel:o.environment==='admin'?'운영 지급':({pending:o.environment==='bank'?'입금 대기':'결제 대기',cancelled:'주문 취소',processing:'결제 확인 중',paid:'구매 완료',failed:'결제 실패',review:'운영 확인 필요',refunding:o.environment==='bank'?'환불 이체 대기':'환불 확인 중',refunded:'잔여 횟수 환불 완료'} as any)[o.status]||o.status,createdAt:o.created_at,paidAt:o.paid_at,expiresAt:o.expires_at,refundAmount:o.refund_amount,refundedAt:o.refunded_at,environment:o.environment});
function usablePaidOrders(creator:string,now=new Date()){
 // Escape the literal underscore in Prisma's MySQL LIKE prefix. Historic one-off orders keep their original eligibility.
 return {creator_id:creator,status:'paid',expires_at:{gt:now},OR:[{paid_at:{lte:now}},{NOT:{request_key:{startsWith:'aisub\\_'}}}]};
}
export async function paidPhotoCount(db:any,creator:string){const rows=await db.aiShopOrder.aggregate({where:usablePaidOrders(creator),_sum:{remaining:true}});return rows._sum.remaining||0;}
/** 2026-12-07 (member screen): usable purchased credits by order expiry instant, nearest first, at most 3 rows. */
export async function paidExpirySummary(db:any,creator:string,now=new Date()){
 const orders=await db.aiShopOrder.findMany({where:{...usablePaidOrders(creator,now),remaining:{gt:0}},orderBy:[{expires_at:'asc'},{id:'asc'}],select:{remaining:true,expires_at:true}});
 return foldExpiries(orders.map((o:any)=>({expiresAt:o.expires_at.toISOString(),amount:o.remaining})));
}
// Caller holds the member row lock, shared with refunds and subscription cancellation.
export async function reservePaidUnits(tx:any,creator:string,requestId:string,units:number,onInsufficient:()=>never){
 const orders=await tx.aiShopOrder.findMany({where:{...usablePaidOrders(creator),remaining:{gt:0}},orderBy:[{expires_at:'asc'},{id:'asc'}],take:Math.ceil(units*2)});
 let needed=units;
 for(const order of orders){
  const debit=Math.min(needed,order.remaining);
  await tx.aiShopOrder.update({where:{id:order.id},data:{remaining:{decrement:debit}}});
  await tx.aiShopUse.create({data:{id:needed===units?requestId:randomUUID(),request_id:requestId,creator_id:creator,order_id:order.id,units:debit}});
  needed-=debit;
  if(needed===0){await refreshMemberBalance(tx,creator,['paid']);return;}
 }
 onInsufficient(); // Rolls back every order in this reservation.
}
export const insufficientPhotoUnits=()=>reject(429,'DAILY_LIMIT','선택한 생성 방식에 필요한 잔여 횟수가 부족해요. 다른 방식을 선택하거나 AI 이용권을 구매해 주세요.');
export async function reservePaidPhoto(db:any,creator:string,requestId:string=randomUUID()){
 return db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT id FROM members WHERE id=${creator} FOR UPDATE`;
  await reservePaidUnits(tx,creator,requestId,1,insufficientPhotoUnits);
  return tx.aiShopUse.findUniqueOrThrow({where:{id:requestId}});
 });
}
export async function finishPaidUnits(tx:any,requestId:string,success:boolean){
 const uses=await tx.aiShopUse.findMany({where:{OR:[{id:requestId},{request_id:requestId}],status:'reserved'}});
 for(const use of uses){
  const changed=await tx.aiShopUse.updateMany({where:{id:use.id,status:'reserved'},data:{status:success?'consumed':'released'}});
  if(!changed.count)continue;
  if(!success)await tx.aiShopOrder.update({where:{id:use.order_id},data:{remaining:{increment:use.units}}});
  await appendAudit(tx,{category:'business',action:success?'shop.use_consumed':'shop.use_released',entityId:use.order_id,data:{targetId:requestId,count:use.units}});
  if(!success)await refreshMemberBalance(tx,use.creator_id,['paid']);
 }
}
export async function finishPaidPhoto(db:any,id:string,success:boolean){
 const use=await db.aiShopUse.findUnique({where:{id}});
 if(!use)return;
 return db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT id FROM members WHERE id=${use.creator_id} FOR UPDATE`;
  await finishPaidUnits(tx,use.request_id||id,success);
 });
}
export const remainingRefund=(amount:number,quantity:number,remaining:number)=>Math.floor(amount*remaining/quantity);
/** Credits withdrawn and money returned for a pack refund, or null when nothing is refundable. Orders without a bonus keep the unit-price rule. */
export function packRefund(o:any,now=new Date()):{quantity:number,amount:number}|null{
 if(!(o.remaining>0))return null;
 const bonus=o.bonus_quantity||0;
 if(!bonus){const amount=remainingRefund(o.amount,o.quantity,o.remaining);return amount>0?{quantity:o.remaining,amount}:null;}
 if(o.paid_at&&now.getTime()-o.paid_at.getTime()<FIRST_PACK_REFUND_DAYS*86400000){const paid=Math.max(0,o.remaining-bonus),amount=remainingRefund(o.amount,o.quantity,paid);return amount>0?{quantity:o.remaining,amount}:null;}
 return o.remaining>=o.quantity+bonus?{quantity:o.remaining,amount:o.amount}:null;
}
function refundOrReject(o:any){
 const r=packRefund(o);if(r)return r;
 if(o.bonus_quantity>0&&o.paid_at&&Date.now()-o.paid_at.getTime()>=FIRST_PACK_REFUND_DAYS*86400000)reject(409,'FIRST_PACK_NOT_REFUNDABLE',`첫구매 특가 상품은 결제 후 ${FIRST_PACK_REFUND_DAYS}일이 지나면 한 장도 쓰지 않았을 때만 환불할 수 있어요.`);
 return reject(409,'NO_REFUNDABLE_USES',o.bonus_quantity>0?'환불할 수 있는 구매 이용권이 없어요. 보너스 이용권은 환불되지 않아요.':'환불할 잔여 횟수가 없습니다.');
}
const OPEN_OR_HELD=['pending','processing','paid','review','refunding'];
@Injectable()
export class AiShopService{
 constructor(private service:PlatformService,private provider:PaymentProvider,private finance:PlatformFinanceService,private transfers:BankTransferService){
  // 2026-11-16: AI 이용권 paid by bank transfer (environment 'bank'); uses start counting from the operator's deposit confirmation.
  transfers?.register('ai-shop',{
   confirm:async(tx,id)=>{const owner=await tx.aiShopOrder.findUniqueOrThrow({where:{id},select:{creator_id:true}});await tx.$queryRaw`SELECT id FROM members WHERE id=${owner.creator_id} FOR UPDATE`;await tx.$queryRaw`SELECT id FROM ai_shop_orders WHERE id=${id} FOR UPDATE`;const o=await tx.aiShopOrder.findUniqueOrThrow({where:{id}});if(o.status==='paid')return;if(o.status!=='pending'||o.environment!=='bank')reject(409,'ORDER_UNAVAILABLE','입금 대기 중인 주문이 아니에요.');const paidAt=new Date();await tx.aiShopOrder.update({where:{id},data:{status:'paid',remaining:o.quantity+(o.bonus_quantity||0),paid_at:paidAt,expires_at:new Date(paidAt.getTime()+o.validity_days*86400000),failure_code:null}});await refreshMemberBalance(tx,o.creator_id,['paid']);await appendAudit(tx,{category:'finance',action:'shop.order_paid',entityId:id,data:{amount:o.amount,count:o.quantity}});await enqueueOperation(tx,'shop.order_paid',{orderId:id,amount:o.amount,productName:o.name},'shop.order_paid:'+id);},
   cancel:async id=>{await this.db.aiShopOrder.updateMany({where:{id,status:'pending',environment:'bank'},data:{status:'cancelled',failure_code:'DEPOSIT_NOT_RECEIVED'}});},
   refunded:async id=>{await this.db.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM ai_shop_orders WHERE id=${id} FOR UPDATE`;const o=await tx.aiShopOrder.findUniqueOrThrow({where:{id}});if(o.status!=='refunding')return;await tx.aiShopOrder.update({where:{id},data:{status:'refunded',remaining:0,refunded_at:new Date(),locked_until:null}});await appendAudit(tx,{category:'finance',action:'shop.order_refunded',entityId:id,data:{amount:o.refund_amount,count:o.refund_quantity}});});},
   refundRejected:async id=>{await this.db.$transaction(async tx=>{const owner=await tx.aiShopOrder.findUnique({where:{id},select:{creator_id:true}});if(!owner)return;await tx.$queryRaw`SELECT id FROM members WHERE id=${owner.creator_id} FOR UPDATE`;const result=await tx.aiShopOrder.updateMany({where:{id,status:'refunding',environment:'bank'},data:{status:'paid',refund_amount:null,refund_quantity:null,locked_until:null,failure_code:'MANUAL_REFUND_REJECTED'}});if(result.count)await refreshMemberBalance(tx,owner.creator_id,['paid']);},{isolationLevel:'ReadCommitted'});},
  });
 }
 get db(){return this.service.db;}
 private async allowed(member:string){await this.service.member(member);if(!await aiPhotoAllowed(this.db,member))reject(403,'AI_PHOTO_NOT_ALLOWED','AI 사진 편집을 사용할 수 있는 계정만 구매할 수 있어요.');}
 private environment(){return this.provider.configForClient().clientKey.startsWith('test_')?'test':'live';}
 async catalog(member:string){await this.allowed(member);const items=await this.publicCatalog();if(!items.some(p=>p.oncePerMember))return items;
  const bought=new Set((await this.db.aiShopOrder.findMany({where:{creator_id:member,status:{in:OPEN_OR_HELD},product_id:{in:items.filter(p=>p.oncePerMember).map(p=>p.id)}},select:{product_id:true}})).map(o=>o.product_id));
  return items.filter(p=>!p.oncePerMember||!bought.has(p.id));}
 async publicCatalog(){const {enabled}=await portOneCardEnabled(this.db);return (await this.db.aiShopProduct.findMany({where:{deleted_at:null,visible:true},orderBy:{created_at:'desc'},take:100})).map(p=>productView(p,enabled));}
 async orders(member:string){await this.service.member(member);return (await this.db.aiShopOrder.findMany({where:{creator_id:member},orderBy:{created_at:'desc'},take:100})).map(orderView);}
 async order(member:string,id:string){const o=await this.db.aiShopOrder.findFirst({where:{id,creator_id:member}});if(!o)reject(404,'SHOP_ORDER_NOT_FOUND','구매 내역을 찾을 수 없어요.');return o;}
 async create(member:string,input:any){
  await this.allowed(member);
  if(String(input?.requestId||'').startsWith('aisub_'))reject(400,'INVALID_REQUEST','주문 요청을 확인해 주세요.');
  const key=text(input?.requestId,100),productId=String(input?.productId),byBank=input?.method==='bank_transfer';
  return this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT id FROM members WHERE id=${member} FOR UPDATE`;
   const old=await tx.aiShopOrder.findUnique({where:{request_key:key}});
   if(old){
    if(old.creator_id!==member||old.product_id!==productId)reject(409,'REQUEST_CONFLICT','다른 구매 요청입니다.');
    return orderView(old);
   }
   if(![AI_SHOP_TERMS,AI_SHOP_FIRST_TERMS].includes(input?.termsVersion))reject(400,'PAYMENT_TERMS_REQUIRED','구매 조건을 다시 확인해 주세요.');
   // Serialize the accepted quote with catalogue edits and the validity migration until this order is committed.
   await tx.$queryRaw`SELECT id FROM ai_shop_products WHERE id=${productId} FOR SHARE`;
   const p=await tx.aiShopProduct.findUnique({where:{id:productId}});
   if(!p||p.deleted_at||!p.visible||!p.on_sale)reject(409,'PRODUCT_UNAVAILABLE','판매 중인 상품이 아닙니다.');
   if(p.kind==='subscription')reject(409,'SUBSCRIPTION_PRODUCT','구독형 상품은 구독 시작으로 신청해 주세요.');
   if(p.version!==input.version)reject(409,'PRODUCT_CHANGED','상품 조건이 변경되었습니다. 다시 확인해 주세요.');
   if(p.validity_days>AI_SHOP_PACK_MAX_DAYS||p.amount/(p.quantity+(p.bonus_quantity||0))<AI_SHOP_MIN_UNIT_KRW)reject(409,'PRODUCT_UNAVAILABLE','판매 조건을 확인 중인 상품입니다.');
   const accepted=productTerms(p);if(input.termsVersion!==accepted.termsVersion)reject(409,'PAYMENT_TERMS_REQUIRED','구매 조건을 다시 확인해 주세요.');
   if(p.once_per_member&&await tx.aiShopOrder.count({where:{creator_id:member,product_id:p.id,status:{in:OPEN_OR_HELD}}}))reject(409,'FIRST_PACK_PURCHASED','첫구매 특가 상품은 한 번만 살 수 있어요.');
   if(await tx.aiShopOrder.count({where:{creator_id:member,status:{in:['pending','processing']}}})>=5)reject(429,'OPEN_ORDER_LIMIT','진행 중인 구매를 먼저 확인해 주세요.');
   const account=byBank?await this.transfers.requireOpen('default',tx):null;
   if(!byBank&&portOneShopProduct(p)&&!(await portOneCardEnabled(tx)).enabled)reject(409,'CARD_PAYMENT_PAUSED',CARD_PAUSED_MESSAGE);
   const environment=byBank?'bank':portOneShopProduct(p)?'portone':this.environment();
   const o=await tx.aiShopOrder.create({data:{creator_id:member,product_id:p.id,request_key:key,name:p.name,amount:p.amount,quantity:p.quantity,bonus_quantity:p.bonus_quantity||0,validity_days:p.validity_days,terms:JSON.stringify({version:accepted.termsVersion,text:accepted.terms,acceptedAt:new Date().toISOString()}),environment}});
   if(byBank)await this.transfers.open(tx,'ai-shop',o.id,member,o.amount,input,account!,p.name);
   await appendAudit(tx,{category:'finance',action:'shop.order_created',entityId:o.id,data:{amount:o.amount,count:o.quantity}});
   return orderView(o);
  },{isolationLevel:'ReadCommitted'});
 }
 async window(member:string,id:string){const o=await this.order(member,id);
  if(o.environment==='portone'){
   if(o.status!=='pending'||Date.now()-o.created_at.getTime()>1800000)reject(409,'ORDER_UNAVAILABLE','결제할 수 없는 주문입니다.');
   if(!(await portOneCardEnabled(this.db)).enabled)reject(409,'CARD_PAYMENT_PAUSED',CARD_PAUSED_MESSAGE);
   const buyer=await this.db.member.findUniqueOrThrow({where:{id:member},select:{name:true,email:true,phone_number:true}});
   if(devSavedCard())await this.savedCard(member);
   const window=await portOneWindow(o);
   const updated=await this.db.aiShopOrder.updateMany({where:{id,status:'pending'},data:{payment_key:id}});
   if(!updated.count)reject(409,'ORDER_UNAVAILABLE','구매 내역을 확인해 주세요.');
   return {...window,customer:{fullName:buyer.name,email:buyer.email,phoneNumber:buyer.phone_number||undefined}};
  }
  if(o.status!=='pending'||Date.now()-o.created_at.getTime()>1800000||o.environment!==this.environment())reject(409,'ORDER_UNAVAILABLE','결제할 수 없는 주문입니다. 구매 내역을 확인해 주세요.');return{...this.provider.configForClient(),customerKey:(await this.finance.billingConfig(member)).customerKey,orderId:o.id,orderName:o.name,amount:o.amount};}
 /** Development server only: the member's registered development test card (no one-time test channel there). */
 private async savedCard(member:string){const m=await this.db.billingMethod.findFirst({where:{member_id:member,is_default:true,deleted_at:null,unavailable_at:null}});const key=m&&this.provider.decrypt(m.billing_key_encrypted);if(!m||!key!.startsWith(billingPrefix))reject(409,'PAYMENT_METHOD_REQUIRED','결제수단에서 개발 테스트 카드를 등록한 뒤 구매해 주세요.');return{key:key!,customer:m!.customer_key,label:m!.label};}
 private async chargeSavedCard(o:any){const card=await this.savedCard(o.creator_id);const r:any=await this.provider.charge(card.key,card.customer,{id:o.id,amount:o.amount,attempts:0,snapshot:{name:o.name}});if(r?.status==='ABORTED')reject(402,'INICIS_CARD_DECLINED','카드 결제가 승인되지 않았어요.');return{...r,currency:'KRW',paymentKey:o.id};}
 async confirm(member:string,id:string,input:any){const paymentKey=text(input.paymentKey,200);const o=await this.db.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM ai_shop_orders WHERE id=${id} FOR UPDATE`;const row=await tx.aiShopOrder.findFirst({where:{id,creator_id:member}});if(!row)reject(404,'SHOP_ORDER_NOT_FOUND','구매 내역을 찾을 수 없어요.');if(input.orderId!==id||input.amount!==row.amount||(row.environment==='portone'?paymentKey!==id:row.environment!==this.environment())||row.payment_key&&row.payment_key!==paymentKey)reject(400,'PAYMENT_MISMATCH','주문과 결제 정보가 다릅니다.');if(row.status==='paid')return row;if(!['pending','processing'].includes(row.status)||row.locked_until>new Date())reject(409,'PAYMENT_IN_PROGRESS','결제 내역을 확인 중입니다.');if(row.status==='pending'&&row.environment!=='portone'&&Date.now()-row.created_at.getTime()>1800000)reject(409,'ORDER_EXPIRED','주문이 만료되었습니다.');return tx.aiShopOrder.update({where:{id},data:{payment_key:paymentKey,status:'processing',locked_until:new Date(Date.now()+90000)}});});if(o.status==='paid')return orderView(o);try{const found=o.environment==='portone'?await (devSavedCard()?this.chargeSavedCard(o):portOneLookup(o)):await this.provider.lookup(id),result=o.environment==='portone'||found?.status==='DONE'?found:await this.provider.confirm(paymentKey,{id,amount:o.amount,attempts:0});await this.apply(id,result);const done=await this.order(member,id);
   // 2026-11-21 user request: X Conversion API purchase once the order is paid (order id dedups retries).
   if(done.status==='paid'){const m=await this.db.member.findUnique({where:{id:member},select:{email:true}});if(m?.email)void sendXConversion({eventId:X_EVENT_PURCHASE,conversionId:'shop-'+id,email:m.email,eventSourceUrl:'https://crefans.com/service/studio'});}
   return orderView(done);}catch(e){await this.db.aiShopOrder.updateMany({where:{id,status:'processing'},data:{locked_until:null,failure_code:e?.getResponse?.()?.code||'PAYMENT_UNCERTAIN'}});throw e;}}
 async apply(id:string,r:any){const first=await this.db.aiShopOrder.findUniqueOrThrow({where:{id}});if(r?.orderId!==id||r.totalAmount!==first.amount||r.currency!=='KRW'||r.paymentKey!==first.payment_key||!acceptedPaymentMethod(r))reject(502,'PAYMENT_MISMATCH','결제 정보를 확인해야 합니다.');await this.db.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM members WHERE id=${first.creator_id} FOR UPDATE`;await tx.$queryRaw`SELECT id FROM ai_shop_orders WHERE id=${id} FOR UPDATE`;const o=await tx.aiShopOrder.findUniqueOrThrow({where:{id}});if(r.status==='DONE'&&r.balanceAmount===o.amount&&(o.status==='processing'||o.environment==='portone'&&['pending','failed'].includes(o.status))){const paidAt=new Date(r.approvedAt);if(!Number.isFinite(paidAt.getTime()))reject(502,'PAYMENT_MISMATCH','결제 일시를 확인해야 합니다.');await tx.aiShopOrder.update({where:{id},data:{status:'paid',remaining:o.quantity+(o.bonus_quantity||0),paid_at:paidAt,expires_at:new Date(paidAt.getTime()+o.validity_days*86400000),locked_until:null,failure_code:null}});await refreshMemberBalance(tx,o.creator_id,['paid']);await appendAudit(tx,{category:'finance',action:'shop.order_paid',entityId:id,data:{amount:o.amount,count:o.quantity}});await enqueueOperation(tx,'shop.order_paid',{orderId:id,amount:o.amount,productName:o.name},'shop.order_paid:'+id);}else if(o.status==='refunding'&&['CANCELED','PARTIAL_CANCELED'].includes(r.status)&&r.balanceAmount===o.amount-o.refund_amount){await tx.aiShopOrder.update({where:{id},data:{status:'refunded',remaining:0,refunded_at:new Date(),locked_until:null}});await appendAudit(tx,{category:'finance',action:'shop.order_refunded',entityId:id,data:{amount:o.refund_amount,count:o.refund_quantity}});}else if(o.status==='paid'&&['CANCELED','PARTIAL_CANCELED'].includes(r.status)){await tx.aiShopOrder.update({where:{id},data:{status:'review',locked_until:null,failure_code:'EXTERNAL_CANCEL'}});await refreshMemberBalance(tx,o.creator_id,['paid']);await appendAudit(tx,{category:'finance',action:'shop.external_cancel',entityId:id,data:{amount:o.amount,status:'review'}});}else if(o.status==='processing'&&['ABORTED','EXPIRED'].includes(r.status)&&!r.approvedAt){await tx.aiShopOrder.update({where:{id},data:{status:'failed',locked_until:null}});}else if(o.status==='paid'&&r.status==='DONE'&&r.balanceAmount!==o.amount)reject(502,'PAYMENT_MISMATCH','결제 잔액을 확인해야 합니다.');else if(!['paid','refunded','review'].includes(o.status))reject(503,'PAYMENT_UNCERTAIN','결제 결과를 확인 중입니다. 같은 주문으로 확인해 주세요.');});}
 async refund(member:string,id:string,input?:any){const first=await this.order(member,id);if(String(first.request_key||'').startsWith('aisub_'))reject(409,'SUBSCRIPTION_ORDER','구독형 이용권은 구독 관리에서 환불해 주세요.');if(first.environment==='bank')return this.bankRefund(member,id,input);const o=await this.db.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM members WHERE id=${member} FOR UPDATE`;await tx.$queryRaw`SELECT id FROM ai_shop_orders WHERE id=${id} FOR UPDATE`;const row=await tx.aiShopOrder.findUniqueOrThrow({where:{id}});if(row.status==='refunded')return row;if(row.status==='refunding'){if(row.locked_until>new Date())reject(409,'REFUND_IN_PROGRESS','환불 결과를 확인 중입니다.');return tx.aiShopOrder.update({where:{id},data:{locked_until:new Date(Date.now()+90000)}});}if(row.status!=='paid'||row.remaining<=0)reject(409,'NO_REFUNDABLE_USES','환불할 잔여 횟수가 없습니다.');if(await tx.aiShopUse.count({where:{order_id:id,status:'reserved'}}))reject(409,'GENERATION_IN_PROGRESS','사진 생성이 끝난 뒤 환불해 주세요.');const due=refundOrReject(row);const reserved=await tx.aiShopOrder.update({where:{id},data:{status:'refunding',refund_quantity:due.quantity,refund_amount:due.amount,locked_until:new Date(Date.now()+90000)}});await refreshMemberBalance(tx,member,['paid']);return reserved;});if(o.status==='refunded')return orderView(o);if(o.environment!=='portone'&&o.environment!==this.environment())reject(409,'PAYMENT_ENVIRONMENT_MISMATCH','결제 환경이 달라 운영자 확인이 필요합니다.');try{const found=o.environment==='portone'?await portOneLookup(o):await this.provider.lookup(id);if(found&&['CANCELED','PARTIAL_CANCELED'].includes(found.status))await this.apply(id,found);else await this.apply(id,o.environment==='portone'?await portOneRefund(o):await this.provider.cancel(o.payment_key,'AI 횟수권 잔여 횟수 환불','shop-refund-'+id,o.refund_amount));return orderView(await this.order(member,id));}catch(e){await this.db.aiShopOrder.updateMany({where:{id,status:'refunding'},data:{locked_until:null,failure_code:'REFUND_UNCERTAIN'}});throw e;}}
 // Bank-transfer orders: the unused uses are refunded by account transfer (operator, 3 business days); uses stop at the request.
 private async bankRefund(member:string,id:string,input:any){await this.db.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM members WHERE id=${member} FOR UPDATE`;await tx.$queryRaw`SELECT id FROM ai_shop_orders WHERE id=${id} FOR UPDATE`;const row=await tx.aiShopOrder.findUniqueOrThrow({where:{id}});if(['refunding','refunded'].includes(row.status))return;if(row.status!=='paid'||row.remaining<=0)reject(409,'NO_REFUNDABLE_USES','환불할 잔여 횟수가 없습니다.');if(await tx.aiShopUse.count({where:{order_id:id,status:'reserved'}}))reject(409,'GENERATION_IN_PROGRESS','사진 생성이 끝난 뒤 환불해 주세요.');
  const {quantity,amount}=refundOrReject(row);await tx.aiShopOrder.update({where:{id},data:{status:'refunding',refund_quantity:quantity,refund_amount:amount}});await refreshMemberBalance(tx,member,['paid']);await this.transfers.openRefund(tx,'ai-shop',id,id,member,amount,input?.refundAccount,member);});
  return orderView(await this.order(member,id));}
 async reconcile(){
  // Reconcile opened windows even if the browser never returns from the card issuer.
  const opened=await this.db.aiShopOrder.findMany({where:{environment:'portone',payment_key:{not:null},status:{in:['pending','failed']},created_at:{gt:new Date(Date.now()-7*86400000)}},orderBy:{updated_at:'asc'},take:30});
  for(const o of opened){
   try{const r=await portOneLookup(o);if(r.status==='DONE')await this.apply(o.id,r);}
   catch{/* A missing or incomplete provider result cannot grant uses. */}
   await this.db.aiShopOrder.updateMany({where:{id:o.id,status:{in:['pending','failed']}},data:{updated_at:new Date(),...(Date.now()-o.created_at.getTime()>1800000?{status:'failed',failure_code:'ORDER_EXPIRED'}:{})}});
  }
  const rows=await this.db.aiShopOrder.findMany({where:{OR:[{status:{in:['processing','refunding']},OR:[{locked_until:null},{locked_until:{lt:new Date()}}]},{status:'paid',updated_at:{lt:new Date(Date.now()-3600000)}}]},take:30,orderBy:{updated_at:'asc'}});for(const o of rows){try{if(o.environment!=='portone'&&o.environment!==this.environment())continue;if(o.status==='refunding')await this.refund(o.creator_id,o.id);else{const r=o.environment==='portone'?await portOneLookup(o):await this.provider.lookup(o.id);if(r){await this.apply(o.id,r);await this.db.aiShopOrder.update({where:{id:o.id},data:{updated_at:new Date()}});}}}catch{/* Keep unknown outcomes for the next reconciliation and console. */}}const abandoned=await this.db.aiShopUse.findMany({where:{status:'reserved',OR:[{request_id:null},{NOT:{request_id:{startsWith:'video-'}}}],created_at:{lt:new Date(Date.now()-3600000)}},take:30});for(const u of abandoned)await finishPaidPhoto(this.db,u.id,false);await this.db.aiShopOrder.updateMany({where:{status:'pending',payment_key:null,environment:{not:'bank'},created_at:{lt:new Date(Date.now()-1800000)}},data:{status:'failed',failure_code:'ORDER_EXPIRED'}});}
}
