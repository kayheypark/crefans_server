// 2026-12-06 user decision (업로드 관리 사진 지연) → 2026-12-07 ("업로드 시 썸네일 같이 생성"): the admin thumbnail is stored in
// media storage (made at upload, or once on the first view for older uploads); up to 4 are made at once; the browser may keep it a day.
const {test,before}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{Readable}=require('node:stream');
const sharp=require('sharp'),mod=require('../dist/src/platform/admin-photo-thumbnail');
let png;
before(async()=>{png=await sharp({create:{width:1200,height:900,channels:3,background:'#c33'}}).png().toBuffer();});
function storage(delay=0){const s={reads:0,active:0,peak:0,thumbs:new Map(),puts:0,
 read:async()=>{s.reads++;s.active++;s.peak=Math.max(s.peak,s.active);await new Promise(r=>setTimeout(r,delay));s.active--;return{Body:Readable.from([png])};},
 readThumbnail:async id=>s.thumbs.get(id)||null,putThumbnail:async(id,image)=>{s.puts++;s.thumbs.set(id,image);}};return s;}
const media=id=>({id,s3_upload_key:'platform/'+id,file_name:id});
test('a stored thumbnail (made at upload) is served without reading the original',async()=>{
 const s=storage(),id='dddddddd-4444-4444-8444-444444444444',stored=await mod.renderThumbnail(png).toBuffer();s.thumbs.set(id,stored);mod.clearThumbnailCache();
 assert.deepEqual(await mod.adminPhotoThumbnail(media(id),s,'/nonexistent'),stored);assert.equal(s.reads,0);assert.equal(s.puts,0);
 const meta=await sharp(stored).metadata();assert.equal(meta.format,'webp');assert.ok(meta.width<=360&&meta.height<=360);
});
test('an older upload without a thumbnail is made once and stored; the next view (after a restart) reads the stored copy',async()=>{
 const s=storage(),id='aaaaaaaa-1111-4111-8111-111111111111';mod.clearThumbnailCache();
 const first=await mod.adminPhotoThumbnail(media(id),s,'/nonexistent');assert.equal(s.reads,1);assert.equal(s.puts,1);
 mod.clearThumbnailCache();// as after a deploy: memory gone, storage kept
 const again=await mod.adminPhotoThumbnail(media(id),s,'/nonexistent');assert.equal(s.reads,1,'no second original download');assert.deepEqual(again,first);
});
test('a failed thumbnail store does not fail the view',async()=>{
 const s=storage();s.putThumbnail=async()=>{throw Error('denied');};mod.clearThumbnailCache();
 const image=await mod.adminPhotoThumbnail(media('eeeeeeee-5555-4555-8555-555555555555'),s,'/nonexistent');assert.ok(image.length>0);
});
test('up to 4 originals are read at once',async()=>{
 const s=storage(80);mod.clearThumbnailCache();
 await Promise.all(Array.from({length:10},(_,i)=>mod.adminPhotoThumbnail(media(`cccccccc-3333-4333-8333-${String(i).padStart(12,'0')}`),s,'/nonexistent')));
 assert.equal(s.reads,10);assert.equal(s.peak,4);
});
test('upload makes the thumbnail with the image and stores it after the original; storage removes it with the original',()=>{
 const up=fs.readFileSync('src/platform/media.controller.ts','utf8'),st=fs.readFileSync('src/platform/media-storage.ts','utf8');
 assert.match(up,/thumbnail=await renderThumbnail\(bytes\)\.toBuffer\(\)/);
 assert.ok(up.indexOf('this.storage.putThumbnail(id,thumbnail)')>up.indexOf('await this.storage.put(id,destination,mime,size)'));
 assert.match(st,/DeleteObjectCommand\(\{Bucket:this\.config\.get\('S3_MEDIA_BUCKET'\),Key:key\}\)\);\n  await this\.removeThumbnail\(/);
 assert.match(fs.readFileSync('src/platform/jobs.service.ts','utf8'),/await this\.mediaStorage\?\.removeThumbnail\(media\.id\)/);
});
test('controller lets the operator browser keep thumbnails a day (private only)',()=>{
 const src=fs.readFileSync('src/platform/admin-ai-trials.controller.ts','utf8');
 assert.match(src,/if\(req\.query\?\.view!=='thumbnail'\)return this\.stream\(media,res\);\n[^\n]*\n  res\.set\(\{'Cache-Control':'private, max-age=86400'/);
});
