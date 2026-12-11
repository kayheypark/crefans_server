require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
// 2026-12-06 user request: PG review-hours hiding (postings.review_hours_hidden). Every day 08:00–20:00 KST a flagged post is
// shown only to its author and the official crefans account; guests and other members get nothing on feed, profile, search,
// detail, comments or media. The console sets it with a checkbox (content.update). Assertions follow the real clock.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,randomBytes}=require('node:crypto');
const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
process.env.BEAN_LEDGER_ENABLED='true';process.env.BETA_MODE='false';
const {NestFactory}=require('@nestjs/core'),{PlatformModule}=require('../dist/src/platform/module'),{cookieParser}=require('../dist/src/platform/middleware'),{EnvelopeInterceptor,PlatformExceptionFilter}=require('../dist/src/platform/http'),{digest,hashPassword}=require('../dist/src/auth/local/credentials'),{requestContext}=require('../dist/src/platform/request-context'),{releaseHeldNotices}=require('../dist/src/platform/post-notices'),{TIP_PROVISION}=require('../dist/src/platform/creator-provision');
const db=require('../dist/src/prisma/create-client').createPrismaClient(),tag=randomBytes(4).toString('hex'),ids={creator:randomUUID(),other:randomUUID(),fan:randomUUID(),subscriber:randomUUID(),official:randomUUID()},admins=[],cookies={},posts=[],media=[];let app,origin,release,postId,memberPostId,plan;
async function api(path,actor,body,method=body?'POST':'GET'){const res=await fetch(origin+'/api/v1'+path,{method,redirect:'manual',headers:{'Content-Type':'application/json',Origin:'https://beta.crefans.com',...(actor?{cookie:cookies[actor]}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});const type=res.headers.get('content-type')||'';return{status:res.status,...(type.includes('json')?await res.json():{})};}
async function session(name,id){const token='la.'+randomBytes(32).toString('base64url');cookies[name]='access_token='+token;await db.memberSession.create({data:{member_id:id,access_hash:digest(token),refresh_hash:digest(randomUUID()),access_until:new Date(Date.now()+3600000),expires_at:new Date(Date.now()+3600000)}});}
const visible=async(actor,id=postId)=>(await api('/posts/'+id,actor)).status===200;
const {reviewHoursActive,reviewHoursHidden,reviewHoursNotice}=require('../dist/src/platform/review-hours');
const kst=(h,m=0)=>new Date(Date.UTC(2026,11,6,h-9<0?h+15:h-9,m)-(h-9<0?86400000:0));
let flagged,plain;

before(async()=>{release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);const fs=require('node:fs/promises'),path=require('node:path'),temp=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'crefans-review-hours-'));try{await fs.copyFile('prisma/schema.prisma',path.join(temp,'schema.prisma'));await fs.cp('prisma/migrations',path.join(temp,'migrations'),{recursive:true});const r=require('node:child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy','--schema',path.join(temp,'schema.prisma'),'--config',path.resolve('prisma.config.ts')],{cwd:temp,env:process.env,encoding:'utf8'});assert.equal(r.status,0,'isolated migrations must pass');}finally{await fs.rm(temp,{recursive:true,force:true});}
 process.env.CREFANS_OFFICIAL_ACCOUNT_ID=ids.official;
 for(const [name,id] of Object.entries(ids)){await db.member.create({data:{id,email:`${name}-${tag}@review-hours.test.invalid`,password_hash:await hashPassword('ReviewHours!'+tag),nickname:name,name,preferred_username:name+tag,email_verified:true,status:'CONFIRMED'}});await session(name,id);}
 const category=await db.creatorCategory.findFirst({where:{is_active:true,is_deleted:false}});
 await db.creator.create({data:{user_id:ids.creator,display_name:'심사 숨김 크리에이터',handle:'rvh'+tag,category_id:category?.id}});
 flagged=(await db.posting.create({data:{user_sub:ids.creator,title:'심사숨김대상 '+tag,content:'숨김 본문',status:'PUBLISHED',is_public:true,published_at:new Date()}})).id;posts.push(flagged);
 plain=(await db.posting.create({data:{user_sub:ids.creator,title:'심사숨김일반 '+tag,content:'일반 본문',status:'PUBLISHED',is_public:true,published_at:new Date(Date.now()-1000)}})).id;posts.push(plain);
 const m=await db.media.create({data:{user_sub:ids.creator,type:'IMAGE',original_name:'x.jpg',file_name:'x',file_size:1,mime_type:'image/jpeg',original_url:'',s3_upload_key:'local/missing-'+tag,processing_status:'COMPLETED',processed_at:new Date()}});media.push(m.id);await db.postingMedia.create({data:{posting_id:flagged,media_id:m.id,sort_order:0}});
 for(const [name,permissions]of[['moderator',{content:{view:true,update:true}}],['reader',{content:{view:true}}]]){const a=await db.admin.create({data:{user_sub:randomUUID(),name:name+'-'+tag,email:randomUUID()+'@review-hours.test.invalid',role:'ADMIN',permissions}});admins.push(a.id);cookies[name]=await require('./admin-session.cjs')(db,a.id);}
 app=await NestFactory.create(PlatformModule,{logger:false});app.setGlobalPrefix('api/v1');app.use(cookieParser());app.use((req,res,next)=>requestContext.run({ip:'127.0.0.1',peerIp:'127.0.0.1',requestId:randomUUID()},next));app.useGlobalInterceptors(new EnvelopeInterceptor());app.useGlobalFilters(new PlatformExceptionFilter());await app.listen(0,'127.0.0.1');origin=await app.getUrl();});
