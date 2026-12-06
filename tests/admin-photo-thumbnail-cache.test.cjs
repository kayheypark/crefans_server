// 2026-12-06 user decision (업로드 관리 사진 지연 → 썸네일 저장+캐시): a made admin thumbnail is reused from the container disk for
// 7 days instead of downloading and resizing the original again; up to 4 are made at once; the browser may keep it a day.
const {test,before}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{Readable}=require('node:stream');
const sharp=require('sharp'),mod=require('../dist/src/platform/admin-photo-thumbnail');
let dir,png;
before(async()=>{dir=fs.mkdtempSync(path.join(os.tmpdir(),'thumb-test-'));mod.setThumbnailDiskDir(dir);png=await sharp({create:{width:1200,height:900,channels:3,background:'#c33'}}).png().toBuffer();});
function storage(delay=0){const s={reads:0,active:0,peak:0,read:async()=>{s.reads++;s.active++;s.peak=Math.max(s.peak,s.active);await new Promise(r=>setTimeout(r,delay));s.active--;return{Body:Readable.from([png])};}};return s;}
const media=id=>({id,s3_upload_key:'platform/'+id,file_name:id});
test('second view after the memory cache is gone reads the disk copy, not the original',async()=>{
 const s=storage(),id='aaaaaaaa-1111-4111-8111-111111111111';
 const first=await mod.adminPhotoThumbnail(media(id),s,dir);assert.equal(s.reads,1);
 const meta=await sharp(first).metadata();assert.equal(meta.format,'webp');assert.ok(meta.width<=360&&meta.height<=360);
 assert.ok(fs.existsSync(path.join(dir,id+'.webp')),'saved on disk');
 mod.setThumbnailDiskDir(dir);// clears the memory cache (as after 5 minutes or a busy page)
 const again=await mod.adminPhotoThumbnail(media(id),s,dir);assert.equal(s.reads,1,'no second original download');assert.deepEqual(again,first);
});
test('a disk copy older than 7 days is made again',async()=>{
 const s=storage(),id='bbbbbbbb-2222-4222-8222-222222222222';
 await mod.adminPhotoThumbnail(media(id),s,dir);const file=path.join(dir,id+'.webp'),old=new Date(Date.now()-mod.THUMB_DISK_MS-60000);fs.utimesSync(file,old,old);
 mod.setThumbnailDiskDir(dir);await mod.adminPhotoThumbnail(media(id),s,dir);assert.equal(s.reads,2);
});
test('up to 4 originals are read at once',async()=>{
 const s=storage(80);mod.setThumbnailDiskDir(fs.mkdtempSync(path.join(os.tmpdir(),'thumb-test-')));
 await Promise.all(Array.from({length:10},(_,i)=>mod.adminPhotoThumbnail(media(`cccccccc-3333-4333-8333-${String(i).padStart(12,'0')}`),s,dir)));
 assert.equal(s.reads,10);assert.equal(s.peak,4);
});
test('controller lets the operator browser keep thumbnails a day (private only)',()=>{
 const src=fs.readFileSync('src/platform/admin-ai-trials.controller.ts','utf8');
 assert.match(src,/if\(req\.query\?\.view!=='thumbnail'\)return this\.stream\(media,res\);\n[^\n]*\n  res\.set\(\{'Cache-Control':'private, max-age=86400'/);
});
