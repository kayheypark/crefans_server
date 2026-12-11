import {ConfigService} from '@nestjs/config';
import {PaymentProvider} from './payment-provider';
import {appendAudit} from './audit';
import {can} from './admin-permissions';
import {reject} from './http';
import {GUEST_PREFIX} from './guest-policy';
import {costumeSlug} from './ai-photo-costume-references';
import {landingFrom} from './funnel-stats';
import {literalIp} from './security.service';
import {officialAccount,officialCommentsByPost} from './official-trial-comments';

// 2026-11-20 user request: an "AI 체험관리" console view of each signed-out trial — the photos the visitor uploaded (the
// built-in sample shows as the sample), every generation with the presets used and its result, and whether a post followed.
// User decision (same day): no privacy-policy revision; trials from before this view are shown too. Every detail view and
// every photo opened is written to the admin audit log (2 years), and nothing is copied: data disappears with the trial's
// own retention (10 years since 2026-11-23, ai-record-retention.ts; earlier on a deletion request).
export const SAMPLE_PHOTO_NAME='crefans-sample-virtual-person.webp';
export const SAMPLE_MALE_PHOTO_NAME='crefans-sample-virtual-man.webp';
export function trialSampleGender(name:string|null):'female'|'male'|null{return name===SAMPLE_PHOTO_NAME?'female':name===SAMPLE_MALE_PHOTO_NAME?'male':null;}
const PAGE=30;
// PostHog redirects a project-less replay path to the operator's current project (US cloud, same as the service's ui_host).
export const REPLAY_URL='https://us.posthog.com/replay/';
const isTrialId=(id:unknown):id is string=>typeof id==='string'&&id.startsWith(GUEST_PREFIX)&&/^guest:[0-9a-f]{40}$/.test(id);
const aiFlag={path:'$.aiGenerated',equals:true};
// 2026-11-23 user request: show and search the trial's IP. A trial's rows are its own audit rows (actor or entity = trial id)
// except the console's own reads (category admin: admin.read, admin.ai_trial_viewed), which carry the operator's IP.
const trialRows=(id:string)=>({category:{not:'admin'},OR:[{actor_id:id},{entity_id:id}]});
const IP_LIST_MAX=20;

// 2026-11-22 user request: each signed-in operator can star trials and list only their stars. Stored per admin in
// platform_settings (key admin-fav:ai-trial:<admin id>, newest first, at most FAVORITE_MAX), no schema change.
export const FAVORITE_MAX=1000;
export const TRIAL_FAVORITE_PREFIX='admin-fav:ai-trial:';
const favoriteKey=(admin:any)=>`${TRIAL_FAVORITE_PREFIX}${String(admin?.id||'')}`.slice(0,64);
export async function trialFavorites(db:any,admin:any):Promise<string[]>{
 const row=await db.platformSetting.findUnique({where:{key:favoriteKey(admin)}});const ids=(row?.value as any)?.ids;
 return Array.isArray(ids)?ids.filter(isTrialId):[];
}
/** Stars or unstars one trial for this operator; returns the new state. */
export async function setTrialFavorite(db:any,admin:any,id:string,favorite:unknown){
 requireView(admin);
 if(!isTrialId(id))reject(404,'AI_TRIAL_NOT_FOUND','체험을 찾을 수 없어요.');
 if(typeof favorite!=='boolean')reject(400,'AI_TRIAL_FAVORITE_INVALID','즐겨찾기 값을 확인해 주세요.');
 if(favorite&&!await db.platformAuditLog.findFirst({where:{action:'guest.consented',entity_id:id},select:{id:true}}))reject(404,'AI_TRIAL_NOT_FOUND','체험을 찾을 수 없어요.');
 return db.$transaction(async(tx:any)=>{
  const key=favoriteKey(admin);
  await tx.$executeRaw`INSERT INTO platform_settings (\`key\`,value,updated_by,updated_at) VALUES (${key},${JSON.stringify({ids:[]})},${admin.id},NOW(3)) ON DUPLICATE KEY UPDATE \`key\`=\`key\``;
  await tx.$queryRaw`SELECT \`key\` FROM platform_settings WHERE \`key\`=${key} FOR UPDATE`;
  const rest=(await trialFavorites(tx,admin)).filter(x=>x!==id);
  if(favorite&&rest.length>=FAVORITE_MAX)reject(409,'AI_TRIAL_FAVORITES_FULL','다른 체험의 즐겨찾기를 먼저 해제해 주세요.');
  const ids=favorite?[id,...rest]:rest;
  await tx.platformSetting.update({where:{key},data:{value:{ids},updated_by:admin.id}});
  return{id,favorite,count:ids.length};
 });
}

