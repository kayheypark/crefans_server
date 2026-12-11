require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const mediaRoot=fs.mkdtempSync(path.join(os.tmpdir(),'member-ai-'));
Object.assign(process.env,{LOCAL_AUTH_SECRET:'r'.repeat(64),DATA_ENCRYPTION_KEY:'a'.repeat(64),TELEGRAM_OPERATIONS_BOT_TOKEN:'',TELEGRAM_OPERATIONS_CHAT_ID:'',SMTP_HOST:'',BEAN_LEDGER_ENABLED:'false',AUTH_PROVIDER:'local',MEDIA_STORAGE:'local',MEDIA_ROOT:mediaRoot});
const db=require('../dist/src/prisma/create-client').createPrismaClient(),{NestFactory}=require('@nestjs/core'),{ConfigService}=require('@nestjs/config'),{PlatformModule}=require('../dist/src/platform/module'),{cookieParser,originGuard}=require('../dist/src/platform/middleware'),{EnvelopeInterceptor,PlatformExceptionFilter}=require('../dist/src/platform/http');
const {recordAiRequest}=require('../dist/src/platform/ai-photo-failures');
const {listPhotoLibrary,photoLibraryReferences,savePhotoLibrary}=require('../dist/src/platform/ai-photo-library');
const {PlatformMediaStorage}=require('../dist/src/platform/media-storage');
const {PlatformStudioService}=require('../dist/src/platform/studio.service');
const {Readable}=require('node:stream');
const {queueLegacyLibraryPostCopies,watermarkNextMedia}=require('../dist/src/platform/media-watermark');
// 2026-11-24 user request: a console view of one member's AI photos (uploads, AI results, generation successes/failures) like the
// trial history, for any member (members.view; request text also needs logs.view). Every view and photo opened is audit-logged.
const members=[],admins=[],media=[],requests=[],cookies={},ui='http://127.0.0.1:3003';let app,base,release,member,other,ids;
async function get(p,user,headers={}){const r=await fetch(base+'/api/v1'+p,{headers:{Origin:ui,...(cookies[user]?{Cookie:cookies[user]}:{}),...headers}});const type=r.headers.get('content-type')||'';return{status:r.status,headers:r.headers,...(type.includes('json')?await r.json():{bytes:Buffer.from(await r.arrayBuffer())})};}
async function makeMember(){const id=crypto.randomUUID();members.push(id);await db.member.create({data:{id,email:id+'@member-ai.test.invalid',name:'AI 기록 QA',nickname:'AI기록'+id.slice(0,4),preferred_username:'ma_'+id.slice(0,8),password_hash:'unused',email_verified:true,status:'CONFIRMED',enabled:true}});return id;}
async function makeMedia(owner,{type='IMAGE',metadata,deleted=false,at}={}){const id=crypto.randomUUID();media.push(id);fs.writeFileSync(path.join(mediaRoot,id),'photo-'+id);
 await db.media.create({data:{id,user_sub:owner,type,original_name:'a.webp',file_name:id,file_size:10,mime_type:type==='IMAGE'?'image/webp':'video/mp4',original_url:`/api/v1/media/${id}/file`,s3_upload_key:`local/${id}`,processing_status:'COMPLETED',is_deleted:deleted,...(metadata?{metadata}:{}),...(at?{created_at:at}:{})}});return id;}
