export const retentionDays = 7;
export function validateRows(rows) {
  if (!Array.isArray(rows) || !rows.length) throw Error('Choose a non-empty transaction backup.');
  const ids = new Set();
  for (const [i, row] of rows.entries()) {
    if (!row || typeof row.id !== 'string' || !row.id.trim() || ids.has(row.id))
      throw Error('Missing or duplicate ID at row ' + (i + 1));
    ids.add(row.id);
    if (
      typeof row.date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
      !Number.isFinite(Date.parse(row.date)) ||
      new Date(row.date).toISOString().slice(0, 10) !== row.date ||
      !Number.isFinite(row.amount) ||
      ['description', 'account', 'category'].some((k) => row[k] != null && typeof row[k] !== 'string')
    )
      throw Error('Invalid transaction at row ' + (i + 1));
  }
  return rows;
}
