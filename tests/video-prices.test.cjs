const test=require('node:test');
const assert=require('node:assert/strict');
const {videoPrices,videoUnits,updateVideoPrices,reserveVideo}=require('../dist/src/platform/video-billing');
const defaults={480:10,720:20,1080:50};
const edited={480:11,720:22,1080:55};

test('configured resolution rates apply across durations and stale quotes cannot reserve tickets',async()=>{
 let row=null,audit;
 const db={
  $transaction:fn=>fn(db),
  $executeRaw:async()=>{row??={value:defaults};},
  $queryRaw:async()=>[],
  platformSetting:{findUnique:async()=>row,update:async({data})=>{row=data;}},
  platformAuditLog:{create:async({data})=>{audit=data;}},
  aiVideoJob:{findUnique:async()=>null}
 };
 assert.deepEqual(await videoPrices(db),defaults);
 for(const size of [480,720,1080])for(const seconds of [4,5,8])assert.equal(videoUnits(size,seconds),defaults[size]);
 await updateVideoPrices(db,'operator',{prices:edited,previous:defaults});
 assert.deepEqual(await videoPrices(db),edited);
 assert.deepEqual(audit.metadata,{changedBy:'operator',before:defaults,after:edited});
 for(const size of [480,720,1080])for(const seconds of [4,5,8])assert.equal(videoUnits(size,seconds,await videoPrices(db)),edited[size]);
 const code=expected=>e=>e.getResponse()?.code===expected;
 await assert.rejects(updateVideoPrices(db,'operator',{prices:defaults,previous:defaults}),code('VIDEO_PRICE_CHANGED'));
 for(const invalid of [0,-1,0.5,'10',null])await assert.rejects(updateVideoPrices(db,'operator',{prices:{...edited,720:invalid},previous:edited}),code('INVALID_VIDEO_PRICE'));
 await assert.rejects(reserveVideo(db,'member',{clientJobId:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',size:720,seconds:5,confirmedUnits:20}),code('VIDEO_PRICE_CONFIRMATION_REQUIRED'));
 assert.deepEqual(await videoPrices(db),edited);
});
