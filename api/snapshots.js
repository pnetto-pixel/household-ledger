// api/snapshots.js
// GET:            { snapshots: [ "YYYY-MM-DD", ... ] }   (newest first)
// GET ?date=...:  { date, transactions, savedAt, count }
// Authenticated household session required. Read-only — restoring goes through the
// normal client restore flow (PUT /api/transactions), so optimistic
// concurrency and server-side validation still apply.
//
// Snapshots are written by api/transactions.js on the first successful PUT
// of each UTC day under "<transactionsKey>:snapshot:YYYY-MM-DD" (TTL 7d).
// This endpoint only lists/reads them for the Settings UI.

import {features as F} from '../lib/features.js';
import {retentionDays} from '../lib/archive-schema.js';
import {readArchive,restoreArchive} from '../lib/archive.js';
import { getRedis } from '../lib/redis.js';
import { authenticate } from '../lib/auth.js';

function transactionsKeyFromAuth(auth) {
  if (!auth?.storageKey) return null;
  return auth.storageKey
    .replace(/^portfolio:/, 'household:')
    .replace(/:holdings$/, ':transactions');
}

export default async function handler(req, res) {
  const auth = await authenticate(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error });
  }

  const baseKey = transactionsKeyFromAuth(auth);
  if (!baseKey) {
    return res.status(500).json({ error: 'No storage key derived' });
  }

  let redis;
  try {
    redis = getRedis();
  } catch (err) {
    return res.status(503).json({ error: 'Storage unavailable' });
  }

  try {
    if (F.C5 && req.query?.household==='1'){
      if(req.method==='GET') return res.status(200).json(await readArchive(redis,baseKey));
      if(req.method==='PUT') return await restoreArchive(redis,baseKey,req.body,res);
    }
    if (req.method !== 'GET') {
      return res.status(405).json({ error: 'Method not allowed' });
    }

    const date =
      new URL(req.url || '', 'http://localhost').searchParams.get('date') || '';
    if (date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return res.status(400).json({ error: 'Invalid date' });
      }
      const raw = await redis.get(`${baseKey}:snapshot:${date}`);
      if (!raw) return res.status(404).json({ error: 'Snapshot not found' });
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return res.status(500).json({ error: 'Snapshot is corrupted' });
      }
      const transactions = Array.isArray(parsed?.transactions) ? parsed.transactions : [];
      return res.status(200).json({
        date,
        transactions,
        savedAt: parsed?.savedAt || null,
        count: transactions.length,
      });
    }

    const dates=Array.from({length:retentionDays+1},(_,i)=>new Date(Date.now()-i*86400000).toISOString().slice(0,10));
    const pipeline=redis.pipeline();
    dates.forEach(day=>pipeline.exists(baseKey+':snapshot:'+day));
    const found=await pipeline.exec();
    if(found.some(([err])=>err))throw Error('Cannot list snapshots');
    const snapshots=dates.filter((_,i)=>found[i][1]);
    let health;
    if(F.E1){
      const info=await redis.info('memory').catch(()=>'');
      const used=Number(info.match(/^used_memory:(\d+)/m)?.[1]);
      const max=Number(info.match(/^maxmemory:(\d+)/m)?.[1]);
      health={bytes:await redis.strlen(baseKey),memoryPct:max?Math.round(100*used/max):null};
    }
    return res.status(200).json({ snapshots, retentionDays, health });
  } catch (err) {
    console.error('snapshots handler error:');
    return res.status(500).json({ error: 'Unable to complete request' });
  }
}
