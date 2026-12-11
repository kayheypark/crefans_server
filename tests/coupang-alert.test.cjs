require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
// 2026-11-19 user request: every share button press is alerted to Telegram (AI 결과 공유, 게시물 공유 창). Uses the isolated e2e DB.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
Object.assign(process.env,{LOCAL_AUTH_SECRET:'r'.repeat(64),DATA_ENCRYPTION_KEY:'a'.repeat(64),TELEGRAM_OPERATIONS_BOT_TOKEN:'',TRUSTED_PROXY_IPS:'127.0.0.1',TELEGRAM_OPERATIONS_CHAT_ID:'',SMTP_HOST:'',BEAN_LEDGER_ENABLED:'false',AUTH_PROVIDER:'local',MEDIA_STORAGE:'local'});
const db=require('../dist/src/prisma/create-client').createPrismaClient(),{NestFactory}=require('@nestjs/core'),{PlatformModule}=require('../dist/src/platform/module');
const coupang=require('../dist/src/platform/coupang-alert'),policy=require('../dist/src/platform/operations-alert-policy'),{operationsAlertText}=require('../dist/src/platform/operations.service');
const IPHONE='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
let app,base;const ids=[];
const post=(body,ip='198.51.100.31',ua=IPHONE)=>fetch(base+'/api/v1/telemetry/coupang',{method:'POST',headers:{'content-type':'application/json','user-agent':ua,'x-crefans-client-ip':ip},body:JSON.stringify(body)});
const rows=async since=>{const r=await db.platformOperationalEvent.findMany({where:{type:{startsWith:'coupang.'},created_at:{gte:since}},orderBy:{created_at:'asc'}});for(const x of r)if(!ids.includes(x.id))ids.push(x.id);return r;};
before(async()=>{
 globalThis.__release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);
 const result=require('node:child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(result.status,0,result.stdout+result.stderr);
 app=await NestFactory.create(PlatformModule,{logger:false});
 const security=app.get(require('../dist/src/platform/security.service').PlatformSecurityService);app.use((req,res,next)=>{void security.middleware(req,res,next).catch(next);});app.setGlobalPrefix('api/v1');await app.listen(0,'127.0.0.1');base=await app.getUrl();
});
after(async()=>{await app?.close();try{if(ids.length){await db.platformAuditLog.deleteMany({where:{source_id:{in:ids}}}).catch(()=>{});await db.platformOperationalEvent.deleteMany({where:{id:{in:ids}}});}}finally{await db.$disconnect();await globalThis.__release?.();}});

// 2026-12-11 user request: Coupang clicks alert Telegram at once, labelled by where (+1 guide, result link, dynamic banner).
test('each Coupang click queues one immediate alert labelled by place, with the client IP',async()=>{
 assert.ok(!policy.DIGEST_TYPES.has('coupang.clicked')&&!policy.DEDUPE_TYPES.has('coupang.clicked'),'immediate, never digested or deduped');
 const since=new Date(Date.now()-1000);
 for(const where of ['guide','result','banner']){const res=await post({where});assert.equal(res.status,201);assert.deepEqual(await res.json(),{recorded:true});}
 const r=await rows(since);assert.equal(r.length,3);
 assert.deepEqual(r.map(x=>x.data['분류']),['+1 안내 쿠팡 버튼','사진 결과 하단 쿠팡 의상 링크','쿠팡 다이나믹 배너']);
 assert.equal(r[0].data['기기'],'모바일');assert.equal(r[0].ip,'198.51.100.31');
 const text=operationsAlertText(r[2],'prod','k'.repeat(32),'198.51.100.31');
 assert.match(text,/^\[crefans\] 쿠팡 클릭/);assert.match(text,/쿠팡 다이나믹 배너/);assert.doesNotMatch(text,/iPhone|Mozilla/);
});
test('unknown places and extra fields are 400; bots are not alerted',async()=>{
 const since=new Date(Date.now()-60000),before=new Set((await rows(since)).map(r=>r.id));
 for(const body of [{where:'feed'},{where:'guide',url:'https://x'},{},{where:'constructor'}]){const res=await post(body,'198.51.100.33');assert.equal(res.status,400,JSON.stringify(body));}
 const bot=await post({where:'guide'},'198.51.100.34','curl/8.4.0');assert.deepEqual(await bot.json(),{recorded:false});
 assert.equal((await rows(since)).filter(r=>!before.has(r.id)).length,0,'no new Coupang alert');
});
test('daily cap: after 200 alerts one cap notice without IP; a failing outbox never fails the request',async()=>{
 const calls=[],ops={record:async(...a)=>{calls.push(a);}},db200={platformOperationalEvent:{count:async()=>200}};
 const run=fn=>require('../dist/src/platform/request-context').requestContext.run({ip:'192.0.2.'+Math.floor(Math.random()*250+1),peerIp:'',requestId:'t'},fn);
 assert.deepEqual(await run(()=>coupang.reportCoupangClick(db200,ops,{where:'banner'},IPHONE)),{recorded:false});
 assert.equal(calls[0][0],'coupang.cap');assert.deepEqual(calls[0][3],{omitIp:true});
 const broken={record:async()=>{throw Error('down');}},db0={platformOperationalEvent:{count:async()=>0}};
 assert.deepEqual(await run(()=>coupang.reportCoupangClick(db0,broken,{where:'guide'},IPHONE)),{recorded:false});
});
