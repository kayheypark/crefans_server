const test = require('node:test');
const assert = require('node:assert/strict');
const {adminMembers} = require('../dist/src/platform/admin-console');

test('member balances distinguish purchases, operator grants and unavailable sources', async () => {
 const ids = ['mixed', 'stale', 'unknown'];
 const empty = {findMany: async () => []};
 const tx = {
  member: {findMany: async () => ids.map(id => ({id, enabled: true})), count: async () => ids.length},
  creator: empty, memberPhone: empty, memberEntrySource: empty,
  $queryRaw: async () => ids.map(id => ({
   id, paid_expiries: [[null, 10]], reward_remaining: 0, reconciled_at: id === 'unknown' ? null : new Date(),
  })),
  aiShopOrder: {groupBy: async ({where, by}) => {
   assert.deepEqual(by, ['creator_id', 'environment']);
   assert.deepEqual(where.creator_id.in, ids);
   assert.equal(where.status, 'paid');
   assert.ok(where.expires_at.gt instanceof Date);
   assert.deepEqual(where.remaining, {gt: 0});
   return [{creator_id:'mixed',environment:'admin',_sum:{remaining:2.5}},
    {creator_id:'mixed',environment:'portone',_sum:{remaining:5}},
    {creator_id:'mixed',environment:'bank',_sum:{remaining:2.5}}];
  }},
 };
 const {items} = await adminMembers({$transaction: callback => callback(tx)}, {});
 const [mixed, stale, unknown] = items.map(item => item.aiPhotoBalance);
 assert.equal(mixed.remaining, 20);
 assert.deepEqual(mixed.sharedSources, {shop:7.5,admin:2.5});
 assert.equal(stale.sharedSources, null);
 assert.equal(unknown, null);
});

test('reward breakdown preserves half units and does not guess which mixed credits were spent',()=>{
 const {cardRewards}=require('../dist/src/platform/member-card');
 const receipts={signup:3,game:5,operator:0.5,spent:0};
 assert.deepEqual(cardRewards(9.5,receipts),{signup:3,game:5,operator:0.5,other:1});
 assert.equal(cardRewards(8.5,{...receipts,spent:1}),null);
 assert.deepEqual(cardRewards(1,{signup:3,game:0,operator:0,spent:2}),{signup:1,game:0,operator:0,other:0});
});
