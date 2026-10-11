const { test } = require('node:test');
const assert = require('node:assert/strict');
test('money summaries use exact cents, preserve unknown tax/savings, and group by purchase month', async () => {
  const { cents, formatMoney, spendingSummary } = await import('./money.mjs');
  const records = [
    { amount:'0.10', tax_amount:'0.00', savings_amount:'0.20', purchased_on:'2026-10-01' },
    { amount:'0.20', tax_amount:null, savings_amount:null, purchased_on:'2026-10-02' },
    { amount:'10.00', tax_amount:'1.00', savings_amount:'2.00', purchased_on:'2026-09-30' }
  ];
  const s = spendingSummary(records, '2026-10');
  assert.equal(formatMoney(s.all.spent), '$10.30');
  assert.equal(formatMoney(s.all.tax), '$1.00');
  assert.equal(formatMoney(s.all.savings), '$2.20');
  assert.equal(s.all.taxKnown, 2); assert.equal(s.all.savingsKnown, 2);
  assert.equal(formatMoney(s.current.spent), '$0.30');
  assert.equal(s.months[0][0], '2026-10');
  assert.equal(cents(''), null); assert.equal(cents(null), null);
  assert.equal(cents('0'), 0n); assert.equal(cents('1.234'), null);
  assert.equal(formatMoney(spendingSummary([], '2026-10').all.tax), '$0.00');
  const big = spendingSummary(Array.from({length:10000},()=>({amount:'9999999999.99',purchased_on:'2026-10-01'})));
  assert.equal(formatMoney(big.all.spent), '$99,999,999,999,900.00');
});
