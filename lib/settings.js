import { features as F } from './features.js';

// Compare exact bytes after checking the client revision. Avoid decoding
// arbitrary descriptions in Redis and keep the existing storage format.
export async function putSettings(redis, key, payload, expected) {
  if (!F.C2 || expected === undefined) {
    await redis.set(key, payload);
    return true;
  }
  const raw = await redis.get(key);
  if ((raw ? JSON.parse(raw).savedAt || null : null) !== expected) return false;
  return !!(await redis.eval(
    `
    if (redis.call('GET',KEYS[1]) or '') ~= ARGV[1] then return 0 end
    redis.call('SET',KEYS[1],ARGV[2])
    return 1`,
    1,
    key,
    raw || '',
    payload,
  ));
}
