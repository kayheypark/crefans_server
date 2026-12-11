require('reflect-metadata');require('dotenv').config({path:'.local/platform.env'});
// 2026-11-23 user decision ("10년 보관으로 하자"): AI request records (prompt + options), guest trial posts and photos and AI photo
// reviews are kept 10 years from creation; a member's purge (withdrawal or immediate erase) still deletes that member's records.
// Synthetic rows only; every delete-capable call is scoped to this file's ids so shared dev rows are never touched.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,randomBytes}=require('node:crypto');
assert.equal(process.env.CREFANS_E2E,'true');
assert.match(process.env.DATABASE_URL||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);
const testUrl=new URL(process.env.DATABASE_URL);testUrl.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=testUrl.toString();
const {ConfigService}=require('@nestjs/config');
const {mkdtemp,writeFile,access,rm}=require('fs/promises'),{tmpdir}=require('os'),{join}=require('path');
const {aiRecordExpiry,aiRecordCutoff,expireGuestPosts,pruneAiReviews}=require('../dist/src/platform/ai-record-retention');
const {recordAiRequest,recordAiFailure,pruneAiFailureDetails}=require('../dist/src/platform/ai-photo-failures');
const {purgeMember}=require('../dist/src/platform/member-purge');
const {appendAudit}=require('../dist/src/platform/audit');
const {PlatformService}=require('../dist/src/platform/service'),{PlatformJobsService}=require('../dist/src/platform/jobs.service');
const db=require('../dist/src/prisma/create-client').createPrismaClient(),config=new ConfigService({DATA_ENCRYPTION_KEY:randomBytes(32).toString('hex')});
delete process.env.DATA_ENCRYPTION_KEY;
const MIN=60000,now=new Date('2099-03-03T03:00:00Z'),requests=[],reviews=[],posts=[],medias=[],members=[],guests=[];
const guestId=()=>{const id='guest:'+randomBytes(20).toString('hex');guests.push(id);return id;};
// Only this file's rows are visible to the delete-capable functions under test.
const scoped=(model,where)=>new Proxy(db,{get(target,key){
 if(key===model)return new Proxy(target[key],{get(d,name){if(['findMany','deleteMany','updateMany'].includes(name))return args=>d[name]({...args,where:{AND:[args?.where||{},where()]}});return typeof d[name]==='function'?d[name].bind(d):d[name];}});
 const v=target[key];return typeof v==='function'?v.bind(target):v;}});
const detail=async(createdAt,actor,expires=aiRecordExpiry(createdAt))=>{const id=randomUUID();requests.push(id);await db.aiPhotoFailureDetail.create({data:{request_id:id,payload_encrypted:'x',expires_at:expires,actor_id:actor??null}});return id;};
const review=async(user,createdAt)=>{const id=randomUUID();reviews.push(id);await db.aiPhotoReview.create({data:{id,user_id:user,guest:user.startsWith('guest:'),rating:5,sentiment:'good',created_at:createdAt}});return id;};
const exists=async(model,where)=>!!await db[model].findFirst({where});
const ago=(ms)=>new Date(+aiRecordCutoff(now)+ms);// ms after the 10-year cutoff (negative = older than 10 years)

after(async()=>{
 await db.aiPhotoFailureDetail.deleteMany({where:{request_id:{in:requests}}});await db.aiPhotoReview.deleteMany({where:{id:{in:reviews}}});
 await db.postingMedia.deleteMany({where:{posting_id:{in:posts}}});await db.posting.deleteMany({where:{id:{in:posts}}});await db.media.deleteMany({where:{id:{in:medias}}});
 await db.platformAuditLog.deleteMany({where:{OR:[{request_id:{in:requests}},{entity_id:{in:[...members,...guests]}},{actor_id:{in:[...members,...guests]}}]}});
 await db.platformJob.deleteMany({where:{id:'media-cleanup-2099-03-03'}});
 await db.member.deleteMany({where:{id:{in:members}}});await db.$disconnect();
});

test('helpers: 10 calendar years',()=>{
 assert.equal(aiRecordExpiry(new Date('2026-11-23T05:00:00Z')).toISOString(),'2036-11-23T05:00:00.000Z');
 assert.equal(aiRecordCutoff(new Date('2036-11-23T05:00:00Z')).toISOString(),'2026-11-23T05:00:00.000Z');
});