const audit=(action,request_id,metadata,at)=>({category:'business',action,level:'info',actor_id:member,request_id,release:'test',environment:'test',metadata,occurred_at:at});
before(async()=>{
 release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);
 const migrated=require("node:child_process").spawnSync(process.execPath,[require.resolve("prisma/build/index.js"),"migrate","deploy"],{env:process.env,encoding:"utf8"});assert.equal(migrated.status,0,migrated.stdout+migrated.stderr);
 for(const [key,permissions]of[['viewer',{members:{view:true}}],['logs',{members:{view:true},logs:{view:true}}],['none',{logs:{view:true}}]]){const a=await db.admin.create({data:{user_sub:crypto.randomUUID(),email:crypto.randomUUID()+'@member-ai.test.invalid',name:'AI 기록 운영 QA '+key,role:'MODERATOR',permissions}});admins.push(a);cookies[key]=await require('./admin-session.cjs')(db,a.id);}
 app=await NestFactory.create(PlatformModule,{logger:false});app.setGlobalPrefix('api/v1');app.use(cookieParser());app.use(originGuard(['http://127.0.0.1:3011'],[ui]));app.use((req,res,next)=>require('../dist/src/platform/request-context').requestContext.run({ip:'127.0.0.1',peerIp:'127.0.0.1',requestId:crypto.randomUUID()},next));app.useGlobalInterceptors(new EnvelopeInterceptor());app.useGlobalFilters(new PlatformExceptionFilter());await app.listen(0,'127.0.0.1');base=await app.getUrl();
 member=await makeMember();other=await makeMember();
 const t=n=>new Date(Date.UTC(2026,10,24,0,n));
 const upload=await makeMedia(member,{at:t(1)}),result=await makeMedia(member,{metadata:{aiGenerated:true,aiSourceId:upload},at:t(3)});
 const watermark=await makeMedia(member,{metadata:{watermark:{version:1,sourceId:result}},at:t(4)}),video=await makeMedia(member,{type:'VIDEO',at:t(5)});
 const deleted=await makeMedia(member,{deleted:true,at:t(6)}),foreign=await makeMedia(other,{at:t(2)});
 const ok=crypto.randomUUID(),failed=crypto.randomUUID();requests.push(ok,failed);
 await db.platformAuditLog.createMany({data:[audit('ai-photo.failed',failed,{errorCode:'moderation_blocked'},t(2)),audit('ai-photo.succeeded',ok,{targetId:result},t(3))]});
 await recordAiRequest(db,app.get(ConfigService),{prompt:'창가에 앉은 포즈',editKinds:'["pose"]',generationMethod:'fast'},{requestId:ok,actorId:member,stage:'done',provider:'seedream'},{count:1,targetId:result});
 ids={upload,result,watermark,video,deleted,foreign,ok,failed};
});
after(async()=>{await app?.close();try{await db.aiPhotoFailureDetail.deleteMany({where:{request_id:{in:requests}}});await db.platformAuditLog.deleteMany({where:{OR:[{actor_id:{in:[...members,...admins.map(a=>a.user_sub)]}},{entity_id:{in:members}}]}});await db.authRateBucket.deleteMany({where:{id:{contains:'member-replay:'}}}).catch(()=>{});await db.mediaWatermarkJob.deleteMany({where:{creator_id:{in:members}}});await db.media.deleteMany({where:{user_sub:{in:members}}});await db.memberSession.deleteMany({where:{member_id:{in:members}}});await db.member.deleteMany({where:{id:{in:members}}});await db.admin.deleteMany({where:{id:{in:admins.map(a=>a.id)}}});fs.rmSync(mediaRoot,{recursive:true,force:true});}finally{await db.$disconnect();await release?.();}});

test('permissions: members.view opens the history and photos; others are refused; the request text needs logs.view',async()=>{
 assert.equal((await get('/admin/members/'+member+'/ai-history','anonymous')).status,401);
 assert.equal((await get('/admin/members/'+member+'/ai-history','none')).status,403);
 assert.equal((await get('/admin/members/'+member+'/ai-history/media/'+ids.upload,'none')).status,403);
 const plain=await get('/admin/members/'+member+'/ai-history','viewer');assert.equal(plain.status,200);
 assert.equal(plain.data.promptVisible,false);assert.ok(plain.data.generations.every(g=>g.prompt===undefined),'no request text without logs.view');
 const full=await get('/admin/members/'+member+'/ai-history','logs');assert.equal(full.data.promptVisible,true);
 assert.equal(full.data.generations.find(g=>g.outcome==='succeeded').prompt,'창가에 앉은 포즈');
 assert.equal((await get('/admin/members/'+crypto.randomUUID()+'/ai-history','viewer')).errorCode,'MEMBER_NOT_FOUND');
});

