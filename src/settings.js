import { features as F } from '../lib/features.js';

export function settingsClient(report) {
  const revisions = new Map(),
    queues = new Map();
  return function request(path, opts) {
    if (!F.C2) return fetch(path, opts);
    const writing = opts.method === 'PUT';
    async function run() {
      try {
        if (writing && !revisions.has(path)) throw Error('Settings were not loaded. Reload before editing.');
        const args = writing
          ? {
              ...opts,
              body: JSON.stringify({ ...JSON.parse(opts.body), expectedSavedAt: revisions.get(path) }),
            }
          : opts;
        const res = await fetch(path, args);
        if (!res.ok)
          throw Error(
            res.status === 409
              ? 'Updated elsewhere. Reload to review changes.'
              : 'Request failed (' + res.status + ').',
          );
        const data = await res.clone().json();
        if (writing && !data.ok) throw Error('Save not confirmed.');
        revisions.set(path, data.savedAt || null);
        report(path, null);
        return res;
      } catch (err) {
        report(path, {
          message: (writing ? 'Not saved. ' : 'Could not load. ') + err.message,
          retry:
            writing && !['/api/budgets'].includes(path) ? () => request(path, opts).catch(() => {}) : null,
        });
        throw err;
      }
    }
    const next = (queues.get(path) || Promise.resolve()).then(run);
    queues.set(
      path,
      next.catch(() => {}),
    );
    return next;
  };
}
