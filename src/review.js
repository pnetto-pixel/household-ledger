import { txnFingerprint, merchantForTransaction, buildTransactionMerchantGroups } from './ledger.js';

export function bankChanges(transactions, bank) {
  const incoming = new Map(
    (bank?.transactions || []).filter((t) => t.source === 'plaid').map((t) => [t.sourceId, t]),
  );
  const removed = new Set(bank?.removedSourceIds || []);
  return transactions.flatMap((row) => {
    const ids = [row.sourceId, ...(Array.isArray(row.altSourceIds) ? row.altSourceIds : [])];
    const fresh = ids.map((id) => incoming.get(id)).find(Boolean);
    if (
      fresh
        ? fresh.date === row.date && Math.round(fresh.amount * 100) === Math.round(row.amount * 100)
        : !ids.some((id) => removed.has(id))
    )
      return [];
    const version = fresh ? fresh.date + '/' + Math.round(fresh.amount * 100) : 'removed';
    return row.bankReview?.version === version ? [] : [{ row, fresh, version }];
  });
}

export function monthIssues(transactions, month, budgets, config, isExpense) {
  const rows = transactions.filter((t) => t.date?.startsWith(month + '-'));
  const issues = [];
  function add(label, list) {
    if (list.length) issues.push({ label, rows: list });
  }
  const accounts = new Set(config.accounts);
  const categories = new Set([...config.expenseCategories, ...config.incomeCategories, 'Transfer']);
  add(
    'Check account',
    rows.filter((t) => !t.account || !accounts.has(t.account)),
  );
  add(
    'Check category',
    rows.filter((t) => !categories.has(t.category) || t.category === 'Uncategorized'),
  );
  const seen = new Map();
  for (const row of rows) {
    for (const key of [txnFingerprint(row), 'id:' + row.id]) seen.set(key, 1 + (seen.get(key) || 0));
  }
  add(
    'Possible duplicates',
    rows.filter((t) => seen.get(txnFingerprint(t)) > 1 || seen.get('id:' + t.id) > 1),
  );
  const expenses = transactions.filter(isExpense);
  for (const [name, limit] of Object.entries(budgets)) {
    const group = rows.filter((t) => isExpense(t) && t.category === name);
    if (group.reduce((sum, t) => sum + t.amount, 0) < -limit) add('Over budget · ' + name, group);
  }
  const first = new Date(month + '-01T00:00:00Z');
  first.setUTCMonth(first.getUTCMonth() - 12);
  const prior = first.toISOString().slice(0, 7);
  const history = new Map();
  for (const t of expenses) {
    const m = t.date.slice(0, 7);
    if (m < prior || m >= month) continue;
    if (!history.has(t.category)) history.set(t.category, { total: 0, months: new Set() });
    const group = history.get(t.category);
    group.total += t.amount;
    group.months.add(m);
  }
  for (const [cat, { total, months }] of history) {
    if (total >= 0) continue;
    const group = rows.filter((t) => t.category === cat);
    if (group.reduce((sum, t) => sum + t.amount, 0) <= (1.5 * total) / months.size)
      add('Above average · ' + cat, group);
  }
  const merchants = buildTransactionMerchantGroups(expenses, config.merchantOverrides);
  const monthly = new Map();
  const last = new Date(month + '-01T00:00:00Z');
  last.setUTCMonth(last.getUTCMonth() - 2);
  for (const t of expenses) {
    const m = t.date.slice(0, 7);
    if (t.amount >= 0 || m > month || m < last.toISOString().slice(0, 7)) continue;
    const name = merchantForTransaction(t, merchants);
    if (!monthly.has(name)) monthly.set(name, []);
    monthly.get(name).push(t);
  }
  for (const [name, list] of monthly) {
    if (list.length !== 3 || new Set(list.map((t) => t.date.slice(0, 7))).size !== 3) continue;
    const amounts = list.map((t) => -t.amount);
    if (Math.max(...amounts) <= 1.1 * Math.min(...amounts)) add('Possible recurring · ' + name, list);
  }
  return issues;
}
