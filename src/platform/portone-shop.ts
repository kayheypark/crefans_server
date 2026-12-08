import {reject} from './http';
import {billingChannel,lookupBillingPayment,refundBillingPart} from './portone-dev-billing';
import {appendAudit,auditChange} from './audit';

// 2026-12-02 user decision (re-confirmed 12-06): an operator switch in the console stops new PortOne card payments at once.
// It is on unless an operator turned it off (production has taken PortOne card payments since 2026-11-24). Off: the catalogue
// stops offering the card, new card orders and payment windows are refused; confirming, checking and refunding existing
// orders keep working, so a payment already made is never stranded.
export const portOneCardKey='portone-card-enabled';
export async function portOneCardEnabled(db:any){
 const setting=await db.platformSetting.findUnique({where:{key:portOneCardKey},select:{value:true}});
 return {enabled:setting?.value!==false};
}
export async function setPortOneCardEnabled(db:any,admin:any,enabled:unknown){
 if(typeof enabled!=='boolean')reject(400,'INVALID_INPUT','사용 여부를 확인해 주세요.');
 return db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT 1 FROM platform_settings WHERE \`key\`=${portOneCardKey} FOR UPDATE`;
  const before=await portOneCardEnabled(tx);
  await tx.platformSetting.upsert({where:{key:portOneCardKey},create:{key:portOneCardKey,value:enabled,updated_by:admin.id},update:{value:enabled,updated_by:admin.id}});
  await appendAudit(tx,{category:'admin',action:'admin.portone_card_changed',entityId:portOneCardKey,data:{adminId:admin.id,...auditChange(before,{enabled})}});
  return {enabled};
 });
}
export const CARD_PAUSED_MESSAGE='지금은 카드 결제를 잠시 멈췄어요. 무통장입금으로 구매해 주세요.';

const storeId = 'store-28da80c7-42d0-431b-aed4-6a84483ede0e';
const channelKey = 'channel-key-f8aa24a4-473f-410e-ae42-4a6d88690759';
// 2026-12-08 user decision: the development server has no one-time test channel, so its card orders are charged to the member's
// registered development test card (KG이니시스 INIBillTst billing channel) and refunded through it. Never the live channel there.
export const devSavedCard = () => process.env.APP_ENV==='devbox' && Boolean(process.env.PORTONE_DEV_API_SECRET);
const devConfig = {get:(k:string)=>process.env[k]} as any;
export const portOneShopProduct = (product:{kind:string}) =>
  product.kind === 'pack' && (process.env.APP_ENV==='devbox' ? devSavedCard() : Boolean(process.env.PORTONE_API_SECRET));

async function request(id:string, suffix='', body?:Record<string,unknown>) {
  const secret=process.env.PORTONE_API_SECRET;
  if (!secret) reject(503,'PAYMENT_CONFIGURATION_ERROR','결제 서버 설정을 확인해주세요.');
  const url=new URL('/payments/'+encodeURIComponent(id)+suffix,'https://api.portone.io');
  if (!body) url.searchParams.set('storeId',storeId);
  const res=await fetch(url,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{Authorization:'PortOne '+secret,'Content-Type':'application/json'},
    ...(body?{body:JSON.stringify({storeId,...body})}:{})});
  if (!res.ok) reject(503,'PAYMENT_UNCERTAIN','결제 결과를 확인 중입니다. 같은 주문으로 다시 확인해주세요.');
  return res;
}
export async function portOneWindow(o:{id:string;name:string;amount:number}){
  if (process.env.APP_ENV==='devbox') return {provider:'portone-dev-saved',storeId,channelKey:billingChannel,orderId:o.id,orderName:o.name,amount:o.amount};
  await request(o.id,'/pre-register',{totalAmount:o.amount,currency:'KRW'});
  return {provider:'portone',storeId,channelKey,orderId:o.id,orderName:o.name,amount:o.amount};
}
export async function portOneLookup(o:{id:string;amount:number}){
  if (process.env.APP_ENV==='devbox') {
    const r=await lookupBillingPayment(devConfig,o.id,o.amount);
    if (!r) reject(503,'PAYMENT_UNCERTAIN','결제 결과를 확인 중입니다. 같은 주문으로 다시 확인해주세요.');
    return {...r!,currency:'KRW',paymentKey:o.id};
  }
  const p=await (await request(o.id)).json();
  if(p.id!==o.id||p.storeId!==storeId||p.channel?.key!==channelKey||p.channel?.pgProvider!=='INICIS_V2'||
    p.channel?.pgMerchantId!=='MOI9447864'||p.currency!=='KRW'||p.amount?.total!==o.amount||
    p.method?.type!=='PaymentMethodCard'||!Number.isSafeInteger(p.amount.cancelled)||p.amount.cancelled<0||p.amount.cancelled>o.amount)
    reject(503,'PAYMENT_UNCERTAIN','주문과 결제 정보를 확인 중입니다.');
  const status=({PAID:'DONE',CANCELLED:'CANCELED',PARTIAL_CANCELLED:'PARTIAL_CANCELED',FAILED:'ABORTED'} as Record<string,string>)[p.status];
  return {status,orderId:p.id,paymentKey:p.id,approvedAt:p.paidAt,currency:p.currency,
    totalAmount:o.amount,balanceAmount:o.amount-p.amount.cancelled,method:'카드'};
}
export async function portOneRefund(o:{id:string;amount:number;refund_amount:number}){
  if (process.env.APP_ENV==='devbox') { await refundBillingPart(devConfig,o.id,o.amount,o.refund_amount,'AI 이용권 잔여 횟수 환불'); return portOneLookup(o); }
  await request(o.id,'/cancel',{reason:'AI 이용권 잔여 횟수 환불',amount:o.refund_amount,currentCancellableAmount:o.amount});
  return portOneLookup(o);
}
