import { describe, it, expect } from 'vitest';
import { changes, replay } from './drafts.js';
import { bankChanges, monthIssues } from './review.js';
import { validateRows } from '../lib/archive-schema.js';
import { mergeQueue } from '../lib/sync-state.js';
import { openArchive, seal, prepareArchive } from './archive.js';

const a = {
  id: 'a',
  date: '2026-01-10',
  description: 'Shop',
  amount: -20,
  category: 'Shopping',
  account: 'Card',
  source: 'sf',
};
const b = { ...a, id: 'b', description: 'Movie', amount: -30 };
const c = { ...b, id: 'c', amount: 14 };
describe('Pending queue', () => {
  it('keeps the other account and later arrivals, drops only committed ids', () => {
    const rows = mergeQueue([a, b], [a, b, c, { ...a, id: 'p', source: 'plaid' }], [a], '2026-01-10');
    expect(rows.map((t) => t.id)).toEqual(['b', 'c']);
    expect(mergeQueue(rows, [c], [a], 'later')).toEqual(rows);
  });
});
describe('Recovery', () => {
  it('combines independent edits', () => {
    const ops = changes([a, b], [c, b]);
    expect(replay(ops, [a, { ...b, amount: 1 }]).rows).toEqual([c, { ...b, amount: 1 }]);
  });
  it('defers edit/delete conflicts until a decision', () => {
    const ops = changes([a], []);
    const server = [{ ...a, amount: 33 }];
    expect(replay(ops, server).conflicts).toHaveLength(1);
    expect(replay(ops, server, { a: 'remote' }).rows).toEqual(server);
    expect(replay(ops, server, { a: 'local' }).rows).toEqual([]);
  });
  it('rejects duplicate, empty and malformed archives', () => {
    for (const data of [[], [a, a], [{ ...a, date: '2025-02-29' }], [{ ...a, amount: '54' }]])
      expect(() => validateRows(data)).toThrow();
    expect(prepareArchive({ transactions: [a, b] }, [a]).additions).toEqual([b]);
  });
  it('round-trips encrypted files and fails closed with a wrong password', async () => {
    const copy = await seal({ transactions: [a] }, 'sample passphrase');
    expect(copy).not.toContain('Shopping');
    expect(await openArchive(copy, 'sample passphrase')).toEqual({ transactions: [a] });
    await expect(openArchive(copy, 'other passphrase')).rejects.toThrow();
  });
});
describe('Review', () => {
  it('does not repeat a kept provider change and handles new removals', () => {
    const row = { ...a, altSourceIds: ['plaid:1'] };
    const bank = { transactions: [{ ...a, source: 'plaid', sourceId: 'plaid:1', amount: 13 }] };
    const [diff] = bankChanges([row], bank);
    const kept = { ...row, bankReview: { version: diff.version } };
    expect(bankChanges([kept], bank)).toEqual([]);
    expect(bankChanges([kept], { removedSourceIds: ['plaid:1'] })).toHaveLength(1);
  });
  it('offsets refunds and excludes transfers from budget warnings', () => {
    const rows = [a, { ...c, category: 'Shopping' }, { ...b, category: 'Transfer' }];
    const cfg = { accounts: ['Card'], expenseCategories: ['Shopping'], incomeCategories: [] };
    const run = (limit) =>
      monthIssues(rows, '2026-01', { Shopping: limit }, cfg, (t) => t.category !== 'Transfer');
    expect(run(10)).toEqual([]);
    expect(run(2)[0].rows).toEqual([a, rows[1]]);
  });
});
