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
 const media=[{id:'a',metadata:{}},{id:'b',metadata:{libraryPostCopy:{postId:'post'}}},{id:'c',metadata:{aiLibrary:{active:true}}},{id:'d',metadata:{libraryPostCopy:{postId:'other'}}}];
 const db={posting:{findFirst:async({where,select})=>{
  assert.deepEqual(where,{id:'post',is_deleted:false});
  assert.equal(select.medias.where.media.type,'IMAGE');
  assert.equal(select.medias.where.media.processing_status,'COMPLETED');
  assert.equal(select.medias.where.is_deleted,false);
  assert.deepEqual(select.medias.orderBy,[{sort_order:'asc'},{id:'asc'}]);
  return {content:'본문',medias:media.map(media=>({media}))};
 }},postingMedia:{findFirst:async({where})=>{
  assert.equal(where.posting_id,'post');assert.equal(where.is_deleted,false);assert.equal(where.media.is_deleted,false);assert.equal(where.posting.is_deleted,false);
  const file=media.find(m=>m.id===where.media_id);return file?{media:file}:null;
 }}};
 const controller=new AdminPostPhotosController({db},null,null);
 assert.deepEqual(await controller.photos('post'),{content:'본문',photos:['a','b']});
 for(const id of ['c','d','not-attached'])await assert.rejects(controller.file('post',id,{},{}),e=>e.getStatus()===404);
});