after(async()=>{await app?.close();const all=[...posts,...Object.values(ids)];await db.platformAuditLog.deleteMany({where:{entity_id:{in:all}}});await db.postViewWindow.deleteMany({where:{posting_id:{in:posts}}});await db.postMetric.deleteMany({where:{posting_id:{in:posts}}});await db.postingMedia.deleteMany({where:{posting_id:{in:posts}}});await db.media.deleteMany({where:{id:{in:media}}});await db.posting.deleteMany({where:{id:{in:posts}}});await db.creator.deleteMany({where:{user_id:ids.creator}});await db.memberSession.deleteMany({where:{member_id:{in:Object.values(ids)}}});await db.admin.deleteMany({where:{id:{in:admins}}});await db.member.deleteMany({where:{id:{in:Object.values(ids)}}});await db.$disconnect();await release?.();});

test('hours are 08:00–20:00 KST every day; only author and official account pass; notice only for them',()=>{
 assert.equal(reviewHoursActive(kst(7,59)),false);assert.equal(reviewHoursActive(kst(8,0)),true);assert.equal(reviewHoursActive(kst(19,59)),true);assert.equal(reviewHoursActive(kst(20,0)),false);assert.equal(reviewHoursActive(kst(2,0)),false);
 const post={review_hours_hidden:true,user_sub:'owner'},noon=kst(12),night=kst(22);
 assert.equal(reviewHoursHidden(post,undefined,'off',noon),true,'guest hidden');assert.equal(reviewHoursHidden(post,'other','off',noon),true,'other member hidden');
 assert.equal(reviewHoursHidden(post,'owner','off',noon),false);assert.equal(reviewHoursHidden(post,'off','off',noon),false);
 assert.equal(reviewHoursHidden(post,undefined,null,noon),true,'unset official id never matches a guest');
 assert.equal(reviewHoursHidden(post,undefined,'off',night),false,'outside hours visible');assert.equal(reviewHoursHidden({...post,review_hours_hidden:false},undefined,'off',noon),false);
 assert.equal(reviewHoursNotice(post,'owner','off'),true);assert.equal(reviewHoursNotice(post,'off','off'),true);assert.equal(reviewHoursNotice(post,'other','off'),false);assert.equal(reviewHoursNotice(post,undefined,'off'),false);
});