test('new request records (success and failure) expire 10 years after writing and carry the actor',async()=>{
 const member=randomUUID(),ok=randomUUID(),failed=randomUUID();requests.push(ok,failed);
 const before=Date.now();
 await recordAiRequest(db,config,{prompt:'보관 기간 검증'},{requestId:ok,actorId:member,stage:'done',provider:'local'},{count:1});
 await recordAiFailure(db,config,member,{prompt:'보관 기간 검증'},Object.assign(new Error('x'),{code:'TEST_FAILURE'}),{requestId:failed,actorId:member,stage:'validation',provider:'local'},Date.now());
 for(const id of [ok,failed]){
  const row=await db.aiPhotoFailureDetail.findUniqueOrThrow({where:{request_id:id}});
  assert.equal(row.actor_id,member,id);
  assert.ok(+row.expires_at>=+aiRecordExpiry(before)&&+row.expires_at<=+aiRecordExpiry(Date.now()),'expires 10 years later: '+row.expires_at.toISOString());
 }
});

test('request record prune: kept until 10 years, deleted after; an old 30-day row is still deleted (control)',async()=>{
 const young=await detail(ago(MIN)),old=await detail(ago(-MIN)),thirtyDay=await detail(new Date(+now-31*86400000),null,new Date(+now-86400000));
 const ids=[young,old,thirtyDay];
 await pruneAiFailureDetails(scoped('aiPhotoFailureDetail',()=>({request_id:{in:ids}})),now);
 assert.equal(await exists('aiPhotoFailureDetail',{request_id:young}),true,'1 minute short of 10 years: kept');
 assert.equal(await exists('aiPhotoFailureDetail',{request_id:old}),false,'1 minute past 10 years: deleted');
 assert.equal(await exists('aiPhotoFailureDetail',{request_id:thirtyDay}),false,'control: a row written on the old 30-day rule is pruned');
});

test('review retention: kept until 10 years, deleted after',async()=>{
 const g=guestId(),young=await review(g,ago(MIN)),old=await review(g,ago(-MIN)),recent=await review(randomUUID(),new Date(+now-31*86400000));
 const n=await pruneAiReviews(scoped('aiPhotoReview',()=>({id:{in:[young,old,recent]}})),now);
 assert.equal(n,1);assert.equal(await exists('aiPhotoReview',{id:young}),true);assert.equal(await exists('aiPhotoReview',{id:recent}),true,'31 days old: kept (was not deleted before either)');
 assert.equal(await exists('aiPhotoReview',{id:old}),false);
});

test('guest trial posts: a 31-day-old post is kept, 10 years is the boundary',async()=>{
 const g=guestId(),mk=async created=>{const p=await db.posting.create({data:{user_sub:g,title:'체험',content:'체험',status:'PUBLISHED',created_at:created}});posts.push(p.id);return p.id;};
 const month=await mk(new Date(+now-31*86400000)),young=await mk(ago(MIN)),old=await mk(ago(-MIN));
 const n=await expireGuestPosts(scoped('posting',()=>({id:{in:[month,young,old]}})),now);
 assert.equal(n,1);
 const state=async id=>(await db.posting.findUniqueOrThrow({where:{id}})).is_deleted;
 assert.equal(await state(month),false,'31 days (deleted under the old 30-day rule): kept');assert.equal(await state(young),false);assert.equal(await state(old),true);
});

test('media cleanup: unused guest photos are kept for 10 years; member orphans still follow the grace period (control)',async()=>{
 const root=await mkdtemp(join(tmpdir(),'crefans-ai-retention-'));
 try{
  const g=guestId(),member=randomUUID();
  const mk=async(user,created)=>{const id=randomUUID();medias.push(id);await db.media.create({data:{id,user_sub:user,type:'IMAGE',original_name:'t.webp',file_name:id,file_size:3,mime_type:'image/webp',original_url:`/api/v1/media/${id}/file`,s3_upload_key:`local/${id}`,processing_status:'COMPLETED',created_at:created}});await writeFile(join(root,id),'img');return id;};
  const guestMonth=await mk(g,new Date(+now-31*86400000)),guestYoung=await mk(g,ago(MIN)),guestOld=await mk(g,ago(-MIN)),memberOrphan=await mk(member,new Date(+now-31*86400000));
  const ids=[guestMonth,guestYoung,guestOld,memberOrphan];
  const jobs=new PlatformJobsService(new PlatformService(scoped('media',()=>({id:{in:ids}}))),{},new ConfigService({MEDIA_ROOT:root,MEDIA_ORPHAN_GRACE_DAYS:'7',MEDIA_DELETE_ENABLED:'true'}));
  await jobs.cleanup(now);
  const deleted=async id=>(await db.media.findUniqueOrThrow({where:{id}})).is_deleted;
  assert.equal(await deleted(guestMonth),false,'unused guest photo, 31 days: kept');await access(join(root,guestMonth));
  assert.equal(await deleted(guestYoung),false,'1 minute short of 10 years: kept');
  assert.equal(await deleted(guestOld),true,'past 10 years: deleted');
  assert.equal(await deleted(memberOrphan),true,'control: a member orphan photo is still cleaned after the grace period');
 }finally{await rm(root,{recursive:true,force:true});}
});

