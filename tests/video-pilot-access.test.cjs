const test=require('node:test');
const assert=require('node:assert/strict');
const {AiPhotoService}=require('../dist/src/platform/ai-photo');
test('unlisted members cannot open an authentication session, prepare a photo, submit or read a job',async()=>{
 Object.assign(process.env,{SEEDANCE_PROJECT:'crefans-seedance-prod',BYTEPLUS_ACCESS_KEY_ID:'test',BYTEPLUS_SECRET_ACCESS_KEY:'test'});
 const api=Object.create(AiPhotoService.prototype);
 api.service={db:{aiVideoGrant:{findUnique:async({where})=>where.member_id==='pilot'?{member_id:'pilot'}:null},devPortraitReceipt:{findFirst:async()=>null}}};
 assert.deepEqual(await api.portraitAvailability({sub:'pilot'}),{available:true,verified:false});
 assert.deepEqual(await api.portraitAvailability({sub:'other'}),{available:false,verified:false});
 for(const call of [()=>api.beginVerifiedPortrait('other'),()=>api.confirmVerifiedPortrait('other','token'),()=>api.prepareVerifiedPortrait('other','image'),()=>api.startPaidVideo('other',{}),()=>api.readVideo('other','job')])
  await assert.rejects(call,e=>e.getStatus()===403);
});
