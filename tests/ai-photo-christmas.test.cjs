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
