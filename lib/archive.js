import { validateRows } from './archive-schema.js';
import { sanitize as config } from '../api/config.js';
import { sanitize as aliases } from '../api/account-aliases.js';
import { sanitize as ck } from '../api/ck-category-map.js';
import { sanitize as rules } from '../api/category-description-rules.js';
import { sanitize as dismissed } from '../api/dismissed-suggestions.js';

const fields = {
  config: ['config', config],
  accountaliases: ['aliases', aliases],
  accountmap: ['map', (v) => Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === 'string'))],
  ckcategorymap: ['map', ck],
  categorydescriptionrules: ['rules', rules, []],
  dismissedsuggestions: ['dismissed', dismissed, []],
  budgets: [
    'budgets',
    (v) => Object.fromEntries(Object.entries(v).filter(([, x]) => Number.isFinite(x) && x > 0)),
  ],
};
const names = Object.keys(fields);
const keysFor = (base) => [base, ...names.map((k) => base.replace(/:transactions$/, ':' + k))];
const version = (raw) => JSON.parse(raw || '{}')?.savedAt || null;

export async function readArchive(redis, base) {
  const raw = await redis.mget(...keysFor(base));
  const ledger = JSON.parse(raw[0] || '{}');
  const settings = {};
  names.forEach((name, i) => {
    const [field, , fallback = {}] = fields[name];
    settings[name] = JSON.parse(raw[i + 1] || '{}')[field] ?? fallback;
  });
  return {
    format: 'household-v2',
    exportedAt: new Date().toISOString(),
    versions: raw.map(version),
    transactions: Array.isArray(ledger) ? ledger : ledger.transactions || [],
    settings,
  };
}

// A single MSET has no partially committed intermediate states, even on OOM.
const replace = `
local writes={}
for i,key in ipairs(KEYS) do
  if (redis.call('GET',key) or '') ~= ARGV[i] then return 0 end
  table.insert(writes,key)
  table.insert(writes,ARGV[#KEYS+i])
end
redis.call('MSET',unpack(writes))
return 1`;

export async function restoreArchive(redis, base, body, res) {
  const { transactions, settings, versions } = body || {};
  const at = new Date().toISOString();
  const keys = keysFor(base);
  const raw = await redis.mget(...keys);
  if (JSON.stringify(raw.map(version)) !== JSON.stringify(versions))
    return res.status(409).json({ error: 'The household changed. Download a fresh safety copy first.' });
  const values = [JSON.stringify({ transactions, savedAt: at })];
  try {
    validateRows(transactions);
    if (settings) {
      for (const name of names) {
        const [field, sanitize, fallback = {}] = fields[name];
        const value = settings[name];
        if (!value || typeof value !== 'object' || Array.isArray(value) !== Array.isArray(fallback))
          throw Error('Missing or invalid ' + name);
        const clean = sanitize(value);
        if (JSON.stringify(clean) !== JSON.stringify(value))
          throw Error('Review invalid settings in ' + name);
        values.push(JSON.stringify({ [field]: clean, savedAt: at }));
      }
    } else {
      keys.length = 1;
      raw.length = 1;
    }
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  keys.push(base + ':meta');
  raw.push(await redis.get(base + ':meta'));
  values.push(at + '|');
  const ok = await redis.eval(replace, keys.length, ...keys, ...raw.map((v) => v || ''), ...values);
  return ok
    ? res.status(200).json({ ok: true, savedAt: at })
    : res.status(409).json({ error: 'Data changed during restore.' });
}
