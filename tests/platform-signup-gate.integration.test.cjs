// 2026-12-08 user decision (회원 게시물 가입 유도): a signed-out visitor (guest trial included) gets only a server-blurred preview of a
// member's post photos/videos and the original file is refused with SIGNUP_REQUIRED; a signed-in member, a guest-trial post and the
// official account (CREFANS_OFFICIAL_ACCOUNT_ID of the running server) keep the original. Needs the platform server on PLATFORM_TEST_ORIGIN.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
require('dotenv').config({path:'.local/platform.env'});
assert.match(process.env.DATABASE_URL||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/,'Only isolated development DB allowed');
const {randomUUID}=require('node:crypto'),sharp=require('sharp');
const {hashPassword}=require('../dist/src/auth/local/credentials');
const {signupGated}=require('../dist/src/platform/signup-gate');
const official=process.env.SIGNUP_GATE_OFFICIAL_ID;assert.ok(official,'start the server with CREFANS_OFFICIAL_ACCOUNT_ID and pass the same id as SIGNUP_GATE_OFFICIAL_ID');
const db=require('../dist/src/prisma/create-client').createPrismaClient(),owner=randomUUID(),viewer=randomUUID(),ids=[owner,viewer,official],guest='guest:'+randomUUID();
const origin=process.env.PLATFORM_TEST_ORIGIN||'http://127.0.0.1:3001',cookies={},posts={},media={};
const request=(path,user,options={})=>fetch(`${origin}/api/v1${path}`,{...options,headers:{Origin:'http://127.0.0.1:3010',...(user?{Cookie:cookies[user]}:{}),...options.headers}});
const json=async(path,user)=>{const r=await request(path,user);return{status:r.status,...await r.json()};};
before(async()=>{
 const hash=await hashPassword('Gate-test-123!');
 for(const id of ids){await db.member.create({data:{id,email:`${id}@example.invalid`,name:'가입 유도',nickname:'가입 유도',preferred_username:`gate-${id}`,password_hash:hash,email_verified:true,status:'CONFIRMED'}});const login=await request('/auth/login',undefined,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:`${id}@example.invalid`,password:'Gate-test-123!'})});assert.equal(login.status,201);cookies[id]=login.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');}
 for(const id of [owner,official])await db.creator.create({data:{user_id:id,display_name:'가입 유도'}});
 const png=await sharp({create:{width:900,height:1200,channels:3,background:'#e0a040'}}).png().toBuffer();
 for(const key of ['member','official','guest','newer']){const body=new FormData();body.append('file',new Blob([png],{type:'image/png'}),key+'.png');const r=await(await request('/media',key==='official'?official:owner,{method:'POST',body})).json();assert.equal(r.success,true);media[key]=r.data.id;}
 for(const [key,author,ago] of [['member',owner,60000],['official',official,0],['guest',guest,0],['newer',owner,0]])posts[key]=(await db.posting.create({data:{user_sub:author,title:'가입 유도 '+key,content:'본문 '+key,status:'PUBLISHED',is_public:true,published_at:new Date(Date.now()-ago),medias:{create:[{media_id:media[key],sort_order:0}]}}})).id;
});
after(async()=>{
 await db.postingMedia.deleteMany({where:{posting_id:{in:Object.values(posts)}}});await db.posting.deleteMany({where:{id:{in:Object.values(posts)}}});
 const files=await db.media.findMany({where:{id:{in:Object.values(media)}}});for(const m of files){try{await require('node:fs/promises').unlink(require('node:path').join(process.env.MEDIA_ROOT||'.local/media',m.file_name));}catch(e){if(e.code!=='ENOENT')throw e;}}
 await db.media.deleteMany({where:{id:{in:Object.values(media)}}});await db.creator.deleteMany({where:{user_id:{in:ids}}});await db.member.deleteMany({where:{id:{in:ids}}});await db.$disconnect();
});
test('signupGated: only signed-out viewers of a member post that is not the official account',()=>{
 assert.equal(signupGated(owner,undefined,official),true);assert.equal(signupGated(owner,null,null),true);
 assert.equal(signupGated(owner,viewer,official),false);assert.equal(signupGated(guest,undefined,official),false);assert.equal(signupGated(official,undefined,official),false);assert.equal(signupGated('',undefined,official),false);
});
test('signed out: member post lists blurred previews and keeps title/body; the original is refused with SIGNUP_REQUIRED',async()=>{
 const {data:{post}}=await json(`/posts/${posts.member}`);
 assert.equal(post.signupGate,true);assert.equal(post.media[0].url,`/api/v1/media/${media.member}/signup-preview`);assert.equal(post.image,post.media[0].url);
 assert.equal(post.title,'가입 유도 member');assert.equal(post.body,'본문 member');
 const file=await json(`/media/${media.member}/file`);assert.equal(file.status,403);assert.equal(file.errorCode,'SIGNUP_REQUIRED');
 const preview=await request(`/media/${media.member}/signup-preview`);assert.equal(preview.status,200);assert.equal(preview.headers.get('content-type'),'image/jpeg');
 const meta=await sharp(Buffer.from(await preview.arrayBuffer())).metadata();assert.equal(meta.format,'jpeg');assert.ok(Math.max(meta.width,meta.height)<=360,`${meta.width}×${meta.height}`);
});
test('signed in, guest-trial post and official account keep the original file; the share card stays open',async()=>{
 const signed=(await json(`/posts/${posts.member}`,viewer)).data.post;assert.equal(signed.signupGate,undefined);assert.equal(signed.media[0].url,`/api/v1/media/${media.member}/file`);
 assert.equal((await request(`/media/${media.member}/file`,viewer)).status,200);
 for(const key of ['guest','official']){const p=(await json(`/posts/${posts[key]}`)).data.post;assert.equal(p.signupGate,undefined,key);assert.equal(p.media[0].url,`/api/v1/media/${media[key]}/file`,key);const r=await request(`/media/${media[key]}/file`);assert.equal(r.status,200,key);await r.arrayBuffer();}
 const share=await request(`/media/posts/${posts.member}/share-image`);assert.equal(share.status,200);assert.equal(share.headers.get('content-type'),'image/jpeg');
});
// 2026-12-08 user decision ("프로필에서는 비회원은 하나만, 게시물이 하나면 가리지마"): the newest media post opens on the profile only.
test('profile: the newest media post is open (its file too), older ones stay blurred; the post page and feed keep the blur',async()=>{
 const profile=async()=>(await json(`/posts?creatorId=${owner}`)).data.posts;
 let rows=await profile();const newer=rows.find(p=>p.id===posts.newer),older=rows.find(p=>p.id===posts.member);
 assert.equal(newer.signupGate,undefined);assert.equal(newer.media[0].url,`/api/v1/media/${media.newer}/file`);
 assert.equal(older.signupGate,true);assert.equal(older.media[0].url,`/api/v1/media/${media.member}/signup-preview`);
 const open=await request(`/media/${media.newer}/file`);assert.equal(open.status,200);await open.arrayBuffer();
 assert.equal((await json(`/media/${media.member}/file`)).errorCode,'SIGNUP_REQUIRED');
 assert.equal((await json(`/posts/${posts.newer}`)).data.post.signupGate,true,'the post page keeps the blur');
 const signed=(await json(`/posts?creatorId=${owner}`,viewer)).data.posts;assert.ok(signed.every(p=>p.signupGate===undefined),'signed-in members see everything');
 await db.posting.update({where:{id:posts.newer},data:{is_deleted:true}});
 try{rows=await profile();assert.equal(rows.length,1);assert.equal(rows[0].signupGate,undefined,'a single post is not blurred');const r=await request(`/media/${media.member}/file`);assert.equal(r.status,200);await r.arrayBuffer();}
 finally{await db.posting.update({where:{id:posts.newer},data:{is_deleted:false}});}
});
test('preview never exposes membership-only or unlinked media',async()=>{
 await db.posting.update({where:{id:posts.member},data:{is_membership:true,membership_level:1}});
 try{assert.equal((await request(`/media/${media.member}/signup-preview`)).status,403);}finally{await db.posting.update({where:{id:posts.member},data:{is_membership:false,membership_level:0}});}
 await db.postingMedia.deleteMany({where:{posting_id:posts.member}});
 assert.ok([403,404].includes((await request(`/media/${media.member}/signup-preview`)).status));
 assert.equal((await request('/media/not-a-uuid/signup-preview')).status,404);
});
