import {ConfigService} from '@nestjs/config';
import {reject} from './http';

// Public identifiers of the development channels. A shared store also has live channels.
export const developmentStore = 'store-28da80c7-42d0-431b-aed4-6a84483ede0e';
export const billingChannel = 'channel-key-824e2871-b594-4e05-a742-d9ea55398daa';
export const identityTestChannel = 'channel-key-16c44c85-0b33-4029-825a-7c1fbca7371a';
export const billingPrefix = 'portone-dev:';
export const devBillingEnabled = (config:ConfigService) =>
  config.get('APP_ENV') === 'devbox' && Boolean(config.get('PORTONE_DEV_API_SECRET'));
const isTestChannel = (channel:any) => channel?.key === billingChannel && channel.type === 'TEST' &&
  channel.pgProvider === 'INICIS_V2' && channel.pgMerchantId === 'INIBillTst';

async function request(config:ConfigService, path:string, method='GET', body?:object, allowMissing=false) {
  if (!devBillingEnabled(config)) reject(503,'PAYMENT_CONFIGURATION_ERROR','개발 결제 설정을 확인해주세요.');
  const url = new URL(path,'https://api.portone.io');
  if (!body) url.searchParams.set('storeId',developmentStore);
  let response:Response;
  try {
    response = await fetch(url,{method,redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{Authorization:'PortOne '+config.get('PORTONE_DEV_API_SECRET'),'Content-Type':'application/json'},
      ...(body ? {body:JSON.stringify({...body,storeId:developmentStore})} : {})});
    const value = await response.json();
    if (response.ok) return value;
    if (allowMissing && response.status===404 && value.type==='PAYMENT_NOT_FOUND') return null;
  } catch {}
  reject(503,'PAYMENT_UNCERTAIN','결제사 처리 결과를 확인할 수 없습니다. 같은 요청으로 다시 확인해주세요.');
}

export async function verifyBillingKey(config:ConfigService,key:string,customer:string,issueId:string) {
  const record = await request(config,'/billing-keys/'+encodeURIComponent(key));
  if(record.status!=='ISSUED'||record.billingKey!==key||record.storeId!==developmentStore||
     record.issueId!==issueId||record.customer?.id!==customer||record.channels?.length!==1||
     !isTestChannel(record.channels[0])||record.methods?.[0]?.type!=='BillingKeyPaymentMethodCard')
    reject(400,'PAYMENT_FAILED','요청과 일치하는 테스트 카드를 확인할 수 없습니다.');
  return {billingKey:billingPrefix+key,customerKey:customer,cardNumber:record.methods[0].card?.number};
}

export async function lookupBillingPayment(config:ConfigService,id:string,amount:number) {
  const paymentId='cf-dev-'+id;
  const p=await request(config,'/payments/'+encodeURIComponent(paymentId),'GET',undefined,true);
  if(!p)return null;
  if(p.id!==paymentId||p.storeId!==developmentStore||!isTestChannel(p.channel)||p.currency!=='KRW'||
     p.amount?.total!==amount||p.method?.type!=='PaymentMethodCard'||!Number.isSafeInteger(p.amount.cancelled)||
     p.amount.cancelled<0||p.amount.cancelled>amount)reject(503,'PAYMENT_UNCERTAIN','결제 정보가 일치하지 않습니다.');
  const status=({PAID:'DONE',FAILED:'ABORTED',CANCELLED:'CANCELED',PARTIAL_CANCELLED:'PARTIAL_CANCELED'} as Record<string,string>)[p.status];
  return {status,approvedAt:p.paidAt,orderId:id,paymentKey:billingPrefix+id,totalAmount:amount,balanceAmount:amount-p.amount.cancelled,method:'카드'};
}

export async function chargeBilling(config:ConfigService,key:string,customer:string,id:string,order:any) {
  try{await request(config,'/payments/'+encodeURIComponent('cf-dev-'+id)+'/billing-key','POST',{
    channelKey:billingChannel,billingKey:key,customer:{id:customer},orderName:String(order.snapshot.name).slice(0,100),
    currency:'KRW',amount:{total:order.amount}});}catch(error){
    const found=await lookupBillingPayment(config,id,order.amount);
    if(found)return found;
    throw error;
  }
  return lookupBillingPayment(config,id,order.amount);
}
export async function refundBilling(config:ConfigService,id:string,amount:number,reason:string) {
  const payment=await lookupBillingPayment(config,id,amount);
  if(payment?.status==='CANCELED')return payment;
  if(payment?.status!=='DONE')reject(503,'PAYMENT_UNCERTAIN','승인된 개발 결제가 필요합니다.');
  await request(config,'/payments/'+encodeURIComponent('cf-dev-'+id)+'/cancel','POST',{reason,amount,currentCancellableAmount:amount});
  return lookupBillingPayment(config,id,amount);
}
export async function revokeBilling(config:ConfigService,key:string){
  const path='/billing-keys/'+encodeURIComponent(key);
  const record=await request(config,path);
  if(record.storeId!==developmentStore||record.billingKey!==key||record.channels?.length!==1||!isTestChannel(record.channels[0]))
    reject(503,'PAYMENT_UNCERTAIN','테스트 카드 정보를 확인해주세요.');
  if(record.status!=='DELETED')await request(config,path,'DELETE');
}

export async function refundBillingPart(config:ConfigService,id:string,total:number,amount:number,reason:string) {
  const payment=await lookupBillingPayment(config,id,total);
  if(!payment||amount<=0||amount>total)reject(503,'BILLING_UNCERTAIN','결제 확인이 필요합니다.');
  if(payment.balanceAmount===total-amount && ['CANCELED','PARTIAL_CANCELED'].includes(payment.status))return;
  if(payment.status!=='DONE'||payment.balanceAmount!==total)reject(503,'BILLING_UNCERTAIN','취소 가능 금액을 확인해주세요.');
  await request(config,'/payments/'+encodeURIComponent('cf-dev-'+id)+'/cancel','POST',{reason,amount,currentCancellableAmount:total});
  const result=await lookupBillingPayment(config,id,total);
  if(!result||result.balanceAmount!==total-amount||!['CANCELED','PARTIAL_CANCELED'].includes(result.status))
    reject(503,'BILLING_UNCERTAIN','취소 결과를 확인해주세요.');
}
