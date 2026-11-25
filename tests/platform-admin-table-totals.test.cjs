const test = require('node:test');
const assert = require('node:assert/strict');
const { adminWithdrawals } = require('../dist/src/platform/admin-console');

test('open withdrawal totals span pages and follow the status filter', async () => {
  const rows = Array.from({ length: 23 }, (_, i) => ({ amount: i + 1, status: i === 22 ? 'paid' : 'requested' }));
  const matching = where => rows.filter(row => !where.status || where.status.in.includes(row.status));
  const db = {
    $transaction: queries => Promise.all(queries),
    withdrawalRequest: {
      findMany: ({ where, skip, take }) => matching(where).slice(skip, skip + take),
      count: ({ where }) => matching(where).length,
      aggregate: ({ where }) => ({ _sum: { amount: matching(where).reduce((sum, row) => sum + row.amount, 0) } })
    }
  };
  const admin = { role: 'SUPER_ADMIN' };
  for (const [page, expectedSize] of [['1', 20], ['2', 2]]) {
    const data = await adminWithdrawals(db, admin, { status: 'open', page });
    assert.equal(data.items.length, expectedSize);
    assert.equal(data.total, 22);
    assert.equal(data.amount, 253);
  }
  const unfiltered = await adminWithdrawals(db, admin, {});
  assert.equal(unfiltered.total, 23);
  assert.equal(unfiltered.amount, 276);
});
