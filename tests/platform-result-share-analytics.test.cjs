require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
// 2026-12-06 user request ("운영콘솔에 공유 분석 있어야함. 결과 페이지 공유한 리스트들"): console list of AI result share links with
// share channels, visits and conversions (content.view). Links made before created_at existed show the photo time as estimated.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,randomBytes}=require('node:crypto');
const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
process.env.BETA_MODE='false';
const {NestFactory}=require('@nestjs/core'),{PlatformModule}=require('../dist/src/platform/module'),{cookieParser}=require('../dist/src/platform/middleware'),{EnvelopeInterceptor,PlatformExceptionFilter}=require('../dist/src/platform/http'),{digest,hashPassword}=require('../dist/src/auth/local/credentials'),{requestContext}=require('../dist/src/platform/request-context'),{guestIdFromToken,GUEST_COOKIE}=require('../dist/src/platform/guest-policy');
const db=require('../dist/src/prisma/create-client').createPrismaClient(),tag=randomBytes(4).toString('hex'),ids={owner:randomUUID(),fan:randomUUID()},admins=[],cookies={},media=[],codes=[];let app,origin,started;
const guestToken=randomBytes(32).toString('base64url').slice(0,43),guestId=guestIdFromToken(guestToken);cookies.guest=GUEST_COOKIE+'='+guestToken;
const UA=n=>`Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1 visitor-${n}-${tag}`;
async function api(path,actor,body,{method=body?'POST':'GET',ua=UA('a')}={}){const res=await fetch(origin+'/api/v1'+path,{method,headers:{'Content-Type':'application/json','User-Agent':ua,'X-Test-Ip':'10.9.'+require('node:crypto').createHash('sha256').update(ua).digest()[0]+'.'+require('node:crypto').createHash('sha256').update(ua).digest()[1],Origin:'https://beta.crefans.com',...(actor?{cookie:cookies[actor]}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});const type=res.headers.get('content-type')||'';return{status:res.status,...(type.includes('json')?await res.json():{})};}
async function session(name,id){const token='la.'+randomBytes(32).toString('base64url');cookies[name]='access_token='+token;await db.memberSession.create({data:{member_id:id,access_hash:digest(token),refresh_hash:digest(randomUUID()),access_until:new Date(Date.now()+3600000),expires_at:new Date(Date.now()+3600000)}});}
const mediaRoot=require('node:path').resolve(process.env.MEDIA_ROOT||'.local/media'),files=[];
async function result(user,created){const name='share-test-'+randomUUID()+'.png';require('node:fs').mkdirSync(mediaRoot,{recursive:true});require('node:fs').writeFileSync(require('node:path').join(mediaRoot,name),await require('sharp')({create:{width:800,height:600,channels:3,background:'#36c'}}).png().toBuffer());files.push(name);const m=await db.media.create({data:{user_sub:user,type:'IMAGE',original_name:'r.webp',file_name:name,file_size:1,mime_type:'image/webp',original_url:'',s3_upload_key:'local/share-'+randomUUID(),processing_status:'COMPLETED',processed_at:created,created_at:created,metadata:{aiGenerated:true}}});media.push(m.id);return m;}
const events=(code,kind)=>db.aiResultShareEvent.count({where:{code,kind}});
let memberCode,guestCode;

before(async()=>{started=new Date();release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);const fs=require('node:fs/promises'),path=require('node:path'),temp=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'crefans-share-analytics-'));try{await fs.copyFile('prisma/schema.prisma',path.join(temp,'schema.prisma'));await fs.cp('prisma/migrations',path.join(temp,'migrations'),{recursive:true});const r=require('node:child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy','--schema',path.join(temp,'schema.prisma'),'--config',path.resolve('prisma.config.ts')],{cwd:temp,env:process.env,encoding:'utf8'});assert.equal(r.status,0,'isolated migrations must pass');}finally{await fs.rm(temp,{recursive:true,force:true});}
 for(const [name,id] of Object.entries(ids)){await db.member.create({data:{id,email:`${name}-${tag}@share-analytics.test.invalid`,password_hash:await hashPassword('ShareStats!'+tag),nickname:name+'-'+tag,name,preferred_username:name+tag,email_verified:true,status:'CONFIRMED'}});await session(name,id);}
 // Future timestamps keep these rows at the top of the newest-first list while other e2e data exists.
 const future=new Date(Date.now()+86400000*400);
 const legacy=await result(ids.owner,future);memberCode=randomBytes(16).toString('hex');codes.push(memberCode);
 await db.$executeRaw`INSERT INTO ai_result_shares(code,media_id,presets,campaign) VALUES(${memberCode},${legacy.id},${'["/brand/ai-photo/a.webp"]'},${null})`;
 const fresh=await result(guestId,new Date(+future-3600000));guestCode=randomBytes(16).toString('hex');codes.push(guestCode);
 await db.$executeRaw`INSERT INTO ai_result_shares(code,media_id,presets,campaign,created_at) VALUES(${guestCode},${fresh.id},${'[]'},${'daangn'},${new Date(+future-60000)})`;
 for(const [name,permissions]of[['reader',{content:{view:true}}],['finance',{revenue:{view:true}}]]){const a=await db.admin.create({data:{user_sub:randomUUID(),name:name+'-'+tag,email:randomUUID()+'@share-analytics.test.invalid',role:'ADMIN',permissions}});admins.push(a.id);cookies[name]=await require('./admin-session.cjs')(db,a.id);}
 app=await NestFactory.create(PlatformModule,{logger:false});app.setGlobalPrefix('api/v1');app.use(cookieParser());app.use((req,res,next)=>requestContext.run({ip:String(req.headers['x-test-ip']||'127.0.0.1'),peerIp:'127.0.0.1',requestId:randomUUID()},next));app.useGlobalInterceptors(new EnvelopeInterceptor());app.useGlobalFilters(new PlatformExceptionFilter());await app.listen(0,'127.0.0.1');origin=await app.getUrl();});
