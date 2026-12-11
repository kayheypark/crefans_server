require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
// 2026-11-15 user decision: signed-out visitors try AI photos and post the result. The post is public in the feed for 24 hours,
// then private; signing in on the same browser moves it to the account. AI: three credits plus a first-post reward, 10 per IP a day, 200 per day overall,
// no hearts. Providers are stubs (no network).
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const mediaRoot=fs.mkdtempSync(path.join(os.tmpdir(),'guest-'));
Object.assign(process.env,{LOCAL_AUTH_SECRET:'r'.repeat(64),DATA_ENCRYPTION_KEY:'a'.repeat(64),TELEGRAM_OPERATIONS_BOT_TOKEN:'',TELEGRAM_OPERATIONS_CHAT_ID:'',SMTP_HOST:'',BEAN_LEDGER_ENABLED:'false',AUTH_PROVIDER:'local',MEDIA_STORAGE:'local',MEDIA_ROOT:mediaRoot,AI_PHOTO_BYTEPLUS_API_KEY:'seedream-test-key',AI_PHOTO_OPENAI_API_KEY:'sk-test-'+'x'.repeat(20),AI_PHOTO_DAILY_TOTAL:'100000'});
const sharp=require('sharp'),db=require('../dist/src/prisma/create-client').createPrismaClient(),{NestFactory}=require('@nestjs/core'),{PlatformModule}=require('../dist/src/platform/module');
const {PlatformStudioService}=require('../dist/src/platform/studio.service'),{PlatformService}=require('../dist/src/platform/service'),{AiPhotoService}=require('../dist/src/platform/ai-photo'),guestModule=require('../dist/src/platform/guest'),{requestContext}=require('../dist/src/platform/request-context');
const {GuestService,GUEST_CONSENT_VERSION,GUEST_COOKIE,guestFromRequest}=guestModule;
const tag=crypto.randomBytes(3).toString('hex'),members=[],guests=[];let app,studio,service,photos,guestsService,member;
const code=wanted=>e=>e.getResponse?.().code===wanted;
// 2026-12-08: hourly guest caps. Tests run many generations within one hour, so the all-guest hourly cap is raised for the file
// (restored in after) and the network hourly window is cleared where a test needs the next hour.
const {KEY:HOURLY_KEY,raiseGuestHourlyCap}=require('./guest-hourly-cap.cjs');let restoreHourly;
async function nextHour(ipHash){const {guestQuotaEpoch}=require('../dist/src/platform/guest-policy'),{digest}=require('../dist/src/auth/local/credentials'),epoch=await guestQuotaEpoch(db);
 await db.authRateBucket.deleteMany({where:{id:digest('ai-photo:guest-ip-hour:'+(epoch?epoch+':':'')+ipHash+':'+Math.floor(Date.now()/3600000))}});}
const png=(w,h)=>sharp({create:{width:w,height:h,channels:3,background:{r:200,g:120,b:160}}}).png().toBuffer();
async function stub(url,init){if(url.endsWith('/moderations'))return new Response(JSON.stringify({results:[{flagged:false}]}),{status:200});if(url.endsWith('/images/generations'))return new Response(JSON.stringify({data:[{b64_json:(await png(1024,1536)).toString('base64')}]}),{status:200});throw new Error('unexpected '+url);}
function browser(){const jar={};return{req:{get cookies(){return jar;}},res:{cookie(name,value){jar[name]=value;},clearCookie(name){delete jar[name];}}};}
async function startGuest(){const b=browser();await guestsService.start(b.req,b.res,{consent:true,version:GUEST_CONSENT_VERSION});const id=guestFromRequest(b.req);guests.push(id);return{...b,id};}
async function upload(owner,metadata){const id=crypto.randomUUID();fs.writeFileSync(path.join(mediaRoot,id),await sharp(await png(600,900)).webp().toBuffer());await db.media.create({data:{id,user_sub:owner,type:'IMAGE',original_name:'s.webp',file_name:id,file_size:1,mime_type:'image/webp',original_url:`/api/v1/media/${id}/file`,s3_upload_key:`local/${id}`,processing_status:'COMPLETED',processed_at:new Date(),...(metadata?{metadata}:{})}});return id;}
const post=extra=>({title:'체험 글 '+tag,body:'비로그인 체험',status:'published',commentsEnabled:true,media:[],...extra});
// 2026-11-23: a trial post needs at least one of the guest's AI results (GUEST_AI_RESULT_REQUIRED).
const aiPost=async(owner,extra)=>post({media:[{id:await upload(owner,{aiGenerated:true})}],...extra});
const edit=(sourceId,extra)=>({sourceId,kind:'pose',style:'photo',prompt:'벤치에 앉은 포즈',consent:'true',...extra});
before(async()=>{
 globalThis.__release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);
 const result=require('node:child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(result.status,0,result.stdout+result.stderr);
 member=crypto.randomUUID();members.push(member);await db.member.create({data:{id:member,email:member+'@guest.test.invalid',name:'체험 연결 QA',nickname:'체험 연결 QA',preferred_username:'guestclaim_'+tag,password_hash:'unused',email_verified:true,status:'CONFIRMED'}});
 restoreHourly=await raiseGuestHourlyCap(db);
 app=await NestFactory.create(PlatformModule,{logger:false});await app.init();studio=app.get(PlatformStudioService);service=app.get(PlatformService);photos=app.get(AiPhotoService);photos.fetcher=stub;guestsService=app.get(GuestService);
});
after(async()=>{await app?.close();try{await restoreHourly?.();}catch{}try{const owners=[...members,...guests];await db.aiTrialSummary.deleteMany({where:{id:{in:guests}}});const posts=await db.posting.findMany({where:{user_sub:{in:owners}},select:{id:true}});await db.postingMedia.deleteMany({where:{posting_id:{in:posts.map(p=>p.id)}}});await db.posting.deleteMany({where:{id:{in:posts.map(p=>p.id)}}});await db.media.deleteMany({where:{user_sub:{in:owners}}});await db.member.deleteMany({where:{id:{in:members}}});}finally{await db.$disconnect();await globalThis.__release?.();fs.rmSync(mediaRoot,{recursive:true,force:true});}});

test('a guest needs the consent of the current notice; the cookie holds a random token, the server only its hash',async()=>{
 const b=browser();await assert.rejects(guestsService.start(b.req,b.res,{consent:true,version:'old'}),code('GUEST_CONSENT_REQUIRED'));assert.equal(b.req.cookies[GUEST_COOKIE],undefined);
 await guestsService.start(b.req,b.res,{consent:true,version:GUEST_CONSENT_VERSION});const token=b.req.cookies[GUEST_COOKIE];assert.match(token,/^[A-Za-z0-9_-]{43}$/);
 const id=guestFromRequest(b.req);guests.push(id);assert.match(id,/^guest:[0-9a-f]{40}$/);assert.ok(!id.includes(token));
 await guestsService.start(b.req,b.res,{consent:true,version:GUEST_CONSENT_VERSION});assert.equal(b.req.cookies[GUEST_COOKIE],token,'an existing visitor keeps the same token');
});

test('replay consent is always offered with the required trial consent (privacy 17항) and versioned',async()=>{
 const version=guestModule.GUEST_REPLAY_CONSENT_VERSION,request={consent:true,version:GUEST_CONSENT_VERSION},selected={replayConsent:{agreed:true,version}};
 const status=()=>guestsService.status({cookies:{}},()=>{throw Error('anonymous status has no saved quota');});
 assert.equal((await status()).replayConsentVersion,version);
 const plain=await startGuest();
 assert.equal(await db.platformAuditLog.count({where:{entity_id:plain.id,action:'guest.replay_consented'}}),0);
 assert.equal((await guestsService.status(plain.req,async()=>({limit:3,remaining:3,postRewardClaimed:false,shareRewardClaimed:false}))).replayConsented,false,'no replay consent recorded');
 const stale=browser();
 await assert.rejects(guestsService.start(stale.req,stale.res,{...request,replayConsent:{agreed:true,version:'old'}}),code('GUEST_REPLAY_CONSENT_INVALID'));
 assert.equal(stale.req.cookies[GUEST_COOKIE],undefined);
 const agreed=browser();
 await guestsService.start(agreed.req,agreed.res,{...request,...selected});
 const id=guestFromRequest(agreed.req);guests.push(id);
 const rows=await db.platformAuditLog.findMany({where:{entity_id:id,action:{in:['guest.consented','guest.replay_consented']}}});
 assert.equal(rows.length,2);
 assert.equal(rows.find(row=>row.action==='guest.replay_consented').metadata.policyVersion,version);
 assert.equal((await guestsService.status(agreed.req,async()=>({limit:3,remaining:3,postRewardClaimed:false,shareRewardClaimed:false}))).replayConsented,true,'recorded replay consent unmasks the trial screens');
});

