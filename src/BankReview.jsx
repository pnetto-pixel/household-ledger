import React from 'react';
import { features as F } from '../lib/features.js';
import { bankChanges } from './review.js';

export function BankReview({ S, bank, transactions, money, update, remove }) {
  if (!bank) return null;
  const changes = F.F2 ? bankChanges(transactions, bank) : [];
  const stale = bank.transactions?.filter(
    (t) => t.queuedAt && Date.now() - Date.parse(t.queuedAt) > 30 * 86400000,
  ).length;
  return (
    <>
      {stale > 0 && <span role="status">{stale} pending entries are over 30 days old.</span>}
      {changes.length > 0 && (
        <details style={{ ...S.card, padding: '5px 10px' }}>
          <summary style={S.reviewLink}>Review Venmo changes ({changes.length})</summary>
          {changes.map(({ row, fresh, version }) => {
            function accept(action) {
              const patch = {};
              if (action === 'date' || action === 'both') patch.date = fresh.date;
              if (action === 'amount' || action === 'both') patch.amount = fresh.amount;
              const complete =
                !fresh ||
                ((patch.date ?? row.date) === fresh.date && (patch.amount ?? row.amount) === fresh.amount);
              update({
                ...row,
                ...patch,
                bankReview: {
                  version: complete || action === 'keep' ? version : null,
                  history: [
                    ...(row.bankReview?.history || []),
                    { action, at: new Date().toISOString(), version },
                  ].slice(-5),
                },
              });
            }
            return (
              <div key={row.id} style={S.reviewBlock}>
                <strong>{row.description}</strong>
                <div>
                  Saved · {row.date} · {money(row.amount)}
                </div>
                <div>Venmo · {fresh ? fresh.date + ' · ' + money(fresh.amount) : 'Removed'}</div>
                <button style={S.reviewLink} onClick={() => accept('keep')}>
                  Keep saved
                </button>
                {fresh ? (
                  <>
                    {fresh.date !== row.date && (
                      <button style={S.reviewLink} onClick={() => accept('date')}>
                        Use date
                      </button>
                    )}
                    {fresh.amount !== row.amount && (
                      <button style={S.reviewLink} onClick={() => accept('amount')}>
                        Use amount
                      </button>
                    )}
                    <button style={S.reviewLink} onClick={() => accept('both')}>
                      Accept both
                    </button>
                  </>
                ) : (
                  <button
                    style={{ ...S.reviewLink, color: '#f87171' }}
                    onClick={() => {
                      if (window.confirm('Remove this saved entry from the ledger?')) remove(row.id);
                    }}
                  >
                    Remove entry
                  </button>
                )}
              </div>
            );
          })}
        </details>
      )}
      {F.F1 && (
        <details style={{ ...S.card, padding: '5px 10px' }}>
          <summary style={S.reviewLink}>Recent syncs · {bank.history?.length || 0}</summary>
          <p style={S.reviewNote}>
            Fetch counts include previously imported entries. Only “Imported” confirms a save.
          </p>
          {bank.history?.map((h, i) => (
            <div key={i} style={S.reviewBlock}>
              <strong>
                {h.action} · {new Date(h.at).toLocaleString()}
              </strong>
              {h.providers?.map((p) => (
                <div key={p.name}>
                  {p.name} · {p.status} · {p.count}
                  {h.action === 'Balances' &&
                    (p.balanceDate
                      ? ' · Latest balance ' + new Date(p.balanceDate * 1000).toLocaleString()
                      : ' · Balance time unknown')}
                </div>
              ))}
            </div>
          ))}
        </details>
      )}
    </>
  );
}
