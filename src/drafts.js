const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function changes(base, local) {
  const before = new Map(base.map((t) => [t.id, t]));
  const result = [];
  for (const row of local) {
    if (!equal(before.get(row.id), row)) result.push({ id: row.id, before: before.get(row.id), after: row });
    before.delete(row.id);
  }
  for (const [id, row] of before) result.push({ id, before: row });
  return result;
}

// Replay edits only when the server still has the original value. A conflict
// needs an explicit local/remote choice, including edit-vs-delete.
export function replay(ops, server, choices = {}) {
  const current = new Map(server.map((t) => [t.id, t]));
  const conflicts = [],
    added = [];
  for (const op of ops) {
    const now = current.get(op.id);
    if (equal(now, op.after)) continue;
    if (!equal(now, op.before)) {
      const choice = Object.hasOwn(choices, op.id) ? choices[op.id] : null;
      if (!choice) {
        conflicts.push({ ...op, now });
        continue;
      }
      if (choice === 'remote') continue;
    }
    if (!op.after) current.delete(op.id);
    else if (!now) added.push(op.after);
    else current.set(op.id, op.after);
  }
  return { rows: [...added, ...current.values()], conflicts };
}