test('history: uploads linked to their AI results, results, generations oldest first; watermark copies and videos left out',async()=>{
 const {data:d}=await get('/admin/members/'+member+'/ai-history','logs');
 assert.deepEqual(d.member.id,member);
 assert.deepEqual(d.uploads.map(u=>[u.id,u.deleted]),[[ids.upload,false],[ids.deleted,true]]);
 assert.deepEqual(d.uploads[0].results,[ids.result]);
 assert.deepEqual(d.results.map(r=>[r.id,r.sourceId]),[[ids.result,ids.upload]]);
 for(const hidden of [ids.watermark,ids.video,ids.foreign])assert.ok(![...d.uploads,...d.results].some(x=>x.id===hidden),hidden);
 assert.deepEqual(d.generations.map(g=>[g.outcome,g.requestId,g.errorCode,g.resultId,g.detail]),[['failed',ids.failed,'moderation_blocked',null,'expired'],['succeeded',ids.ok,null,ids.result,'available']]);
 assert.deepEqual(d.generations[1].options.editKinds,['pose']);assert.equal(d.generations[1].options.generationMethod,'fast');
 assert.deepEqual(d.truncated,{uploads:false,results:false,generations:false});
 assert.ok(await db.platformAuditLog.findFirst({where:{action:'admin.member_ai_viewed',entity_id:member}}),'each view is audit-logged');
});

test('photos: only that member\'s own undeleted images stream to the operator, each open audit-logged',async()=>{
 const before=await db.platformAuditLog.count({where:{action:'admin.member_ai_media_viewed',entity_id:member}});
 const r=await get('/admin/members/'+member+'/ai-history/media/'+ids.result,'viewer');
 assert.equal(r.status,200);assert.equal(r.bytes.toString(),'photo-'+ids.result);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(r.headers.get('content-type'),'image/webp');
 assert.equal(await db.platformAuditLog.count({where:{action:'admin.member_ai_media_viewed',entity_id:member}}),before+1);
 // controls: another member's photo through this member, a deleted photo, a video, a non-id
 for(const m of [ids.foreign,ids.deleted,ids.video,'x'])assert.equal((await get('/admin/members/'+member+'/ai-history/media/'+m,'viewer')).errorCode,'MEDIA_NOT_FOUND',m);
 assert.equal((await get('/admin/members/'+other+'/ai-history/media/'+ids.foreign,'viewer')).status,200,'the same photo opens under its owner');
 assert.equal(await db.platformAuditLog.count({where:{action:'admin.member_ai_media_viewed',entity_id:member}}),before+1,'refused opens are not logged as views');
});

