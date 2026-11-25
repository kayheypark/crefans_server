const {test}=require('node:test'),assert=require('node:assert/strict');
const {aiPhotoToday}=require('../dist/src/platform/ai-photo-cost');
const {digest}=require('../dist/src/auth/local/credentials');
test('daily photo metrics use KST, only lifecycle events, and the budget buckets used by reservations',async()=>{
 const db={authRateBucket:{async findMany({where}) {
  const ids=['provider-calls','provider-cost-milli'].map(key=>digest('ai-photo:'+key+':2026-11-25'));
  assert.deepEqual(where.id.in,ids);
  return ids.map((id,i)=>({id,count:[5,107][i]}));
 }},platformAuditLog:{async groupBy({where}){
  assert.equal(where.source_id,null);
  assert.equal(where.occurred_at.gte.toISOString(),'2026-11-24T15:00:00.000Z');
  assert.equal(where.occurred_at.lt.toISOString(),'2026-11-25T15:00:00.000Z');
  return ['started','succeeded','failed'].map((key,i)=>({action:'ai-photo.'+key,_count:{_all:[4,2,1][i]},_avg:{duration_ms:i===1?12500:null}}));
 }}};
 assert.deepEqual(await aiPhotoToday(db,new Date('2026-11-24T15:00:01Z')),{day:'2026-11-25',requests:4,succeeded:2,failed:1,averageSuccessMs:12500,providerCalls:5,estimatedMilliUsd:107});
 const empty=await aiPhotoToday({authRateBucket:{findMany:async()=>[]},platformAuditLog:{groupBy:async()=>[]}});
 assert.equal(empty.averageSuccessMs,null);assert.equal(empty.requests,0);assert.equal(empty.estimatedMilliUsd,0);
});
