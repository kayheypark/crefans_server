// 2026-11-18 user decision ("방법 1 서버 집계"): count how many visits reach each step of the AI photo trial funnel.
// Aggregate only — KST day, step key, count. No member, guest id, IP, cookie or user agent is stored, so it is not personal data.
// Server steps are counted where they happen; the browser may only report the three view steps below (once per tab session, approximate).
import {createHash} from 'node:crypto';
import {kstDay} from './ai-preset-usage';
import {reject} from './http';
import {appendAudit,auditChange} from './audit';
import {requestContext} from './request-context';
import {recordLandingUtm} from './landing-utm';

export const FUNNEL_STEPS=[
 ['landing_view','AI 사진 랜딩 방문'],
 ['home_view','홈 방문'],
 ['shared_result_view','공유 결과 열람'],
 ['shared_result_create','공유 결과에서 나도 만들어보기'],
 ['landing_view_result_share','AI 사진 결과 공유 링크 방문'],
 ['guest_consent_view','체험 동의 화면'],
 ['guest_consent_agreed','체험 동의 완료'],
 ['ai_started_guest','AI 생성 시작(비회원)'],
 ['ai_started_member','AI 생성 시작(회원)'],
 ['ai_succeeded_guest','AI 생성 성공(비회원)'],
 ['ai_succeeded_member','AI 생성 성공(회원)'],
 ['caption_written','글 자동 작성'],
 ['post_published_guest','게시(비회원)'],
 ['post_published_member','게시(회원)'],
 ['signup_view','회원가입 화면'],
 ['signup_completed','회원가입 완료'],
] as const;
export type FunnelStep=typeof FUNNEL_STEPS[number][0];
/** Only these may come from the browser; every other step is counted by the server itself. */
// 2026-12-10 user request (홈 방문 알림): home_view = the tab's first page is the home feed (/ redirects there).
export const CLIENT_FUNNEL_STEPS=new Set<string>(['shared_result_view','shared_result_create','landing_view','home_view','guest_consent_view','signup_view']);
const SOURCE_STEPS=new Set(['landing_view','home_view']);
const KEYS=new Set<string>(FUNNEL_STEPS.map(([key])=>key));

/** Never throws: a counting failure must not change the request it rides on. */
export async function recordFunnelStep(db:any,step:FunnelStep,now=new Date()){
 if(!KEYS.has(step))return false;
 try{await db.$executeRaw`INSERT INTO funnel_step_daily (day,step,count) VALUES (${kstDay(now)},${step},1) ON DUPLICATE KEY UPDATE count=count+1`;return true;}
 catch{console.error(JSON.stringify({event:'funnel.record_failed'}));return false;}
}

// In-process limit per client IP. The IP is hashed only as a Map key for the current minute and is never written anywhere.
const WINDOW_MS=60000,PER_WINDOW=30,MAX_KEYS=20000;
let bucket={window:0,counts:new Map<string,number>()};
export function funnelRateLimit(ip:string|undefined,now=Date.now()){
 const window=Math.floor(now/WINDOW_MS);if(bucket.window!==window||bucket.counts.size>MAX_KEYS)bucket={window,counts:new Map()};
 const key=createHash('sha256').update(ip||'unknown').digest('hex').slice(0,32),count=(bucket.counts.get(key)||0)+1;bucket.counts.set(key,count);
 return count<=PER_WINDOW;
}