let release;
after(async()=>{await app?.close();for(const f of files)require('node:fs').rmSync(require('node:path').join(mediaRoot,f),{force:true});await db.aiResultShareEvent.deleteMany({where:{code:{in:codes}}});await db.$executeRaw`DELETE FROM ai_result_shares WHERE code IN (${codes[0]},${codes[1]})`;await db.platformOperationalEvent.deleteMany({where:{type:{in:['share.clicked','share.cap']},created_at:{gte:started}}});await db.media.deleteMany({where:{id:{in:media}}});await db.memberSession.deleteMany({where:{member_id:{in:Object.values(ids)}}});await db.admin.deleteMany({where:{id:{in:admins}}});await db.member.deleteMany({where:{id:{in:Object.values(ids)}}});await db.$disconnect();await release?.();});

test('visits: once per visitor, owner and bots skipped, unknown code 404, bad body 400',async()=>{
 assert.equal((await api(`/media/result-shares/${memberCode}/events`,null,{kind:'visit'},{ua:UA(1)})).data.recorded,true);
 assert.equal((await api(`/media/result-shares/${memberCode}/events`,null,{kind:'visit'},{ua:UA(1)})).data.recorded,false,'same visitor counts once');
 assert.equal((await api(`/media/result-shares/${memberCode}/events`,'fan',{kind:'visit'},{ua:UA(2)})).data.recorded,true);
 assert.equal((await api(`/media/result-shares/${memberCode}/events`,'owner',{kind:'visit'},{ua:UA(3)})).data.recorded,false,'owner skipped');
 assert.equal((await api(`/media/result-shares/${guestCode}/events`,'guest',{kind:'visit'},{ua:UA(3)})).data.recorded,false,'guest owner skipped');
 assert.equal((await api(`/media/result-shares/${memberCode}/events`,null,{kind:'visit'},{ua:'Googlebot/2.1'})).data.recorded,false,'bot skipped');
 assert.equal((await api(`/media/result-shares/${'0'.repeat(32)}/events`,null,{kind:'visit'})).status,404);
 assert.equal((await api(`/media/result-shares/${memberCode}/events`,null,{kind:'like'})).status,400);
 assert.equal((await api(`/media/result-shares/${memberCode}/events`,null,{kind:'visit',extra:1})).status,400);
 assert.equal(await events(memberCode,'visit'),2);
});