// 2026-11-20 user decision: the reward is paid at the first share (share sheet finished or link copied), once per browser.
test('AI result share grants one credit at the first share of the guest\'s own result, once',async()=>{
 const owner=await startGuest(),other=await startGuest();
 const result=await upload(owner.id,{aiGenerated:true}),original=await upload(owner.id),second=await upload(owner.id,{aiGenerated:true});
 const done=id=>guestsService.shareDone(owner.req,id);
 await assert.rejects(done('bad id!'),code('GUEST_SHARE_INVALID'));
 await assert.rejects(done(original),code('GUEST_SHARE_NOT_FOUND'));
 const foreign=await upload(other.id,{aiGenerated:true});
 await assert.rejects(done(foreign),code('GUEST_SHARE_NOT_FOUND'));
 assert.equal((await photos.guestQuota(owner.id)).remaining,3);
 const twice=await Promise.all([done(result),done(result)]);
 assert.equal(twice.filter(row=>row.granted).length,1,'concurrent shares pay once');
 assert.deepEqual(await done(second),{granted:false},'a later share of another result pays nothing');
 const quota=await photos.guestQuota(owner.id);
 assert.equal(quota.remaining,4);assert.equal(quota.shareRewardClaimed,true);assert.equal(quota.postRewardClaimed,false);
 assert.equal(await db.platformAuditLog.count({where:{entity_id:owner.id,action:'guest.ai_result_share_reward'}}),1);
 assert.equal(typeof guestsService.shareVisit,'undefined','visits no longer pay');
});

// 2026-12-11 user decision: the +1 floating guide's Coupang link pays one credit once a day, separate from the 3-credit costume link.
test('+1 guide Coupang link grants one credit once a day and stacks with the costume link reward',async()=>{
 const owner=await startGuest();
 const realNow=Date.now,day=Math.floor(realNow()/86400000);
 try{
  Date.now=()=>day*86400000+3600000;
  let s=await guestsService.status(owner.req,id=>photos.guestQuota(id));assert.equal(s.coupangRewardClaimed,false);assert.equal(s.coupangReward,1);
  const twice=await Promise.all([guestsService.coupangClick(owner.req),guestsService.coupangClick(owner.req)]);
  assert.equal(twice.filter(r=>r.granted).length,1,'concurrent clicks pay once');
  let q=await photos.guestQuota(owner.id);assert.equal(q.remaining,4);assert.equal(q.coupangRewardClaimed,true);assert.equal(q.shopRewardClaimed,false,'separate from the costume link');
  assert.deepEqual(await guestsService.shopClick(owner.req),{granted:true});assert.equal((await photos.guestQuota(owner.id)).remaining,7,'stacks with the costume link');
  assert.equal(await db.platformAuditLog.count({where:{entity_id:owner.id,action:'guest.coupang_link_reward'}}),1);
  Date.now=()=>(day+1)*86400000+60000;
  q=await photos.guestQuota(owner.id);assert.equal(q.coupangRewardClaimed,false);assert.equal(q.remaining,3);
  assert.deepEqual(await guestsService.coupangClick(owner.req),{granted:true},'again the next day');
 }finally{Date.now=realNow;}
 await assert.rejects(guestsService.coupangClick({headers:{},cookies:{}}),e=>e.getStatus?.()>=400);
});

// 2026-11-22 user decision: opening the Coupang costume link pays three credits once per browser a day, independent of the share reward.
test('Coupang costume link click grants three credits once a day; it stacks with the share reward and resets at 09:00 KST',async()=>{
 const owner=await startGuest(),result=await upload(owner.id,{aiGenerated:true});
 const realNow=Date.now,day=Math.floor(realNow()/86400000);
 try{
  Date.now=()=>day*86400000+3600000;
  assert.equal((await guestsService.status(owner.req,id=>photos.guestQuota(id))).shopRewardClaimed,false);
  const twice=await Promise.all([guestsService.shopClick(owner.req),guestsService.shopClick(owner.req)]);
  assert.equal(twice.filter(r=>r.granted).length,1,'concurrent clicks pay once');
  let q=await photos.guestQuota(owner.id);assert.equal(q.remaining,6);assert.equal(q.shopRewardClaimed,true);
  const s=await guestsService.status(owner.req,id=>photos.guestQuota(id));assert.equal(s.shopRewardClaimed,true);assert.equal(s.shopReward,3);
  assert.deepEqual(await guestsService.shareDone(owner.req,result),{granted:true});assert.equal((await photos.guestQuota(owner.id)).remaining,7,'stacks with share');
  assert.equal(await db.platformAuditLog.count({where:{entity_id:owner.id,action:'guest.costume_shop_reward'}}),1);
  Date.now=()=>(day+1)*86400000+60000;
  q=await photos.guestQuota(owner.id);assert.equal(q.shopRewardClaimed,false);assert.equal(q.remaining,3);
  assert.deepEqual(await guestsService.shopClick(owner.req),{granted:true},'again the next day');
 }finally{Date.now=realNow;}
 await assert.rejects(guestsService.shopClick({headers:{},cookies:{}}),e=>e.getStatus?.()>=400);
});

// 2026-11-20 user decisions: guest credits refill to 3 every day at 09:00 KST (00:00 UTC) and the share reward can be earned
// again the next day; yesterday's leftovers do not carry over.
test('guest credits and the share reward reset at the next 09:00 KST',async()=>{
 const owner=await startGuest(),result=await upload(owner.id,{aiGenerated:true});
 const realNow=Date.now,day=Math.floor(realNow()/86400000);
 try{
  Date.now=()=>day*86400000+3600000;// 10:00 KST today
  assert.equal((await photos.guestQuota(owner.id)).remaining,3);
  assert.deepEqual(await guestsService.shareDone(owner.req,result),{granted:true});assert.deepEqual(await guestsService.shareDone(owner.req,result),{granted:false});
  assert.equal((await photos.guestQuota(owner.id)).remaining,4);
  Date.now=()=>(day+1)*86400000+60000;// 09:01 KST tomorrow
  const next=await photos.guestQuota(owner.id);assert.equal(next.remaining,3,'refilled to 3, no carry-over');assert.equal(next.shareRewardClaimed,false);
  assert.deepEqual(await guestsService.shareDone(owner.req,result),{granted:true},'the share reward can be earned again');
  assert.equal((await photos.guestQuota(owner.id)).remaining,4);
 }finally{Date.now=realNow;}
});

test('a guest publishes only, without comments or tips; the post is in the feed for 24 hours and then closed',async()=>{
 const g=await startGuest();
 await assert.rejects(studio.saveContent(g.id,post({status:'draft'}),{guest:true}),code('GUEST_PUBLISH_ONLY'));
 await studio.saveContent(g.id,await aiPost(g.id),{guest:true});const row=await db.posting.findFirst({where:{user_sub:g.id},include:{medias:{include:{media:true}}}});
 assert.equal(row.status,'PUBLISHED');assert.equal(row.allow_comments,false);assert.equal(row.allow_tips,false);assert.equal(row.is_membership,false);
 assert.equal(await service.access(row,undefined),true);const dto=await service.post(row,undefined,false);assert.equal(dto.commentsEnabled,false);assert.equal(dto.tipsEnabled,false);
 const feed=await service.postPage(undefined);assert.ok(feed.posts.some(p=>p.id===row.id),'whole feed shows the guest post');const author=feed.creators.find(c=>c.id===g.id);assert.equal(author.isGuest,true);assert.equal(author.name,'체험 사용자');
 assert.equal((await service.postDetail(row.id)).creator.isGuest,true);
 await db.posting.update({where:{id:row.id},data:{published_at:new Date(Date.now()-25*3600000)}});const old={...row,published_at:new Date(Date.now()-25*3600000)};
 assert.equal(await service.access(old,undefined),false,'closed after 24 hours');assert.equal(await service.access(old,member),false);
 assert.ok(!(await service.postPage(undefined)).posts.some(p=>p.id===row.id));await assert.rejects(service.postDetail(row.id),code('POST_NOT_FOUND'));
 assert.ok(!(await service.postSearch(undefined,'체험 글 '+tag)).posts.some(p=>p.id===row.id),'guest posts stay out of search');
});

