require('reflect-metadata');require('dotenv').config({path:'.local/platform.env'});
const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const {randomUUID}=require('crypto'),{ConfigService}=require('@nestjs/config'),{mkdtemp,writeFile,access,rm}=require('fs/promises'),{tmpdir}=require('os'),{join}=require('path');
const source=process.env.DATABASE_URL;
assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);
const e2e=process.env.CREFANS_E2E==='true';
if(e2e){const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();}
const {PlatformService}=require('../dist/src/platform/service'),{PlatformJobsService}=require('../dist/src/platform/jobs.service'),{purgeMember}=require('../dist/src/platform/member-purge');
const db=require('../dist/src/prisma/create-client').createPrismaClient(),member=randomUUID(),now=new Date('2099-01-02T11:00:00Z'),jobId='media-cleanup-2099-01-02',gone=randomUUID(),goneHandle='pg_'+gone.slice(0,8);let root,keep,orphan,plan,library,goneLibrary,softDeleted,goneSoft,video,goneVideo,release;
const scopedDb=new Proxy(db,{get(target,key){if(key==='media')return new Proxy(target.media,{get(delegate,name){if(name==='findMany')return args=>delegate.findMany({...args,where:{...args.where,user_sub:{in:[member,gone]}}});return delegate[name];}});const value=target[key];return typeof value==='function'?value.bind(target):value;}});
const row=id=>({id,user_sub:member,type:'IMAGE',original_name:'test.webp',file_name:id,file_size:3,mime_type:'image/webp',original_url:`/api/v1/media/${id}/file`,s3_upload_key:`local/${id}`,processing_status:'COMPLETED',created_at:new Date('2098-01-01')});
before(async()=>{if(e2e)release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);root=await mkdtemp(join(tmpdir(),'crefans-media-job-'));keep=randomUUID();orphan=randomUUID();library=randomUUID();for(const id of[keep,orphan]){await db.media.create({data:row(id)});await writeFile(join(root,id),'img');}await db.media.create({data:{...row(library),metadata:{aiLibrary:{active:true,category:'pose'}}}});await writeFile(join(root,library),'img');softDeleted=randomUUID();await db.media.create({data:{...row(softDeleted),metadata:{aiLibrary:{active:false,deleted:true,deletedAt:'2098-02-01T00:00:00.000Z',category:'mirror',title:'s'}}}});await writeFile(join(root,softDeleted),'img');plan=await db.membershipItem.create({data:{creator_id:member,name:'검증용',price:100,benefits:'[]',billing_unit:'MONTH'}});await db.membershipVersion.create({data:{membership_id:plan.id,version:1,snapshot:{image:row(keep).original_url}}});
 // 2026-11-18: a purged (withdrawn) member's library photo must lose its exemption.
 goneLibrary=randomUUID();await db.member.create({data:{id:gone,email:gone+'@jobs-purge.invalid',name:'Synthetic',nickname:'Synthetic',preferred_username:goneHandle,email_verified:true,media_favorite:true}});await db.media.create({data:{...row(goneLibrary),user_sub:gone,metadata:{aiLibrary:{active:true,category:'pose',title:'t'}}}});await writeFile(join(root,goneLibrary),'img');goneSoft=randomUUID();await db.media.create({data:{...row(goneSoft),user_sub:gone,metadata:{aiLibrary:{active:false,deleted:true,deletedAt:'2098-02-01T00:00:00.000Z',category:'pose',title:'t'}}}});await writeFile(join(root,goneSoft),'img');video=randomUUID();goneVideo=randomUUID();
 for(const [id,owner,photoId] of [[video,member,softDeleted],[goneVideo,gone,goneSoft]]){
  await db.media.create({data:{...row(id),user_sub:owner,type:'VIDEO',mime_type:'video/mp4',metadata:{aiLibraryVideo:{retained:true,photoId}}}});
  await writeFile(join(root,id),'video');
 }
 await db.$transaction(tx=>purgeMember(tx,gone,gone+'@jobs-purge.invalid'));});
after(async()=>{try{await db.platformJob.deleteMany({where:{id:jobId}});if(plan){await db.membershipVersion.deleteMany({where:{membership_id:plan.id}});await db.membershipItem.delete({where:{id:plan.id}});}await db.media.deleteMany({where:{user_sub:{in:[member,gone]}}});await db.retiredHandle.deleteMany({where:{handle:goneHandle}});await db.member.deleteMany({where:{id:gone}});if(root)await rm(root,{recursive:true,force:true});}finally{await db.$disconnect();await release?.();}});
test('dry-run preserves every file and membership snapshot keeps its media reference',async()=>{const jobs=new PlatformJobsService(new PlatformService(scopedDb),{},new ConfigService({MEDIA_ROOT:root,MEDIA_ORPHAN_GRACE_DAYS:'7',MEDIA_DELETE_ENABLED:'false'}));await jobs.cleanup(now);await access(join(root,orphan));assert.equal((await db.media.findUnique({where:{id:orphan}})).is_deleted,false);assert.match((await db.platformJob.findUnique({where:{id:jobId}})).note,/candidates=4/);});
test('enabled cleanup removes only orphan and is daily idempotent',async()=>{await db.platformJob.update({where:{id:jobId},data:{completed_at:null,locked_until:new Date(0)}});const jobs=new PlatformJobsService(new PlatformService(scopedDb),{},new ConfigService({MEDIA_ROOT:root,MEDIA_ORPHAN_GRACE_DAYS:'7',MEDIA_DELETE_ENABLED:'true'}));await jobs.cleanup(now);await jobs.cleanup(now);await access(join(root,keep));await assert.rejects(access(join(root,orphan)));assert.equal((await db.media.findUnique({where:{id:keep}})).is_deleted,false);assert.equal((await db.media.findUnique({where:{id:orphan}})).is_deleted,true);});

