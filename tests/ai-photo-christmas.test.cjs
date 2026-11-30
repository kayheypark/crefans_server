require('ts-node/register/transpile-only');
const test=require('node:test'),assert=require('node:assert/strict');
const C=require('../src/platform/ai-photo-costume-references');
const ids=['b464fe','299249','c85aca','38099f','799275','3324f9'];
test('seasonal references are readable and do not inherit game/anime restrictions',async()=>{
 for(const id of ids){
  assert.deepEqual(C.costumeReferenceIds([id],['outfit'],'cosplay'),[id]);
  assert.equal(C.costumeCategory(id),'christmas');assert.equal(C.franchiseCostumeMeta([id]),null);
  const image=await C.readCostumeReference(id);assert.ok(image.length>1000);assert.equal(image.toString('ascii',8,12),'WEBP');
 }
 assert.deepEqual(C.franchiseCostumeMeta([ids[0],'313a28']),{aiFranchiseCostume:true,aiCostumeCategory:'nikke'});
 assert.throws(()=>C.costumeReferenceIds(['ffffff'],['outfit'],'cosplay'));
 assert.throws(()=>C.costumeReferenceIds([ids[0],ids[0]],['outfit'],'cosplay'));
});

test('male references reject Santa girl and cover the five unisex Christmas costumes',async()=>{
 const fs=require('node:fs');
 const maleAssets=['christmas-santa','christmas-santa','christmas-rudolph-male','christmas-match-boy','christmas-jean-valjean','christmas-party-male'];
 await assert.rejects(C.readCostumeReference('b464fe','male'),e=>e.getResponse?.().code==='COSTUME_GENDER_UNAVAILABLE');
 assert.equal(C.costumeGenderRule(['b464fe'],'male'),'');
 for(const [i,id] of ids.entries()){
  if(id==='b464fe')continue;
  assert.deepEqual(await C.readCostumeReference(id,'male'),fs.readFileSync('src/platform/ai-photo-costumes/'+maleAssets[i]+'-v2.webp'));
  assert.match(C.costumeGenderRule([id],'male'),/Seasonal menswear/);
  assert.match(C.costumeGenderRule([id],'male'),/source facial identity, hair color/);
  assert.equal(C.costumeGenderRule([id],'female'),'');
 }
 assert.equal(C.costumeGenderRule(['313a28'],'male'),'');
 assert.equal(C.costumeGenderRule(['ffffff'],'male'),'');
 assert.match(C.costumeGenderRule(['3324f9'],'male'),/dinner jacket.*long trousers/);
 assert.deepEqual(await C.readCostumeReference('313a28','male'),await C.readCostumeReference('313a28'));
});

test('feed includes the seasonal flag only on visible seasonal attachments',async()=>{
 const {PlatformService}=require('../src/platform/service');
 const media=(id,metadata)=>({media:{id,type:'IMAGE',processing_status:'COMPLETED',metadata}});
 const post={id:'post',user_sub:'author',created_at:new Date(),medias:[media('santa',{christmasCostume:true}),media('plain',{}),{...media('removed',{christmasCostume:true}),is_deleted:true}]};
 const service={db:{creator:{findUnique:async()=>null},accountPreference:{findUnique:async()=>null},$queryRaw:async()=>[]},consumeContent:async()=>true};
 const feed=()=>PlatformService.prototype.post.call(service,post);
 assert.deepEqual((await feed()).media.map(m=>m.christmasCostume),[true,undefined]);
 service.consumeContent=async()=>false;assert.deepEqual((await feed()).media,[]);
});
