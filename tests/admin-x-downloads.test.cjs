const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
// 2026-11-22 user request: dev console view of /x-down files (X_DOWN_DIR, read-only); off without the setting.
const {listXDownloads,xDownloadFile,xDownRoot}=require('../dist/src/platform/admin-x-downloads');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'xdl-'));fs.mkdirSync(path.join(root,'liked'));fs.mkdirSync(path.join(root,'20261122'));
const e=(post,file,nsfw,at)=>({postId:post,postUrl:'https://x.com/a/status/'+post,author:'a',type:'photo',file,bytes:1,downloadedAt:at,nsfw,imageSexualScore:nsfw?0.9:0.1});
fs.writeFileSync(path.join(root,'liked','manifest.json'),JSON.stringify([e('1','a_1_1.jpg',false,'2026-11-22T01:00:00Z'),e('2','nsfw_a_2_1.jpg',true,'2026-11-22T02:00:00Z'),e('2','a_2_2.jpg',false,'2026-11-22T02:00:01Z'),{postId:'3',file:'../x'}]));
fs.writeFileSync(path.join(root,'liked','a_1_1.jpg'),'x');fs.writeFileSync(path.join(root,'20261122','manifest.json'),'[]');
test('off without X_DOWN_DIR; lists posts grouped, newest first, nsfw filter',async()=>{
 assert.equal(xDownRoot({get:()=>undefined}),null);assert.equal((await listXDownloads(null,{})).enabled,false);
 const all=await listXDownloads(root,{});assert.deepEqual(all.folders,['liked','20261122']);assert.equal(all.folder,'liked');
 assert.deepEqual(all.items.map(p=>[p.postId,p.nsfw,p.media.length]),[['2',true,2],['1',false,1]]);assert.deepEqual(all.counts,{all:2,nsfw:1});
 assert.deepEqual((await listXDownloads(root,{nsfw:'only'})).items.map(p=>p.postId),['2']);assert.deepEqual((await listXDownloads(root,{nsfw:'hide'})).items.map(p=>p.postId),['1']);
 assert.equal((await listXDownloads(root,{folder:'nope'})).folder,'liked','unknown folder falls back');
});
test('files: only names in the manifest, no traversal, off without the setting',async()=>{
 const f=await xDownloadFile(root,'liked','a_1_1.jpg');assert.equal(f.mime,'image/jpeg');assert.equal(f.path,path.join(root,'liked','a_1_1.jpg'));
 for(const [folder,file] of [['liked','../manifest.json'],['liked','other.jpg'],['../etc','passwd'],['liked','x']])await assert.rejects(xDownloadFile(root,folder,file),e=>e.getStatus?.()>=400,folder+'/'+file);
 await assert.rejects(xDownloadFile(null,'liked','a_1_1.jpg'),e=>e.getStatus?.()===404);
});