function requireView(admin:any){if(!can(admin,'members','view'))reject(403,'ADMIN_FORBIDDEN','회원 조회 권한이 필요합니다.');}

/** Newest trials first (by first consent), with counts for the list.
 * 2026-12-07 user request ("체험 기록 페이지 너무 늦게 열린다 … 리스트 상에서는 엄청 정확할 필요 없어"): the list reads
 * ai_trial_summaries, which the worker refreshes (refreshTrialSummaries). Counts may lag by about a minute; a searched or
 * starred trial not summarized yet is summarized on the spot. The detail view still reads the trial's own rows. */
export async function listAiTrials(db:any,admin:any,query:any){
 requireView(admin);
 const page=Math.max(1,Math.min(1000,Number.parseInt(String(query?.page??'1'),10)||1));
 // 2026-11-22 user request: search by the trial id or a PostHog number — a replay session number or the visitor number (distinct_id)
 // the browser reported (guest.replay_session / guest.replay_visitor keep it at the end of source_id).
 const q=String(query?.q??'').trim().toLowerCase();let only:string[]|null=null;
 const favorites=new Set(await trialFavorites(db,admin));
 if(query?.favorites==='1'||query?.favorites===true)only=[...favorites];
 if(q){
  if(isTrialId(q))only=only?only.filter(x=>x===q):[q];
  else if(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(q))only=[...new Set<string>((await db.platformAuditLog.findMany({where:{action:{in:['guest.replay_session','guest.replay_visitor']},source_id:{endsWith:':'+q}},select:{entity_id:true},distinct:['entity_id']})).map((r:any)=>r.entity_id))].filter(x=>!only||only.includes(x));
  else if(literalIp(q)){
   // Exact match only: uses the (ip, occurred_at) index; stored IPs are canonical (security.service literalIp), so is the query.
   const ip=literalIp(q)!;
   const found:any[]=await db.$queryRaw`SELECT entity_id AS id FROM platform_audit_logs WHERE ip=${ip} AND category<>'admin' AND entity_id LIKE 'guest:%' UNION SELECT actor_id FROM platform_audit_logs WHERE ip=${ip} AND category<>'admin' AND actor_id LIKE 'guest:%'`;
   only=found.map(r=>String(r.id)).filter(x=>isTrialId(x)&&(!only||only.includes(x)));
  }
  else reject(400,'AI_TRIAL_QUERY_INVALID','체험 번호, PostHog 세션·방문자 번호, IP 주소를 입력해 주세요.');
 }
 if(only){const known=new Set((await db.aiTrialSummary.findMany({where:{id:{in:only}},select:{id:true}})).map((r:any)=>r.id)),missing=only.filter(x=>!known.has(x));if(missing.length&&missing.length<=PAGE)await summarizeTrials(db,missing);}
 const where=only?{id:{in:only}}:{};
 const [rows,total]=await Promise.all([db.aiTrialSummary.findMany({where,orderBy:[{started_at:'desc'},{id:'asc'}],skip:(page-1)*PAGE,take:PAGE}),db.aiTrialSummary.count({where})]);
 let sums:{uploads:number;generated:number;succeeded:number;failed:number;posts:number}|undefined;
 if(query.totals==='1'){const a=(await db.aiTrialSummary.aggregate({where,_sum:{uploads:true,generated:true,succeeded:true,failed:true,posts:true}}))._sum;sums={uploads:a.uploads||0,generated:a.generated||0,succeeded:a.succeeded||0,failed:a.failed||0,posts:a.posts||0};}
 return{...(sums?{sums}:{}),total,page,pageSize:PAGE,items:rows.map((r:any)=>({
  id:r.id,startedAt:r.started_at,lastActivityAt:r.last_activity_at,uploads:r.uploads,sampleUploads:r.sample_uploads,generated:r.generated,succeeded:r.succeeded,
  failed:r.failed,posts:r.posts,claimed:r.claimed,favorite:favorites.has(r.id),entry:r.entry,ip:r.ip}))};
}

