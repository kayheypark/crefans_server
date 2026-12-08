import {reject} from './http';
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
// 2026-12-08 user decision: the development server takes card payments through a PortOne test channel (KG이니시스 INIpayTest,
// same store) set in PORTONE_DEV_SHOP_CHANNEL_KEY with PORTONE_DEV_API_SECRET; production keeps the live channel below.
const live = {channelKey:'channel-key-f8aa24a4-473f-410e-ae42-4a6d88690759',merchantId:'MOI9447864',type:undefined as string|undefined};
function channel() {
  const devKey=process.env.PORTONE_DEV_SHOP_CHANNEL_KEY?.trim(),devSecret=process.env.PORTONE_DEV_API_SECRET;
  if (process.env.APP_ENV==='devbox') return devKey&&devSecret?{channelKey:devKey,merchantId:'INIpayTest',type:'TEST',secret:devSecret}:null;
  return process.env.PORTONE_API_SECRET?{...live,secret:process.env.PORTONE_API_SECRET}:null;
}
export const portOneShopProduct = (product:{kind:string}) =>
  product.kind === 'pack' && Boolean(channel());

async function request(id:string, suffix='', body?:Record<string,unknown>) {
  const secret=channel()?.secret;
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
  await request(o.id,'/pre-register',{totalAmount:o.amount,currency:'KRW'});
  return {provider:'portone',storeId,channelKey:channel()!.channelKey,orderId:o.id,orderName:o.name,amount:o.amount};
}
export async function portOneLookup(o:{id:string;amount:number}){
  const p=await (await request(o.id)).json(),c=channel()!;
  if(p.id!==o.id||p.storeId!==storeId||p.channel?.key!==c.channelKey||p.channel?.pgProvider!=='INICIS_V2'||
    p.channel?.pgMerchantId!==c.merchantId||(c.type&&p.channel?.type!==c.type)||p.currency!=='KRW'||p.amount?.total!==o.amount||
    p.method?.type!=='PaymentMethodCard'||!Number.isSafeInteger(p.amount.cancelled)||p.amount.cancelled<0||p.amount.cancelled>o.amount)
    reject(503,'PAYMENT_UNCERTAIN','주문과 결제 정보를 확인 중입니다.');
  const status=({PAID:'DONE',CANCELLED:'CANCELED',PARTIAL_CANCELLED:'PARTIAL_CANCELED',FAILED:'ABORTED'} as Record<string,string>)[p.status];
  return {status,orderId:p.id,paymentKey:p.id,approvedAt:p.paidAt,currency:p.currency,
    totalAmount:o.amount,balanceAmount:o.amount-p.amount.cancelled,method:'카드'};
}
export async function portOneRefund(o:{id:string;amount:number;refund_amount:number}){
  await request(o.id,'/cancel',{reason:'AI 이용권 잔여 횟수 환불',amount:o.refund_amount,currentCancellableAmount:o.amount});
  return portOneLookup(o);
}
