// api/config.js
// GET: { config: { accounts: [...], expenseCategories: [...], incomeCategories: [...] }, savedAt }
// PUT { config: {...} }: { ok, savedAt }
// Authenticated household session required.
//
// Storage: derives a household-scoped key from auth.storageKey, same pattern
// as api/budgets.js but with the ":config" suffix.
// "portfolio:<scope>:<hash>:holdings" -> "household:<scope>:<hash>:config"
//
// POST ?googleLogin=1 { credential }: unauthenticated Google OAuth login —
// dobrado neste arquivo (em vez de api/auth-google.js separado) para
// respeitar o limite de 12 Serverless Functions do plano Vercel Hobby, mesmo
// padrão usado por api/simplefin-sync.js?pending=1.

import { putSettings } from '../lib/settings.js';
import { getRedis } from '../lib/redis.js';
import { features as F } from '../lib/features.js';
import { authenticate, loginWithGoogle, logout, sessionCookie, trustedRequest } from '../lib/auth.js';
import { sanitizeMerchantOverrides } from '../src/ledger.js';

function configKeyFromAuth(auth) {
  if (!auth?.storageKey) return null;
  return auth.storageKey
    .replace(/^portfolio:/, 'household:')
    .replace(/:holdings$/, ':config');
}

// `ignoredSimplefinAccounts`: entries matched against a synced row's account
// name/id. Rows from a matching SimpleFin account are dropped before the
// import preview — for accounts whose transactions already reach the ledger
// through another feed, where syncing them just manufactures duplicates.
// Since v1.59.0 (consolidated Settings → SimpleFin accounts table), new
// entries here are always the account's exact `accountUrn` (no collision
// between similarly-named accounts); older free-text substring patterns
// authored before that table existed are left as-is, still matched by
// `accountIsIgnored`/`isIgnoredSimplefinAccount`. Same shape as the other
// lists (deduped non-empty strings), so the generic sanitizer below covers
// it and no new endpoint is needed (the Vercel Hobby plan caps this project
// at 12 Serverless Functions).
//
// `simplefinAcknowledgedAccounts`: accountUrns the user has explicitly acted
// on in that same table (changed its mapping/type, or ignored/unignored it)
// — even when the action left no other trace (e.g. explicitly choosing
// "Unassigned" for the mapping). Used client-side only, to stop flagging an
// account as "new" once the user has looked at it. Same deduped-string-array
// shape.
const LIST_KEYS = ['accounts', 'expenseCategories', 'incomeCategories', 'ignoredSimplefinAccounts', 'simplefinAcknowledgedAccounts'];

// Valid values for `accountTypeOverrides` — user's manual classification of a
// SimpleFin account (by accountUrn), for grouping in the Home tab's Account
// Balances card. "checking"/"savings"/"credit"/"other" are the four values
// the Settings table (v1.59.0) writes. "depository" is a legacy value from
// before that table existed (the only two choices used to be "credit" and
// "depository") — no longer written by the UI, but kept accepted here so an
// already-saved "depository" entry survives round-tripping through
// `sanitize()` instead of being silently dropped; the client treats it as an
// alias for "Checking & Savings" on read. Accounts with no override default
// to "checking" client-side.
const ACCOUNT_TYPE_VALUES = new Set(['checking', 'savings', 'credit', 'other', 'depository']);

// Keep only the known list fields, each a deduped array of non-empty strings.
export function sanitize(config) {
  const out = {};
  for (const key of LIST_KEYS) {
    const arr = config?.[key];
    if (!Array.isArray(arr)) continue;
    const seen = new Set();
    const clean = [];
    for (const v of arr) {
      const s = typeof v === 'string' ? v.trim() : '';
      if (s && !seen.has(s)) {
        seen.add(s);
        clean.push(s);
      }
    }
    out[key] = clean;
  }

  // `accountTypeOverrides`: { [accountUrn]: "checking" | "savings" | "credit"
  // | "other" | "depository" (legacy) }. Not a list (same shape as
  // ignoredSimplefinAccounts's sibling fields would be), so it needs its own
  // pass — drop empty keys and any value outside ACCOUNT_TYPE_VALUES.
  const overrides = config?.accountTypeOverrides;
  if (overrides && typeof overrides === 'object' && !Array.isArray(overrides)) {
    const clean = {};
    for (const [urn, type] of Object.entries(overrides)) {
      const key = typeof urn === 'string' ? urn.trim() : '';
      if (key && ACCOUNT_TYPE_VALUES.has(type)) clean[key] = type;
    }
    out.accountTypeOverrides = clean;
  }

  if (Object.hasOwn(config || {}, 'merchantOverrides')) {
    out.merchantOverrides = sanitizeMerchantOverrides(config.merchantOverrides);
  }
  return out;
}

export default async function handler(req, res) {
  if (req.method === 'POST' && !trustedRequest(req)) return res.status(403).json({error:'Request refused'});
  if (req.method === 'POST' && req.query?.logout === '1') {
    try {
      await logout(req);
      res.setHeader('Set-Cookie',sessionCookie(''));
      return res.status(200).json({ok:true});
    } catch { return res.status(503).json({error:'Sign-out not confirmed'}); }
  }
  if (req.method === 'POST' && req.query?.googleLogin === '1') {
    try {
      const result = await loginWithGoogle(req);
      if (!result.ok) {
        return res.status(result.status).json({ error: result.error });
      }
      if (F.S3) {
        res.setHeader('Set-Cookie', sessionCookie(result.token));
        return res.status(200).json({signedIn:true});
      }
      return res.status(200).json({ token: result.token, email: result.email });
    } catch (err) {
      console.error('googleLogin handler error:');
      return res.status(500).json({ error: 'Unable to complete request' });
    }
  }

  const auth = await authenticate(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  if (req.method==='GET' && req.query?.active==='1') return res.status(200).json({ok:true});
  const storageKey = configKeyFromAuth(auth);
  if (!storageKey) {
    return res.status(500).json({ error: 'No storage key derived' });
  }

  let redis;
  try {
    redis = getRedis();
  } catch (err) {
    return res.status(503).json({ error: 'Storage unavailable' });
  }

  try {
    if (req.method === 'GET') {
      const raw = await redis.get(storageKey);
      let config = {};
      let savedAt = null;
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed.config === 'object' && parsed.config !== null) {
            config = sanitize(parsed.config);
            savedAt = parsed.savedAt || null;
          }
        } catch {
          config = {};
        }
      }
      return res.status(200).json({ config, savedAt });
    }

    if (req.method === 'PUT') {
      const body = req.body || {};
      const config = body.config;
      if (!config || typeof config !== 'object' || Array.isArray(config)) {
        return res.status(400).json({ error: 'config object required' });
      }
      const clean = sanitize(config);
      const savedAt = new Date().toISOString();
      const payload = JSON.stringify({ config: clean, savedAt });
      if (!await putSettings(redis,storageKey,payload,req.body.expectedSavedAt)) {
        return res.status(409).json({error:'Settings changed on another device'});
      }
      return res.status(200).json({ ok: true, savedAt, config: clean });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('config handler error:');
    return res.status(500).json({ error: 'Unable to complete request' });
  }
}