test('signing in on the same browser moves guest posts and photos to the account; posts past 24 hours stay private',async()=>{
 const g=await startGuest();const photo=await upload(g.id,{aiGenerated:true});
 await studio.saveContent(g.id,post({title:'최근 체험 '+tag,media:[{id:photo}]}),{guest:true});await studio.saveContent(g.id,await aiPost(g.id,{title:'지난 체험 '+tag}),{guest:true});
 await db.posting.updateMany({where:{user_sub:g.id,title:'지난 체험 '+tag},data:{published_at:new Date(Date.now()-48*3600000)}});
 const other=browser();assert.deepEqual(await guestsService.claim(member,other.req,other.res),{claimed:0},'a browser without the cookie claims nothing');
 assert.deepEqual(await guestsService.claim(member,g.req,g.res),{claimed:2});assert.equal(g.req.cookies[GUEST_COOKIE],undefined,'cookie cleared');
 const moved=await db.posting.findMany({where:{user_sub:member}});assert.equal(moved.length,2);assert.equal(moved.find(p=>p.title==='최근 체험 '+tag).is_public,true);assert.equal(moved.find(p=>p.title==='지난 체험 '+tag).is_public,false);
 assert.equal((await db.media.findUnique({where:{id:photo}})).user_sub,member);assert.equal(await db.posting.count({where:{user_sub:g.id}}),0);
});

test('ongoing guest publication stays in the feed and detail after 48 hours and after claim',async()=>{
 const g=await startGuest();
 const saved=await studio.saveContent(g.id,{...await aiPost(g.id),publicationPolicy:'ongoing-v1'},{guest:true});
 await db.posting.update({where:{id:saved.id},data:{published_at:new Date(Date.now()-48*3600000)}});
 assert.equal((await service.postDetail(saved.id)).post.canAccess,true);
 let cursor;let found=false;
 do{const page=await service.postPage(undefined,undefined,cursor);found=page.posts.some(post=>post.id===saved.id);cursor=page.nextCursor;}while(!found&&cursor);
 assert.ok(found);
 await db.posting.update({where:{id:saved.id},data:{is_public:false}});
 await assert.rejects(service.postDetail(saved.id),code('POST_NOT_FOUND'));
 await db.posting.update({where:{id:saved.id},data:{is_public:true}});
 await guestsService.claim(member,g.req,g.res);
 assert.equal((await service.postDetail(saved.id)).post.canAccess,true);
});

test('three trial credits, a single transactional publishing reward and the shared network cap',async()=>{
 const g=await startGuest(),photo=await upload(g.id),ip={ipHash:'iphash'+tag};
 await assert.rejects(photos.edit(g.id,edit(photo,{libraryIds:'["x"]'}),undefined,ip),code('GUEST_FEATURE_UNAVAILABLE'));
 await assert.rejects(photos.edit(g.id,edit(photo,{heartGameId:'game'}),undefined,ip),code('INVALID_GAME'));// 2026-11-21: guests play the server-verified heart game; an unknown game id is refused
 assert.equal((await guestsService.status(g.req,id=>photos.guestQuota(id))).postRewardClaimed,false);
 assert.equal(await photos.guestRemaining(g.id),3);
 const first=await requestContext.run({ip:'198.51.100.7',peerIp:'198.51.100.7',requestId:crypto.randomUUID()},()=>photos.edit(g.id,edit(photo,{generationMethod:'fast'}),undefined,ip));
 assert.equal(first.remaining,2.5);
 assert.equal((await db.media.findUnique({where:{id:first.images[0].id}})).user_sub,g.id);
 await photos.edit(g.id,edit(photo,{generationMethod:'precise'}),undefined,ip);
 await photos.edit(g.id,edit(photo,{generationMethod:'fast'}),undefined,ip);
 await assert.rejects(photos.edit(g.id,edit(photo),undefined,ip),code('GUEST_AI_LIMIT'));
 await assert.rejects(studio.saveContent(g.id,post({media:[{id:photo}]}),{guest:true}),code('GUEST_AI_RESULT_ONLY'));
 assert.equal(await photos.guestRemaining(g.id),0,'refused publication does not grant credits');
 const published=await Promise.all([
   studio.saveContent(g.id,post({media:[{id:first.images[0].id}]}),{guest:true}),
   studio.saveContent(g.id,await aiPost(g.id,{title:'후속 체험 글 '+tag}),{guest:true}),
 ]);
 assert.deepEqual(published.map(result=>result.rewardGranted).sort(),[0,1]);
 const status=await guestsService.status(g.req,id=>photos.guestQuota(id));
 assert.equal(status.remaining,1);
 assert.equal(status.limit,4);
 assert.equal(status.postRewardClaimed,true);
 for(let n=0;n<2;n++)await photos.edit(g.id,edit(photo,{generationMethod:'fast'}),undefined,ip);
 const extra=await startGuest(),extraPhoto=await upload(extra.id);
 // 2026-12-08: one network may make 5 an hour (GUEST_IP_HOURLY_LIMIT); the refused try is kept and the next hour opens again.
 await assert.rejects(photos.edit(extra.id,edit(extraPhoto,{generationMethod:'fast'}),undefined,ip),e=>code('GUEST_IP_HOURLY_LIMIT')(e)&&/\d\d:00에 다시/.test(e.getResponse().message));
 assert.equal(await photos.guestRemaining(extra.id),3,'hourly network refusal does not debit the visitor');
 await nextHour(ip.ipHash);
 for(let n=0;n<4;n++)await photos.edit(extra.id,edit(extraPhoto,{generationMethod:'fast'}),undefined,ip);
 const h=await startGuest(),hp=await upload(h.id);
 assert.equal((await photos.edit(h.id,edit(hp),undefined,ip)).remaining,2);
 await assert.rejects(photos.edit(h.id,edit(hp),undefined,ip),code('GUEST_IP_LIMIT'));
 assert.equal(await photos.guestRemaining(h.id),2,'network refusal does not debit the other visitor');
});

test('spam guard: 10 trial posts per visitor a day',async()=>{
 const g=await startGuest();await requestContext.run({ip:'203.0.113.'+(Math.floor(Math.random()*200)+1),peerIp:'x',requestId:crypto.randomUUID()},async()=>{for(let i=0;i<10;i++)await guestsService.guard('post',g.id);await assert.rejects(guestsService.guard('post',g.id),code('GUEST_RATE_LIMITED'));});
});

// 2026-11-15 user decisions (night-work /ask-me): a guest post carries only the guest's own AI results; guests have their own daily
// AI budget and never use the members' service-wide cap; a public trial post (within 24 hours) still stays out of search.
test("a guest post accepts only the guest's own AI results, never an uploaded original or someone else's result",async()=>{
 const g=await startGuest(),h=await startGuest(),original=await upload(g.id),result=await upload(g.id,{aiGenerated:true}),other=await upload(h.id,{aiGenerated:true});
 await assert.rejects(studio.saveContent(g.id,post({media:[{id:original}]}),{guest:true}),code('GUEST_AI_RESULT_ONLY'));
 await assert.rejects(studio.saveContent(g.id,post({media:[{id:result},{id:original}]}),{guest:true}),code('GUEST_AI_RESULT_ONLY'));
 await assert.rejects(studio.saveContent(g.id,post({media:[{id:other}]}),{guest:true}),code('INVALID_MEDIA'));
 await assert.rejects(studio.saveContent(g.id,post({title:'사진 없음 '+tag}),{guest:true}),code('GUEST_AI_RESULT_REQUIRED'),'2026-11-23: a trial post without any AI photo is refused');
 assert.equal(await db.posting.count({where:{user_sub:g.id,title:'사진 없음 '+tag}}),0);
 await studio.saveContent(g.id,post({title:'결과만 '+tag,media:[{id:result}]}),{guest:true});
 assert.equal(await db.posting.count({where:{user_sub:g.id,title:'결과만 '+tag}}),1);
});

test('a public trial post (within 24 hours) is in the feed but not in search',async()=>{
 const g=await startGuest(),title='검색 제외 '+tag;
 await studio.saveContent(g.id,await aiPost(g.id,{title}),{guest:true});const row=await db.posting.findFirst({where:{user_sub:g.id,title}});
 assert.ok((await service.postPage(undefined)).posts.some(p=>p.id===row.id),'public in the feed now');
 assert.ok(!(await service.postSearch(undefined,title)).posts.some(p=>p.id===row.id),'still not searchable');
});

