import React, { useState } from 'react';
import { validateRows } from '../lib/archive-schema.js';
import { seal, openArchive, prepareArchive } from './archive.js';

export default function ArchivePanel({ S, headers, download, transactions, blocked, snapshot }) {
  const [password, passwordSet] = useState('');
  const [plan, setPlan] = useState(null);
  const [copy, setCopy] = useState(null);
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [mode, setMode] = useState('merge');
  const [include, setInclude] = useState(false);
  const endpoint = '/api/snapshots?household=1';
  async function run(fn) {
    setBusy(true);
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function backup() {
    setCopy(null);
    setPlan(null);
    setVerified(false);
    const res = await fetch(endpoint, { headers: headers() });
    if (!res.ok) throw Error('Cannot read the household. Please retry.');
    const archive = await res.json();
    if (JSON.stringify(archive.transactions) !== JSON.stringify(transactions))
      throw Error('Your view changed. Save or reload first.');
    const encrypted = await seal(archive, password);
    download(new Blob([encrypted], { type: 'application/json' }), 'household-' + Date.now() + '.json');
    setCopy({ versions: archive.versions, encrypted });
    setMessage('Download requested. Keep the file and its password separately.');
  }
  async function select(file, verify) {
    if (!file) return;
    const text = await file.text();
    if (verify && text !== copy.encrypted) throw Error('Choose the exact safety copy just downloaded.');
    const data = await openArchive(text, password);
    if (verify) {
      // An empty household can still receive a backup. For a populated
      // household, block replacement if the safety copy cannot be restored.
      if (data.transactions.length) validateRows(data.transactions);
      setVerified(true);
      setMessage('Safety copy verified.');
    } else {
      setPlan(prepareArchive(data, transactions));
      setMode('merge');
      setInclude(false);
    }
  }
  async function commit() {
    if (blocked || !verified || !window.confirm('Apply the reviewed changes to the shared household?'))
      return;
    const merging = mode === 'merge';
    const res = await fetch(endpoint, {
      method: 'PUT',
      headers: headers(),
      body: JSON.stringify({
        versions: copy.versions,
        transactions: merging ? [...plan.additions, ...transactions] : plan.transactions,
        settings: !merging && include ? plan.settings : null,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) throw Error(data.error || 'Restore not confirmed. Reload before retrying.');
    location.reload();
  }
  const picker = (label, verify = false) => (
    <label style={S.reviewBlock}>
      {label}
      <input
        style={{ display: 'block', width: '100%', padding: '12px 0' }}
        disabled={busy}
        type="file"
        accept=".json"
        onChange={(e) => {
          const file = e.target.files[0];
          e.target.value = '';
          if (!verify) setPlan(null);
          run(() => select(file, verify));
        }}
      />
    </label>
  );
  return (
    <div style={S.col}>
      <p style={S.reviewNote}>
        Encrypted backup of saved transactions, budgets, rules, accounts and merchant groups. Bank connections
        and sessions are excluded. A lost password cannot be recovered.
      </p>
      {blocked && <p role="status">Resolve pending saves before continuing.</p>}
      <input
        aria-label="Backup password"
        type="password"
        autoComplete="new-password"
        style={S.input}
        placeholder="Backup password · 12+ characters"
        value={password}
        onChange={(e) => passwordSet(e.target.value)}
      />
      <button style={S.primaryBtn} disabled={busy || blocked} onClick={() => run(backup)}>
        Download encrypted safety copy
      </button>
      {message && (
        <div role="status" style={S.reviewNote}>
          {message}
        </div>
      )}
      {copy && !verified && picker('Verify the new safety copy before restoring', true)}
      {verified && (
        <>
          {snapshot ? (
            <button
              style={S.secondaryBtn}
              onClick={() => run(async () => setPlan(prepareArchive(snapshot, transactions)))}
            >
              Review selected snapshot
            </button>
          ) : (
            picker('Choose a backup to restore · enter its password above first')
          )}
          {plan && (
            <>
              <p style={S.reviewNote}>
                {transactions.length} current · {plan.transactions.length} in backup · {plan.removed} missing
                from backup · {plan.additions.length} new · {plan.uncertain} possible duplicates
              </p>
              <select
                style={S.input}
                aria-label="Restore method"
                value={mode}
                onChange={(e) => setMode(e.target.value)}
              >
                <option value="merge">Merge new entries only</option>
                <option value="replace">Replace all transactions</option>
              </select>
              {mode === 'replace' && plan.settings && (
                <label>
                  <input type="checkbox" checked={include} onChange={(e) => setInclude(e.target.checked)} />{' '}
                  Also replace settings, budgets and rules
                </label>
              )}
              <button
                style={S.primaryBtn}
                disabled={busy || blocked || (mode === 'merge' && !plan.additions.length)}
                onClick={() => run(commit)}
              >
                {mode === 'merge'
                  ? 'Merge ' + plan.additions.length + ' entries'
                  : 'Replace ' + transactions.length + ' with ' + plan.transactions.length}
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}
