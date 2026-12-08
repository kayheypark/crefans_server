const test=require('node:test'),assert=require('node:assert/strict');
const {AiShopAdminController}=require('../dist/src/platform/ai-shop.controller');
test('member purchase history scopes the query and paginates without leaking other order fields',async()=>{
 let query;
 const row={id:'order',request_key:'aisub_example',environment:'live',amount:2200,quantity:10,status:'paid',paid_at:new Date(),terms:'private'};
 const api=new AiShopAdminController({db:{aiShopOrder:{findMany:async q=>{query=q;return Array(21).fill(row)}}}});
 const result=await api.memberPurchases('member-a','2');
 assert.deepEqual(query.where,{creator_id:'member-a',environment:{not:'admin'},amount:{gt:0},paid_at:{not:null}});
 assert.deepEqual(query.orderBy,[{paid_at:'desc'},{id:'desc'}]);
 assert.equal(query.skip,20);assert.equal(query.take,21);
 assert.equal(result.items.length,20);assert.equal(result.hasNext,true);
 assert.equal(result.items[0].subscription,true);assert.ok(!('terms' in result.items[0]));
 await assert.rejects(api.memberPurchases('member-a','0'));
});