test('conversions count only after a visit by the same visitor, once each',async()=>{
 assert.equal((await api(`/media/result-shares/${memberCode}/events`,null,{kind:'signup'},{ua:UA(9)})).data.recorded,false,'no visit, no conversion');
 assert.equal((await api(`/media/result-shares/${memberCode}/events`,null,{kind:'trial'},{ua:UA(1)})).data.recorded,true);
 assert.equal((await api(`/media/result-shares/${memberCode}/events`,null,{kind:'trial'},{ua:UA(1)})).data.recorded,false);
 assert.equal((await api(`/media/result-shares/${memberCode}/events`,null,{kind:'signup'},{ua:UA(1)})).data.recorded,true);
 assert.equal(await events(memberCode,'trial'),1);assert.equal(await events(memberCode,'signup'),1);
});

test('share channels: finished share-button outcomes with a code count per press; others ignored',async()=>{
 for(const method of ['kakao','copy','copy'])assert.equal((await api('/telemetry/share',null,{where:'ai_result',method,outcome:'done',code:memberCode})).status,201);
 assert.equal((await api('/telemetry/share',null,{where:'ai_result',method:'native',outcome:'cancelled',code:memberCode})).status,201);
 assert.equal((await api('/telemetry/share',null,{where:'post',method:'copy',outcome:'done',code:memberCode})).status,400,'code only for ai_result');
 assert.equal((await api('/telemetry/share',null,{where:'ai_result',method:'copy',outcome:'done',code:'nope'})).status,400);
 assert.equal((await api('/telemetry/share',null,{where:'ai_result',method:'copy',outcome:'done'})).status,201,'old clients without code still work');
 assert.equal(await events(memberCode,'kakao'),1);assert.equal(await events(memberCode,'copy'),2);assert.equal(await events(memberCode,'native'),0);
});

test('console list: content.view only; newest first; estimated time for old links; owner names; counts and totals',async()=>{
 assert.equal((await api('/admin/result-shares',null)).status,401);
 assert.equal((await api('/admin/result-shares','finance')).status,403);
 assert.equal((await api('/admin/result-shares?page=0','reader')).status,400);
 const res=await api('/admin/result-shares','reader');assert.equal(res.status,200);
 const items=res.data.items,[first,second]=items;
 assert.equal(first.code,memberCode,'photo time (estimated) is newer than the guest link time');assert.equal(second.code,guestCode);
 assert.equal(first.estimated,true);assert.equal(second.estimated,false);
 assert.equal(first.owner.name,'owner-'+tag);assert.equal(first.owner.guest,false);assert.equal(second.owner.guest,true);assert.equal(second.owner.name,null);
 assert.deepEqual(first.presets,['/brand/ai-photo/a.webp']);assert.equal(second.campaign,'daangn');
 assert.equal(first.link,'/r/'+memberCode);assert.equal(first.image,'/api/v1/admin/result-shares/'+memberCode+'/thumbnail');assert.equal(first.deleted,false);
 assert.deepEqual(first.counts,{native:0,copy:2,kakao:1,download:0,friend:0,visit:2,trial:1,signup:1});
 assert.equal(Object.values(second.counts).reduce((a,b)=>a+b,0),0);
 assert.ok(res.data.totals.visit>=2&&res.data.total>=2);assert.equal(res.data.pageSize,20);
});

test('console thumbnail: content.view only, same-origin webp for the console, deleted photo 404',async()=>{
 const get=async(code,actor)=>{const res=await fetch(origin+'/api/v1/admin/result-shares/'+code+'/thumbnail',{headers:{'User-Agent':UA('t'),...(actor?{cookie:cookies[actor]}:{})}});return{status:res.status,type:res.headers.get('content-type'),cache:res.headers.get('cache-control'),body:Buffer.from(await res.arrayBuffer())};};
 assert.equal((await get(memberCode,null)).status,401);assert.equal((await get(memberCode,'finance')).status,403);
 const ok=await get(memberCode,'reader');assert.equal(ok.status,200);assert.match(ok.type,/image\/webp/);assert.equal(ok.cache,'private, max-age=86400');
 const meta=await require('sharp')(ok.body).metadata();assert.ok(meta.width<=360);
 assert.equal((await get('f'.repeat(32),'reader')).status,404);assert.equal((await get('nope','reader')).status,404);
 const id=(await db.$queryRaw`SELECT media_id FROM ai_result_shares WHERE code=${guestCode}`)[0].media_id;await db.media.update({where:{id},data:{is_deleted:true}});
 assert.equal((await get(guestCode,'reader')).status,404,'deleted photo is not shown');
 const list=await api('/admin/result-shares','reader');assert.equal(list.data.items.find(i=>i.code===guestCode).deleted,true);
});
