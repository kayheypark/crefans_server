require('ts-node/register/transpile-only');
const test=require('node:test'),a=require('node:assert/strict'),C=require('../src/platform/ai-photo-costume-references');
test('hot Santa IDs read original Christmas references and enforce female-only hot girl',async()=>{
 for(const id of ['3e501b','751f69']){a.deepEqual(C.costumeReferenceIds([id],['outfit'],'cosplay'),[id]);a.equal(C.costumeCategory(id),'christmas');a.equal(C.franchiseCostumeMeta([id]),null);a.ok((await C.readCostumeReference(id,'female')).length>1000);}
 await a.rejects(C.readCostumeReference('3e501b','male'),e=>e.getResponse?.().code==='COSTUME_GENDER_UNAVAILABLE');
 a.ok((await C.readCostumeReference('751f69','male')).length>1000);a.match(C.costumeGenderRule(['751f69'],'male'),/sleeveless.*slim red long trousers/);
 a.equal(C.costumeGenderRule(['751f69'],'female'),'');a.throws(()=>C.costumeReferenceIds(['ffffff'],['outfit'],'cosplay'));
});
