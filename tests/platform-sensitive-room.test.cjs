const {test}=require('node:test');
const assert=require('node:assert/strict');
const {PlatformService}=require('../dist/src/platform/service');
test('anonymous gallery selects marked public photos without changing the normal feed',async()=>{
 let query;
 const service={db:{creatorCategory:{findFirst:async()=>({id:"room"})},creator:{findMany:async()=>[]},posting:{findMany:async q=>{query=q;return [];}}},hiddenAuthors:async()=>[]};
 await PlatformService.prototype.postPage.call(service,undefined,undefined,'cursor','NSFW관');
 const {where}=query;
 assert.equal(where.is_sensitive,false);assert.equal(where.is_membership,false);assert.equal(where.access_plan_id,null);
 assert.equal(where.hidden_at,null);assert.equal(where.is_public,true);assert.equal(where.status,'PUBLISHED');
 assert.deepEqual(where.medias.some,{is_deleted:false,media:{is_deleted:false,type:'IMAGE',processing_status:'COMPLETED',metadata:{path:'$.sensitivePhoto',equals:true}}});
 assert.deepEqual(query.cursor,{id:'cursor'});
 await PlatformService.prototype.postPage.call(service,undefined);
 assert.equal(query.where.medias,undefined);
 service.db.creatorCategory.findFirst=async()=>null;query=null;
 assert.deepEqual(await PlatformService.prototype.postPage.call(service,undefined,undefined,undefined,'NSFW관'),{posts:[],creators:[],nextCursor:null});assert.equal(query,null);
});