const SUMMARY_STATE='ai-trial-summary:state',SUMMARY_FULL_MS=3600000,SUMMARY_CHUNK=200;
/** Recomputes the list row of each trial (same counts the list used to compute per request); trials without a consent row are removed. */
export async function summarizeTrials(db:any,trials:string[],now=new Date()){
 const all=[...new Set(trials.filter(isTrialId))];
 for(let i=0;i<all.length;i+=SUMMARY_CHUNK){
  const ids=all.slice(i,i+SUMMARY_CHUNK);
  const consents=await db.platformAuditLog.groupBy({by:['entity_id'],where:{action:'guest.consented',entity_id:{in:ids}},_min:{occurred_at:true}});
  const started=new Map<string,Date>(consents.map((g:any)=>[g.entity_id,g._min.occurred_at]));
  const live=ids.filter(id=>started.has(id)),gone=ids.filter(id=>!started.has(id));
  if(gone.length)await db.aiTrialSummary.deleteMany({where:{id:{in:gone}}});
  if(!live.length)continue;
  const byUser=(model:'media'|'posting',where:any)=>db[model].groupBy({by:['user_sub'],where:{user_sub:{in:live},...where},_count:{_all:true}});
  const byActor=(action:string)=>db.platformAuditLog.groupBy({by:['actor_id'],where:{actor_id:{in:live},action},_count:{_all:true}});
  const [media,ai,samples,ok,failed,posts,last]=await Promise.all([
   byUser('media',{}),byUser('media',{metadata:aiFlag}),byUser('media',{original_name:{in:[SAMPLE_PHOTO_NAME,SAMPLE_MALE_PHOTO_NAME]}}),
   byActor('ai-photo.succeeded'),byActor('ai-photo.failed'),byUser('posting',{is_deleted:false,status:'PUBLISHED'}),
   db.platformAuditLog.groupBy({by:['actor_id'],where:{actor_id:{in:live}},_max:{occurred_at:true}}),
  ]);
  // Representative IP: the first consent's IP, else the trial's most recent own row with an IP.
  const ips=new Map<string,string|null>();
  for(const r of await db.platformAuditLog.findMany({where:{action:'guest.consented',entity_id:{in:live}},orderBy:{occurred_at:'asc'},select:{entity_id:true,ip:true}}))if(!ips.get(r.entity_id))ips.set(r.entity_id,r.ip);
  for(const id of live.filter(id=>!ips.get(id))){const r=await db.platformAuditLog.findFirst({where:{...trialRows(id),ip:{not:null}},orderBy:{occurred_at:'desc'},select:{ip:true}});ips.set(id,r?.ip??null);}
  const counts=(rows:any[],key:string)=>new Map<string,number>(rows.map(r=>[r[key],r._count._all]));
  const [mediaN,aiN,sampleN,okN,failedN,postN]=[counts(media,'user_sub'),counts(ai,'user_sub'),counts(samples,'user_sub'),counts(ok,'actor_id'),counts(failed,'actor_id'),counts(posts,'user_sub')];
  const entries=new Map<string,string|null>((await db.platformAuditLog.findMany({where:{action:'guest.entry_source',entity_id:{in:live}},select:{entity_id:true,metadata:true}})).map((r:any)=>[r.entity_id,entryOf(r.metadata).label??null]));
  const lastAt=new Map(last.map((r:any)=>[r.actor_id,r._max.occurred_at]));
  const claimed=new Set((await db.platformAuditLog.findMany({where:{action:'guest.claimed',OR:live.map(id=>({metadata:{path:'$.guest',equals:id}}))},select:{metadata:true}})).map((r:any)=>r.metadata?.guest));
  const data=live.map(id=>{const generated=aiN.get(id)||0,total=mediaN.get(id)||0,entry=entries.get(id);return{
   id,started_at:started.get(id)!,last_activity_at:lastAt.get(id)||started.get(id)!,uploads:total-generated,sample_uploads:sampleN.get(id)||0,generated,
   succeeded:okN.get(id)||0,failed:failedN.get(id)||0,posts:postN.get(id)||0,claimed:claimed.has(id),entry:entry?String(entry).slice(0,255):null,ip:ips.get(id)||null,refreshed_at:now};});
  await db.$transaction([db.aiTrialSummary.deleteMany({where:{id:{in:live}}}),db.aiTrialSummary.createMany({data})]);
 }
 return all.length;
}
/** Worker (every minute): trials with new rows since the last run; every trial once an hour, removing summaries of trials whose consent row is gone. */
export async function refreshTrialSummaries(db:any,now=new Date()){
 const state=((await db.platformSetting.findUnique({where:{key:SUMMARY_STATE}}))?.value||{}) as {since?:number;fullAt?:number};
 const full=!state.fullAt||now.getTime()-state.fullAt>=SUMMARY_FULL_MS;let ids:string[];
 if(full){
  ids=(await db.platformAuditLog.groupBy({by:['entity_id'],where:{action:'guest.consented',entity_id:{startsWith:GUEST_PREFIX}}})).map((g:any)=>g.entity_id);
  const keep=new Set(ids);const stale=(await db.aiTrialSummary.findMany({select:{id:true}})).map((r:any)=>r.id).filter((id:string)=>!keep.has(id));
  for(let i=0;i<stale.length;i+=SUMMARY_CHUNK)await db.aiTrialSummary.deleteMany({where:{id:{in:stale.slice(i,i+SUMMARY_CHUNK)}}});
 }else{
  // Two minutes of overlap so a row written while the last run read is not missed.
  const since=new Date((state.since||now.getTime())-120000),found=new Set<string>();
  for(const r of await db.platformAuditLog.findMany({where:{occurred_at:{gt:since},category:{not:'admin'},OR:[{actor_id:{startsWith:GUEST_PREFIX}},{entity_id:{startsWith:GUEST_PREFIX}},{action:'guest.claimed'}]},select:{actor_id:true,entity_id:true,action:true,metadata:true},take:20000})){
   for(const id of [r.actor_id,r.entity_id,r.action==='guest.claimed'?(r.metadata as any)?.guest:null])if(isTrialId(id))found.add(id);
  }
  for(const model of ['media','posting'] as const)for(const r of await db[model].findMany({where:{user_sub:{startsWith:GUEST_PREFIX},updated_at:{gt:since}},select:{user_sub:true},distinct:['user_sub']}))if(isTrialId(r.user_sub))found.add(r.user_sub);
  ids=[...found];
 }
 await summarizeTrials(db,ids,now);
 const value={since:now.getTime(),fullAt:full?now.getTime():state.fullAt};
 await db.platformSetting.upsert({where:{key:SUMMARY_STATE},create:{key:SUMMARY_STATE,value,updated_by:'worker'},update:{value,updated_by:'worker'}});
 return ids.length;
}

