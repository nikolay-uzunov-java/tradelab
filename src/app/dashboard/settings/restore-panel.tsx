'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { entities, type Manifest } from '@/lib/backup/schema';
import { formatUsd } from '@/lib/financial-display';
import { restoreLimits } from '@/lib/restore/limits';
import { labels } from './backup-panel';

type Preview = {
  token: string | null; eligible: boolean; rows: number; manifest: Manifest; exportedAt: string;
  accounts: {name:string; type:string; initial:string; current:string}[];
};
const errors: Record<string,string> = {
  session: 'Your session has ended. Sign in again and validate the file.',
  limit: 'The archive exceeds a restore limit. Do not split or edit the archive. Contact support.',
  version: 'Unsupported format. Choose a TradeLab JSON v1 backup from schema 202612180001 in USD.',
  invalid: 'Validation failed. Check the original JSON file, checksum and financial history.',
  occupied: 'This workspace already contains data. Use a separate, empty workspace.',
  preview: 'The file, user or confirmation has changed or expired. Validate the file again.',
  rejected: 'Database reconciliation failed. No records were restored. Check the original file.',
  configuration: 'Restore is unavailable. Ask the administrator to verify the migration and private signing key.',
  busy: 'Another operation is in progress. Try again shortly.',
  timeout: 'The result is uncertain. Retry with this same confirmation or check your accounts before continuing.',
};

export function RestorePanel() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const lock = useRef(false);
  const [file,setFile] = useState<File>();
  const [preview,setPreview] = useState<Preview>();
  const [page,setPage] = useState(0);
  const [confirmed,setConfirmed] = useState(false);
  const [pending,setPending] = useState<'preview'|'confirm'>();
  const [message,setMessage] = useState('');
  const [error,setError] = useState('');

  function select(next?: File) {
    setFile(next);
    setPreview(undefined);
    setConfirmed(false);
    setPage(0);
    setMessage('');
    setError(next && next.size > restoreLimits.bytes ? errors.limit : '');
  }

  async function submit(action:'preview'|'confirm') {
    const final = action === 'confirm';
    if (!file || lock.current || (final && (!preview?.token || !confirmed))) return;
    if (!final) select(file);
    lock.current = true;
    setPending(action);
    setError('');
    setMessage(final ? 'Restoring and reconciling all records…' : 'Checking file integrity and workspace eligibility…');
    try {
      const response = await fetch('/api/restore', {
        method:'POST', cache:'no-store', mode:'same-origin', redirect:'error', body:file,
        headers:{'Content-Type':'application/json','x-tradelab-restore':action,
          ...(final ? {'x-restore-preview':preview!.token!, 'x-restore-consent':'restore-all'} : {})},
      });
      const result = await response.json();
      setMessage('');
      if (!response.ok) {
        if (['occupied','preview','session','invalid','rejected'].includes(result.error)) select(file);
        setError(errors[result.error] ?? 'Request rejected. Select the original backup and try again.');
      } else if (final && result.reconciled) {
        select();
        if (input.current) input.current.value = '';
        setMessage('Restore complete. Verified ' + result.records + ' records across 15 collections. Reconciled ' +
          result.manifest.trading_accounts + ' accounts and ' + result.manifest.account_ledger + ' ledger movements.');
        router.refresh();
      } else if (!final) setPreview(result);
      else throw new Error();
    } catch {
      setMessage('');
      setError(final ? errors.timeout : 'Validation could not finish. Check your connection and reselect the file.');
    } finally { lock.current = false; setPending(undefined); }
  }

  return <section aria-labelledby="restore-heading" className="panel min-w-0 space-y-4 xl:col-span-2">
    <h2 id="restore-heading">Restore from Backup</h2>
    <p className="muted text-sm">TradeLab JSON v1 · USD · Up to 48 MiB and 180,000 records. Restore requires an empty workspace. Existing data cannot be merged or replaced.</p>
    <div className="flex flex-wrap items-end gap-3">
      <label className="min-w-0 grow basis-72">JSON backup file
        <input ref={input} className="mt-2 block w-full min-w-0 text-sm file:mr-3 file:cursor-pointer file:rounded file:bg-slate-700 file:px-3 file:py-2"
          type="file" accept=".json,application/json" disabled={!!pending} onChange={event => select(event.target.files?.[0])}/>
      </label>
      <button type="button" className="secondary" disabled={!file || !!pending || file.size > restoreLimits.bytes}
        onClick={() => submit('preview')}>Validate backup</button>
    </div>
    <p role="status" className="text-sm text-teal-200 empty:hidden">{message}</p>
    {error && <p role="alert" className="text-red-300">{error}</p>}
    {preview && <div className="space-y-4">
      <div className="border-t border-slate-700 pt-4">
        <h3 className="font-semibold text-teal-200">SHA-256 and financial checks passed</h3>
        <p className="muted text-sm">TradeLab v1 · 202612180001 · USD · Exported {preview.exportedAt} · {preview.rows} records</p>
        <p className="text-sm">A valid checksum cannot prove who created the file. Only restore a backup you trust.</p>
      </div>
      <dl className="grid gap-x-6 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {entities.map(k => <div key={k} className="flex justify-between gap-2 border-t border-slate-700 py-2">
          <dt className="muted">{labels[k]}</dt><dd className="tabular-nums">{preview.manifest[k]}</dd>
        </div>)}
      </dl>
      {preview.accounts.length > 0 && <div className="space-y-2">
        <h3 className="font-semibold">Account balances</h3>
        {preview.accounts.slice(page*10,page*10+10).map((a,i) => <div key={i} className="grid gap-1 rounded-lg bg-slate-950/50 p-3 text-sm [overflow-wrap:anywhere] md:grid-cols-3">
          <span>{a.name} · {a.type.replace('_',' ')}</span><span>Opening {formatUsd(a.initial)}</span><span>Current {formatUsd(a.current)}</span>
        </div>)}
        {preview.accounts.length > 10 && <div className="flex flex-wrap gap-2">
          <button className="secondary" disabled={!page} onClick={() => setPage(page-1)}>Previous accounts</button>
          <button className="secondary" disabled={(page+1)*10>=preview.accounts.length} onClick={() => setPage(page+1)}>Next accounts</button>
        </div>}
      </div>}
      {!preview.eligible ? <p role="alert" className="text-amber-200">{errors.occupied}</p> :
        !preview.rows ? <p>Empty backup. Nothing to restore. Your workspace remains empty.</p> :
        <div className="space-y-3 rounded-lg border border-amber-400/30 p-4">
          <p>Destination is empty. This will create the complete history, including deleted trades and financial movements. This action cannot be undone here.</p>
          <label className="flex cursor-pointer items-start gap-3"><input type="checkbox" className="mt-1 size-5! shrink-0 accent-teal-300" checked={confirmed}
            disabled={!!pending} onChange={e => setConfirmed(e.target.checked)}/>I confirm restoration into this signed-in workspace.</label>
          <button type="button" disabled={!confirmed || !!pending} onClick={() => submit('confirm')}>Restore all records</button>
        </div>}
    </div>}
  </section>;
}
