import React, { useState } from 'react';
import { bankChanges, monthIssues } from './review.js';

export default function MonthReview({
  S,
  month,
  transactions,
  budgets,
  config,
  isExpense,
  open,
  go,
  headers,
  hideValues,
}) {
  const [expanded, setExpanded] = useState(false);
  const [bank, setBank] = useState(null);
  const [failed, setFailed] = useState(false);
  const issues = expanded ? monthIssues(transactions, month, budgets, config, isExpense) : [];
  async function toggle(e) {
    setExpanded(e.currentTarget.open);
    if (!e.currentTarget.open) return;
    try {
      setFailed(false);
      const res = await fetch('/api/simplefin-sync?pending=1', { headers: headers() });
      if (!res.ok) throw Error();
      setBank(await res.json());
    } catch {
      setFailed(true);
    }
  }
  const corrections = bankChanges(transactions, bank).filter((c) => c.row.date.startsWith(month)).length;
  return (
    <details style={{ ...S.card, padding: '5px 10px' }} onToggle={toggle}>
      <summary style={S.reviewLink}>Month review · {month}</summary>
      <p style={S.reviewNote}>
        All categories. Review suggestions before editing. Recurring candidates cover three months.
      </p>
      {!issues.length && <div style={S.reviewBlock}>No ledger issues found.</div>}
      {issues.map(({ label, rows }) => (
        <div style={S.reviewBlock} key={label}>
          <button style={S.reviewLink} onClick={() => open(label, rows)}>
            {label} · {rows.length} ›
          </button>
        </div>
      ))}
      <button style={S.reviewLink} onClick={() => go('import')}>
        {failed ? 'Sync status unavailable' : bank ? corrections + ' Venmo changes' : 'Checking banks…'} ·
        Open Import ›
      </button>
    </details>
  );
}
