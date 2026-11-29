const {test}=require('node:test');
const assert=require('node:assert/strict');
const {signedCostumeCategories,saveCostumeLicense}=require('../src/platform/costume-licenses');

test('defaults to pending, signs and clears one category, records both transitions',async()=>{
 const keys=new Set(),audit=[];
 const db={platformSetting:{
  findMany:async({where})=>[...keys].filter(key=>key.startsWith(where.key.startsWith)).map(key=>({key})),
  upsert:async({create})=>keys.add(create.key),
  deleteMany:async({where})=>keys.delete(where.key),
 },platformAuditLog:{create:async({data})=>audit.push(data)},$transaction:fn=>fn(db)};
 assert.deepEqual(await signedCostumeCategories(db),[]);
 await saveCostumeLicense(db,'operator',{category:'overwatch',contracted:true});
 assert.deepEqual(await signedCostumeCategories(db),['overwatch']);
 await assert.rejects(saveCostumeLicense(db,'operator',{category:'unknown-category',contracted:true}));
 await assert.rejects(saveCostumeLicense(db,'operator',{category:'nikke',contracted:'true'}));
 await saveCostumeLicense(db,'operator',{category:'overwatch',contracted:false});
 assert.deepEqual(await signedCostumeCategories(db),[]);
 assert.deepEqual(audit.map(row=>row.metadata.status),['signed','pending']);
});
