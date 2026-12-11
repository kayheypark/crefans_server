// 2026-12-11 user request ("쿠팡 관련 배너를 클릭한 경우에도 텔레그램 알림, 분류 구분"): every Coupang click is sent to the
// operations Telegram at once, labelled by where it happened. Same rules as the share alert (allow-listed labels, rate limit,
// bots skipped, 200 a day then one cap notice). Nothing about the visitor is stored beyond what every alert keeps (client IP).
import {kstDay} from './ai-preset-usage';
import {funnelRateLimit,isBotAgent} from './funnel-stats';
import {reject} from './http';
import {requestContext} from './request-context';

export const COUPANG_WHERE={guide:'+1 안내 쿠팡 버튼',result:'사진 결과 하단 쿠팡 의상 링크',banner:'쿠팡 다이나믹 배너'} as const;
const DAILY_CAP=200;
const device=(ua:string)=>/Mobi|Android|iPhone|iPad|iPod/i.test(ua)?'모바일':'데스크톱';
const kstTime=(d:Date)=>new Date(+d+9*3600000).toISOString().slice(0,16).replace('T',' ');

/** Validates, rate-limits and queues the 쿠팡 클릭 Telegram alert. The response never waits for Telegram. */
export async function reportCoupangClick(db:any,operations:{record:Function},input:any,userAgent:unknown,now=new Date()){
 const where=input?.where;
 if(!input||typeof input!=='object'||Object.keys(input).some(k=>k!=='where')||typeof where!=='string'||!Object.prototype.hasOwnProperty.call(COUPANG_WHERE,where))reject(400,'INVALID_COUPANG_CLICK','알 수 없는 쿠팡 클릭 기록이에요.');
 if(!funnelRateLimit(requestContext.getStore()?.ip))reject(429,'RATE_LIMITED','잠시 후 다시 시도해주세요.');
 if(isBotAgent(userAgent))return{recorded:false};
 try{
  const day=kstDay(now),start=new Date(+day-9*3600000),sent=await db.platformOperationalEvent.count({where:{type:'coupang.clicked',created_at:{gte:start}}});
  if(sent>=DAILY_CAP){await operations.record('coupang.cap',{limit:DAILY_CAP},`coupang.cap:${day.toISOString().slice(0,10)}`,{omitIp:true});return{recorded:false};}
  await operations.record('coupang.clicked',{'시각(KST)':kstTime(now),'분류':COUPANG_WHERE[where as keyof typeof COUPANG_WHERE],'기기':device(String(userAgent)),'오늘 쿠팡 클릭':sent+1});
  return{recorded:true};
 }catch{console.error(JSON.stringify({event:'coupang.alert_failed'}));return{recorded:false};}
}
