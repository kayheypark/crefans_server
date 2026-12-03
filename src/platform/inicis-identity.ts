import {developmentStore,identityTestChannel,devBillingEnabled} from './portone-dev-billing';
import {ConfigService} from '@nestjs/config';
import {dateOnly,reject} from './http';

export const kcpChannelKey=(config:ConfigService)=>config.get<string>(config.get('APP_ENV')==='devbox'?'PORTONE_DEV_KCP_IDENTITY_CHANNEL_KEY':'PORTONE_KCP_IDENTITY_CHANNEL_KEY')?.trim();
export const kcpIdentityId=(attemptId:string)=>'kcp'+attemptId.replace(/-/g,'');

export function identityChannel(config:ConfigService){
 const dev=config.get('APP_ENV')==='devbox';
 const kcpKey=kcpChannelKey(config);
 if(kcpKey){
  const storeId=dev?developmentStore:config.get<string>('PORTONE_IDENTITY_STORE_ID');
  const secret=config.get<string>(dev?'PORTONE_DEV_API_SECRET':'PORTONE_API_SECRET');
  if(!storeId||!secret)reject(503,'PASS_NOT_CONFIGURED','KCP 본인확인 설정을 확인해 주세요.');
  return {storeId,channelKey:kcpKey,secret,type:dev?'TEST':'LIVE',provider:'KCP_V2'};
 }
 if(devBillingEnabled(config))return {storeId:developmentStore,channelKey:identityTestChannel,secret:config.get<string>('PORTONE_DEV_API_SECRET'),type:'TEST',provider:'INICIS_UNIFIED'};
 const channelKey=config.get<string>('PORTONE_IDENTITY_CHANNEL_KEY');
 if(!channelKey)return null;
 const storeId=config.get<string>('PORTONE_IDENTITY_STORE_ID'),secret=config.get<string>('PORTONE_API_SECRET');
 if(!storeId||!secret)reject(503,'PASS_NOT_CONFIGURED','이니시스 본인확인 설정을 확인해 주세요.');
 return {storeId,channelKey,secret,type:'LIVE',provider:'INICIS_UNIFIED'};
}

export async function lookupPortOneIdentity(config:ConfigService,id:string,now=new Date()){
 const channel=identityChannel(config);
 if(!channel)reject(503,'PASS_NOT_CONFIGURED','이니시스 본인확인 설정을 확인해 주세요.');
 const url=new URL('/identity-verifications/'+encodeURIComponent(id),'https://api.portone.io');
 url.searchParams.set('storeId',channel.storeId);
 let record;
 try{
  const response=await fetch(url,{headers:{Authorization:'PortOne '+channel.secret},redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error();
  record=await response.json();
 }catch{reject(503,'IDENTITY_PROVIDER_UNAVAILABLE','본인확인 결과를 조회할 수 없어요. 잠시 후 다시 시도해 주세요.');}
 if(record?.id!==id||record.status!=='VERIFIED'||record.channel?.key!==channel.channelKey||
    record.channel.pgProvider!==channel.provider||record.channel.type!==channel.type)
  reject(403,'IDENTITY_FAILED','본인확인 결과가 요청과 일치하지 않습니다.');
 const customer=record.verifiedCustomer;
 const birth=customer?.birthDate;
 if(typeof customer?.ci!=='string'||!customer.ci.trim()||typeof customer.name!=='string'||!customer.name.trim()||
    typeof birth!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(birth))
  reject(403,'IDENTITY_DATA_MISSING','인증기관에서 필요한 본인확인 정보를 제공하지 않았어요.');
 const birthday=new Date(birth+'T00:00:00Z');
 if(!Number.isFinite(+birthday)||birthday.toISOString().slice(0,10)!==birth||birth>dateOnly(now))
  reject(403,'IDENTITY_FAILED','생년월일을 확인할 수 없습니다.');
 birthday.setUTCFullYear(birthday.getUTCFullYear()+19);
 return {identity:customer.ci,name:customer.name,phoneNumber:customer.phoneNumber,adultVerified:birthday.toISOString().slice(0,10)<=dateOnly(now)};
}
