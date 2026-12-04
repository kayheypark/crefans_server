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
