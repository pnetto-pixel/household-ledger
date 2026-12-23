// Integration test runs only against a disposable loopback Redis test instance.
// The environment and data namespace are local to this process.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { getRedis } from '../lib/redis.js';
import { householdStorageKey } from '../lib/auth.js';
import { features as F } from '../lib/features.js';
import { updateQueue } from '../lib/sync-state.js';
import config from '../api/config.js';
import budgets from '../api/budgets.js';
import ledger from '../api/transactions.js';
import snapshots from '../api/snapshots.js';
import sync from '../api/simplefin-sync.js';
import cron from '../api/cron/simplefin-sync.js';

const port = Number(process.argv[2]);
assert(port > 0 && port < 65536, 'Provide the disposable Redis port');
const id = randomUUID();
Object.assign(process.env, {
  APP_PASSWORD: id,
  REDIS_URL: 'redis://127.0.0.1:' + port,
  GOOGLE_CLIENT_ID: 'test',
  ALLOWED_EMAILS: 'demo@example.org',
  CRON_SECRET: id,
  SIMPLEFIN_ACCESS_URL: 'https://demo:test@bank.test',
});
for (const k of Object.keys(process.env)) if (k.startsWith('PLAID_')) delete process.env[k];
const redis = getRedis();
const key = householdStorageKey()
  .replace(/^portfolio:/, 'household:')
  .replace(/:holdings$/, ':transactions');
const pending = key + ':simplefin-pending';
let headers = {
  host: 'ledger.test',
  origin: 'https://ledger.test',
  'x-ledger': '1',
  authorization: 'Bearer ' + id,
};
async function request(handler, method = 'GET', body, query = {}, status = 200) {
  const res = {
    status(s) {
      this.code = s;
      return this;
    },
    json(b) {
      this.body = b;
    },
    setHeader(k, v) {
      this[k] = v;
    },
  };
  await handler({ method, headers, body, query, url: '/' }, res);
  assert.equal(res.code, status, method + ' ' + JSON.stringify(res.body).slice(0, 100));
  if (res['Set-Cookie']) headers.cookie = res['Set-Cookie'].split(';')[0];
  if (res.body.token) headers['x-session-token'] = res.body.token;
  return res.body;
}
const entry = (id) => ({
  id,
  amount: -12.17,
  category: 'Shopping',
  account: 'Checking',
  description: 'Demo',
  date: '2026-01-10',
  source: 'sf',
});
const a = entry('sf_a'),
  b = entry('sf_b'),
  c = entry('sf_c');
globalThis.fetch = async (url) => {
  if (url.startsWith('https://oauth2.googleapis.com/'))
    return Response.json({
      email: 'demo@example.org',
      email_verified: true,
      aud: 'test',
      exp: Date.now() / 1000 + 300,
    });
  if (url.startsWith('https://bank.test/'))
    return Response.json({
      accounts: [
        {
          id: 'one',
          name: 'Checking',
          transactions: [
            { id: 'a', amount: '-1', posted: 1770000000 },
            { id: 'b', amount: '-2', posted: 1770000000 },
          ],
        },
      ],
    });
  throw Error('No external calls');
};
try {
  const login = await request(config, 'POST', { credential: 'fixture' }, { googleLogin: '1' });
  if (F.S3) {
    assert(!login.token);
    const previous = headers;
    headers = { ...headers, origin: 'https://other.test' };
    await request(ledger, 'PUT', { transactions: [a] }, {}, 403);
    headers = previous;
  }
  const originalSession = {...headers};
  await request(cron);
  await request(sync, 'DELETE', null, { pending: '1' }, 405);
  if (F.S4) {
    assert.equal((await request(sync, 'GET', null, { balances: '1' })).transactions, undefined);
    assert(!('raw' in (await request(sync, 'GET', null, { pending: '1' })).transactions[0]));
  }
  await request(ledger, 'PUT', { transactions: [a], expectedSavedAt: 'old' }, {}, 409);
  assert.equal(JSON.parse(await redis.get(pending)).transactions.length, 2);
  await Promise.all([
    request(ledger, 'PUT', { transactions: [a], expectedSavedAt: null, importIds: [a.id] }),
    updateQueue(redis, pending, [c]),
  ]);
  assert.deepEqual(
    JSON.parse(await redis.get(pending))
      .transactions.map((t) => t.id)
      .sort(),
    F.C1 ? [b.id, c.id] : [a.id, b.id, c.id],
  );
  const data = await request(snapshots);
  assert.equal(data.retentionDays, 7);
  assert.equal(data.snapshots.length, 1);
  await request(budgets, 'PUT', { budgets: { Shopping: 30 }, expectedSavedAt: null });
  if (F.C2) await request(budgets, 'PUT', { budgets: { Shopping: 40 }, expectedSavedAt: null }, {}, 409);
  if (F.C5) {
    const query = { household: '1' };
    await request(config,'PUT',{config:{accounts:['Card'],merchantOverrides:{SHOP:'STORE'}}});
    const copy = await request(snapshots, 'GET', null, query);
    assert.equal(copy.settings.config.merchantOverrides.SHOP,'STORE');
    await request(snapshots,'PUT',{...copy,settings:{...copy.settings,budgets:{Shopping:'invalid'}}},query,400);
    assert.equal((await request(ledger)).transactions.length,1);
    await request(snapshots, 'PUT', { ...copy, transactions: [a, a] }, query, 400);
    await request(snapshots, 'PUT', { ...copy, transactions: [a, b] }, query);
    await request(snapshots, 'PUT', copy, query, 409);
    assert.equal((await request(ledger)).transactions.length, 2);
    assert.equal((await request(budgets)).budgets.Shopping, 30);
    assert.equal((await request(config)).config.merchantOverrides.SHOP,'STORE');
  }
  for (const size of [10000, 25000]) {
    const transactions = Array.from({ length: size }, (_, n) => entry('test' + n));
    const body = { transactions, expectedSavedAt: (await request(ledger)).savedAt };
    const start = performance.now();
    await request(ledger, 'PUT', body);
    console.log(
      size,
      'rows',
      Buffer.byteLength(JSON.stringify(body)),
      'bytes',
      Math.round(performance.now() - start),
      'ms',
    );
  }
  process.env.ALLOWED_EMAILS = 'other@example.org';
  await request(ledger, 'GET', null, {}, 401);
  process.env.ALLOWED_EMAILS = 'demo@example.org';
  await request(config, 'POST', {}, { logout: '1' });
  headers=originalSession;
  await request(ledger, 'GET', null, {}, 401);
  console.log('Session, cron, queue race, stale writes, backup and restore passed');
} finally {
  const keys = await redis.keys(key.replace(/:transactions$/, ':*'));
  if (keys.length) await redis.del(...keys);
  redis.disconnect();
}
