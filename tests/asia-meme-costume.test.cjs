require('ts-node/register/transpile-only');
const {test}=require('node:test'),assert=require('node:assert/strict'),sharp=require('sharp');
const {costumeCategory,franchiseCostumeMeta,readCostumeReference,STOCKING_COSTUME_IDS}=require('../src/platform/ai-photo-costume-references');
const {signedCostumeCategories}=require('../src/platform/costume-licenses');
test('original meme set has a decoded female reference and rejects male targets',async()=>{
 assert.equal(costumeCategory('a80e17'),'asia-meme');assert.equal(franchiseCostumeMeta(['a80e17']),null);assert.equal(STOCKING_COSTUME_IDS.has('a80e17'),true);
 const data=await readCostumeReference('a80e17','female');const meta=await sharp(data).metadata();assert.equal(meta.width,512);assert.equal(meta.height,512);
 await assert.rejects(readCostumeReference('a80e17','male'),e=>e.getResponse().errorCode==='COSTUME_GENDER_UNAVAILABLE'||e.getResponse().code==='COSTUME_GENDER_UNAVAILABLE');
});
test('service-created everyday meme clothing follows general availability without creating a contract record',async()=>{
 const db=keys=>({platformSetting:{findMany:async()=>keys.map(key=>({key:'costume-license:'+key}))}});
 assert.deepEqual(await signedCostumeCategories(db([])),[]);
 assert.deepEqual(await signedCostumeCategories(db(['general'])),['general','asia-meme']);
 assert.deepEqual(await signedCostumeCategories(db(['nikke'])),['nikke']);
});
test('Chinese fire performer maps to its own decoded female reference and rejects male targets',async()=>{
 assert.equal(costumeCategory('0f9fcb'),'asia-meme');assert.equal(franchiseCostumeMeta(['0f9fcb']),null);assert.equal(STOCKING_COSTUME_IDS.has('0f9fcb'),false);
 const image=await readCostumeReference('0f9fcb','female'),meta=await sharp(image).metadata();assert.equal(meta.width,512);assert.equal(meta.height,512);
 await assert.rejects(readCostumeReference('0f9fcb','male'),e=>e.getResponse().code==='COSTUME_GENDER_UNAVAILABLE');
});