test("guest AI: the 200-a-day guest budget closes trials without touching the members' service-wide cap",async()=>{
 const {digest}=require('../dist/src/auth/local/credentials');const DAY=86400,windowId=key=>digest(`${key}:${Math.floor(Date.now()/(DAY*1000))}`);
 const read=async key=>(await db.authRateBucket.findUnique({where:{id:windowId(key)}}))?.count||0;
 const g=await startGuest(),photo=await upload(g.id),ip={ipHash:'budget'+tag};
 const memberTotal=await read('ai-photo:total');
 await photos.edit(g.id,edit(photo),undefined,ip);
 assert.equal(await read('ai-photo:total'),memberTotal,'a guest generation does not count against ai-photo:total');
 const guestTotal=await read('ai-photo:guest-total');assert.ok(guestTotal>=1);
 const id=windowId('ai-photo:guest-total'),expires=new Date((Math.floor(Date.now()/(DAY*1000))+1)*DAY*1000);
 await db.authRateBucket.upsert({where:{id},create:{id,count:200,expires_at:expires},update:{count:200}});
 try{
  const before=await photos.guestRemaining(g.id);
  await assert.rejects(photos.edit(g.id,edit(photo),undefined,{ipHash:'budget2'+tag}),code('GUEST_DAILY_CLOSED'));
  assert.equal(await photos.guestRemaining(g.id),before,'the visitor keeps the refused try');
  assert.equal(await read('ai-photo:total'),memberTotal,'still untouched');
 }finally{await db.authRateBucket.update({where:{id},data:{count:guestTotal}});}
});

test('2026-12-08: the all-guest hourly cap closes this hour with the signup bonus, keeps the try and alerts once',async()=>{
 const {digest}=require('../dist/src/auth/local/credentials'),hour=Math.floor(Date.now()/3600000),id=digest('ai-photo:guest-total-hour:'+hour);
 const g=await startGuest(),photo=await upload(g.id),ip={ipHash:'hourly'+tag};
 await db.platformSetting.update({where:{key:HOURLY_KEY},data:{value:{limit:7}}});
 const prior=(await db.authRateBucket.findUnique({where:{id}}))?.count;
 await db.authRateBucket.upsert({where:{id},create:{id,count:7,expires_at:new Date((hour+1)*3600000)},update:{count:7}});
 try{
  const before=await photos.guestRemaining(g.id);
  for(let n=0;n<2;n++)await assert.rejects(photos.edit(g.id,edit(photo),undefined,ip),e=>{const r=e.getResponse();return r.code==='GUEST_HOURLY_SIGNUP_BONUS'&&/^기본 10장 \+ 가입보상 \d+장$/.test(r.message);});
  assert.equal(await photos.guestRemaining(g.id),before,'the visitor keeps the refused try');
  const alerts=await db.platformOperationalEvent.findMany({where:{dedupe_key:'guest-ai-hour-closed:'+hour}});
  assert.equal(alerts.length,1,'one Telegram alert per closed hour');assert.equal(alerts[0].type,'guest.ai_hour_closed');assert.equal(alerts[0].data.limit,7);assert.match(alerts[0].data['마감 시간대(KST)'],/^\d\d:00~\d\d:00$/);
  // Without a bonus left (claimed), the plain hourly refusal names the next opening hour.
  await db.$executeRaw`UPDATE guest_closure_offers SET claimed_by='claimed-elsewhere' WHERE guest_id=${g.id}`;
  await assert.rejects(photos.edit(g.id,edit(photo),undefined,ip),e=>code('GUEST_HOURLY_CLOSED')(e)&&e.getResponse().message.includes(String((hour+1+9)%24).padStart(2,'0')+':00에 다시 열려요'));
  // An operator raising the cap reopens this hour at once.
  await db.platformSetting.update({where:{key:HOURLY_KEY},data:{value:{limit:8}}});
  await photos.edit(g.id,edit(photo),undefined,ip);
 }finally{
  await db.platformSetting.update({where:{key:HOURLY_KEY},data:{value:{limit:100000}}});
  if(prior===undefined)await db.authRateBucket.deleteMany({where:{id}});else await db.authRateBucket.update({where:{id},data:{count:prior}});
  await db.platformOperationalEvent.deleteMany({where:{dedupe_key:'guest-ai-hour-closed:'+hour}});await db.$executeRaw`DELETE FROM guest_closure_offers WHERE guest_id=${g.id}`;
 }
});

test('2026-11-16: the guest author edits the category, title and body of their own post; others, empty text and deletion stay refused',async()=>{
 const g=await startGuest(),other=await startGuest();
 assert.equal((await guestsService.status(g.req,async()=>0)).authorId,g.id,'the session tells the browser its own author id');
 await studio.saveContent(g.id,await aiPost(g.id,{title:'고칠 글 '+tag}),{guest:true});const row=await db.posting.findFirst({where:{user_sub:g.id,title:'고칠 글 '+tag}});
 await studio.updateGuestText(g.id,row.id,{title:' 새 제목 ',body:'새 내용',status:'draft',media:[],allow_comments:true});
 const after=await db.posting.findUnique({where:{id:row.id}});assert.equal(after.title,'새 제목');assert.equal(after.content,'새 내용');
 assert.equal(after.status,'PUBLISHED','other fields in the request are ignored');assert.equal(after.allow_comments,false);assert.equal(after.is_deleted,false);
 await assert.rejects(studio.updateGuestText(other.id,row.id,{title:'남의 글',body:'x'}),code('POST_NOT_FOUND'),'another visitor cannot edit it');
 await assert.rejects(studio.updateGuestText(g.id,row.id,{title:'',body:'x'}),code('INVALID_INPUT'));await assert.rejects(studio.updateGuestText(g.id,row.id,{title:'x',body:' '}),code('INVALID_INPUT'));
 assert.equal((await db.posting.findUnique({where:{id:row.id}})).title,'새 제목');
 const category=await db.creatorCategory.create({data:{name:'guest-cat-'+tag}});
 try{
  await studio.updateGuestText(g.id,row.id,{title:'새 제목',body:'새 내용',category:category.name});
  assert.equal((await db.posting.findUnique({where:{id:row.id}})).category_id,category.id);
  await assert.rejects(studio.updateGuestText(other.id,row.id,{title:'제목',body:'내용',category:category.name}),code('POST_NOT_FOUND'));
 }finally{await db.posting.update({where:{id:row.id},data:{category_id:null}});await db.creatorCategory.delete({where:{id:category.id}});}
 const routes=Reflect.getMetadataKeys?Object.getOwnPropertyNames(require('../dist/src/platform/guest').GuestController.prototype):[];assert.ok(!routes.some(n=>/delete/i.test(n)),'no guest delete route');
});

test('2026-11-16: before linking, the signed-in browser can count its trial posts; nothing moves until claim is called',async()=>{
 const g=await startGuest();await studio.saveContent(g.id,await aiPost(g.id,{title:'연동 전 '+tag}),{guest:true});
 assert.deepEqual(await guestsService.claimable(member,g.req),{posts:1});
 assert.equal(await db.posting.count({where:{user_sub:g.id}}),1,'counting moves nothing');
 assert.deepEqual(await guestsService.claimable(member,browser().req),{posts:0},'a browser without a trial has nothing');
});

