// One Sync action, independent providers. Never write the user's ledger here.
import { fetchSimplefinTransactions } from './simplefin.js';
import { fetchPlaidTransactions } from './plaid.js';

export async function fetchBankTransactions(redis, householdKey, ignoredPatterns = []) {
  const outcomes = await Promise.allSettled([
    fetchSimplefinTransactions(ignoredPatterns),
    fetchPlaidTransactions(redis, householdKey, ignoredPatterns),
  ]);
  const results = outcomes.map((r, i) =>
    r.status === 'fulfilled'
      ? r.value
      : { ok: false, error: `${i ? 'Venmo' : 'SimpleFin'} sync unavailable.` },
  );
  const providers = results.flatMap((r, i) =>
    r.configured === false
      ? []
      : [
          {
            name: i ? 'Venmo' : 'SimpleFin',
            status: !r.ok ? 'failed' : r.errors?.length ? 'partial' : 'ok',
            count: r.transactions?.length || 0,
            balanceDate:
              Math.max(0, ...(r.accountBalances || []).map((a) => Number(a.balanceDate) || 0)) || null,
          },
        ],
  );
  const good = results.filter((r) => r.ok && r.configured !== false);
  const errors = results.flatMap((r) => (r.ok ? r.errors || [] : [r.error]));
  if (!good.length)
    return {
      providers,
      ok: false,
      status: 503,
      error: errors.join(' ') || 'No bank connections configured.',
    };
  const accountBalances = good.flatMap((r) => r.accountBalances || []);
  return {
    providers,
    ok: true,
    transactions: good.flatMap((r) => r.transactions || []),
    accountBalances,
    removedSourceIds: good.flatMap((r) => r.removedSourceIds || []),
    accountCount: accountBalances.length,
    holdings: good.flatMap((r) => r.holdings || []),
    errors,
  };
}
