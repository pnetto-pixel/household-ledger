import { validateRows } from '../lib/archive-schema.js';
import { markDuplicates } from './ledger.js';

const bytes = new TextEncoder();
const pack = (value) => {
  let text = '';
  for (let i = 0; i < value.length; i += 8192) text += String.fromCharCode(...value.subarray(i, i + 8192));
  return btoa(text);
};
const unpack = (value) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
async function key(password, salt) {
  const source = await crypto.subtle.importKey('raw', bytes.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
    source,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}
export async function seal(data, password) {
  if (password.length < 12) throw Error('Use at least 12 characters for your backup password.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await key(password, salt),
    bytes.encode(JSON.stringify(data)),
  );
  return JSON.stringify({
    format: 'encrypted-household-v1',
    iv: pack(iv),
    salt: pack(salt),
    data: pack(new Uint8Array(encrypted)),
  });
}
export async function openArchive(text, password) {
  const file = JSON.parse(text);
  if (file?.format !== 'encrypted-household-v1') return file;
  try {
    const data = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: unpack(file.iv) },
      await key(password, unpack(file.salt)),
      unpack(file.data),
    );
    return JSON.parse(new TextDecoder().decode(data));
  } catch {
    throw Error('Check the backup password and file.');
  }
}
export function prepareArchive(file, current) {
  if (file?.format && file.format !== 'household-v2') throw Error('Unknown backup version.');
  const rows = Array.isArray(file) ? file : file?.transactions;
  const transactions = validateRows(rows?.map?.((r) => (r && !r.id ? { ...r, id: crypto.randomUUID() } : r)));
  const ids = new Set(current.map((t) => t.id));
  const added = markDuplicates(transactions, current).filter(
    (t) => !ids.has(t.id) && t._dupState !== 'certain',
  );
  const names = new Set(added.map((t) => t.id));
  const changes = new Set(transactions.map((t) => t.id));
  return {
    transactions,
    settings: file?.format === 'household-v2' ? file.settings : null,
    removed: current.filter((t) => !changes.has(t.id)).length,
    uncertain: added.filter((t) => t._dupState === 'uncertain').length,
    additions: transactions.filter((t) => names.has(t.id)),
  };
}