// 2026-11-24 user request: the member's browser reports its PostHog session/visitor number (studio/replay-session, signed-in
// member only); the console member AI record lists that member's replay links in time order. PostHog gets no member id.
test('replay links: the signed-in member reports PostHog numbers; the console record lists them; other members and guests cannot',async()=>{
 const {digest}=require('../dist/src/auth/local/credentials');
 const token='la.'+crypto.randomBytes(32).toString('base64url');
 await db.memberSession.create({data:{member_id:member,access_hash:digest(token),refresh_hash:digest(crypto.randomUUID()),access_until:new Date(Date.now()+3600000),expires_at:new Date(Date.now()+3600000)}});
 const post=async(body,cookie)=>{const r=await fetch(base+'/api/v1/studio/replay-session',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://127.0.0.1:3011',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});return{status:r.status,...await r.json()};};
 const s1=crypto.randomUUID(),s2=crypto.randomUUID(),visitor=crypto.randomUUID();
 assert.equal((await post({sessionId:s1})).status,401,'signed-out browsers cannot attach replays to a member');
 assert.equal((await post({sessionId:'not-a-uuid'},'access_token='+token)).errorCode,'REPLAY_SESSION_INVALID');
 assert.deepEqual((await post({sessionId:s1,distinctId:visitor},'access_token='+token)).data,{recorded:true});
 await post({sessionId:s1.toUpperCase(),distinctId:'x'},'access_token='+token);await post({sessionId:s2},'access_token='+token);
 assert.equal(await db.platformAuditLog.count({where:{action:'member.replay_session',entity_id:member}}),2,'each session stored once');
 assert.equal(await db.platformAuditLog.count({where:{action:'member.replay_visitor',entity_id:member}}),1,'the visitor number once, non-UUID ignored');
 const {data:d}=await get('/admin/members/'+member+'/ai-history','viewer');
 assert.deepEqual(d.replays.map(r=>[r.sessionId,r.url]),[[s1,'https://us.posthog.com/replay/'+s1],[s2,'https://us.posthog.com/replay/'+s2]]);
 assert.deepEqual((await get('/admin/members/'+other+'/ai-history','viewer')).data.replays,[],'another member has none');
 await db.memberSession.deleteMany({where:{member_id:member}});
});

// 2026-11-24 user request: the console lists every photo the member put in the AI photo library, kept and soft-deleted, with
// category, upload/save/delete times; photos open through the same audited route (soft-deleted ones too). members.view, audited.
test('library: kept and deleted library photos with times, audited; deleted ones still open; permissions as the AI history',async()=>{
 const t=n=>new Date(Date.UTC(2026,10,24,1,n));
 const kept=await makeMedia(member,{metadata:{aiLibrary:{active:true,title:'거울 앞',category:'mirror',savedAt:'2026-11-24T01:02:00.000Z'}},at:t(1)});
 const removed=await makeMedia(member,{metadata:{aiGenerated:true,aiLibrary:{active:false,deleted:true,deletedAt:'2026-11-24T02:00:00.000Z',title:'옛 옷',category:'outfit',savedAt:'2026-11-24T01:03:00.000Z'}},at:t(2)});
 const legacy=await makeMedia(member,{metadata:{aiLibrary:{active:false}},deleted:true,at:t(3)}),foreignLib=await makeMedia(other,{metadata:{aiLibrary:{active:true,title:'남',category:'pose'}},at:t(4)});
 assert.equal((await get('/admin/members/'+member+'/ai-library','anonymous')).status,401);
 assert.equal((await get('/admin/members/'+member+'/ai-library','none')).status,403);
 const before=await db.platformAuditLog.count({where:{action:'admin.member_ai_library_viewed',entity_id:member}});
 const {status,data:d}=await get('/admin/members/'+member+'/ai-library','viewer');assert.equal(status,200);
 assert.deepEqual(d.items.map(i=>[i.id,i.status,i.category,i.deletedAt,i.fileDeleted]),[[legacy,'deleted',null,null,true],[removed,'deleted','outfit','2026-11-24T02:00:00.000Z',false],[kept,'active','mirror',null,false]]);
 assert.equal(d.items[2].savedAt,'2026-11-24T01:02:00.000Z');assert.equal(new Date(d.items[2].uploadedAt).toISOString(),t(1).toISOString());assert.equal(d.items[1].aiGenerated,true);
 assert.deepEqual(d.counts,{total:3,active:1,deleted:2});assert.ok(!d.items.some(i=>i.id===foreignLib||i.id===ids.upload),'other members and non-library photos are left out');
 assert.equal(await db.platformAuditLog.count({where:{action:'admin.member_ai_library_viewed',entity_id:member}}),before+1);
 const r=await get('/admin/members/'+member+'/ai-history/media/'+removed,'viewer');assert.equal(r.status,200);assert.equal(r.bytes.toString(),'photo-'+removed,'a soft-deleted library photo still opens');
 assert.equal((await get('/admin/members/'+crypto.randomUUID()+'/ai-library','viewer')).errorCode,'MEMBER_NOT_FOUND');
});

test('first library save queues a single immediate Telegram alert per asset',async()=>{
 for(const [category,expected,frame] of [['pose','library.photo_added',false],['video','library.video_added',false],['pose','library.frame_added',true]]){
  const id=await makeMedia(member,category==='video'?{type:'VIDEO'}:{});
  const input={id,category,title:'private title',...(frame?{sourceVideoId:await makeMedia(member,{type:'VIDEO'})}:{})};
  const where={dedupe_key:`library-upload:${id}`};
  try{
   await assert.rejects(savePhotoLibrary(db,other,input),{status:404});
   assert.equal(await db.platformOperationalEvent.count({where}),0);
   await Promise.all([savePhotoLibrary(db,member,input),savePhotoLibrary(db,member,input)]);
   await savePhotoLibrary(db,member,{...input,title:'renamed'});
   await savePhotoLibrary(db,member,{id,remove:true});
   const events=await db.platformOperationalEvent.findMany({where});
   assert.equal(events.length,1);assert.equal(events[0].type,expected);assert.equal(events[0].delivered_at,null);
   assert.deepEqual(events[0].data,{memberId:member});
  }finally{await db.platformOperationalEvent.deleteMany({where});}
 }
});

test('library source video: links only the member’s own video, streams ranges with members.view and survives soft deletion',async()=>{
 const image=await makeMedia(member),video=await makeMedia(member,{type:'VIDEO'}),foreign=await makeMedia(other,{type:'VIDEO'});
 const input={id:image,title:'동영상에서 선택한 장면',category:'pose'};
 const library='/admin/members/'+member+'/ai-library',route=library+'/'+image+'/source-video';
 await assert.rejects(savePhotoLibrary(db,member,{...input,sourceVideoId:foreign}),{status:400});
 await assert.rejects(savePhotoLibrary(db,member,{...input,sourceVideoId:ids.upload}),{status:400});
 assert.equal((await get(route,'viewer')).status,404);
 const result=await savePhotoLibrary(db,member,{...input,sourceVideoId:video});
 assert.equal(result.type,'image');assert.equal(result.sourceVideoId,undefined);
 await savePhotoLibrary(db,member,{...input,sourceVideoId:video});
 await savePhotoLibrary(db,member,{...input,title:'새 사진 이름'});
 assert.equal((await get(route,'anonymous')).status,401);
 assert.equal((await get(route,'none')).status,403);
 assert.equal((await get('/admin/members/'+other+'/ai-library/'+image+'/source-video','viewer')).status,404);
 assert.equal((await get(library+'/'+ids.upload+'/source-video','viewer')).status,404);
 const before=await db.platformAuditLog.count({where:{action:'admin.member_ai_media_viewed',entity_id:member}});
 const stream=await get(route,'viewer',{Range:'bytes=0-4'});
 assert.equal(stream.status,206);
 assert.equal(stream.bytes.toString(),'photo');
 assert.match(stream.headers.get('content-range'),/^bytes 0-4\//);
 assert.equal(stream.headers.get('content-type'),'video/mp4');
 assert.equal(stream.headers.get('cache-control'),'private, no-store');
 assert.equal(await db.platformAuditLog.count({where:{action:'admin.member_ai_media_viewed',entity_id:member}}),before+1);
 await savePhotoLibrary(db,member,{id:image,remove:true});
 const linked=(await get(library,'viewer')).data.items.find(item=>item.id===image);
 assert.equal(linked.status,'deleted');
 assert.equal(linked.sourceVideo,'ready');
 const full=await get(route,'viewer');
 assert.equal(full.status,200);assert.equal(full.bytes.toString(),'photo-'+video);
 const storage=app.get(PlatformMediaStorage),read=storage.read;
 await db.media.update({where:{id:video},data:{s3_upload_key:'platform/'+video}});
 try{
  storage.read=async(key,options)=>{
   assert.equal(key,'platform/'+video);
   assert.equal(options.range,'bytes=5-8');
   return {ContentLength:4,ContentRange:'bytes 5-8/42',Body:Readable.from([Buffer.from('test')])};
  };
  const remote=await get(route,'viewer',{Range:'bytes=5-8'});
  assert.equal(remote.status,206);
  assert.equal(remote.headers.get('content-range'),'bytes 5-8/42');
  assert.equal(remote.bytes.toString(),'test');
  assert.equal((await get(route,'viewer',{Range:'bytes=0-3,5-8'})).status,416);
 }finally{
  storage.read=read;
  await db.media.update({where:{id:video},data:{s3_upload_key:'local/'+video}});
 }
 await db.media.update({where:{id:video},data:{processing_status:'PROCESSING'}});
 assert.equal((await get(library,'viewer')).data.items.find(item=>item.id===image).sourceVideo,'processing');
 assert.equal((await get(route,'viewer')).status,404);
 await db.media.update({where:{id:video},data:{is_deleted:true}});
 assert.equal((await get(library,'viewer')).data.items.find(item=>item.id===image).sourceVideo,'unavailable');
});

test('standalone library video is playable, listed separately and cannot be used as a photo',async()=>{
 const video=await makeMedia(member,{type:'VIDEO'}),foreign=await makeMedia(other,{type:'VIDEO'});
 const input={id:video,title:'전체 동영상',category:'video'};
 await assert.rejects(savePhotoLibrary(db,member,{...input,id:foreign}),{status:404});
 await assert.rejects(savePhotoLibrary(db,member,{...input,id:ids.upload}),{status:404});
 const saved=await savePhotoLibrary(db,member,input);
 assert.equal(saved.type,'video');
 assert.deepEqual((await listPhotoLibrary(db,member,{category:'video'})).items.map(asset=>asset.id),[video]);
 assert.ok(!(await listPhotoLibrary(db,member,{})).items.some(asset=>asset.id===video));
 await assert.rejects(photoLibraryReferences(db,member,[video],['pose']),{status:404});
 const library='/admin/members/'+member+'/ai-library',route=library+'/'+video+'/source-video';
 assert.equal((await get(library,'viewer')).data.items.find(item=>item.id===video).sourceVideo,'ready');
 assert.equal((await get(route,'viewer')).bytes.toString(),'photo-'+video);
 assert.equal((await get(route,'none')).status,403);
 await savePhotoLibrary(db,member,{id:video,remove:true});
 assert.deepEqual((await listPhotoLibrary(db,member,{category:'video'})).items,[]);
 assert.equal((await get(route,'viewer')).status,200);
});

test('a draft creates separate copies of saved photos and videos without browser reuploads',async()=>{
 const photo=await makeMedia(member,{metadata:{aiGenerated:true,aiFranchiseCostume:true}});
 const video=await makeMedia(member,{type:'VIDEO'});
 await savePhotoLibrary(db,member,{id:photo,title:'보관한 사진',category:'pose'});
 await savePhotoLibrary(db,member,{id:video,title:'보관한 동영상',category:'video'});
 const libraryPhoto=(await listPhotoLibrary(db,member,{category:'pose'})).items.find(item=>item.id===photo);
 assert.equal(libraryPhoto.franchiseCostume,true);
 const studio=app.get(PlatformStudioService);
 const input={title:'보관함 첨부 검증',body:'',commentsEnabled:true,tipsEnabled:false,status:'draft',media:[{id:photo},{id:video}]};
 await assert.rejects(studio.saveContent(other,input),{status:403});
 const saved=await studio.saveContent(member,input);
 try{
  const content=(await studio.contents(member)).find(post=>post.id===saved.id);
  assert.deepEqual(content.media.map(item=>item.type),['image','video']);
  assert.ok(content.media.every(item=>item.processing));
  const sourceIds=[photo,video];
  for(const [index,item] of content.media.entries()){
   assert.notEqual(item.id,sourceIds[index]);
   const row=await db.media.findUniqueOrThrow({where:{id:item.id}});
   assert.equal(row.s3_upload_key,'local/'+item.id);
   assert.deepEqual(row.metadata.libraryPostCopy,{postId:saved.id});
   assert.equal(row.metadata.aiLibrary,undefined);
   const job=await db.mediaWatermarkJob.findUniqueOrThrow({where:{target_id:item.id}});
   assert.equal(job.source_id,sourceIds[index]);
  }
  await studio.saveContent(member,{...input,id:saved.id});
  assert.deepEqual((await studio.contents(member)).find(post=>post.id===saved.id).media.map(item=>item.id),content.media.map(item=>item.id));
  while(await watermarkNextMedia(db,app.get(PlatformMediaStorage),mediaRoot)>0){}
  for(const [index,item] of content.media.entries())assert.equal(fs.readFileSync(path.join(mediaRoot,item.id),'utf8'),'photo-'+sourceIds[index]);
  assert.equal(content.media[0].franchiseCostume,true);
 }finally{
  await db.postingMedia.deleteMany({where:{posting_id:saved.id}});
  await db.posting.delete({where:{id:saved.id}});
 }
});

test('thumbnail reads require owner or member-view access and return a private JPEG for a saved video',{skip:!process.env.CREFANS_VIDEO_THUMB_TEST_FIXTURE},async()=>{
 const video=await makeMedia(member,{type:'VIDEO'});
 fs.copyFileSync(process.env.CREFANS_VIDEO_THUMB_TEST_FIXTURE,path.join(mediaRoot,video));
 await savePhotoLibrary(db,member,{id:video,title:'이전에 저장한 동영상',category:'video'});
 const ownerRoute='/media/'+video+'/thumbnail',adminRoute='/admin/members/'+member+'/ai-library/'+video+'/source-video/thumbnail';
 const {digest}=require('../dist/src/auth/local/credentials');
 const cookie=async id=>{
  const token='la.'+crypto.randomBytes(32).toString('base64url');
  await db.memberSession.create({data:{member_id:id,access_hash:digest(token),refresh_hash:digest(crypto.randomUUID()),access_until:new Date(Date.now()+3600000),expires_at:new Date(Date.now()+3600000)}});
  return 'access_token='+token;
 };
 assert.equal((await get(ownerRoute,'anonymous')).status,401);
 assert.equal((await get(ownerRoute,'anonymous',{Origin:'http://127.0.0.1:3011',Cookie:await cookie(other)})).status,404);
 assert.equal((await get(adminRoute,'none')).status,403);
 const owner=await get(ownerRoute,'anonymous',{Origin:'http://127.0.0.1:3011',Cookie:await cookie(member)});
 const operator=await get(adminRoute,'viewer');
 for(const response of [owner,operator]){
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-type'),/image\/jpeg/);
  assert.equal(response.headers.get('cache-control'),'private, no-store');
  assert.equal(response.bytes.subarray(0,2).toString('hex'),'ffd8');
  assert(response.bytes.length>1024);
 }
 assert.deepEqual(owner.bytes,operator.bytes);
 if(process.env.CREFANS_VIDEO_THUMB_TEST_OUTPUT)fs.writeFileSync(process.env.CREFANS_VIDEO_THUMB_TEST_OUTPUT,owner.bytes);
});

test('library originals stay private across direct links and historical posts move to scoped copies',async()=>{
 const {digest}=require('../dist/src/auth/local/credentials');
 const memberHeaders=async id=>{
  const token='la.'+crypto.randomBytes(32).toString('base64url');
  await db.memberSession.create({data:{member_id:id,access_hash:digest(token),refresh_hash:digest(crypto.randomUUID()),access_until:new Date(Date.now()+3600000),expires_at:new Date(Date.now()+3600000)}});
  return {Origin:'http://127.0.0.1:3011',Cookie:'access_token='+token};
 };
 const [owner,nonOwner]=await Promise.all([memberHeaders(member),memberHeaders(other)]);
 const image=await makeMedia(member),video=await makeMedia(member,{type:'VIDEO'});
 await savePhotoLibrary(db,member,{id:image,title:'비공개 보관 사진',category:'pose'});
 await savePhotoLibrary(db,member,{id:video,title:'비공개 보관 영상',category:'video'});
 const memberOrigin={Origin:owner.Origin};
 for(const [id,category] of [[image,'pose'],[video,'video']]){
  const library=await listPhotoLibrary(db,member,{category});
  const file=library.items.find(item=>item.id===id).url;
  assert.equal(file,'/api/v1/media/'+id+'/library-file');
  const route=file.slice('/api/v1'.length);
  assert.equal((await get(route,'anonymous',memberOrigin)).status,401);
  assert.equal((await get(route,'anonymous',nonOwner)).status,404);
  assert.equal((await get(route,'viewer',memberOrigin)).status,401);
  const own=await get(route,'anonymous',owner);
  assert.equal(own.status,200);
  assert.equal(own.headers.get('cache-control'),'private, no-store');
  assert.equal(own.bytes.toString(),'photo-'+id);
  const range=await get(route,'anonymous',{...owner,Range:'bytes=0-4'});
  assert.equal(range.status,206);
  assert.equal(range.bytes.toString(),'photo');
  for(const suffix of ['file','origin-file'])assert.equal((await get('/media/'+id+'/'+suffix,'anonymous',nonOwner)).status,403);
 }
 assert.equal((await get('/media/'+ids.upload+'/library-file','anonymous',owner)).status,404,'an upload outside the library is not a library file');
 const adminPhoto='/admin/members/'+member+'/ai-history/media/'+image;
 const adminVideo='/admin/members/'+member+'/ai-library/'+video+'/source-video';
 for(const route of [adminPhoto,adminVideo]){
  assert.equal((await get(route,'anonymous',{Cookie:owner.Cookie})).status,401);
  assert.equal((await get(route,'none')).status,403);
  const response=await get(route,'viewer');
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'private, no-store');
 }
 assert.equal((await get('/admin/members/'+other+'/ai-history/media/'+image,'viewer')).status,404);
 const post=await app.get(PlatformStudioService).saveContent(member,{title:'공개 경로 검증',body:'',commentsEnabled:true,tipsEnabled:false,status:'draft',media:[{id:image}]});
 try{
  await db.posting.update({where:{id:post.id},data:{status:'PUBLISHED',is_public:true,published_at:new Date()}});
  const scoped=(await db.postingMedia.findFirstOrThrow({where:{posting_id:post.id}})).media_id;
  assert.notEqual(scoped,image);
  await db.postingMedia.updateMany({where:{posting_id:post.id},data:{media_id:image,sort_order:2,is_free_preview:true}});
  assert.equal((await get('/media/'+image+'/file','anonymous',memberOrigin)).status,403);
  assert.equal((await get('/media/'+image+'/origin-file','anonymous',nonOwner)).status,403);
  assert.equal(await queueLegacyLibraryPostCopies(db),1);
  assert.equal(await queueLegacyLibraryPostCopies(db),0);
  const link=await db.postingMedia.findFirstOrThrow({where:{posting_id:post.id}});
  assert.equal(link.media_id,scoped);
  assert.equal(link.sort_order,2);
  assert.equal(link.is_free_preview,true);
  while(await watermarkNextMedia(db,app.get(PlatformMediaStorage),mediaRoot)>0){}
  assert.equal((await get('/media/'+scoped+'/file','anonymous',memberOrigin)).status,200);
  assert.equal((await get('/media/'+image+'/library-file','anonymous',nonOwner)).status,404);
  await db.creator.create({data:{user_id:member,display_name:'보관함 권한 검증',is_active:true}});
  let plan,subscription,paid;
  try{
   plan=await db.membershipItem.create({data:{creator_id:member,name:'검증 구독',price:1000,benefits:'[]',billing_unit:'MONTH',billing_period:1}});
   subscription=await db.subscription.create({data:{subscriber_id:other,membership_item_id:plan.id,amount:1000,started_at:new Date(Date.now()-60000),ended_at:new Date(Date.now()+86400000),plan_snapshot:{rank:1}}});
   paid=await app.get(PlatformStudioService).saveContent(member,{title:'구독 게시글 사본',body:'',commentsEnabled:true,tipsEnabled:false,status:'draft',accessPlanId:plan.id,media:[{id:image},{id:video}]});
   await db.posting.update({where:{id:paid.id},data:{status:'PUBLISHED',is_public:true,published_at:new Date()}});
   const copies=await db.postingMedia.findMany({where:{posting_id:paid.id},orderBy:{sort_order:'asc'}});
   assert.equal(copies.length,2);
   assert.notEqual(copies[0].media_id,image);
   assert.notEqual(copies[0].media_id,scoped);
   assert.notEqual(copies[1].media_id,video);
   while(await watermarkNextMedia(db,app.get(PlatformMediaStorage),mediaRoot)>0){}
   for(const [index,entry] of copies.entries()){
    const original=[image,video][index],route='/media/'+entry.media_id+'/file';
    assert.equal((await get(route,'anonymous',memberOrigin)).status,403);
    assert.equal((await get(route,'anonymous',nonOwner)).status,200);
    assert.equal((await get('/media/'+original+'/file','anonymous',nonOwner)).status,403);
    assert.equal((await get('/media/'+original+'/library-file','anonymous',nonOwner)).status,404);
   }
  }finally{
   if(paid){
    await db.postingMedia.deleteMany({where:{posting_id:paid.id}});
    await db.posting.delete({where:{id:paid.id}});
   }
   if(subscription)await db.subscription.delete({where:{id:subscription.id}});
   if(plan)await db.membershipItem.delete({where:{id:plan.id}});
   await db.creator.delete({where:{user_id:member}});
  }
  await savePhotoLibrary(db,member,{id:image,remove:true});
  assert.equal((await get('/media/'+image+'/library-file','anonymous',owner)).status,404);
  assert.equal((await get('/media/'+image+'/file','anonymous',memberOrigin)).status,403);
  assert.equal((await get('/media/'+scoped+'/file','anonymous',memberOrigin)).status,200);
  assert.equal((await get(adminPhoto,'viewer')).status,200);
 }finally{
  await db.postingMedia.deleteMany({where:{posting_id:post.id}});
  await db.posting.delete({where:{id:post.id}});
 }
});
