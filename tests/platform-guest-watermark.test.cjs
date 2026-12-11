require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
// 2026-11-23 user decision (replaces 11-18 "guest AI results without a watermark"): every guest AI result carries the bottom-right
// https://crefans.com mark (member mark style, no handle). Guests cannot turn it off: watermark=false from a guest is ignored.
// The mark is drawn before the file is first written, so share, post and download all read the marked file only.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const mediaRoot=fs.mkdtempSync(path.join(os.tmpdir(),'guest-wm-'));
Object.assign(process.env,{LOCAL_AUTH_SECRET:'r'.repeat(64),DATA_ENCRYPTION_KEY:'a'.repeat(64),TELEGRAM_OPERATIONS_BOT_TOKEN:'',TELEGRAM_OPERATIONS_CHAT_ID:'',SMTP_HOST:'',BEAN_LEDGER_ENABLED:'false',AUTH_PROVIDER:'local',MEDIA_STORAGE:'local',MEDIA_ROOT:mediaRoot,AI_PHOTO_BYTEPLUS_API_KEY:'seedream-test-key',AI_PHOTO_OPENAI_API_KEY:'sk-test-'+'x'.repeat(20),AI_PHOTO_DAILY_TOTAL:'100000'});
const sharp=require('sharp'),db=require('../dist/src/prisma/create-client').createPrismaClient(),{NestFactory}=require('@nestjs/core'),{PlatformModule}=require('../dist/src/platform/module');
const {PlatformStudioService}=require('../dist/src/platform/studio.service'),{AiPhotoService}=require('../dist/src/platform/ai-photo'),{GuestService,GUEST_CONSENT_VERSION,guestFromRequest}=require('../dist/src/platform/guest');
const {watermarkSiteImage,SITE_WATERMARK_TEXT}=require('../dist/src/platform/media-watermark-render');
const tag=crypto.randomBytes(3).toString('hex'),members=[],guests=[];let app,studio,photos,guestsService;
const BASE={r:200,g:120,b:160},png=(w,h)=>sharp({create:{width:w,height:h,channels:3,background:BASE}}).png().toBuffer();
async function stub(url){if(url.endsWith('/moderations'))return new Response(JSON.stringify({results:[{flagged:false}]}),{status:200});if(url.endsWith('/images/generations'))return new Response(JSON.stringify({data:[{b64_json:(await png(1024,1536)).toString('base64')}]}),{status:200});throw new Error('unexpected '+url);}
function browser(){const jar={};return{req:{get cookies(){return jar;}},res:{cookie(name,value){jar[name]=value;},clearCookie(name){delete jar[name];}}};}
async function startGuest(){const b=browser();await guestsService.start(b.req,b.res,{consent:true,version:GUEST_CONSENT_VERSION});const id=guestFromRequest(b.req);guests.push(id);return{...b,id};}
async function upload(owner){const id=crypto.randomUUID();fs.writeFileSync(path.join(mediaRoot,id),await sharp(await png(600,900)).webp().toBuffer());await db.media.create({data:{id,user_sub:owner,type:'IMAGE',original_name:'s.webp',file_name:id,file_size:1,mime_type:'image/webp',original_url:`/api/v1/media/${id}/file`,s3_upload_key:`local/${id}`,processing_status:'COMPLETED',processed_at:new Date()}});return id;}
const edit=(sourceId,extra)=>({sourceId,kind:'pose',style:'photo',prompt:'벤치에 앉은 포즈',consent:'true',generationMethod:'fast',...extra});
/** Brightest green value in a region given as fractions of the image (the source is a flat colour with green 120). */
async function regionMaxGreen(bytes,[x0,y0,x1,y1]){const {data,info}=await sharp(bytes).raw().toBuffer({resolveWithObject:true});let max=0;
 for(let y=Math.floor(info.height*y0);y<Math.floor(info.height*y1);y++)for(let x=Math.floor(info.width*x0);x<Math.floor(info.width*x1);x++)max=Math.max(max,data[(y*info.width+x)*info.channels+1]);return max;}
const BOTTOM_RIGHT=[0.5,0.94,1,1],TOP_LEFT=[0,0,0.5,0.5],BOTTOM_LEFT=[0,0.94,0.2,1];
async function marked(bytes){return{bottomRight:await regionMaxGreen(bytes,BOTTOM_RIGHT),topLeft:await regionMaxGreen(bytes,TOP_LEFT),bottomLeft:await regionMaxGreen(bytes,BOTTOM_LEFT)};}
const stored=id=>fs.readFileSync(path.join(mediaRoot,id));

