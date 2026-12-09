const test=require('node:test');
const assert=require('node:assert/strict');
const {AdminPostPhotosController}=require('../dist/src/platform/media.controller');
const {ADMIN_PERMISSION}=require('../dist/src/platform/admin-permissions');

test('preview and file both require content.view',()=>{
 for(const method of ['photos','file']){
  const rule=Reflect.getMetadata(ADMIN_PERMISSION,AdminPostPhotosController.prototype[method]);
  assert.deepEqual(rule,['content','view']);
 }
});

test('only active attached images in the correct post scope are listed or streamed',async()=>{
 const media=[{id:'a',metadata:{sensitivePhoto:true}},{id:'b',metadata:{libraryPostCopy:{postId:'post'}}},{id:'c',metadata:{aiLibrary:{active:true}}},{id:'d',metadata:{libraryPostCopy:{postId:'other'}}}];
 const db={posting:{findFirst:async({where,select})=>{
  assert.deepEqual(where,{id:'post'},'2026-12-10: an author-deleted post stays visible to operators');
  assert.equal(select.medias.where.media.type,'IMAGE');
  assert.equal(select.medias.where.media.processing_status,'COMPLETED');
  assert.equal(select.medias.where.is_deleted,false);
  assert.deepEqual(select.medias.orderBy,[{sort_order:'asc'},{id:'asc'}]);
  return {content:'본문',medias:media.map(media=>({media}))};
 }},postingMedia:{findFirst:async({where})=>{
  assert.equal(where.posting_id,'post');assert.equal(where.is_deleted,false);assert.equal(where.media.is_deleted,false);assert.equal(where.posting,undefined);
  const file=media.find(m=>m.id===where.media_id);return file?{media:file}:null;
 }}};
 const controller=new AdminPostPhotosController({db},null,null);
 assert.deepEqual(await controller.photos('post'),{content:'본문',photos:['a','b'],sensitivePhotos:['a']});
 for(const id of ['c','d','not-attached'])await assert.rejects(controller.file('post',id,{},{}),e=>e.getStatus()===404);
});

test('sensitivity changes require update permission and explicit boolean',async()=>{
 assert.deepEqual(Reflect.getMetadata(ADMIN_PERMISSION,AdminPostPhotosController.prototype.sensitivity),['content','update']);
 const controller=new AdminPostPhotosController({},null,null);
 await assert.rejects(controller.sensitivity('post','photo',{sensitive:'false'},{}),e=>e.getStatus()===400);
});

test('operator can set, retry and clear the flag while retaining photo metadata',async()=>{
 let metadata={aiGenerated:true},writes=0;
 const tx={$queryRaw:async()=>[],postingMedia:{findFirst:async()=>({media:{metadata}})},media:{update:async({data})=>{metadata=data.metadata;writes++;}},platformAuditLog:{create:async()=>({})}};
 const controller=new AdminPostPhotosController({db:{$transaction:fn=>fn(tx)}},null,null);
 for(const flag of [true,true,false]){
  assert.deepEqual(await controller.sensitivity('post','photo',{sensitive:flag},{admin:{id:1}}),{sensitive:flag});
  assert.deepEqual(metadata,{aiGenerated:true,sensitivePhoto:flag});
 }
 assert.equal(writes,2);
 tx.postingMedia.findFirst=async()=>null;
 await assert.rejects(controller.sensitivity('post','missing',{sensitive:true},{admin:{id:1}}),e=>e.getStatus()===404);
});