test('console checkbox: content.update only, boolean only, audited',async()=>{
 assert.equal((await api(`/admin/posts/${flagged}/review-hours`,null,{hidden:true},'PUT')).status,401);
 assert.equal((await api(`/admin/posts/${flagged}/review-hours`,'creator',{hidden:true},'PUT')).status,401);
 assert.equal((await api(`/admin/posts/${flagged}/review-hours`,'reader',{hidden:true},'PUT')).status,403);
 assert.equal((await api(`/admin/posts/${flagged}/review-hours`,'moderator',{hidden:'yes'},'PUT')).status,400);
 assert.equal((await db.posting.findUnique({where:{id:flagged}})).review_hours_hidden,false,'refused requests change nothing');
 const ok=await api(`/admin/posts/${flagged}/review-hours`,'moderator',{hidden:true},'PUT');assert.equal(ok.status,200);assert.equal(ok.data.reviewHoursHidden,true);
 assert.equal((await db.posting.findUnique({where:{id:flagged}})).review_hours_hidden,true);
 assert.equal(await db.platformAuditLog.count({where:{entity_id:flagged,action:'admin.post_review_hours_hidden'}}),1);
 const list=await api(`/admin/posts?search=${encodeURIComponent('심사숨김대상 '+tag)}`,'moderator');assert.equal(list.data.items.find(p=>p.id===flagged)?.review_hours_hidden,true);
});

test('flagged post: hidden from guests and other members in review hours; author and official see it with the notice',async()=>{
 const active=reviewHoursActive();
 const ids2=async(path,actor)=>((await api(path,actor)).data?.posts||[]).map(p=>p.id);
 for(const actor of [null,'fan','other']){
  assert.equal((await api('/posts/'+flagged,actor)).status,active?404:200,`detail for ${actor}`);
  assert.equal((await ids2('/posts?creatorId='+ids.creator,actor)).includes(flagged),!active,`profile for ${actor}`);
  assert.equal((await ids2('/posts',actor)).includes(flagged),!active,`feed for ${actor}`);
  assert.equal((await ids2('/posts/search?query='+encodeURIComponent('심사숨김대상 '+tag),actor)).includes(flagged),!active,`search for ${actor}`);
  const boot=(await api('/bootstrap',actor)).data;assert.equal((boot?.posts||[]).some(p=>p.id===flagged),!active,`bootstrap for ${actor}`);
  assert.equal((await api('/posts/'+flagged+'/comments',actor)).status===200,!active,`comments for ${actor}`);
  assert.equal((await ids2('/posts?creatorId='+ids.creator,actor)).includes(plain),true,'unflagged posts stay');
 }
 for(const actor of ['creator','official']){
  const d=await api('/posts/'+flagged,actor);assert.equal(d.status,200,actor);assert.equal(d.data.post.reviewHoursNotice,true,`notice for ${actor}`);
  assert.equal((await ids2('/posts?creatorId='+ids.creator,actor)).includes(flagged),true,`profile for ${actor}`);
 }
 assert.equal((await api('/posts/'+plain,'creator')).data.post.reviewHoursNotice,undefined,'no notice on unflagged posts');
 assert.equal((await api('/posts/'+flagged,'fan')).data?.post?.reviewHoursNotice,undefined,'others never get the notice');
 const page=(await api('/posts?creatorId='+ids.creator,'creator')).data.posts.find(p=>p.id===flagged);assert.equal(page.searchIndexable,false,'a flagged post is never indexed');
});

test('clearing the checkbox restores normal visibility',async()=>{
 assert.equal((await api(`/admin/posts/${flagged}/review-hours`,'moderator',{hidden:false},'PUT')).status,200);
 assert.equal((await api('/posts/'+flagged,null)).status,200);assert.equal((await api('/posts/'+flagged,'creator')).data.post.reviewHoursNotice,undefined);
 assert.equal(await db.platformAuditLog.count({where:{entity_id:flagged,action:'admin.post_review_hours_shown'}}),1);
});