let restoreHourly;
before(async()=>{
 globalThis.__release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);
 const result=require('node:child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(result.status,0,result.stdout+result.stderr);
 restoreHourly=await require('./guest-hourly-cap.cjs').raiseGuestHourlyCap(db);// 2026-12-08 shared hourly guest bucket
 app=await NestFactory.create(PlatformModule,{logger:false});await app.init();studio=app.get(PlatformStudioService);photos=app.get(AiPhotoService);photos.fetcher=stub;guestsService=app.get(GuestService);
});
after(async()=>{await app?.close();try{await restoreHourly?.();}catch{}try{const owners=[...members,...guests];const posts=await db.posting.findMany({where:{user_sub:{in:owners}},select:{id:true}});await db.postingMedia.deleteMany({where:{posting_id:{in:posts.map(p=>p.id)}}});await db.posting.deleteMany({where:{id:{in:posts.map(p=>p.id)}}});await db.media.deleteMany({where:{user_sub:{in:owners}}});await db.member.deleteMany({where:{id:{in:members}}});}finally{await db.$disconnect();await globalThis.__release?.();fs.rmSync(mediaRoot,{recursive:true,force:true});}});

test('render: the guest mark is the fixed site address, bottom-right only; the control (plain conversion) has no mark',async()=>{
 assert.equal(SITE_WATERMARK_TEXT,'https://crefans.com');
 const input=await png(1024,1536),out=await watermarkSiteImage(input),plain=await sharp(input).webp().toBuffer();
 const m=await marked(out),c=await marked(plain);
 assert.ok(m.bottomRight>=BASE.g+30,`bottom-right brightened by the white mark (${m.bottomRight})`);
 assert.ok(m.topLeft<=BASE.g+5&&m.bottomLeft<=BASE.g+5,`no mark elsewhere (${m.topLeft}/${m.bottomLeft})`);
 assert.ok(c.bottomRight<=BASE.g+5,`control: an unmarked image fails the bottom-right check (${c.bottomRight})`);
 const meta=await sharp(out).metadata();assert.equal(meta.format,'webp');assert.equal(meta.width,1024);assert.equal(meta.height,1536);
 if(process.env.GUEST_WATERMARK_SAMPLE)await sharp(out).png().toFile(process.env.GUEST_WATERMARK_SAMPLE);
});

for(const [label,extra]of[['absent',{}],['true',{watermark:'true'}],['false (ignored for guests)',{watermark:'false'}],['invalid',{watermark:'nope'}]])test(`guest edit with watermark ${label}: the stored result is marked and recorded`,async()=>{
 const g=await startGuest(),photo=await upload(g.id);
 const r=await photos.edit(g.id,edit(photo,extra),undefined,{ipHash:'wm'+tag+label});
 const id=r.images[0].id,row=await db.media.findUnique({where:{id}});
 assert.equal(row.metadata.guestWatermark,true);assert.equal(row.metadata.aiGenerated,true);
 assert.equal(row.metadata.watermark,undefined,'not the post-copy key (review success count stays correct)');
 const m=await marked(stored(id));assert.ok(m.bottomRight>=BASE.g+30,`marked file (${m.bottomRight})`);assert.ok(m.topLeft<=BASE.g+5);
 assert.equal(await db.media.count({where:{user_sub:g.id}}),2,'only the upload and the marked result exist; no unmarked result copy');
});

test('member edit is unchanged: no guest mark, even when watermark=true is sent',async()=>{
 const member=crypto.randomUUID();members.push(member);
 await db.member.create({data:{id:member,email:member+'@guest-wm.test.invalid',name:'워터마크 QA',nickname:'워터마크 QA',preferred_username:'guestwm_'+tag,password_hash:'unused',email_verified:true,status:'CONFIRMED'}});
 const photo=await upload(member),r=await photos.edit(member,edit(photo,{watermark:'true'}));
 const row=await db.media.findUnique({where:{id:r.images[0].id}});
 assert.equal(row.metadata.guestWatermark,undefined);
 const m=await marked(stored(row.id));assert.ok(m.bottomRight<=BASE.g+5,`member result unmarked until publish (${m.bottomRight})`);
});

test('a guest post shows the same marked result file (no other derivative), and the share-done reward reads that result',async()=>{
 const g=await startGuest(),photo=await upload(g.id),r=await photos.edit(g.id,edit(photo,{watermark:'false'}),undefined,{ipHash:'wmpost'+tag});
 const id=r.images[0].id,saved=await studio.saveContent(g.id,{title:'워터마크 체험 '+tag,body:'체험',status:'published',commentsEnabled:false,media:[{id}]},{guest:true});
 const links=await db.postingMedia.findMany({where:{posting_id:saved.id}});
 assert.deepEqual(links.map(l=>l.media_id),[id],'the post references the marked result itself');
 assert.equal(await db.mediaWatermarkJob.count({where:{source_id:id}}),0,'no second (member) mark job');
 assert.equal((await guestsService.shareDone(g.req,id)).granted,true);
});
