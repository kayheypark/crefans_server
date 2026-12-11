require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
Object.assign(process.env,{LOCAL_AUTH_SECRET:'r'.repeat(64),DATA_ENCRYPTION_KEY:'r'.repeat(64),TELEGRAM_OPERATIONS_BOT_TOKEN:'',TELEGRAM_OPERATIONS_CHAT_ID:'',SMTP_HOST:'',BEAN_LEDGER_ENABLED:'false',AUTH_PROVIDER:'local'});
const db=require('../dist/src/prisma/create-client').createPrismaClient(),{NestFactory}=require('@nestjs/core'),{ConfigService}=require('@nestjs/config'),{PlatformModule}=require('../dist/src/platform/module'),{PlatformService}=require('../dist/src/platform/service'),{PlatformAuthService}=require('../dist/src/platform/auth.service'),{LegalDocumentsService}=require('../dist/src/platform/legal-documents'),{publishedCatalog}=require('./legal-fixture.cjs'),{lockHandlePolicy}=require('../dist/src/platform/handles'),{cookieParser,originGuard}=require('../dist/src/platform/middleware'),{EnvelopeInterceptor,PlatformExceptionFilter}=require('../dist/src/platform/http'),{digest}=require('../dist/src/auth/local/credentials');
// Studio AI photo editor allow-list (2026-11-08): console grant/revoke with reasons, history and audit; permissions under `members`.
const {aiPhotoAllowed}=require('../dist/src/platform/ai-photo-grants');
const tag=crypto.randomBytes(3).toString('hex'),prefix='ap_'+tag+'_',members=[],admins=[],cookies={},ui='http://127.0.0.1:3003';let app,base,release,creatorA,creatorB,inactive;
async function api(path,body,user='super',method=body?'POST':'GET',withOrigin=true){const r=await fetch(base+'/api/v1'+path,{method,headers:{'Content-Type':'application/json',...(withOrigin?{Origin:path.startsWith('/admin')?ui:'http://127.0.0.1:3011'}:{}),...(cookies[user]?{Cookie:cookies[user]}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});return{status:r.status,...await r.json()};}
async function makeCreator(handle,active=true){const id=crypto.randomUUID();members.push(id);await db.member.create({data:{id,email:id+'@ai-photo.test.invalid',name:'AI QA',nickname:'AI QA',preferred_username:handle,password_hash:'unused',email_verified:true,status:'CONFIRMED'}});await db.creator.create({data:{user_id:id,handle,display_name:'AI 사진 QA '+handle.slice(-1),is_active:active}});return id;}
before(async()=>{
 release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);
 const result=require('node:child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(result.status,0,result.stdout+result.stderr);
 creatorA=await makeCreator(prefix+'a');creatorB=await makeCreator(prefix+'b');inactive=await makeCreator(prefix+'x',false);
 for(const [key,role,permissions]of[['super','SUPER_ADMIN',undefined],['viewer','MODERATOR',{members:{view:true}}],['editor','MODERATOR',{members:{view:true,update:true}}],['none','MODERATOR',{}]]){const a=await db.admin.create({data:{user_sub:crypto.randomUUID(),email:crypto.randomUUID()+'@ai-photo.test.invalid',name:'AI 운영 QA '+key,role,...(permissions?{permissions}:{})}});admins.push(a);cookies[key]=await require('./admin-session.cjs')(db,a.id);}
 app=await NestFactory.create(PlatformModule,{logger:false});app.setGlobalPrefix('api/v1');app.use(cookieParser());app.use(originGuard(['http://127.0.0.1:3011'],[ui]));app.use((req,res,next)=>require('../dist/src/platform/request-context').requestContext.run({ip:'127.0.0.1',peerIp:'127.0.0.1',requestId:crypto.randomUUID()},next));app.useGlobalInterceptors(new EnvelopeInterceptor());app.useGlobalFilters(new PlatformExceptionFilter());await app.listen(0,'127.0.0.1');base=await app.getUrl();
});
after(async()=>{await app?.close();try{await db.aiPhotoGrant.deleteMany({where:{creator_user_id:{in:members}}});await db.aiPhotoGrantChange.deleteMany({where:{creator_user_id:{in:members}}});await db.platformAuditLog.deleteMany({where:{OR:[{actor_id:{in:admins.map(a=>a.user_sub)}},{entity_id:{in:members}}]}});await db.creator.deleteMany({where:{user_id:{in:members}}});await db.memberSession.deleteMany({where:{member_id:{in:members}}});await db.member.deleteMany({where:{id:{in:members}}});await db.admin.deleteMany({where:{id:{in:admins.map(a=>a.id)}}});}finally{await db.$disconnect();await release?.();}});

test('permissions: members.view lists, members.update grants and revokes; others, member sessions and missing Origin are refused',async()=>{
 for(const user of ['anonymous','none'])assert.equal((await api('/admin/ai-photo-grants',undefined,user)).status,user==='none'?403:401);
 assert.equal((await api('/admin/ai-photo-grants',undefined,'viewer')).status,200);
 assert.equal((await api('/admin/ai-photo-grants',{handle:prefix+'a',reason:'권한 없음 QA'},'viewer')).status,403);
 assert.equal((await api('/admin/ai-photo-grants/'+creatorA,{reason:'권한 없음 QA'},'viewer','DELETE')).status,403);
 assert.equal((await api('/admin/ai-photo-grants',{handle:prefix+'a',reason:'Origin 없음 QA'},'editor','POST',false)).status,403);
 assert.equal(await aiPhotoAllowed(db,creatorA),true,'2026-11-16: every member may use AI photo editing; grants are operator records only');
});

test('grant: handle normalized, reason required, inactive/unknown refused, duplicate 409, list shows who and why',async()=>{
 for(const body of [{handle:prefix+'a',reason:''},{handle:prefix+'a',reason:'가'.repeat(501)},{handle:'',reason:'정상 사유'},{handle:'관리자!',reason:'정상 사유'}])assert.equal((await api('/admin/ai-photo-grants',body,'editor')).status,400,JSON.stringify(body));
 assert.equal((await api('/admin/ai-photo-grants',{handle:prefix+'x',reason:'비활성 QA'},'editor')).errorCode,'CREATOR_NOT_FOUND');
 assert.equal((await api('/admin/ai-photo-grants',{handle:prefix+'missing',reason:'없음 QA'},'editor')).errorCode,'CREATOR_NOT_FOUND');
 const ok=await api('/admin/ai-photo-grants',{handle:' @'+(prefix+'a').toUpperCase()+' ',reason:'코스프레 시범 운영'},'editor');assert.equal(ok.status,201,JSON.stringify(ok));assert.equal(ok.data.creatorId,creatorA);
 assert.equal((await api('/admin/ai-photo-grants',{handle:prefix+'a',reason:'중복 QA'},'editor')).errorCode,'ALREADY_GRANTED');
 assert.equal(await aiPhotoAllowed(db,creatorA),true);assert.equal(await aiPhotoAllowed(db,creatorB),true,'2026-11-16: open to every member');
 const list=await api('/admin/ai-photo-grants?search='+prefix,undefined,'viewer');assert.equal(list.data.total,1);
 const row=list.data.items[0];assert.equal(row.handle,prefix+'a');assert.equal(row.reason,'코스프레 시범 운영');assert.equal(row.grantedByName,'AI 운영 QA editor');assert.ok(!('email'in row));
 assert.equal((await api('/admin/ai-photo-grants?search='+encodeURIComponent('코스프레 시범'),undefined,'viewer')).data.items.some(r=>r.creatorId===creatorA),true);
});

test('revoke: reason required, unknown 404, row removed, history and audit kept without reason text',async()=>{
 assert.equal((await api('/admin/ai-photo-grants/'+creatorA,{reason:''},'editor','DELETE')).status,400);
 assert.equal((await api('/admin/ai-photo-grants/'+creatorB,{reason:'없는 허용 QA'},'editor','DELETE')).errorCode,'GRANT_NOT_FOUND');
 const r=await api('/admin/ai-photo-grants/'+creatorA,{reason:'시범 종료'},'editor','DELETE');assert.equal(r.status,200,JSON.stringify(r));
 assert.equal(await aiPhotoAllowed(db,creatorA),true,'2026-11-16: revoking a grant no longer closes the editor');
 const history=await api('/admin/ai-photo-grants/'+creatorA+'/history',undefined,'viewer');
 assert.deepEqual(history.data.items.map(i=>[i.action,i.reason,i.changedByName]),[['revoked','시범 종료','AI 운영 QA editor'],['granted','코스프레 시범 운영','AI 운영 QA editor']]);
 const audits=await db.platformAuditLog.findMany({where:{entity_id:creatorA},orderBy:{occurred_at:'asc'}});
 assert.deepEqual(audits.map(a=>a.action),['admin.ai_photo_granted','admin.ai_photo_revoked']);
 const raw=JSON.stringify(audits);assert.ok(!raw.includes('시범 종료')&&!raw.includes('코스프레 시범'),'reason text must not be in the audit log');assert.match(raw,/"status":"revoked"/);
});

// 2026-11-13 user request: console resets today's AI photo usage per creator and for everyone. The service-wide cap stays.
test('quota reset: list shows today usage, per-creator and all reset need a reason, keep history/audit and leave the total cap alone',async()=>{
 const {LocalMemberService}=require('../dist/src/auth/local/local-member.service'),{AiPhotoService}=require('../dist/src/platform/ai-photo'),{aiPhotoUsageId}=require('../dist/src/platform/ai-photo-grants');
 const limiter=app.get(LocalMemberService),photos=app.get(AiPhotoService),charge=async(id,n)=>{for(let i=0;i<n;i++)await limiter.limit('ai-photo:creator-day:'+id,1000,86400);};
 const used=id=>photos['used']('ai-photo:creator-day:'+id),totalId=digest('ai-photo:total:'+Math.floor(Date.now()/86400000));
 try{
  for(const h of ['a','b'])if(!await db.aiPhotoGrant.findUnique({where:{creator_user_id:h==='a'?creatorA:creatorB}}))assert.equal((await api('/admin/ai-photo-grants',{handle:prefix+h,reason:'횟수 초기화 QA'},'editor')).status,201);
  await charge(creatorA,3);await limiter.limit('ai-photo:total',100000,86400);const totalBefore=(await db.authRateBucket.findUnique({where:{id:totalId}})).count;
  assert.equal(aiPhotoUsageId(creatorA),digest('ai-photo:creator-day:'+creatorA+':'+Math.floor(Date.now()/86400000)),'same bucket the service charges');
  const list=(await api('/admin/ai-photo-grants?search='+prefix,undefined,'viewer')).data,rowA=list.items.find(r=>r.creatorId===creatorA),rowB=list.items.find(r=>r.creatorId===creatorB);
  assert.equal(rowA.usedToday,3);assert.equal(rowA.remaining,list.dailyLimit-3);assert.equal(rowB.usedToday,0);
  assert.equal((await api('/admin/ai-photo-grants/'+creatorA+'/quota-reset',{reason:'권한 없음'},'viewer')).status,403);
  assert.equal((await api('/admin/ai-photo-grants/'+creatorA+'/quota-reset',{reason:''},'editor')).status,400);
  assert.equal((await api('/admin/ai-photo-grants/'+creatorB+'/quota-reset',{reason:'사용 없음 QA'},'editor')).errorCode,'NOTHING_TO_RESET');
  assert.equal((await api('/admin/ai-photo-grants/'+inactive+'/quota-reset',{reason:'미허용 QA'},'editor')).errorCode,'GRANT_NOT_FOUND');
  const one=await api('/admin/ai-photo-grants/'+creatorA+'/quota-reset',{reason:'촬영 일정 추가 사용'},'editor');assert.equal(one.status,201,JSON.stringify(one));
  assert.equal(await used(creatorA),0,'the service sees a fresh day');
  await charge(creatorA,2);await charge(creatorB,1);
  for(const confirm of [undefined,'전체초기화','초기화'])assert.equal((await api('/admin/ai-photo-grants/quota-reset',{reason:'전체 QA',confirm},'editor')).errorCode,'CONFIRMATION_REQUIRED');
  assert.equal(await used(creatorA),2,'a refused reset-all changes nothing');
  assert.equal((await api('/admin/ai-photo-grants/quota-reset',{reason:'권한 없음',confirm:'전체 초기화'},'viewer')).status,403);
  const all=await api('/admin/ai-photo-grants/quota-reset',{reason:'점검 후 전체 복구',confirm:'전체 초기화'},'editor');assert.equal(all.status,201,JSON.stringify(all));assert.ok(all.data.resetCount>=2);
  assert.equal(await used(creatorA),0);assert.equal(await used(creatorB),0);
  assert.equal((await db.authRateBucket.findUnique({where:{id:totalId}})).count,totalBefore,'service-wide daily cap is not reset');
  const history=(await api('/admin/ai-photo-grants/'+creatorA+'/history',undefined,'viewer')).data.items.slice(0,2).map(i=>[i.action,i.reason]);
  assert.deepEqual(history,[['quota_reset_all','점검 후 전체 복구'],['quota_reset','촬영 일정 추가 사용']]);
  const audits=await db.platformAuditLog.findMany({where:{action:{in:['admin.ai_photo_quota_reset','admin.ai_photo_quota_reset_all']},actor_id:{in:admins.map(a=>a.user_sub)}}});
  assert.deepEqual(audits.map(a=>a.action).sort(),['admin.ai_photo_quota_reset','admin.ai_photo_quota_reset_all']);
  const raw=JSON.stringify(audits);assert.ok(!raw.includes('촬영 일정')&&!raw.includes('점검 후'),'reason text must not be in the audit log');
 }finally{await db.authRateBucket.deleteMany({where:{id:{in:[creatorA,creatorB].map(id=>aiPhotoUsageId(id))}}});await db.$executeRaw`UPDATE auth_rate_buckets SET count=GREATEST(count-1,0) WHERE id=${totalId}`;}
});

test('five bulk reset scopes isolate creators, fans, guests and keep the service budgets',async()=>{
 const {aiPhotoUsageId}=require('../dist/src/platform/ai-photo-grants');
 const {guestQuotaEpoch,GUEST_QUOTA_EPOCH_SETTING}=require('../dist/src/platform/guest-policy');
 const {refreshMemberBalance}=require('../dist/src/platform/member-balance-summary');
 const fan=crypto.randomUUID();members.push(fan);
 await db.member.create({data:{id:fan,email:fan+'@ai-photo.test.invalid',name:'팬 초기화 QA',nickname:'팬 초기화 QA',preferred_username:prefix+'bulk',email_verified:true}});
 const now=Date.now(),day=Math.floor(now/86400000),expires_at=new Date((day+1)*86400000);
 // Use a creator outside the allow-list and a fan with a grant to exercise role selection.
 const creator=inactive,creatorBucket=aiPhotoUsageId(creator,now),fanBucket=aiPhotoUsageId(fan,now);
 const oldBucket=aiPhotoUsageId(fan,now-86400000);
 const total=digest('ai-photo:total:'+day),guestTotal=digest('ai-photo:guest-total:'+day);
 const quotaKeys=[creatorBucket,fanBucket,oldBucket];
 const baseline=await db.platformSetting.findUnique({where:{key:GUEST_QUOTA_EPOCH_SETTING}});
 const read=id=>db.authRateBucket.findUnique({where:{id}}).then(row=>row?.count??0);
 const balances=()=>Promise.all([read(creatorBucket),read(fanBucket),guestQuotaEpoch(db)]);
 const reset=(scope,user='editor',confirm='전체 초기화')=>api('/admin/ai-photo-grants/quota-reset',{scope,reason:'일괄 초기화 검증',confirm},user);
 const seed=async()=>{for(const id of [creatorBucket,fanBucket])await db.authRateBucket.upsert({where:{id},create:{id,expires_at,count:2},update:{count:2}});};
 const budgets=await Promise.all([read(total),read(guestTotal)]);
 try{
  await db.aiPhotoGrant.create({data:{creator_user_id:fan,reason:'일반 회원 QA'}});
  await db.authRateBucket.create({data:{id:oldBucket,expires_at:new Date(day*86400000),count:1}});
  await seed();
  await db.aiHeartWallet.create({data:{user_id:fan,credits:3}});
  await db.$transaction(tx=>refreshMemberBalance(tx,fan,['beans','paid','rewards','daily'],new Date(now),true));
  const epoch=await guestQuotaEpoch(db);
  assert.equal((await reset('unknown')).errorCode,'INVALID_SCOPE');
  assert.equal((await reset('all','viewer')).status,403);
  assert.equal((await reset('all','editor','틀림')).errorCode,'CONFIRMATION_REQUIRED');
  assert.deepEqual(await balances(),[2,2,epoch]);
  for(const [scope,expected] of [['fans',[2,0,epoch]],['creators',[0,2,epoch]],['members',[0,0,epoch]],['guests',[2,2,epoch+1]],['all',[0,0,epoch+2]]]){
   await seed();
   const result=await reset(scope);
   assert.equal(result.status,201,JSON.stringify(result));
   assert.deepEqual(await balances(),expected,scope);
  }
  assert.equal(await read(oldBucket),1);
  assert.deepEqual(await Promise.all([read(total),read(guestTotal)]),budgets);
  const summary=await db.memberBalanceSummary.findUniqueOrThrow({where:{member_id:fan}});
  assert.equal(summary.used_today,0);
  assert.equal(summary.reward_remaining,3);
  assert.equal((await db.aiHeartWallet.findUniqueOrThrow({where:{user_id:fan}})).credits,3);
  const audits=await db.platformAuditLog.findMany({where:{actor_id:admins.find(a=>a.name==='AI 운영 QA editor').user_sub,action:'admin.ai_photo_quota_reset_all'}});
  for(const mode of ['fans','creators','members','all'])assert.ok(audits.some(row=>row.metadata.mode===mode),mode);
 }finally{
  await db.authRateBucket.deleteMany({where:{id:{in:quotaKeys}}});
  await db.memberBalanceSummary.deleteMany({where:{member_id:fan}});
  await db.aiHeartWallet.deleteMany({where:{user_id:fan}});
  if(baseline)await db.platformSetting.update({where:{key:GUEST_QUOTA_EPOCH_SETTING},data:{value:baseline.value,updated_by:baseline.updated_by}});
  else await db.platformSetting.deleteMany({where:{key:GUEST_QUOTA_EPOCH_SETTING}});
 }
});

// 2026-11-13 user decisions: storable reset tickets — console grants N (30-day expiry), creator spends one any time (no daily cap)
// to clear today's usage; oldest expiry first; expired/revoked batches do not count; total cap untouched.
test('reset tickets: grant/revoke with reasons, creator use clears today, oldest expiry first, expired and revoked excluded',async()=>{
 const {LocalMemberService}=require('../dist/src/auth/local/local-member.service'),{AiPhotoService}=require('../dist/src/platform/ai-photo'),{aiPhotoUsageId}=require('../dist/src/platform/ai-photo-grants'),{useAiPhotoTicket}=require('../dist/src/platform/ai-photo-tickets');
 const limiter=app.get(LocalMemberService),photos=app.get(AiPhotoService),charge=async(id,n)=>{for(let i=0;i<n;i++)await limiter.limit('ai-photo:creator-day:'+id,1000,86400);};
 const used=id=>photos['used']('ai-photo:creator-day:'+id),totalId=digest('ai-photo:total:'+Math.floor(Date.now()/86400000));
 const tickets=id=>api('/admin/ai-photo-grants/'+id+'/tickets',undefined,'viewer');
 try{
  for(const h of ['a','b'])if(!await db.aiPhotoGrant.findUnique({where:{creator_user_id:h==='a'?creatorA:creatorB}}))assert.equal((await api('/admin/ai-photo-grants',{handle:prefix+h,reason:'리셋권 QA'},'editor')).status,201);
  assert.equal((await api('/admin/ai-photo-grants/'+creatorA+'/tickets',{quantity:2,reason:'권한 없음'},'viewer')).status,403);
  for(const quantity of [0,101,1.5,'x'])assert.equal((await api('/admin/ai-photo-grants/'+creatorA+'/tickets',{quantity,reason:'수량 QA'},'editor')).errorCode,'INVALID_QUANTITY',String(quantity));
  assert.equal((await api('/admin/ai-photo-grants/'+creatorA+'/tickets',{quantity:2,reason:''},'editor')).status,400);
  assert.equal((await api('/admin/ai-photo-grants/'+inactive+'/tickets',{quantity:2,reason:'미허용 QA'},'editor')).errorCode,'GRANT_NOT_FOUND');
  const g=await api('/admin/ai-photo-grants/'+creatorA+'/tickets',{quantity:2,reason:'화보 촬영 지원'},'editor');assert.equal(g.status,201,JSON.stringify(g));
  const days=(new Date(g.data.expiresAt)-Date.now())/86400000;assert.ok(days>29.9&&days<=30,'expires 30 days after granting');
  // an older batch expiring sooner is used first; an expired batch never counts
  const soon=await db.aiPhotoResetTicket.create({data:{creator_user_id:creatorA,quantity:1,remaining:1,reason:'만료 임박 QA',expires_at:new Date(Date.now()+3600000)}});
  await db.aiPhotoResetTicket.create({data:{creator_user_id:creatorA,quantity:5,remaining:5,reason:'만료 QA',expires_at:new Date(Date.now()-1000)}});
  let t=(await tickets(creatorA)).data;assert.equal(t.summary.count,3);assert.equal(new Date(t.summary.nextExpiresAt).getTime(),soon.expires_at.getTime());
  assert.deepEqual(t.items.map(i=>i.status).sort(),['active','active','expired']);
  const row=(await api('/admin/ai-photo-grants?search='+prefix,undefined,'viewer')).data.items.find(r=>r.creatorId===creatorA);assert.equal(row.resetTickets,3);
  // creator side: nothing used yet -> refused without spending
  await assert.rejects(useAiPhotoTicket(db,creatorA),e=>e.getResponse().code==='NOTHING_TO_RESET');
  await charge(creatorA,10);await limiter.limit('ai-photo:total',100000,86400);const totalBefore=(await db.authRateBucket.findUnique({where:{id:totalId}})).count;
  const r1=await useAiPhotoTicket(db,creatorA);assert.equal(r1.usedBefore,10);assert.equal(r1.tickets.count,2);assert.equal(await used(creatorA),0);
  assert.equal((await db.aiPhotoResetTicket.findUnique({where:{id:soon.id}})).remaining,0,'oldest expiry spent first');
  // no daily cap: use again the same day after more usage; two concurrent taps spend at most what is needed
  await charge(creatorA,3);const both=await Promise.allSettled([useAiPhotoTicket(db,creatorA),useAiPhotoTicket(db,creatorA)]);
  assert.equal(both.filter(x=>x.status==='fulfilled').length,1,'second concurrent tap finds nothing to reset');assert.equal((await ticketCountOf(creatorA)),1);
  assert.equal((await db.authRateBucket.findUnique({where:{id:totalId}})).count,totalBefore,'service-wide cap untouched');
  // revoke the remaining active batch; then nothing left
  const active=(await tickets(creatorA)).data.items.find(i=>i.status==='active');
  assert.equal((await api('/admin/ai-photo-grants/'+creatorB+'/tickets/'+active.id+'/revoke',{reason:'다른 사람'},'editor')).errorCode,'TICKET_NOT_FOUND');
  assert.equal((await api('/admin/ai-photo-grants/'+creatorA+'/tickets/'+active.id+'/revoke',{reason:'지원 종료'},'editor')).status,201);
  assert.equal((await api('/admin/ai-photo-grants/'+creatorA+'/tickets/'+active.id+'/revoke',{reason:'두 번'},'editor')).errorCode,'TICKET_NOT_ACTIVE');
  t=(await tickets(creatorA)).data;assert.equal(t.summary.count,0);assert.equal(t.items.find(i=>i.id===active.id).revokeReason,'지원 종료');
  await charge(creatorA,1);await assert.rejects(useAiPhotoTicket(db,creatorA),e=>e.getResponse().code==='NO_TICKET');
  // a creator who is not allow-listed cannot spend
  await assert.rejects(useAiPhotoTicket(db,inactive),e=>['NOTHING_TO_RESET','NO_TICKET'].includes(e.getResponse().code));// 2026-11-16: every member passes the editor check; a member without tickets has nothing to use
  const history=(await api('/admin/ai-photo-grants/'+creatorA+'/history',undefined,'viewer')).data.items.map(i=>i.action);
  for(const a of ['ticket_granted','ticket_used','ticket_revoked'])assert.ok(history.includes(a),a);
  const audits=await db.platformAuditLog.findMany({where:{entity_id:creatorA,action:{in:['admin.ai_photo_tickets_granted','admin.ai_photo_tickets_revoked','studio.ai_photo_ticket_used']}}});
  assert.deepEqual([...new Set(audits.map(a=>a.action))].sort(),['admin.ai_photo_tickets_granted','admin.ai_photo_tickets_revoked','studio.ai_photo_ticket_used']);
  assert.ok(!JSON.stringify(audits).includes('화보 촬영 지원'),'reason text not in audit');
 }finally{await db.authRateBucket.deleteMany({where:{id:{in:[creatorA,creatorB].map(id=>aiPhotoUsageId(id))}}});await db.$executeRaw`UPDATE auth_rate_buckets SET count=GREATEST(count-1,0) WHERE id=${totalId}`;
  await db.aiPhotoResetTicketUse.deleteMany({where:{creator_user_id:{in:members}}});await db.aiPhotoResetTicket.deleteMany({where:{creator_user_id:{in:members}}});}
 async function ticketCountOf(id){return (await require('../dist/src/platform/ai-photo-tickets').ticketSummary(db,id)).count;}
});

test('fan reset restores only daily free usage and the member list reports the new credit balance',async t=>{
 const {aiPhotoUsageId}=require('../dist/src/platform/ai-photo-grants');
 const {AiPhotoService}=require('../dist/src/platform/ai-photo');
 const {reserveMemberUsage,finishPhotoUsage}=require('../dist/src/platform/ai-photo-usage');
 const {refreshMemberBalance,memberBalanceSummaries}=require('../dist/src/platform/member-balance-summary');
 const fan=crypto.randomUUID();members.push(fan);
 await db.member.create({data:{id:fan,email:fan+'@ai-photo.test.invalid',name:'일반 회원 QA',nickname:'일반 회원 QA',preferred_username:prefix+'fan',password_hash:'unused',email_verified:true,status:'CONFIRMED'}});
 const dailyLimit=app.get(AiPhotoService).settings.perDay;
 const daily={key:'ai-photo:creator-day:'+fan,max:dailyLimit,seconds:86400},total={key:'ai-photo:test-total:'+fan,max:100,seconds:86400};
 const totalId=digest(total.key+':'+Math.floor(Date.now()/86400000)),usageId=aiPhotoUsageId(fan);
 t.after(async()=>{await db.memberBalanceSummary.deleteMany({where:{member_id:{in:members}}});await db.beanLot.deleteMany({where:{member_id:fan}});await db.authRateBucket.deleteMany({where:{id:{in:[usageId,totalId]}}});await db.aiShopOrder.deleteMany({where:{creator_id:fan}});await db.aiHeartWallet.deleteMany({where:{user_id:fan}});await db.aiPhotoResetTicket.deleteMany({where:{creator_user_id:fan}});});
 const reservation=await reserveMemberUsage(db,fan,crypto.randomUUID(),2.5,daily,total);
 const order={creator_id:fan,product_id:'fixture',name:'QA',amount:100,quantity:5,remaining:4.5,validity_days:30,terms:'QA',environment:'test'};
 await db.aiShopOrder.createMany({data:[
  {...order,request_key:crypto.randomUUID(),status:'paid',expires_at:new Date(Date.now()+86400000)},
  {...order,request_key:crypto.randomUUID(),status:'paid',expires_at:new Date(Date.now()-86400000)},
  {...order,request_key:crypto.randomUUID(),status:'pending',expires_at:new Date(Date.now()+86400000)},
 ]});
 await db.aiHeartWallet.create({data:{user_id:fan,credits:2.5}});
 await db.aiPhotoResetTicket.create({data:{creator_user_id:fan,quantity:1,remaining:1,reason:'QA',expires_at:new Date(Date.now()+86400000)}});
 const now=new Date(),future=new Date(+now+2*86400000);
 const lot={member_id:fan,release_at:now,available:25};
 await db.beanLot.createMany({data:[
  {...lot,bucket:'purchased'},
  {...lot,bucket:'promotion',expires_at:new Date(+now+86400000)},
  {...lot,bucket:'promotion',expires_at:new Date(+now-86400000)},
  {...lot,bucket:'purchased',frozen:true},
  {...lot,bucket:'earned-paid'},
 ]});
 const memberRow=async()=>{const response=await api('/admin/members?type=fan&search='+fan,undefined,'viewer');assert.equal(response.status,200);assert.equal(response.data.total,1);return response.data.items[0];};
 assert.equal((await memberRow()).spendableBeans,null);
 await db.$transaction(tx=>refreshMemberBalance(tx,fan,['beans','paid','rewards','daily'],now,true));
 assert.equal((await memberRow()).spendableBeans,50);
 assert.deepEqual((await memberBalanceSummaries(db,[fan],future)).get(fan),{ready:true,spendableBeans:25,paidRemaining:0,rewardRemaining:2.5,usedToday:0});
 const list=async()=>(await memberRow()).aiPhotoBalance;
 assert.deepEqual(await list(),{usedToday:2.5,freeRemaining:dailyLimit-2.5,paidRemaining:4.5,rewardRemaining:2.5,remaining:dailyLimit+4.5});
 const resetPath=id=>'/admin/members/'+id+'/ai-photo-quota-reset';
 const body={reason:'일반 회원 요청 QA'};
 assert.equal((await api(resetPath(fan),body,'anonymous')).status,401);
 assert.equal((await api(resetPath(fan),body,'viewer')).status,403);
 assert.equal((await api(resetPath(fan),body,'editor','POST',false)).status,403);
 assert.equal((await api(resetPath(fan),{reason:' '},'editor')).errorCode,'INVALID_REASON');
 assert.equal((await api(resetPath(creatorA),body,'editor')).errorCode,'FAN_REQUIRED');
 assert.equal((await api(resetPath(crypto.randomUUID()),body,'editor')).errorCode,'MEMBER_NOT_FOUND');
 assert.equal(await db.aiPhotoGrant.findUnique({where:{creator_user_id:fan}}),null);
 const reset=await api(resetPath(fan),body,'editor');
 assert.equal(reset.status,201,JSON.stringify(reset));
 assert.deepEqual(await list(),{usedToday:0,freeRemaining:dailyLimit,paidRemaining:4.5,rewardRemaining:2.5,remaining:dailyLimit+7});
 assert.equal((await db.authRateBucket.findUnique({where:{id:totalId}})).count,1);
 assert.equal((await db.aiPhotoResetTicket.findFirst({where:{creator_user_id:fan}})).remaining,1);
 assert.equal((await api(resetPath(fan),body,'editor')).errorCode,'NOTHING_TO_RESET');
 await reserveMemberUsage(db,fan,crypto.randomUUID(),0.5,daily,total);
 await finishPhotoUsage(db,reservation,false,true);
 assert.equal((await list()).usedToday,0.5,'refund from pre-reset reservation cannot mutate the new daily bucket');
 const history=await db.aiPhotoGrantChange.findMany({where:{creator_user_id:fan}});
 assert.deepEqual(history.map(row=>[row.action,row.reason]),[['quota_reset',body.reason]]);
 const audit=await db.platformAuditLog.findFirst({where:{entity_id:fan,action:'admin.ai_photo_quota_reset'}});
 assert.ok(audit);
 assert.ok(!JSON.stringify(audit).includes(body.reason));
 await db.member.update({where:{id:fan},data:{enabled:false}});
 assert.equal((await api(resetPath(fan),body,'editor')).errorCode,'MEMBER_DISABLED');
 assert.equal((await list()).freeRemaining,0);
});