// 2026-11-20 user request: console "AI 체험관리" — uploads (the sample shown as the sample), each generation with presets and
// result, and the post, for one trial. Generations are recorded the way AiPhotoService records them (audit row + encrypted request).
test('admin AI trial history: list counts, detail with sample/presets/results/posts, photo access limited to the trial and audited',async()=>{
 const {listAiTrials,aiTrialDetail,aiTrialMedia,SAMPLE_PHOTO_NAME}=require('../dist/src/platform/admin-ai-trials');
 const {recordAiRequest}=require('../dist/src/platform/ai-photo-failures'),{ConfigService}=require('@nestjs/config'),config=app.get(ConfigService);
 const admin={id:'admin-'+tag,role:'SUPER_ADMIN',is_active:true},viewer={id:'viewer-'+tag,role:'SUB_ADMIN',is_active:true,permissions:{members:{view:false}}};
 const g=browser();await guestsService.start(g.req,g.res,{consent:true,version:GUEST_CONSENT_VERSION,source:{utmSource:'daangn',utmCampaign:'ai_photo',referrerHost:'Bad Host!',landingPath:'/service/landing-ai-image-generation'}});g.id=guestFromRequest(g.req);guests.push(g.id);
 await guestsService.start(g.req,g.res,{consent:true,version:GUEST_CONSENT_VERSION,source:{utmSource:'x'}});
 const other=await startGuest();
 const sample=await upload(g.id),own=await upload(g.id);await db.media.update({where:{id:sample},data:{original_name:SAMPLE_PHOTO_NAME}});
 const result=await upload(g.id,{aiGenerated:true,aiSourceId:sample}),foreign=await upload(other.id);
 const requestId=crypto.randomUUID(),failedId=crypto.randomUUID();
 const row=(action,request_id,metadata={})=>({category:'business',action,level:'info',actor_id:g.id,request_id,release:'test',environment:'test',metadata});
 await db.platformAuditLog.createMany({data:[row('ai-photo.succeeded',requestId,{targetId:result}),row('ai-photo.failed',failedId,{errorCode:'moderation_blocked'})]});
 await recordAiRequest(db,config,{prompt:'벤치에 앉은 포즈',costumeIds:'["313a28"]',backgroundId:'b7a101',presetKeys:'[{"kind":"pose","key":"의자에 앉기"}]',editKinds:'["outfit","pose"]',generationMethod:'fast'},{requestId,actorId:g.id,stage:'done',provider:'seedream'},{count:1,targetId:result});
 const published=await studio.saveContent(g.id,post({media:[{id:result}]}),{guest:true});
 const session='0190f3a2-7c1d-7e2a-9b3c-4d5e6f708192';
 await assert.rejects(guestsService.replaySession(g.req,'not-a-uuid'),code('GUEST_REPLAY_SESSION_INVALID'));
 assert.deepEqual(await guestsService.replaySession(g.req,session),{recorded:true});
 assert.deepEqual(await guestsService.replaySession(g.req,session.toUpperCase()),{recorded:true});
 assert.equal(await db.platformAuditLog.count({where:{action:'guest.replay_session',entity_id:g.id}}),1,'the same session is stored once');
 // 2026-11-22: the PostHog visitor number (distinct_id) is stored once and only when it is a UUID; the console searches by either number.
 const visitor=crypto.randomUUID(),session2=crypto.randomUUID();
 assert.deepEqual(await guestsService.replaySession(g.req,session2,visitor.toUpperCase()),{recorded:true});
 await guestsService.replaySession(g.req,session2,visitor);await guestsService.replaySession(g.req,session,'not-a-uuid');
 assert.equal(await db.platformAuditLog.count({where:{action:'guest.replay_visitor',entity_id:g.id}}),1,'the visitor number is stored once, a non-UUID is ignored');
 for(const q of [visitor,' '+session2.toUpperCase()+' ',g.id]){const found=await listAiTrials(db,admin,{q});assert.deepEqual(found.items.map(i=>i.id),[g.id],q);assert.equal(found.total,1);}
 assert.deepEqual((await listAiTrials(db,admin,{q:crypto.randomUUID()})).items,[],'an unknown number finds nothing');
 await assert.rejects(listAiTrials(db,admin,{q:'hello'}),code('AI_TRIAL_QUERY_INVALID'));

 // 2026-12-07: the list reads the worker-refreshed summary (one worker tick).
 await require('../dist/src/platform/admin-ai-trials').refreshTrialSummaries(db);
 const list=await listAiTrials(db,admin,{});const item=list.items.find(i=>i.id===g.id);
 assert.ok(item,'the trial is listed');assert.equal(list.pageSize,30);assert.ok(list.total>=2);
 assert.deepEqual({uploads:item.uploads,sampleUploads:item.sampleUploads,generated:item.generated,succeeded:item.succeeded,failed:item.failed,posts:item.posts,claimed:item.claimed},{uploads:2,sampleUploads:1,generated:1,succeeded:1,failed:1,posts:1,claimed:false});
 assert.ok(list.items.findIndex(i=>i.id===other.id)<list.items.findIndex(i=>i.id===g.id),'newest trial first');
 assert.equal(item.entry,'당근 · utm_source=daangn · utm_campaign=ai_photo','first entry kept, invalid referrer dropped');
 assert.equal(list.items.find(i=>i.id===other.id).entry,null,'no source → no entry');

 const detail=await aiTrialDetail(db,admin,g.id,config);
 assert.equal(detail.entry.landingPath,'service:landing-ai-image-generation');assert.equal(detail.entry.referrerHost,undefined);
 assert.deepEqual(detail.uploads.map(u=>[u.id,u.sample]),[[sample,true],[own,false]]);
 assert.deepEqual(detail.uploads[0].results,[result],'the result is linked to its source photo');
 assert.deepEqual(detail.results.map(r=>r.id),[result]);
 const ok=detail.generations.find(x=>x.outcome==='succeeded'),bad=detail.generations.find(x=>x.outcome==='failed');assert.equal(detail.generations.length,2);
 assert.equal(ok.outcome,'succeeded');assert.equal(ok.resultId,result);assert.equal(ok.prompt,'벤치에 앉은 포즈');
 assert.deepEqual(ok.options.costumes,[{id:'313a28',name:'nikke-rapi'}]);
 assert.deepEqual(ok.options.editKinds,['outfit','pose'],'multipart JSON string becomes an array (production console crash 2026-11-20)');assert.equal(ok.options.backgroundId,'b7a101');
 assert.deepEqual(ok.options.presets.find(p=>p.kind==='pose'),{kind:'pose',key:'의자에 앉기'});
 assert.equal(bad.outcome,'failed');assert.equal(bad.errorCode,'moderation_blocked');assert.equal(bad.detail,'expired','no stored request → shown as expired');
 assert.deepEqual(detail.replays.map(r=>[r.sessionId,r.url]),[[session,'https://us.posthog.com/replay/'+session],[session2,'https://us.posthog.com/replay/'+session2]],'visitor numbers are not replay links');
 assert.equal(detail.posts.length,1);assert.equal(detail.posts[0].id,published.id);assert.deepEqual(detail.posts[0].mediaIds,[result]);
 assert.ok(await db.platformAuditLog.findFirst({where:{action:'admin.ai_trial_viewed',entity_id:g.id}}),'detail view is audited');

 assert.equal((await aiTrialMedia(db,admin,g.id,sample)).id,sample);
 assert.ok(await db.platformAuditLog.findFirst({where:{action:'admin.ai_trial_media_viewed',entity_id:g.id}}),'photo view is audited');
 await assert.rejects(aiTrialMedia(db,admin,g.id,foreign),code('MEDIA_NOT_FOUND'),'another trial’s photo is refused');
 await assert.rejects(aiTrialDetail(db,admin,'guest:'+'0'.repeat(40),config),code('AI_TRIAL_NOT_FOUND'));
 await assert.rejects(listAiTrials(db,viewer,{}),code('ADMIN_FORBIDDEN'));
 await assert.rejects(aiTrialMedia(db,viewer,g.id,sample),code('ADMIN_FORBIDDEN'));
});

// 2026-11-22 user request: each signed-in operator stars trials and lists only their own stars.
test('admin AI trial favorites are per operator, filter the list, and combine with search',async()=>{
 const {listAiTrials,aiTrialDetail,setTrialFavorite}=require('../dist/src/platform/admin-ai-trials');
 const config=app.get(require('@nestjs/config').ConfigService);
 const tag=crypto.randomBytes(4).toString('hex'),a={id:'fav-a-'+tag,role:'SUPER_ADMIN',is_active:true},b={id:'fav-b-'+tag,role:'SUPER_ADMIN',is_active:true};
 const viewer={id:'fav-v-'+tag,role:'SUB_ADMIN',is_active:true,permissions:{members:{view:false}}};
 const g1=await startGuest(),g2=await startGuest();
 try{
  assert.deepEqual((await listAiTrials(db,a,{favorites:'1'})).items,[],'no stars yet');
  assert.deepEqual(await setTrialFavorite(db,a,g1.id,true),{id:g1.id,favorite:true,count:1});
  await Promise.all([setTrialFavorite(db,a,g2.id,true),setTrialFavorite(db,a,g2.id,true)]);
  const mine=await listAiTrials(db,a,{favorites:'1'});assert.deepEqual(mine.items.map(i=>i.id).sort(),[g1.id,g2.id].sort());assert.equal(mine.total,2);assert.ok(mine.items.every(i=>i.favorite));
  assert.deepEqual((await listAiTrials(db,b,{favorites:'1'})).items,[],'another operator sees no stars');
  // 2026-12-07: the list reads the worker-refreshed summary (one worker tick).
  await require('../dist/src/platform/admin-ai-trials').refreshTrialSummaries(db);
  assert.equal((await listAiTrials(db,b,{})).items.find(i=>i.id===g1.id)?.favorite,false);
  assert.deepEqual((await listAiTrials(db,a,{favorites:'1',q:g2.id})).items.map(i=>i.id),[g2.id],'search within stars');
  assert.equal((await aiTrialDetail(db,a,g1.id,config)).favorite,true);assert.equal((await aiTrialDetail(db,b,g1.id,config)).favorite,false);
  assert.deepEqual(await setTrialFavorite(db,a,g1.id,false),{id:g1.id,favorite:false,count:1});
  assert.deepEqual((await listAiTrials(db,a,{favorites:'1'})).items.map(i=>i.id),[g2.id]);
  await assert.rejects(setTrialFavorite(db,a,'guest:'+'0'.repeat(40),true),code('AI_TRIAL_NOT_FOUND'));
  await assert.rejects(setTrialFavorite(db,a,g1.id,'yes'),code('AI_TRIAL_FAVORITE_INVALID'));
  await assert.rejects(setTrialFavorite(db,viewer,g1.id,true),e=>e.getStatus?.()===403);
 }finally{await db.platformSetting.deleteMany({where:{key:{in:['admin-fav:ai-trial:'+a.id,'admin-fav:ai-trial:'+b.id]}}});}
});

