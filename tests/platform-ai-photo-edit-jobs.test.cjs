require('reflect-metadata');
const test=require('node:test'),assert=require('node:assert/strict');
const {beginPhotoJob,photoJobStatus}=require('../dist/src/platform/ai-photo-edit-jobs');
const id='f1111111-1111-4111-8111-111111111111';
function setup(){const rows=new Map();return {rows,db:{aiPhotoEditJob:{findUnique:async({where})=>rows.get(where.id)||null,create:async({data})=>{if(rows.has(data.id))throw {code:'P2002'};rows.set(data.id,data);return data;},update:async({where,data})=>{const row={...rows.get(where.id),...data};rows.set(where.id,row);return row;}}}};}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('lost start response + same receipt never reruns or duplicates generation; result survives read reconnect',async()=>{
 const {db}=setup();let run=0,release;const work=()=>{run++;return new Promise(r=>release=r);};
 const starts=await Promise.all([beginPhotoJob(db,'a',id,work),beginPhotoJob(db,'a',id,work)]);assert.ok(starts.every(x=>x.status==='pending'));await settle();assert.equal(run,1);
 const result={images:[{id:'media',url:'/private'}],remaining:2};release(result);await settle();assert.deepEqual((await photoJobStatus(db,'a',id)).result,result);await beginPhotoJob(db,'a',id,work);assert.equal(run,1);
});
test('another member or guest cannot read or reuse a receipt, malformed and expired tokens fail closed',async()=>{
 const {db,rows}=setup();await beginPhotoJob(db,'owner',id,async()=>({images:[]}));await settle();
 for(const who of ['other-member','other-guest']){await assert.rejects(photoJobStatus(db,who,id),e=>e.getStatus()===404);await assert.rejects(beginPhotoJob(db,who,id,async()=>{throw Error('must not run')}),e=>e.getStatus()===404);}
 await assert.rejects(photoJobStatus(db,'owner','bad'),e=>e.getStatus()===404);await assert.rejects(beginPhotoJob(db,'owner','bad',async()=>{}),e=>e.getStatus()===400);
 rows.get(id).expires_at=new Date(0);await assert.rejects(photoJobStatus(db,'owner',id),e=>e.getStatus()===404);
});
test('actual provider failure is final, unknown errors do not leak messages; no prompt/bytes in receipt',async()=>{
 const {db,rows}=setup();await beginPhotoJob(db,'a',id,async()=>{throw Error('secret provider body')});await settle();const result=await photoJobStatus(db,'a',id);assert.equal(result.status,'failed');assert.equal(result.error.code,'AI_JOB_FAILED');assert.doesNotMatch(JSON.stringify([...rows.values()]),/secret provider|prompt|buffer/);
});
test('process interruption reports uncertain state and never starts another generation',async()=>{
 const {db}=setup();const now=new Date();let calls=0;await beginPhotoJob(db,'a',id,()=>{calls++;return new Promise(()=>{});},now);await settle();assert.equal((await photoJobStatus(db,'a',id,new Date(+now+21*60000))).error.code,'AI_JOB_INTERRUPTED');assert.equal(calls,1);
});