test('trial photos and claimed results survive cleanup until the last operator unstars',async()=>{
 const {setTrialFavorite}=require('../dist/src/platform/admin-ai-trials');
 const trial=guestId(),member=randomUUID(),root=await mkdtemp(join(tmpdir(),'trial-star-'));
 const operators=[1,2].map(()=>({id:randomUUID(),role:'SUPER_ADMIN',is_active:true}));
 const ids=[];
 try{
  await appendAudit(db,{category:'business',action:'guest.consented',entityId:trial});
  for(const claimed of [false,true]){
   const id=randomUUID();medias.push(id);ids.push(id);
   await db.media.create({data:{id,user_sub:claimed?member:trial,origin_guest_trial:claimed?trial:null,type:'IMAGE',original_name:'t.webp',file_name:id,file_size:3,mime_type:'image/webp',original_url:'/test/'+id,s3_upload_key:'local/'+id,processing_status:'COMPLETED',created_at:ago(-MIN)}});
   await writeFile(join(root,id),'img');
  }
  const jobs=new PlatformJobsService(new PlatformService(scoped('media',()=>({id:{in:ids}}))),{},new ConfigService({MEDIA_ROOT:root,MEDIA_ORPHAN_GRACE_DAYS:'7',MEDIA_DELETE_ENABLED:'true'}));
  const clean=async()=>{await db.platformJob.deleteMany({where:{id:'media-cleanup-2099-03-03'}});await jobs.cleanup(now);};
  for(const admin of operators)await setTrialFavorite(db,admin,trial,true);
  await clean();for(const id of ids)await access(join(root,id));
  await setTrialFavorite(db,operators[0],trial,false);
  await clean();for(const id of ids)await access(join(root,id));
  await setTrialFavorite(db,operators[1],trial,false);
  await clean();for(const id of ids)await assert.rejects(access(join(root,id)),{code:'ENOENT'});
 }finally{
  await db.platformSetting.deleteMany({where:{key:{in:operators.map(a=>'admin-fav:ai-trial:'+a.id)}}});
  await rm(root,{recursive:true,force:true});
 }
});

test('member purge still deletes the member\'s request records and reviews, and those of claimed guest trials; others stay',async()=>{
 const id=randomUUID(),email=id+'@ai-retention.invalid';members.push(id);
 await db.member.create({data:{id,email,name:'Synthetic',nickname:'Synthetic',preferred_username:'ar_'+id.slice(0,8),email_verified:true}});
 const claimed=guestId(),other=guestId(),otherMember=randomUUID();
 await appendAudit(db,{category:'business',action:'guest.claimed',entityId:id,data:{guest:claimed,posts:1}});
 const mine=await detail(new Date(),id),claimedReq=await detail(new Date(),claimed),otherReq=await detail(new Date(),other),otherMemberReq=await detail(new Date(),otherMember);
 const myReview=await review(id,new Date()),claimedReview=await review(claimed,new Date()),otherReview=await review(other,new Date());
 await db.$transaction(tx=>purgeMember(tx,id,email,new Date()));
 assert.equal(await exists('aiPhotoFailureDetail',{request_id:mine}),false);assert.equal(await exists('aiPhotoFailureDetail',{request_id:claimedReq}),false);
 assert.equal(await exists('aiPhotoReview',{id:myReview}),false);assert.equal(await exists('aiPhotoReview',{id:claimedReview}),false);
 assert.equal(await exists('aiPhotoFailureDetail',{request_id:otherReq}),true,'another guest stays');assert.equal(await exists('aiPhotoFailureDetail',{request_id:otherMemberReq}),true,'another member stays');
 assert.equal(await exists('aiPhotoReview',{id:otherReview}),true);
});