// 2026-11-23 user request: the trial list shows an IP, the detail every IP seen, and the console searches by an exact IP
// (IPv4, IPv6 in any spelling, IPv4-mapped IPv6). The operator's own reads (category admin) never count as the trial's IP.
test('admin AI trial IP: list IP with fallback, detail IP list, exact IP search, admin rows excluded',async()=>{
 const {listAiTrials,aiTrialDetail}=require('../dist/src/platform/admin-ai-trials');
 const config=app.get(require('@nestjs/config').ConfigService),admin={id:'ip-'+tag,role:'SUPER_ADMIN',is_active:true};
 const r=()=>crypto.randomInt(1,255),v4=`198.18.${r()}.${r()}`,later=`198.19.${r()}.${r()}`,fallback=`198.19.${r()}.${r()}`,operator=`198.18.${r()}.${r()}`;
 const hex=crypto.randomBytes(2).toString('hex').replace(/^0+/,'')||'1',v6=`2001:db8:${hex}::7`;
 const startAt=async ip=>{const b=browser();await requestContext.run({ip,peerIp:ip,requestId:crypto.randomUUID()},()=>guestsService.start(b.req,b.res,{consent:true,version:GUEST_CONSENT_VERSION}));const id=guestFromRequest(b.req);guests.push(id);return id;};
 const g4=await startAt(v4),g6=await startAt(v6),none=(await startGuest()).id;
 const row=(action,extra)=>({category:'business',action,level:'info',release:'test',environment:'test',metadata:{},...extra});
 await db.platformAuditLog.createMany({data:[
  row('ai-photo.succeeded',{actor_id:g4,ip:later,occurred_at:new Date(Date.now()+1000)}),
  row('ai-photo.failed',{actor_id:none,ip:fallback}),
  {...row('admin.ai_trial_viewed',{entity_id:g4,ip:operator}),category:'admin'},
 ]});
 const ids=async q=>(await listAiTrials(db,admin,{q})).items.map(i=>i.id);
 assert.deepEqual(await ids(v4),[g4],'IPv4');
 assert.deepEqual(await ids(' ::FFFF:'+v4+' '),[g4],'IPv4-mapped IPv6 finds the IPv4 trial');
 assert.deepEqual(await ids(`2001:0DB8:${hex.padStart(4,'0').toUpperCase()}:0:0:0:0:7`),[g6],'IPv6 in an expanded, upper-case spelling');
 assert.deepEqual(await ids(later),[g4],'any of the trial’s own rows counts');
 assert.deepEqual(await ids(fallback),[none]);
 assert.deepEqual(await ids(operator),[],'the operator’s read of a trial is not the trial’s IP');
 assert.deepEqual(await ids('198.18.255.254'),[],'an unknown IP finds nothing');
 for(const q of ['198.18.1','198.18.1.1.1','2001:db8::zz','198.18.1.1/24','198.18','fe80::1%en0'])await assert.rejects(listAiTrials(db,admin,{q}),code('AI_TRIAL_QUERY_INVALID'),q);
 await assert.rejects(listAiTrials(db,admin,{q:'hello'}),e=>e.getResponse?.().message==='체험 번호, PostHog 세션·방문자 번호, IP 주소를 입력해 주세요.');

 // 2026-12-07: the list reads the worker-refreshed summary (one worker tick).
 await require('../dist/src/platform/admin-ai-trials').refreshTrialSummaries(db);
 const listed=new Map((await listAiTrials(db,admin,{})).items.map(i=>[i.id,i.ip]));
 assert.equal(listed.get(g4),v4,'the first consent IP, not a later one');assert.equal(listed.get(g6),v6);
 assert.equal(listed.get(none),fallback,'no consent IP → the trial’s latest row with an IP');

 const detail=await aiTrialDetail(db,admin,g4,config);
 assert.deepEqual(detail.ips.map(x=>[x.ip,x.count]),[[later,1],[v4,1]],'distinct IPs, newest first, operator IP excluded');
 assert.ok(detail.ips.every(x=>x.firstAt&&x.lastAt));
 assert.deepEqual((await aiTrialDetail(db,admin,g6,config)).ips.map(x=>x.ip),[v6]);
});

// 2026-12-07 user request ("체험 기록 페이지 너무 늦게 열린다"): the list reads ai_trial_summaries. The worker refreshes trials
// with new rows each minute and every trial once an hour; a trial whose consent row is gone loses its summary.
test('admin AI trial list summary: new activity shows after a worker tick, a searched trial is summarized on the spot, gone trials drop',async()=>{
 const {listAiTrials,refreshTrialSummaries}=require('../dist/src/platform/admin-ai-trials');
 const admin={id:'sum-'+tag,role:'SUPER_ADMIN',is_active:true},g=await startGuest();
 assert.ok(await refreshTrialSummaries(db)>=1);
 let row=(await listAiTrials(db,admin,{q:g.id})).items[0];assert.deepEqual([row.uploads,row.generated],[0,0]);
 await upload(g.id);await upload(g.id,{aiGenerated:true});
 assert.deepEqual([(await listAiTrials(db,admin,{q:g.id})).items[0].uploads],[0],'the list may lag until the next worker tick');
 await refreshTrialSummaries(db);
 row=(await listAiTrials(db,admin,{q:g.id})).items[0];assert.deepEqual([row.uploads,row.generated],[1,1],'picked up by the incremental refresh');
 const fresh=await startGuest();await db.aiTrialSummary.deleteMany({where:{id:fresh.id}});
 assert.deepEqual((await listAiTrials(db,admin,{q:fresh.id})).items.map(i=>i.id),[fresh.id],'a searched trial not summarized yet is summarized on the spot');
 await db.platformAuditLog.deleteMany({where:{action:'guest.consented',entity_id:fresh.id}});
 await db.platformSetting.update({where:{key:'ai-trial-summary:state'},data:{value:{since:Date.now(),fullAt:Date.now()-3600001}}});
 await refreshTrialSummaries(db);assert.equal(await db.aiTrialSummary.count({where:{id:fresh.id}}),0,'the hourly full refresh drops a trial whose consent row is gone');
 const state=(await db.platformSetting.findUnique({where:{key:'ai-trial-summary:state'}})).value;assert.ok(Date.now()-state.fullAt<60000);
});

