// api/simplefin-sync.js
// GET: pulls transactions from SimpleFin Bridge on demand ("Sync now" in the
// Import tab) and returns them mapped into the ledger's transaction shape.
// Provider snapshots may be cached in Redis; the main ledger is unchanged —
// persistence still goes through the existing PUT /api/transactions flow on
// the client, same as the Credit Karma/CSV import pipeline (dedup + account
// mapping happen there, not here).
//
// Auth: Google session via x-session-token (lib/auth.js).
//
// Credential: SIMPLEFIN_ACCESS_URL env var — a SimpleFin Bridge "Access URL"
// in the form https://<user>:<pass>@bridge.simplefin.org/simplefin. The
// username/password are embedded in the URL itself (SimpleFin's own scheme,
// no separate OAuth flow), so we just GET "<access url>/accounts" with those
// credentials attached and SimpleFin returns { accounts: [{ transactions,
// holdings }] } — this handler's live-fetch response also includes
// `holdings` (mapped, minimal interpretation) alongside `transactions`.
//
// The actual fetch+mapping logic lives in lib/simplefin.js, shared with the
// daily cron endpoint (api/cron/simplefin-sync.js, Phase 2) — this handler
// is just the manual/on-demand entry point into it.
//
// This file also serves the pending-queue read/clear routes
// (?pending=1 GET/DELETE) that the daily cron populates — folded in here
// instead of a separate api/simplefin-pending.js file to stay under
// Vercel Hobby's 12-Serverless-Function-per-deployment limit.

import { features as F } from '../lib/features.js';
import { bankRow, logSync, recentSyncs } from '../lib/sync-state.js';
import { authenticate } from '../lib/auth.js';
import { fetchBankTransactions } from '../lib/bank-sync.js';
import { getRedis } from '../lib/redis.js';
import { readPlaidSnapshot } from '../lib/plaid.js';

function pendingKeyFromAuth(auth) {
  if (!auth?.storageKey) return null;
  const householdKey = auth.storageKey
    .replace(/^portfolio:/, 'household:')
    .replace(/:holdings$/, ':transactions');
  return `${householdKey}:simplefin-pending`;
}

// Same derivation as api/config.js's configKeyFromAuth — duplicated rather
// than imported to keep this endpoint's dependency surface small; both
// derive "household:<scope>:config" from the same auth.storageKey.
function configKeyFromAuth(auth) {
  if (!auth?.storageKey) return null;
  return auth.storageKey
    .replace(/^portfolio:/, 'household:')
    .replace(/:holdings$/, ':config');
}

// Reads just the `ignoredSimplefinAccounts` patterns from the user's config
// blob, for filtering out ignored SimpleFin accounts before the sync/pending
// paths ever see them. Best-effort: any read/parse failure just means "no
// ignored accounts" rather than failing the sync.
async function loadIgnoredPatterns(auth, redis) {
  const key = configKeyFromAuth(auth);
  if (!key) return [];
  try {
    const raw = await redis.get(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list = parsed?.config?.ignoredSimplefinAccounts;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function handlePending(req, res, auth) {
  const pendingKey = pendingKeyFromAuth(auth);
  if (!pendingKey) {
    return res.status(500).json({ error: 'No storage key derived' });
  }

  let redis;
  try {
    redis = getRedis();
  } catch (err) {
    return res.status(503).json({ error: 'Storage unavailable' });
  }

  if (req.method === 'GET') {
    try {
      const raw = await redis.get(pendingKey);
      const parsed = raw ? JSON.parse(raw) : {};
      const ignoredPatterns = await loadIgnoredPatterns(auth, redis);
      const plaid = await readPlaidSnapshot(redis, pendingKey.replace(/:simplefin-pending$/, ''), ignoredPatterns);
      return res.status(200).json({
        history: await recentSyncs(redis,pendingKey),
        transactions: [...(Array.isArray(parsed.transactions) ? parsed.transactions.filter(t => t.source !== 'plaid') : []), ...plaid.transactions].map(bankRow),
        lastFetchAt: parsed.lastFetchAt || plaid.lastFetchAt,
        errors: plaid.errors,
        removedSourceIds: plaid.removedSourceIds,
      });
    } catch (err) {
      return res.status(500).json({ error: 'Unable to complete request' });
    }
  }

  if (req.method === 'DELETE' && !F.C1) {
    try {
      await redis.del(pendingKey);
      return res.status(200).json({ ok: true });
    } catch (err) {
      return res.status(500).json({ error: 'Unable to complete request' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}

export default async function handler(req, res) {
  const auth = await authenticate(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  if (req.query?.pending !== undefined) {
    return handlePending(req, res, auth);
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  let redis;
  try {
    redis = getRedis();
  } catch (err) {
    return res.status(503).json({ error: 'Storage unavailable' });
  }

  const ignoredPatterns = await loadIgnoredPatterns(auth, redis);
  const result = await fetchBankTransactions(redis, pendingKeyFromAuth(auth).replace(/:simplefin-pending$/, ''), ignoredPatterns);
  const balancesOnly = req.query?.balances === '1';
  await logSync(redis,pendingKeyFromAuth(auth),balancesOnly ? 'Balances' : 'Manual',result.providers);
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }

  return res.status(200).json({
    history: await recentSyncs(redis,pendingKeyFromAuth(auth)),
    transactions: F.S4 && balancesOnly ? undefined : result.transactions.map(bankRow),
    accountCount: result.accountCount,
    errors: result.errors,
    removedSourceIds: result.removedSourceIds,
    // account.holdings, minimally mapped (lib/simplefin.js mapHolding) —
    // only present on a live fetch; the ?pending=1 queue above is
    // transaction-only (it's an append-only cron queue, holdings is a
    // point-in-time snapshot so it wouldn't make sense to stack there).
    holdings: F.S4 ? undefined : result.holdings,
    // Per-account balance snapshot (lib/simplefin.js), same live-fetch-only
    // scope as holdings — feeds the Home tab's Account Balances card.
    accountBalances: result.accountBalances,
  });
}
