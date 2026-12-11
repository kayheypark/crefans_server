require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
// 2026-12-09 user request: a creator can mark a public post "비회원에게도 공개" so signed-out visitors see its photos/videos without
// the signup blur. Creators only, public posts only; members and plan/level posts never carry the flag.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);
const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const {ConfigService}=require('@nestjs/config');
const {PlatformService}=require('../dist/src/platform/service'),{PlatformStudioService:StudioService}=require('../dist/src/platform/studio.service');
const db=require('../dist/src/prisma/create-client').createPrismaClient(),creator=randomUUID(),member=randomUUID(),posts=[],medias=[];let service,studio,release;
const include={category:{select:{name:true}},medias:{include:{media:true},orderBy:{sort_order:'asc'}}};
const photo=async owner=>{const m=await db.media.create({data:{type:'IMAGE',original_name:'a.png',file_name:randomUUID()+'.png',file_size:1,mime_type:'image/png',original_url:'x',s3_upload_key:'x',user_sub:owner,processing_status:'COMPLETED'}});medias.push(m.id);return m.id;};
const save=async(owner,input)=>{const r=await studio.saveContent(owner,{title:'비회원 공개',body:'본문',status:'published',media:[{id:await photo(owner)}],commentsEnabled:true,...input});posts.push(r.id);return r.id;};
const row=id=>db.posting.findUnique({where:{id},include});
before(async()=>{
 release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);
 const r=require('child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(r.status,0,r.stdout+r.stderr);
 for(const id of [creator,member])await db.member.create({data:{id,email:`${id}@example.invalid`,name:'비회원 공개',nickname:'비회원 공개',preferred_username:`gv-${id}`,email_verified:true,status:'CONFIRMED'}});
 await db.creator.create({data:{user_id:creator,display_name:'비회원 공개'}});
 service=new PlatformService(db,undefined,new ConfigService({}));studio=new StudioService(service);
});
after(async()=>{
 await db.postingMedia.deleteMany({where:{posting_id:{in:posts}}});await db.posting.deleteMany({where:{id:{in:posts}}});await db.media.deleteMany({where:{id:{in:medias}}});
 await db.creator.deleteMany({where:{user_id:creator}});await db.member.deleteMany({where:{id:{in:[creator,member]}}});await db.$disconnect();await release?.();
});
test('creator public post with guestVisible: signed-out visitor gets the original file, not the signup preview',async()=>{
 const id=await save(creator,{guestVisible:true});const p=await row(id);assert.equal(p.guest_visible,true);
 const post=await service.post(p,undefined);assert.equal(post.signupGate,undefined);assert.match(post.media[0].url,/\/file$/);
 assert.equal((await studio.contents(creator)).find(c=>c.id===id).guestVisible,true);
});
test('default stays blurred for signed-out visitors, and an edit without the field keeps the saved value',async()=>{
 const id=await save(creator,{});const p=await row(id);assert.equal(p.guest_visible,false);
 const post=await service.post(p,undefined);assert.equal(post.signupGate,true);assert.match(post.media[0].url,/\/signup-preview$/);
 const on=await save(creator,{guestVisible:true});await studio.saveContent(creator,{id:on,title:'수정',body:'본문',status:'published',media:(await row(on)).medias.map(x=>({id:x.media_id})),commentsEnabled:true});
 assert.equal((await row(on)).guest_visible,true);
});
test('level-only post and non-creator member post never keep guestVisible; a non-boolean is rejected',async()=>{
 assert.equal((await row(await save(creator,{guestVisible:true,accessLevel:1}))).guest_visible,false);
 assert.equal((await row(await save(member,{guestVisible:true}))).guest_visible,false);
 await assert.rejects(()=>save(creator,{guestVisible:'yes'}),e=>e.status===400||e.response?.errorCode==='INVALID_INPUT'||/비회원 공개/.test(JSON.stringify(e.response??e.message)));
});