// 2026-11-17 user decision: photos saved in the AI photo library are in use and survive the enabled cleanup.
test('enabled cleanup keeps photos saved in the AI photo library',async()=>{await access(join(root,library));assert.equal((await db.media.findUnique({where:{id:library}})).is_deleted,false);});

// 2026-11-18 user decision: purge clears the library marker of the withdrawn member, so the same cleanup deletes the photo
// (privacy policy §7). The active member's library photo above stays.
test('purged member library photo is no longer exempt and is deleted by the cleanup',async()=>{assert.equal((await db.media.findUnique({where:{id:goneLibrary}})).metadata.aiLibrary.active,false);await assert.rejects(access(join(root,goneLibrary)));assert.equal((await db.media.findUnique({where:{id:goneLibrary}})).is_deleted,true);});

// 2026-11-24 user decision: removing a library photo is a soft delete; the cleanup keeps its row and original file.
// A withdrawn member's soft-deleted library photos still lose the exemption on purge (same as kept ones above).
test('soft-deleted library photo keeps its file; a purged member\'s soft-deleted photo is deleted',async()=>{
 await access(join(root,softDeleted));assert.equal((await db.media.findUnique({where:{id:softDeleted}})).is_deleted,false);
 const gone=await db.media.findUnique({where:{id:goneSoft}});assert.equal(gone.metadata.aiLibrary.deleted,undefined);assert.equal(gone.is_deleted,true);await assert.rejects(access(join(root,goneSoft)));
});

test('linked source video is kept after a library soft delete and released on member purge',async()=>{
 await access(join(root,video));
 assert.equal((await db.media.findUnique({where:{id:video}})).is_deleted,false);
 const purged=await db.media.findUnique({where:{id:goneVideo}});
 assert.equal(purged.metadata.aiLibraryVideo,undefined);
 assert.equal(purged.is_deleted,true);
 await assert.rejects(access(join(root,goneVideo)));
});

test('member star protects unused uploads for ten calendar years; referenced files remain in use',async()=>{
 const {PlatformAdminController}=require('../dist/src/platform/admin.controller');
 const controller=new PlatformAdminController(new PlatformService(db));
 const req={admin:{id:'favorite-test'}},id=randomUUID();
 const jobs=new PlatformJobsService(new PlatformService(scopedDb),{},new ConfigService({MEDIA_ROOT:root,MEDIA_ORPHAN_GRACE_DAYS:'7',MEDIA_DELETE_ENABLED:'true'}));
 const cleanup=async()=>{
  await db.platformJob.update({where:{id:jobId},data:{completed_at:null,locked_until:new Date(0)}});
  await jobs.cleanup(now);
 };
 try{
  await db.member.create({data:{id:member,email:member+'@test.invalid',name:'test',nickname:'test',preferred_username:member}});
  await db.media.create({data:row(id)});await writeFile(join(root,id),'img');
  await assert.rejects(controller.memberFavorite(member,{favorite:'yes'},req));
  await controller.memberFavorite(member,{favorite:true},req);
  const anniversary=new Date(now);anniversary.setUTCFullYear(anniversary.getUTCFullYear()-10);
  const expired=randomUUID(),older=randomUUID();
  for(const [mediaId,at] of [[id,+anniversary+1000],[expired,+anniversary],[older,+anniversary-1000],[keep,+anniversary-1000]]){
   if(mediaId===id||mediaId===keep)await db.media.update({where:{id:mediaId},data:{created_at:new Date(at)}});
   else{await db.media.create({data:{...row(mediaId),created_at:new Date(at)}});await writeFile(join(root,mediaId),'img');}
  }
  await cleanup();await access(join(root,id));await access(join(root,keep));
  for(const expiredId of [expired,older])await assert.rejects(access(join(root,expiredId)),{code:'ENOENT'});
  await controller.memberFavorite(member,{favorite:false},req);
  await cleanup();await assert.rejects(access(join(root,id)),{code:'ENOENT'});
 }finally{await db.member.deleteMany({where:{id:member}});}
});
