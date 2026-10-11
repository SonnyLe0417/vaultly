// Sum decimal currency in integer cents, including large collections without float drift.
export function cents(value) {
  if (value === null || value === undefined || value === '') return null;
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(String(value));
  return match ? BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0')) : null;
}
export function formatMoney(value) {
  return '$' + (value / 100n).toLocaleString('en-US') + '.' + String(value % 100n).padStart(2, '0');
}
export function spendingSummary(records, month = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`) {
  const make = () => ({ spent: 0n, tax: 0n, savings: 0n, count: 0, taxKnown: 0, savingsKnown: 0 });
  const all = make(), months = new Map();
  for (const record of records) {
    const key = String(record.purchased_on).slice(0, 7);
    if (!months.has(key)) months.set(key, make());
    for (const bucket of [all, months.get(key)]) {
      bucket.count++; bucket.spent += cents(record.amount) ?? 0n;
      const tax = cents(record.tax_amount), savings = cents(record.savings_amount);
      if (tax !== null) { bucket.tax += tax; bucket.taxKnown++; }
      if (savings !== null) { bucket.savings += savings; bucket.savingsKnown++; }
    }
  }
  return { all, current: months.get(month) || make(), months: [...months].sort(([a], [b]) => b.localeCompare(a)) };
}