// 2026-11-24 user request: operators comment on AI trial posts as the official crefans account; members and visitors still cannot.
test('official-account comments on trial posts: operator only, public list shows them, notices only after linking, delete',async()=>{
 const {addOfficialTrialComment,deleteOfficialTrialComment,OFFICIAL_ACCOUNT_ENV}=require('../dist/src/platform/official-trial-comments');
 const {aiTrialDetail}=require('../dist/src/platform/admin-ai-trials'),{ConfigService}=require('@nestjs/config'),config=app.get(ConfigService);
 const admin={id:'admin-oc-'+tag,role:'SUPER_ADMIN',is_active:true},viewOnly={id:'viewer-oc-'+tag,role:'SUB_ADMIN',is_active:true,permissions:{members:{view:true},content:{view:true}}};
 const official=crypto.randomUUID(),fan=crypto.randomUUID(),linked=crypto.randomUUID();members.push(official,fan,linked);
 for(const [id,name] of [[official,'크레팬스 '+tag],[fan,'체험 팬 '+tag],[linked,'체험 연결 '+tag]])await db.member.create({data:{id,email:id+'@guest.test.invalid',name,nickname:name,preferred_username:'oc_'+id.slice(0,8),password_hash:'unused',email_verified:true,status:'CONFIRMED'}});
 await db.creator.create({data:{user_id:official,display_name:'크레팬스 '+tag,is_verified:true}});
 const previous=process.env[OFFICIAL_ACCOUNT_ENV];const posts=[];
 try{
  const g=await startGuest(),other=await startGuest();
  const {id:postId}=await studio.saveContent(g.id,await aiPost(g.id),{guest:true});posts.push(postId);
  const {id:otherPost}=await studio.saveContent(other.id,await aiPost(other.id),{guest:true});posts.push(otherPost);
  delete process.env[OFFICIAL_ACCOUNT_ENV];
  await assert.rejects(addOfficialTrialComment(db,config,admin,g.id,postId,{body:'환영해요'}),code('OFFICIAL_ACCOUNT_UNAVAILABLE'),'unset = feature off');
  assert.equal((await aiTrialDetail(db,admin,g.id,config)).officialAccount,null);
  process.env[OFFICIAL_ACCOUNT_ENV]=official;
  await assert.rejects(addOfficialTrialComment(db,config,viewOnly,g.id,postId,{body:'환영해요'}),code('ADMIN_PERMISSION_REQUIRED'),'content.update needed');
  await assert.rejects(addOfficialTrialComment(db,config,admin,g.id,otherPost,{body:'환영해요'}),code('AI_TRIAL_POST_NOT_FOUND'),'only that trial’s posts');
  await assert.rejects(addOfficialTrialComment(db,config,admin,g.id,postId,{body:'  '}),code('INVALID_INPUT'));
  const first=await addOfficialTrialComment(db,config,admin,g.id,postId,{body:' 크레팬스에 오신 걸 환영해요 '});
  const row=await db.comment.findUnique({where:{id:first.id}});assert.equal(row.author_id,official);assert.equal(row.official_by,admin.id);assert.equal(row.content,'크레팬스에 오신 걸 환영해요');
  assert.equal((await db.posting.findUnique({where:{id:postId}})).comment_count,1);assert.equal((await db.posting.findUnique({where:{id:postId}})).allow_comments,false,'comments stay closed');
  const audit=await db.platformAuditLog.findFirst({where:{action:'admin.official_comment_created',entity_id:first.id}});assert.equal(audit.metadata.changedBy,admin.id);assert.equal(audit.metadata.guest,g.id);
  assert.equal(await db.memberNotification.count({where:{actor_id:official}}),0,'a visitor author gets no notice');
  // Public views: listed (anonymous too) as official with the account's name and verified badge; no replies; count shows on the card.
  const list=await service.comments(postId,undefined);assert.equal(list.length,1);assert.equal(list[0].official,true);assert.equal(list[0].author.name,'크레팬스 '+tag);assert.equal(list[0].author.isVerified,true);assert.equal(list[0].body,'크레팬스에 오신 걸 환영해요');
  assert.equal(JSON.stringify(list).includes(admin.id),false,'the operator is not exposed');
  assert.deepEqual(await service.comments(postId,undefined,first.id),[],'no replies on a closed post');
  const page=await service.commentPage(postId,fan);assert.equal(page.comments.length,1);assert.equal(page.nextOffset,null);
  const dto=await service.post(await db.posting.findUnique({where:{id:postId},include:{medias:{include:{media:true}}}}),undefined,false);assert.equal(dto.comments,1);assert.equal(dto.commentsEnabled,false);
  // Members (and the official member itself through the normal route) still cannot comment, reply or like on trial posts.
  await assert.rejects(service.addComment(fan,postId,{body:'저도요'}),code('COMMENTS_DISABLED'));
  await assert.rejects(service.addComment(fan,postId,{body:'답글',parentId:first.id}),code('COMMENTS_DISABLED'));
  await assert.rejects(service.addComment(official,postId,{body:'일반 경로 답글',parentId:first.id}),code('COMMENTS_DISABLED'),'the official account takes no replies either (service-page top-level comments: next test)');
  await assert.rejects(service.likeComment(fan,postId,first.id,true),code('COMMENTS_DISABLED'));
  const detail=await aiTrialDetail(db,admin,g.id,config);assert.deepEqual(detail.officialAccount,{name:'크레팬스 '+tag});
  assert.deepEqual(detail.posts[0].officialComments.map(c=>[c.id,c.body,c.by.id]),[[first.id,'크레팬스에 오신 걸 환영해요',admin.id]]);
  // After the visitor links the trial to an account, a new official comment notifies that member like an ordinary comment.
  await guestsService.claim(linked,g.req,g.res);
  const second=await addOfficialTrialComment(db,config,admin,g.id,postId,{body:'가입 축하해요'});
  const notices=await db.memberNotification.findMany({where:{actor_id:official}});assert.deepEqual(notices.map(n=>[n.member_id,n.type,n.text,n.path]),[[linked,'comment','내 게시물에 새 댓글이 달렸습니다.',`/post/${postId}`]]);
  // Delete: only the trial's official comments; the count drops once and the list no longer shows it.
  await assert.rejects(deleteOfficialTrialComment(db,viewOnly,g.id,postId,second.id),code('ADMIN_PERMISSION_REQUIRED'));
  await assert.rejects(deleteOfficialTrialComment(db,admin,other.id,postId,second.id),code('AI_TRIAL_POST_NOT_FOUND'));
  await deleteOfficialTrialComment(db,admin,g.id,postId,second.id);
  await assert.rejects(deleteOfficialTrialComment(db,admin,g.id,postId,second.id),code('COMMENT_NOT_FOUND'),'twice');
  assert.equal((await db.posting.findUnique({where:{id:postId}})).comment_count,1);
  assert.deepEqual((await service.comments(postId,linked)).map(c=>c.id),[first.id]);
  assert.ok(await db.platformAuditLog.findFirst({where:{action:'admin.official_comment_deleted',entity_id:second.id,metadata:{path:'$.changedBy',equals:admin.id}}}));
  // Unrelated: a creator post with comments switched off still lists no ordinary comments.
  const normal=await db.comment.create({data:{posting_id:postId,author_id:fan,content:'예전 일반 댓글'}});
  assert.deepEqual((await service.comments(postId,undefined)).map(c=>c.id),[first.id],'ordinary comments stay hidden while closed');
  await assert.rejects(deleteOfficialTrialComment(db,admin,g.id,postId,normal.id),code('COMMENT_NOT_FOUND'),'not an official comment');
 }finally{
  if(previous===undefined)delete process.env[OFFICIAL_ACCOUNT_ENV];else process.env[OFFICIAL_ACCOUNT_ENV]=previous;
  await db.memberNotification.deleteMany({where:{actor_id:official}});await db.comment.deleteMany({where:{posting_id:{in:posts}}});await db.creator.deleteMany({where:{user_id:official}});
 }
});