// 2026-11-18 user decision (랜딩 방문 텔레그램 알림): landing_view may also carry the external referrer host and utm_source.
// Anything that fails the pattern is silently dropped (the count still happens); other fields stay a 400.
// 2026-11-18 user decision (당근 캠페인): utmMedium and utmCampaign follow the same rule so the alert shows the campaign.
// 2026-11-18 user decision (당근 광고 3개): utmContent tells the ads of one campaign apart; same rule.
const OPTIONAL_FIELDS=new Set(['referrerHost','utmSource','utmMedium','utmCampaign','utmContent']),HOST=/^[a-z0-9.-]{1,253}$/,UTM=/^[A-Za-z0-9_.-]{1,40}$/;
type LandingSource={referrerHost?:string;utmSource?:string;utmMedium?:string;utmCampaign?:string;utmContent?:string};
const utm=(value:unknown)=>typeof value==='string'&&UTM.test(value)?value:undefined;
export function landingSource(input:any):LandingSource{
 return{referrerHost:typeof input?.referrerHost==='string'&&HOST.test(input.referrerHost)?input.referrerHost:undefined,utmSource:utm(input?.utmSource),utmMedium:utm(input?.utmMedium),utmCampaign:utm(input?.utmCampaign),utmContent:utm(input?.utmContent)};
}
// Readable names for the sources the operator uses in links (2026-11-18). Unknown sources show the raw value only.
// 2026-11-22 user request: visits through a shared AI result link (/s adds utm_source=crefans_share) are named in the alert.
const SOURCE_NAMES:Record<string,string>={daangn:'당근',x:'X',instagram:'인스타그램',crefans_share:'공유받은 링크',chatgpt:'챗지피티','chatgpt.com':'챗지피티'};
// 2026-12-11 user request: ChatGPT visits are named 챗지피티 first, like 인스타그램 — the ad (utm_source=chatgpt), ChatGPT's own
// utm_source=chatgpt.com, or no UTM but a ChatGPT referrer (web chatgpt.com / chat.openai.com, Android app com.openai.chatgpt).
const CHATGPT_HOSTS=new Set(['chatgpt.com','chat.openai.com','com.openai.chatgpt']);
/** 2026-11-20 (AI 사진 체험 관리 유입 경로): the first page of the visit as a key, e.g. /service/landing-x → service:landing-x. */
export function landingPathKey(value:unknown){return typeof value==='string'&&/^\/[a-z0-9/_-]{0,120}$/.test(value)?value.replace(/^\/+|\/+$/g,'').replace(/\//g,':')||'root':undefined;}
export function landingFrom(source:LandingSource){
 const name=(source.utmSource?SOURCE_NAMES[source.utmSource.toLowerCase()]:undefined)??(source.referrerHost&&CHATGPT_HOSTS.has(source.referrerHost)?'챗지피티':undefined);
 return[name,source.referrerHost,...(['utmSource','utmMedium','utmCampaign','utmContent'] as const).map(key=>source[key]?`utm_${key.slice(3).toLowerCase()}=${source[key]}`:undefined)].filter(Boolean).join(' · ')||'직접 방문 또는 알 수 없음';
}

// Alert limits (2026-11-18 user decision "같은 아이피알림도 계속 알려줘": no per-IP quiet window):
// at most N landing alerts per KST day; the Nth is followed by one cap alert and then counting only. Obvious bots are skipped.
// 2026-11-21 user decision: N is set in the operations console (platform_settings key below, presets 100…1000 plus free input);
// without a stored value it stays 500 (2026-11-20 decision, was 100).
export const LANDING_ALERT_CAP_SETTING='alerts.landing_daily_cap',LANDING_ALERT_CAP_DEFAULT=500,LANDING_ALERT_CAP_MIN=1,LANDING_ALERT_CAP_MAX=10000;
export const LANDING_ALERT_CAP_PRESETS=[100,200,300,400,500,600,700,800,900,1000];
const validCap=(value:unknown)=>typeof value==='number'&&Number.isInteger(value)&&value>=LANDING_ALERT_CAP_MIN&&value<=LANDING_ALERT_CAP_MAX;
export async function landingAlertCap(db:any):Promise<number>{const row=await db.platformSetting?.findUnique({where:{key:LANDING_ALERT_CAP_SETTING}});return validCap(row?.value)?row.value:LANDING_ALERT_CAP_DEFAULT;}
const BOT=/^node$|undici|bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|embedly|curl|wget|python|httpclient|okhttp|go-http|axios|node-fetch|java\/|monitor|scan/i;
export const isBotAgent=(ua:unknown)=>typeof ua!=='string'||!ua.trim()||BOT.test(ua);
const device=(ua:string)=>/Mobi|Android|iPhone|iPad|iPod/i.test(ua)?'모바일':'데스크톱';
const kstTime=(d:Date)=>new Date(+d+9*3600000).toISOString().slice(0,16).replace('T',' ');

// 2026-11-18 user decision: utm_source starting with deploy_test marks the operator's post-deploy check. It is alerted with a 사유 line
// but is not a real visitor: not counted in funnel_step_daily (own event type).
// 2026-11-23 user decision (랜딩 감시 + 긴급 알림 우선): deploy_test alerts are no longer exempt; they share the daily alert cap with real visits.
export const isDeployTest=(source:{utmSource?:string})=>/^deploy_test/i.test(source.utmSource||'');

/** Queues the immediate 랜딩 방문 alert. Never throws; the caller does not await it.
 * 2026-11-18 user decision: the alert carries the trusted client IP (privacy policy 9조 Telegram 접속 IP), so the row keeps it. */
// 2026-12-10 user request (홈 방문 알림): the home visit alert is a separate type with its own daily count against the same cap.
const VISIT_ALERTS={
 landing_view:{types:['funnel.landing_view','funnel.landing_test'],test:'funnel.landing_test',cap:'funnel.landing_cap',page:{'랜딩':'AI 사진 랜딩'},today:'오늘 랜딩 방문'},
 home_view:{types:['funnel.home_view','funnel.home_test'],test:'funnel.home_test',cap:'funnel.home_cap',page:{},today:'오늘 홈 방문'},
} as const;
export async function landingVisitAlert(db:any,operations:{record:Function},source:LandingSource,userAgent:unknown,now=new Date(),step:'landing_view'|'home_view'='landing_view'){
 const kind=VISIT_ALERTS[step];
 try{
  if(isBotAgent(userAgent))return'skipped';
  const day=kstDay(now),start=new Date(+day-9*3600000),test=isDeployTest(source);
  const sent=await db.platformOperationalEvent.count({where:{type:{in:[...kind.types]},created_at:{gte:start}}});
  const cap=await landingAlertCap(db);
  if(sent>=cap){await operations.record(kind.cap,{'하루 상한':`${cap}건`},`${kind.cap}:${day.toISOString().slice(0,10)}`,{omitIp:true});return'capped';}
  const today=(await db.funnelStepDaily.findUnique({where:{day_step:{day,step}}}))?.count||0;
  const from=landingFrom(source);
  await operations.record(test?kind.test:kind.types[0],{...(test?{'사유':'배포 후 테스트'}:{}),'방문 시각(KST)':kstTime(now),...kind.page,'유입':from,'기기':device(String(userAgent)),[kind.today]:today});
  return'queued';
 }catch{console.error(JSON.stringify({event:'funnel.landing_alert_failed'}));return'failed';}
}

// 2026-12-10: home_view alerts only for visitors who are not signed in (members opening the app are not ad traffic).
export async function reportFunnelStep(db:any,input:any,alert?:{operations:{record:Function};userAgent:unknown;member?:boolean}){
 const step=input?.step;
 if(typeof step!=='string'||!CLIENT_FUNNEL_STEPS.has(step)||Object.keys(input).some(k=>k!=='step'&&!(SOURCE_STEPS.has(step)&&OPTIONAL_FIELDS.has(k))))reject(400,'INVALID_FUNNEL_STEP','알 수 없는 단계예요.');
 const ip=requestContext.getStore()?.ip;
 if(!funnelRateLimit(ip))reject(429,'RATE_LIMITED','잠시 후 다시 시도해주세요.');
 if(SOURCE_STEPS.has(step)&&isDeployTest(landingSource(input))){if(alert)void landingVisitAlert(db,alert.operations,landingSource(input),alert.userAgent,new Date(),step as 'landing_view'|'home_view');return{recorded:false};}
 const recorded=await recordFunnelStep(db,step as FunnelStep);
 if(recorded&&step==='home_view'&&alert&&!alert.member)void landingVisitAlert(db,alert.operations,landingSource(input),alert.userAgent,new Date(),'home_view');
 if(recorded&&step==='landing_view'){
  const source=landingSource(input);
  // 2026-11-21 (유입 분석): the same accepted visit is also counted per UTM combination (aggregate only, never throws).
  await recordLandingUtm(db,source);
  if(source.utmSource==='crefans_share'&&source.utmContent==='result')await recordFunnelStep(db,'landing_view_result_share');
  if(alert)void landingVisitAlert(db,alert.operations,source,alert.userAgent);
 }
 return{recorded};
}

const dateOnly=(d:Date)=>d.toISOString().slice(0,10);
/** Last `days` KST days (today included, oldest first) with zero-filled counts per step. */
export async function funnelStats(db:any,days=14,now=new Date()){
 const today=kstDay(now),from=new Date(today.getTime()-(days-1)*86400000);
 const rows:{day:Date;step:string;count:number}[]=await db.funnelStepDaily.findMany({where:{day:{gte:from,lte:today}},select:{day:true,step:true,count:true}});
 const dates=Array.from({length:days},(_,i)=>dateOnly(new Date(from.getTime()+i*86400000)));
 const counts:Record<string,Record<string,number>>={};for(const [key] of FUNNEL_STEPS)counts[key]=Object.fromEntries(dates.map(d=>[d,0]));
 for(const row of rows)if(counts[row.step])counts[row.step][dateOnly(row.day)]=row.count;
 const dailyTotals=dates.map(d=>Object.values(counts).reduce((sum,step)=>sum+step[d],0));
 return{timeZone:'Asia/Seoul',dates,dailyTotals,eventTotal:dailyTotals.reduce((sum,n)=>sum+n,0),
  steps:FUNNEL_STEPS.map(([key,label])=>({key,label,source:CLIENT_FUNNEL_STEPS.has(key)?'browser':'server',daily:dates.map(d=>counts[key][d]),total:dates.reduce((sum,d)=>sum+counts[key][d],0)})),
  landingAlertCap:{value:await landingAlertCap(db),default:LANDING_ALERT_CAP_DEFAULT,min:LANDING_ALERT_CAP_MIN,max:LANDING_ALERT_CAP_MAX,presets:LANDING_ALERT_CAP_PRESETS},
  notice:'날짜는 한국 시간 기준이에요. 화면 방문 3단계는 브라우저가 탭(세션)당 한 번만 보내는 대략값이고, 나머지는 서버에서 센 값이에요. 개인을 구분하지 않아 같은 사람이 여러 번 셀 수 있어요.'};
}

/** 2026-11-21: console sets the daily landing alert cap (settings.update). Row lock, upsert and audit in one transaction. */
export async function updateLandingAlertCap(db:any,admin:any,input:any){
 const value=input?.cap;
 if(!validCap(value))reject(400,'INVALID_INPUT',`하루 알림 상한은 ${LANDING_ALERT_CAP_MIN}~${LANDING_ALERT_CAP_MAX.toLocaleString('ko-KR')} 사이 정수로 입력해주세요.`);
 return db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT 1 FROM platform_settings WHERE \`key\`=${LANDING_ALERT_CAP_SETTING} FOR UPDATE`;
  const before=await landingAlertCap(tx);
  await tx.platformSetting.upsert({where:{key:LANDING_ALERT_CAP_SETTING},create:{key:LANDING_ALERT_CAP_SETTING,value,updated_by:admin.id},update:{value,updated_by:admin.id}});
  await appendAudit(tx,{category:'admin',action:'admin.landing_alert_cap_updated',entityId:LANDING_ALERT_CAP_SETTING,data:{adminId:admin.id,...auditChange({daily_cap:before},{daily_cap:value})}});
  return{value,message:`랜딩 방문 알림을 하루 ${value.toLocaleString('ko-KR')}건까지 받도록 바꿨습니다.`};
 });
}
