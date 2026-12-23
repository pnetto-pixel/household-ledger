import { features as F } from './features.js';

export function bankRow(t) {
  if (!F.S4) return t;
  return Object.fromEntries(
    [
      'id',
      'date',
      'description',
      'providerDescription',
      'amount',
      'category',
      'account',
      'srcAccount',
      'accountUrn',
      'sourceId',
      'altSourceIds',
      'source',
      'queuedAt',
      'ckCategory',
      'ckType',
      'last4',
    ]
      .filter((k) => Object.hasOwn(t, k))
      .map((k) => [k, t[k]]),
  );
}

// Compare the exact bytes read. A cron and a save can finish in either order.
// Avoid Lua JSON parsing of unpaired surrogates from older versions.
const swap = `
if (redis.call('GET', KEYS[1]) or '') ~= ARGV[1] then return 0 end
if (redis.call('GET', KEYS[2]) or '') ~= ARGV[2] then return 0 end
redis.call('SET',KEYS[1],ARGV[3])
return 1`;

export function mergeQueue(previous, incoming, saved, at) {
  const ids = new Set(saved.map((t) => t.id));
  const pending = new Map();
  for (const t of [...previous, ...incoming]) {
    if (t.source === 'plaid' || ids.has(t.id) || pending.has(t.id)) continue;
    pending.set(t.id, bankRow({ ...t, queuedAt: t.queuedAt || at }));
  }
  return [...pending.values()];
}
export async function updateQueue(redis, key, incoming = null) {
  const ledgerKey = key.replace(/:simplefin-pending$/, '');
  for (let n = 0; n < 5; n++) {
    const [raw, ledger] = await redis.mget(key, ledgerKey);
    if (!raw && !incoming) return { added: 0, total: 0 };
    const old = JSON.parse(raw || '{}');
    const saved = JSON.parse(ledger || '{}');
    const now = new Date().toISOString();
    const before = old.transactions || [];
    const transactions = mergeQueue(before, incoming || [], F.C1 ? saved.transactions || [] : [], now);
    const known = new Set(before.map((t) => t.id));
    const next = JSON.stringify({ transactions, lastFetchAt: incoming ? now : old.lastFetchAt });
    if (raw === next || (await redis.eval(swap, 2, key, ledgerKey, raw || '', ledger || '', next))) {
      return { added: transactions.filter((t) => !known.has(t.id)).length, total: transactions.length };
    }
  }
  throw Error('Queue busy');
}

export async function logSync(redis, key, action, providers) {
  if (!F.F1) return;
  const history = key + ':recent';
  try {
    await redis
      .multi()
      .lpush(history, JSON.stringify({ at: new Date().toISOString(), action, providers }))
      .ltrim(history, 0, 19)
      .expire(history, 30 * 86400)
      .exec();
  } catch {
    console.warn('Sync history unavailable');
  }
}
export async function recentSyncs(redis, key) {
  if (!F.F1) return [];
  try {
    return (await redis.lrange(key + ':recent', 0, 19)).map((s) => JSON.parse(s));
  } catch {
    return [];
  }
}
