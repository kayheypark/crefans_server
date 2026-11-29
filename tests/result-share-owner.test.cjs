const test=require('node:test'),a=require('node:assert/strict'),{PlatformMediaController}=require('../dist/src/platform/media.controller'),{ConfigService}=require('@nestjs/config');
const id='12345678-1234-4234-8234-123456789abc';
function fixture(owner='member'){let writes=0;const service={db:{media:{findUnique:async()=>({id,type:'IMAGE',user_sub:owner,processing_status:'COMPLETED',metadata:{aiGenerated:true},postings:[]})},$executeRaw:async()=>{writes++},$queryRaw:async()=>[{code:'a'.repeat(32)}]}};return {controller:new PlatformMediaController(service,new ConfigService(),{}, {require:()=> 'guest:test'}),writes:()=>writes};}
test('member and guest share their own generated image',async()=>{for(const owner of ['member','guest:test']){const f=fixture(owner);a.equal((await f.controller.createResultShare(owner==='member'?{user:{sub:owner}}:{},{mediaId:id,presets:[]})).code,'a'.repeat(32));a.equal(f.writes(),1);}});
test('member and guest cannot create a link for another owner; member does not fall back to guest cookie',async()=>{for(const req of [{user:{sub:'other'}},{}]){const f=fixture('member');await a.rejects(f.controller.createResultShare(req,{mediaId:id}),e=>e.getStatus()===404);a.equal(f.writes(),0);}});
test('resharing refreshes preset history without replacing the result link or erasing known history with an empty list',async()=>{
 const queries=[],values=[];const service={db:{media:{findUnique:async()=>({id,type:'IMAGE',user_sub:'member',processing_status:'COMPLETED',metadata:{aiGenerated:true},postings:[]})},$executeRaw:async(sql,...params)=>{queries.push(sql.join('?'));values.push(params)},$queryRaw:async()=>[{code:'b'.repeat(32)}]}};
 const controller=new PlatformMediaController(service,new ConfigService(),{},{require:()=>{throw Error('guest not expected')}});
 const presets=['/brand/ai-photo/costumes/christmas-santa-v2.webp'];
 for(const list of [presets,[]])a.equal((await controller.createResultShare({user:{sub:'member'}},{mediaId:id,presets:list})).code,'b'.repeat(32));
 a.match(queries[0],/ON DUPLICATE KEY UPDATE presets=IF\(\?>0,\?,presets\)/);a.equal(values[0][2],JSON.stringify(presets));a.equal(values[1][2],'[]');a.equal(values[0][4],1);a.equal(values[1][4],0);a.doesNotMatch(queries[0],/UPDATE code=/);
});