// 2026-11-24 user request ("여기서 쓸 수 있게 하라고"): signed in as the official account, the service page writes and deletes
// top-level comments on a visitor's AI trial post; everyone else (and replies/likes) stays closed. canComment tells the page.
test('official account comments on a trial post from the service page; others stay closed; canComment per viewer',async()=>{
 const {OFFICIAL_ACCOUNT_ENV,SERVICE_WRITER}=require('../dist/src/platform/official-trial-comments');
 const {aiTrialDetail}=require('../dist/src/platform/admin-ai-trials'),{ConfigService}=require('@nestjs/config'),config=app.get(ConfigService);
 const admin={id:'admin-os-'+tag,role:'SUPER_ADMIN',is_active:true};
 const official=crypto.randomUUID(),fan=crypto.randomUUID();members.push(official,fan);
 for(const [id,name] of [[official,'크레팬스 공식 '+tag],[fan,'서비스 팬 '+tag]])await db.member.create({data:{id,email:id+'@guest.test.invalid',name,nickname:name,preferred_username:'os_'+id.slice(0,8),password_hash:'unused',email_verified:true,status:'CONFIRMED'}});
 const previous=process.env[OFFICIAL_ACCOUNT_ENV];const posts=[];
 const dto=async(id,viewer)=>service.post(await db.posting.findUnique({where:{id},include:{medias:{include:{media:true}}}}),viewer,false);
 try{
  const g=await startGuest();
  const {id:postId}=await studio.saveContent(g.id,await aiPost(g.id),{guest:true});posts.push(postId);
  const {id:closedPost}=await studio.saveContent(fan,post({commentsEnabled:false}));posts.push(closedPost);
  const {id:openPost}=await studio.saveContent(fan,post({commentsEnabled:true}));posts.push(openPost);
  // Control: without the env the official member is an ordinary member here.
  delete process.env[OFFICIAL_ACCOUNT_ENV];
  assert.equal((await dto(postId,official)).canComment,false);
  await assert.rejects(service.addComment(official,postId,{body:'설정 전'}),code('COMMENTS_DISABLED'),'env unset = closed');
  process.env[OFFICIAL_ACCOUNT_ENV]=official;
  // canComment: true only for the official account on the trial post; open posts for any signed-in member; never signed out.
  assert.deepEqual([await dto(postId,official),await dto(postId,fan),await dto(postId,undefined),await dto(postId,g.id)].map(d=>[d.commentsEnabled,d.canComment]),[[false,true],[false,false],[false,false],[false,false]]);
  assert.equal((await dto(closedPost,official)).canComment,false,'a member post with comments closed stays closed to the official account');
  assert.deepEqual([await dto(openPost,fan),await dto(openPost,official),await dto(openPost,undefined)].map(d=>d.canComment),[true,true,false]);
  // Others: members, the visitor and a member post with comments closed are refused.
  await assert.rejects(service.addComment(fan,postId,{body:'저도요'}),code('COMMENTS_DISABLED'));
  await assert.rejects(service.addComment(g.id,postId,{body:'비회원'}),code('COMMENTS_DISABLED'));
  await assert.rejects(service.addComment(official,closedPost,{body:'닫힌 회원 글'}),code('COMMENTS_DISABLED'));
  // The official account writes: stored as official (official_by = the account), counted, listed to everyone with own for itself.
  assert.deepEqual(await service.addComment(official,postId,{body:' 서비스 화면에서 환영해요 '}),{message:'댓글을 등록했습니다.'});
  const row=await db.comment.findFirst({where:{posting_id:postId,author_id:official}});assert.equal(row.official_by,official);assert.equal(row.content,'서비스 화면에서 환영해요');assert.equal(row.parent_id,null);
  assert.equal((await db.posting.findUnique({where:{id:postId}})).comment_count,1);assert.equal((await db.posting.findUnique({where:{id:postId}})).allow_comments,false,'comments stay closed');
  const anon=await service.comments(postId,undefined);assert.deepEqual(anon.map(c=>[c.id,c.official,c.own,c.body]),[[row.id,true,undefined,'서비스 화면에서 환영해요']]);
  assert.equal((await service.comments(postId,official))[0].own,true);
  assert.equal((await service.commentPage(postId,fan)).comments.length,1);
  assert.equal(await db.memberNotification.count({where:{actor_id:official}}),0,'a visitor author gets no notice');
  // Replies and likes stay closed, the official account included.
  await assert.rejects(service.addComment(official,postId,{body:'답글',parentId:row.id}),code('COMMENTS_DISABLED'));
  await assert.rejects(service.likeComment(official,postId,row.id,true),code('COMMENTS_DISABLED'));
  await assert.rejects(service.likeComment(fan,postId,row.id,true),code('COMMENTS_DISABLED'));
  // The console trial view shows who wrote it as the service page, not an operator.
  const detail=await aiTrialDetail(db,admin,g.id,config);assert.deepEqual(detail.posts[0].officialComments.map(c=>[c.id,c.by.id,c.by.name]),[[row.id,official,SERVICE_WRITER]]);
  // Delete: only the author; the count drops and the list empties.
  await assert.rejects(service.deleteComment(fan,postId,row.id),code('NOT_COMMENT_AUTHOR'));
  assert.deepEqual(await service.deleteComment(official,postId,row.id),{message:'댓글을 삭제했습니다.'});
  assert.equal((await db.posting.findUnique({where:{id:postId}})).comment_count,0);
  assert.deepEqual(await service.comments(postId,undefined),[]);
 }finally{
  if(previous===undefined)delete process.env[OFFICIAL_ACCOUNT_ENV];else process.env[OFFICIAL_ACCOUNT_ENV]=previous;
  await db.memberNotification.deleteMany({where:{actor_id:official}});await db.comment.deleteMany({where:{posting_id:{in:posts}}});
 }
});

// 2026-11-24: signed-in members get the trial's 'AI로 내용 작성' at POST /studio/content/caption (login guard, own rate buckets, no trial funnel step).
test('member caption route: login guard, per-account bucket separate from guests, no caption_written funnel step',async()=>{
 const {PlatformStudioController}=require('../dist/src/platform/studio.controller'),{PlatformAuthGuard}=require('../dist/src/platform/platform-auth.guard'),{GuestCaptionService}=require('../dist/src/platform/guest-caption'),{digest}=require('../dist/src/auth/local/credentials');
 assert.ok((Reflect.getMetadata('__guards__',PlatformStudioController)||[]).includes(PlatformAuthGuard));
 const captions=app.get(GuestCaptionService),fetcher=captions.fetcher;captions.fetcher=async url=>url.endsWith('/moderations')?new Response(JSON.stringify({results:[{flagged:false}]})):new Response(JSON.stringify({output:[{type:'message',content:[{type:'output_text',text:'{"title":"메이드 데이","body":"메이드복으로 AI 사진을 만들어 봤어요."}'}]}]}));
 const funnel=async()=>Number((await db.$queryRaw`SELECT COALESCE(SUM(count),0) AS n FROM funnel_step_daily WHERE step='caption_written'`)[0].n);
 const bucket=async key=>(await db.authRateBucket.findUnique({where:{id:digest(`${key}:${Math.floor(Date.now()/86400000)}`)}}))?.count||0;
 const before=await funnel(),mine=await bucket('member-caption:'+member);
 try{
  const out=await app.get(PlatformStudioController).caption({items:['메이드복']},{user:{sub:member}});
  assert.equal(typeof out.title,'string');assert.equal(typeof out.body,'string');assert.ok(['ai','template'].includes(out.source));
  assert.equal(await bucket('member-caption:'+member),mine+1);assert.equal(await funnel(),before,'member calls are not a trial funnel step');
 }finally{captions.fetcher=fetcher;}
});
// 2026-11-24 user decision: with text already written, the same routes polish it (shared buckets). A failure is an error, not the
// template, so the editor keeps the text; a guest's failed polish is not a caption_written funnel step.
test('caption polish over the routes: shares the daily buckets, harmful or failed polish is an error and not a funnel step',async()=>{
 const {PlatformStudioController}=require('../dist/src/platform/studio.controller'),{GuestCaptionService}=require('../dist/src/platform/guest-caption'),{digest}=require('../dist/src/auth/local/credentials');
 const captions=app.get(GuestCaptionService),fetcher=captions.fetcher,sent=[];
 captions.fetcher=async(url,init)=>{const body=JSON.parse(init.body);sent.push(body);if(url.endsWith('/moderations'))return new Response(JSON.stringify({results:[{flagged:/나쁜말/.test(body.input)}]}));return new Response(JSON.stringify({output:[{type:'message',content:[{type:'output_text',text:'{"title":"다듬은 제목","body":"다듬은 본문이에요."}'}]}]}));};
 const funnel=async()=>Number((await db.$queryRaw`SELECT COALESCE(SUM(count),0) AS n FROM funnel_step_daily WHERE step='caption_written'`)[0].n);
 const bucket=async key=>(await db.authRateBucket.findUnique({where:{id:digest(`${key}:${Math.floor(Date.now()/86400000)}`)}}))?.count||0;
 const controller=app.get(PlatformStudioController),guestController=app.get(guestModule.GuestController),g=await startGuest();
 try{
  const mine=await bucket('member-caption:'+member);
  assert.deepEqual(await controller.caption({items:['메이드복'],title:'내 제목',body:'맞춤법 틀린 본문'},{user:{sub:member}}),{title:'다듬은 제목',body:'다듬은 본문이에요.',source:'ai'});
  assert.equal(await bucket('member-caption:'+member),mine+1,'polishing shares the caption bucket');
  assert.match(sent.find(b=>b.instructions)?.input||'',/맞춤법 틀린 본문/);assert.doesNotMatch(JSON.stringify(sent),/메이드복/);
  await assert.rejects(controller.caption({title:'내 제목',body:'나쁜말 본문'},{user:{sub:member}}),code('CAPTION_TEXT_BLOCKED'));
  const before=await funnel();
  await assert.rejects(guestController.caption(g.req,{title:'나쁜말 제목'}),code('CAPTION_TEXT_BLOCKED'));assert.equal(await funnel(),before,'a refused polish is not counted');
  await assert.rejects(controller.caption({body:'가'.repeat(2001)},{user:{sub:member}}),code('CAPTION_TEXT_TOO_LONG'));
  captions.fetcher=async()=>{throw new Error('down');};
  await assert.rejects(controller.caption({title:'내 제목'},{user:{sub:member}}),code('CAPTION_UNAVAILABLE'));
 }finally{captions.fetcher=fetcher;}
});