/** The first entry of a trial (guest.entry_source) with a readable label, e.g. '당근 · utm_campaign=…'. */
function entryOf(metadata:any){
 const m=metadata||{},source={referrerHost:m.referrerHost,utmSource:m.utmSource,utmMedium:m.utmMedium,utmCampaign:m.utmCampaign,utmContent:m.utmContent};
 return{...source,landingPath:m.landingPath??null,label:landingFrom(source)};
}
export function decrypt(config:ConfigService,row:any){try{return JSON.parse(new PaymentProvider(config).decrypt(row.payload_encrypted));}catch{return null;}}
/** Multipart requests store list fields as JSON strings (e.g. editKinds '["outfit","pose"]'); the console expects arrays. */
export function list(value:unknown):string[]{let v=value;if(typeof v==='string'){try{v=JSON.parse(v);}catch{v=v?[v]:[];}}return Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'):[];}
export function costumes(options:any){let ids:unknown=options?.costumeIds;if(typeof ids==='string'){try{ids=JSON.parse(ids);}catch{ids=[];}}
 return Array.isArray(ids)?ids.filter((id):id is string=>typeof id==='string').map(id=>({id,name:costumeSlug(id)||id})):[];}

/** One trial: uploads, generations (with presets and results) and posts, oldest first. Logged as an admin access. */
export async function aiTrialDetail(db:any,admin:any,id:string,config:ConfigService){
 requireView(admin);
 if(!isTrialId(id))reject(404,'AI_TRIAL_NOT_FOUND','체험을 찾을 수 없어요.');
 const consents=await db.platformAuditLog.findMany({where:{action:'guest.consented',entity_id:id},orderBy:{occurred_at:'asc'},select:{occurred_at:true,metadata:true}});
 if(!consents.length)reject(404,'AI_TRIAL_NOT_FOUND','체험을 찾을 수 없어요.');
 const claim=await db.platformAuditLog.findFirst({where:{action:'guest.claimed',metadata:{path:'$.guest',equals:id}},select:{occurred_at:true,entity_id:true}});
 const owners=[id,...(claim?.entity_id?[claim.entity_id]:[])];
 const media=await db.media.findMany({where:{user_sub:{in:owners},created_at:{gte:consents[0].occurred_at}},orderBy:{created_at:'asc'},select:{id:true,user_sub:true,original_name:true,metadata:true,is_deleted:true,created_at:true,processing_status:true}});
 // After a signup the member's own later photos must not appear here: keep the member's media only when it was this trial's.
 const trialMedia=media.filter((m:any)=>m.user_sub===id||(claim&&m.created_at<=claim.occurred_at));
 const events=await db.platformAuditLog.findMany({where:{actor_id:id,action:{in:['ai-photo.succeeded','ai-photo.failed']}},orderBy:{occurred_at:'asc'},select:{occurred_at:true,action:true,request_id:true,metadata:true}});
 const details=new Map((await db.aiPhotoFailureDetail.findMany({where:{request_id:{in:events.map((e:any)=>e.request_id).filter(Boolean)},expires_at:{gt:new Date()}}})).map((r:any)=>[r.request_id,r]));
 const entryRow=await db.platformAuditLog.findFirst({where:{action:'guest.entry_source',entity_id:id},select:{metadata:true,occurred_at:true}});
 const replays=await db.platformAuditLog.findMany({where:{action:'guest.replay_session',entity_id:id},orderBy:{occurred_at:'asc'},select:{occurred_at:true,source_id:true}});
 const ips=await db.platformAuditLog.groupBy({by:['ip'],where:{...trialRows(id),ip:{not:null}},_min:{occurred_at:true},_max:{occurred_at:true},_count:{_all:true},orderBy:{_max:{occurred_at:'desc'}},take:IP_LIST_MAX});
 const showPrompt=can(admin,'logs','view');
 const resultsBySource=new Map<string,string[]>();
 for(const m of trialMedia){const meta=m.metadata as any;if(meta?.aiGenerated===true&&typeof meta.aiSourceId==='string')resultsBySource.set(meta.aiSourceId,[...(resultsBySource.get(meta.aiSourceId)||[]),m.id]);}
 const generations=events.map((e:any)=>{
  const payload=details.has(e.request_id)?decrypt(config,details.get(e.request_id)):null,options=payload?.options||{};
  return{at:e.occurred_at,outcome:e.action==='ai-photo.succeeded'?'succeeded':'failed',requestId:e.request_id,
   errorCode:e.action==='ai-photo.failed'?(e.metadata?.errorCode||payload?.errorCode||null):null,
   resultId:payload?.targetId||e.metadata?.targetId||null,detail:payload?'available':'expired',
   options:payload?{mode:options.mode??null,kind:options.kind??null,editKinds:list(options.editKinds),targetGender:options.targetGender??null,costumes:costumes(options),backgroundId:options.backgroundId??null,presets:Array.isArray(options.presets)?options.presets:[],aspectRatio:options.aspectRatio??null,generationMethod:options.generationMethod??null}:null,
   prompt:payload&&showPrompt?payload.prompt??null:undefined};
 });
 const posts=await db.posting.findMany({where:{user_sub:{in:owners},created_at:{gte:consents[0].occurred_at,...(claim?{lte:claim.occurred_at}:{})}},orderBy:{created_at:'asc'},select:{id:true,title:true,content:true,status:true,is_public:true,is_deleted:true,published_at:true,created_at:true,hidden_at:true,medias:{select:{media_id:true},orderBy:{sort_order:'asc'}}}});
 // 2026-11-24: official-account comments per post and whether the official account is set (official-trial-comments.ts).
 const official=await officialAccount(db,config),officialComments=await officialCommentsByPost(db,posts.map((p:any)=>p.id));
 await appendAudit(db,{category:'admin',action:'admin.ai_trial_viewed',entityId:id,data:{changedBy:admin.id}});
 return{
  id,favorite:(await trialFavorites(db,admin)).includes(id),startedAt:consents[0].occurred_at,consents:consents.map((c:any)=>({at:c.occurred_at,version:c.metadata?.version??null})),
  claimed:claim?{at:claim.occurred_at}:null,promptVisible:showPrompt,
  officialAccount:official?{name:official.name}:null,
  ips:ips.map((r:any)=>({ip:r.ip,firstAt:r._min.occurred_at,lastAt:r._max.occurred_at,count:r._count._all})),
  entry:entryRow?{...entryOf(entryRow.metadata),at:entryRow.occurred_at}:null,
  // The session UUID lives in source_id (guest-replay:<trial>:<uuid>); audit metadata keeps only allow-listed keys.
  replays:replays.map((r:any)=>{const sessionId=String(r.source_id||'').split(':').pop()||'';return{sessionId,at:r.occurred_at,url:REPLAY_URL+encodeURIComponent(sessionId)};}).filter((r:any)=>/^[0-9a-f-]{36}$/.test(r.sessionId)),
  uploads:trialMedia.filter((m:any)=>(m.metadata as any)?.aiGenerated!==true).map((m:any)=>({id:m.id,at:m.created_at,sample:trialSampleGender(m.original_name)!==null,sampleGender:trialSampleGender(m.original_name),deleted:m.is_deleted,ready:m.processing_status==='COMPLETED',results:resultsBySource.get(m.id)||[]})),
  results:trialMedia.filter((m:any)=>(m.metadata as any)?.aiGenerated===true).map((m:any)=>{const meta=m.metadata as any;return{id:m.id,at:m.created_at,sourceId:meta?.aiSourceId??null,croppedFrom:meta?.croppedFrom??null,deleted:m.is_deleted,ready:m.processing_status==='COMPLETED'};}),
  generations,
  posts:posts.map((p:any)=>({id:p.id,title:p.title,body:p.content,status:p.status,public:p.is_public,deleted:p.is_deleted,hidden:!!p.hidden_at,publishedAt:p.published_at,createdAt:p.created_at,mediaIds:p.medias.map((x:any)=>x.media_id),officialComments:officialComments.get(p.id)||[]})),
 };
}

/** Which media an operator may open from the trial view: only that trial's own photos (also after it was linked to an account). */
export async function aiTrialMedia(db:any,admin:any,id:string,mediaId:string){
 requireView(admin);
 if(!isTrialId(id)||typeof mediaId!=='string'||!/^[0-9a-f-]{36}$/.test(mediaId))reject(404,'MEDIA_NOT_FOUND','사진을 찾을 수 없어요.');
 const m=await db.media.findFirst({where:{id:mediaId,type:'IMAGE',is_deleted:false}});
 if(!m)reject(404,'MEDIA_NOT_FOUND','사진을 찾을 수 없어요.');
 // 2026-12-10 운영 P2024: looking the link up by metadata.guest scanned the whole audit log (~1.4s) for every thumbnail and
 // exhausted the DB pool. The trial's own photo needs no link; a member's photo is checked by the indexed entity_id.
 if(m.user_sub!==id){
  const claim=await db.platformAuditLog.findFirst({where:{action:'guest.claimed',entity_id:m.user_sub,metadata:{path:'$.guest',equals:id}},select:{occurred_at:true}});
  if(!claim||m.created_at>claim.occurred_at)reject(404,'MEDIA_NOT_FOUND','사진을 찾을 수 없어요.');
 }
 await appendAudit(db,{category:'admin',action:'admin.ai_trial_media_viewed',entityId:id,data:{changedBy:admin.id,mediaId}});
 return m;
}
