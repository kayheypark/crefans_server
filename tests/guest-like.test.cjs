require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
// 2026-12-09 user request: signed-out visitors can like posts, identified like the guest trial (random browser token cookie,
// HMAC'd network address for limits). Trial cookie → likes as the trial id; otherwise a cf_visitor token is issued on first like.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,randomBytes}=require('node:crypto');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);
const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const {ConfigService}=require('@nestjs/config');
const {PlatformService}=require('../dist/src/platform/service'),{VISITOR_COOKIE,visitorIdFromToken}=require('../dist/src/platform/guest-like'),{GUEST_COOKIE,guestIdFromToken}=require('../dist/src/platform/guest-policy');
const db=require('../dist/src/prisma/create-client').createPrismaClient(),creator=randomUUID(),posts={};let service,release;
const counts=new Map(),limiter={calls:[],async limit(key,max){this.calls.push(key);const n=(counts.get(key)||0)+1;counts.set(key,n);if(n>max){const e=new Error('잠시 후 다시 시도해주세요.');e.status=429;throw e;}}};
const visit=(cookies={})=>{const res={set:{},cookie(name,value,opts){this.set[name]={value,opts};}};return{req:{cookies},res};};
const count=async id=>(await db.posting.findUnique({where:{id}})).like_count;
before(async()=>{
 release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);
 const r=require('child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(r.status,0,r.stdout+r.stderr);
 await db.member.create({data:{id:creator,email:`${creator}@example.invalid`,name:'좋아요',nickname:'좋아요',preferred_username:`gl-${creator}`,email_verified:true,status:'CONFIRMED'}});
 await db.creator.create({data:{user_id:creator,display_name:'좋아요'}});
 for(const [k,extra] of [['open',{}],['paid',{is_membership:true,membership_level:1}],['busy',{}]])posts[k]=(await db.posting.create({data:{user_sub:creator,title:'좋아요 '+k,content:'본문',status:'PUBLISHED',is_public:true,published_at:new Date(),...extra}})).id;
 service=new PlatformService(db,undefined,new ConfigService({LOCAL_AUTH_SECRET:'q'.repeat(64)}));
});
after(async()=>{await db.postingLike.deleteMany({where:{posting_id:{in:Object.values(posts)}}});await db.posting.deleteMany({where:{id:{in:Object.values(posts)}}});await db.creator.deleteMany({where:{user_id:creator}});await db.member.deleteMany({where:{id:creator}});await db.$disconnect();await release?.();});
test('first like issues a cf_visitor cookie, counts once, shows as liked in bootstrap and can be undone',async()=>{
 const a=visit();await service.guestLike(a.req,a.res,posts.open,true,limiter);
 const token=a.res.set[VISITOR_COOKIE]?.value;assert.match(token,/^[A-Za-z0-9_-]{43}$/);assert.equal(a.res.set[VISITOR_COOKIE].opts.httpOnly,true);
 const id=visitorIdFromToken(token);assert.equal((await db.postingLike.findUnique({where:{posting_id_user_id:{posting_id:posts.open,user_id:id}}})).is_deleted,false);assert.equal(await count(posts.open),1);
 const again=visit({[VISITOR_COOKIE]:token});await service.guestLike(again.req,again.res,posts.open,true,limiter);assert.deepEqual(again.res.set,{},'no new cookie');assert.equal(await count(posts.open),1,'same browser counts once');
 const boot=await service.bootstrap(undefined,undefined,id);const find=(o,d=0)=>o&&typeof o==='object'&&d<4?(Array.isArray(o.liked)?o.liked:Object.values(o).map(v=>find(v,d+1)).find(Boolean)):undefined;assert.deepEqual(find(boot),[posts.open]);assert.deepEqual(find(await service.bootstrap(undefined,undefined,undefined)),[]);
 await service.guestLike(again.req,again.res,posts.open,false,limiter);assert.equal(await count(posts.open),0);
});
test('a trial visitor likes as the trial id without a second cookie',async()=>{
 const t=randomBytes(32).toString('base64url'),v=visit({[GUEST_COOKIE]:t});await service.guestLike(v.req,v.res,posts.open,true,limiter);
 assert.deepEqual(v.res.set,{});assert.ok(await db.postingLike.findUnique({where:{posting_id_user_id:{posting_id:posts.open,user_id:guestIdFromToken(t)}}}));
});
test('membership post is refused; one network can add at most 5 new likes to a post a day',async()=>{
 const v=visit();await assert.rejects(()=>service.guestLike(v.req,v.res,posts.paid,true,limiter),e=>e.status===403||/권한/.test(String(e.message)+JSON.stringify(e.response||'')));
 for(let i=0;i<5;i++){const x=visit();await service.guestLike(x.req,x.res,posts.busy,true,limiter);}
 const sixth=visit();await assert.rejects(()=>service.guestLike(sixth.req,sixth.res,posts.busy,true,limiter),e=>e.status===429);assert.equal(await count(posts.busy),5);
});
