'use client';

import { useRef, useState } from 'react';
import { entities, format, type Entity, type Manifest } from '@/lib/backup/schema';

export const labels: Record<Entity, string> = {
  trading_accounts: 'Accounts', account_ledger: 'Ledger movements', strategies: 'Strategies',
  strategy_versions: 'Strategy versions', strategy_rules: 'Rules', strategy_version_rules: 'Rule definitions',
  trades: 'Trades incl. deleted', trade_selected_rules: 'Trade rule selections', trade_exits: 'Exits',
  trade_revisions: 'Trade revisions', trade_settlements: 'Settlements', trade_templates: 'Templates',
  trade_template_rules: 'Template selections', trade_template_targets: 'Template targets', backtesting_projects: 'Projects',
};
const errors: Record<number, string> = {
  401: 'Your session has ended. Sign in again to export your data.',
  413: 'Your data exceeds the full export limit. Contact support. No partial backup was created.',
  422: 'The backup failed its integrity checks. Contact support before relying on this export.',
  429: 'An export is already in progress. Wait for it to finish and try again.',
  504: 'The export timed out. Try again later or contact support if it persists.',
};

export function BackupPanel({children}: {children: React.ReactNode}) {
  const lock = useRef(false);
  const [counts, setCounts] = useState<Manifest>();
  const [pending, setPending] = useState<'preview' | 'download'>();
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  async function request(action: 'preview' | 'download') {
    if (lock.current) return;
    lock.current = true;
    setPending(action);
    setError('');
    setStatus(action === 'preview' ? 'Counting records…' : 'Preparing and checking your backup…');
    try {
      const response = await fetch('/dashboard/settings/backup', {
        method: 'POST', headers: { 'x-tradelab-backup': action }, cache: 'no-store', mode: 'same-origin', redirect: 'error',
      });
      if (!response.ok) {
        if (!errors[response.status]) throw new Error();
        setError(errors[response.status]);
        setStatus('');
        return;
      }
      if (action === 'preview') {
        setCounts(await response.json());
        setStatus('Preview updated. Changes made later will be reflected in the download.');
      } else {
        const filename = response.headers.get('content-disposition')?.match(/filename="(tradelab-backup-\d{4}-\d\d-\d\dT\d{6}Z\.json)"/)?.[1];
        if (!filename) throw new Error();
        setStatus('Downloading JSON…');
        const file = await response.blob();
        if (!file.size) throw new Error();
        const link = document.createElement('a');
        link.href = URL.createObjectURL(file);
        link.download = filename;
        document.body.append(link);
        try { link.click(); }
        finally {
          link.remove();
          // Let the browser claim the object URL before releasing its backing storage.
          window.setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
        }
        setStatus('Backup sent to your browser. Check Downloads to confirm it was saved.');
      }
    } catch {
      setError('Could not complete the request. Check your connection and try again.');
      setStatus('');
    } finally {
      lock.current = false;
      setPending(undefined);
    }
  }

  return <section className="panel min-w-0 space-y-4" aria-labelledby="backup-title">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="backup-title">Data and Backup</h2>
      <span className="rounded border border-teal-700 px-2 py-1 text-xs text-teal-300">JSON · v{format.formatVersion}</span>
    </div>
    <p className="muted">Download your accounts, ledger, strategies and rules, all trades including deleted trades and revisions, templates and backtesting projects. Sign-in details are excluded.</p>
    <p className="rounded-lg border border-amber-400/30 bg-amber-400/5 p-3 text-sm text-amber-100">This file contains private financial data and is unencrypted. Store it securely. Restore requires an empty workspace.</p>
    <div className="flex flex-wrap gap-3" aria-busy={!!pending}>
      <button disabled={!!pending} onClick={() => request('download')}>{pending === 'download' ? 'Preparing backup…' : 'Download full backup'}</button>
      <button className="secondary" disabled={!!pending} onClick={() => request('preview')}>{pending === 'preview' ? 'Counting…' : 'Preview record counts'}</button>
    </div>
    <p role="status" className="muted text-sm empty:hidden">{status}</p>
    {error && <p role="alert" className="text-red-300">{error}</p>}
    {counts && <dl className="grid gap-x-6 text-sm sm:grid-cols-2" aria-label="Record counts">
      {entities.map(k => <div key={k} className="flex justify-between gap-2 border-t border-slate-700 py-2">
        <dt className="muted">{labels[k]}</dt><dd className="tabular-nums">{counts[k]}</dd>
      </div>)}
    </dl>}
    {children}
  </section>;
}
