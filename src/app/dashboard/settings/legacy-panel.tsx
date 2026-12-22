'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatUsd } from '@/lib/financial-display';
import type { mapLegacy } from '@/lib/legacy/convert';
import { legacyLimits } from '@/lib/legacy/limits';

type Preview = { summary:ReturnType<typeof mapLegacy>['summary']; eligible:boolean; balanced:boolean;
  rows:number; token:string|null };

const errors:Record<string,string>={
  limit:'The file exceeds a source or reconstruction limit. Keep the original file intact and contact support.',
  version:'Unsupported format. Choose the JSON export from the original TradeLab v1.6 application.',
  invalid:'Invalid v1.6 file. Check the original JSON, fields and financial values. HTML and CSV are unsupported.',
  occupied:'This workspace already contains data. Use a separate empty workspace.',
  preview:'The preview expired or changed. Validate the original file and confirm again.',
  session:'Sign in again and revalidate the export.',
  configuration:'Import is unavailable. Ask the administrator to check the restore configuration.',
  busy:'Another operation is in progress. Try again shortly.',
  rejected:'Database reconciliation failed. Nothing was imported. Check the source file.',
  timeout:'Result uncertain. Retry with this same confirmation or check Accounts before continuing.',
};

export function LegacyPanel() {
  const router=useRouter();
  const lock=useRef(false);
  const input=useRef<HTMLInputElement>(null);
  const [file,setFile]=useState<File>();
  const [zone,setZone]=useState('');
  const [other,setOther]=useState('');
  const [preview,setPreview]=useState<Preview>();
  const [done,setDone]=useState(false);
  const [confirmed,setConfirmed]=useState(false);
  const [pending,setPending]=useState(false);
  const [error,setError]=useState('');
  const summary=preview?.summary;
  function reset() {
    setPreview(undefined);
    setConfirmed(false);
    setDone(false);
    setError('');
  }
  async function submit(final:boolean) {
    if (!file || lock.current || (final && (!preview?.token || !confirmed || done))) return;
    if (!final) reset();
    lock.current=true;
    setPending(true);
    setError('');
    try {
      const response=await fetch('/api/legacy-import',{method:'POST',cache:'no-store',body:file,
        headers:{'content-type':'application/json','x-tradelab-legacy':final?'confirm':'preview',
          'x-legacy-zone':zone.trim(),'x-legacy-other':other,
          ...(final?{'x-legacy-preview':preview!.token!,'x-legacy-consent':'import-all'}:{})}});
      const result=await response.json();
      if (!response.ok) {
        setError(result.detail || errors[result.error] || errors.invalid);
        if (response.status===409) setConfirmed(false);
      } else if (!final) setPreview(result);
      else if (result.reconciled && result.records===preview?.rows) {
        setDone(true);
        setFile(undefined);
        setConfirmed(false);
        if (input.current) input.current.value='';
        router.refresh();
      } else setError(errors.timeout);
    } catch { setError(final?errors.timeout:'Unable to validate. Check your connection and source time zone.'); }
    finally { lock.current=false; setPending(false); }
  }
  return <section aria-labelledby="legacy-title" className="panel min-w-0 space-y-4 xl:col-span-2">
    <h2 id="legacy-title">Import from TradeLab v1.6</h2>
    <p className="muted text-sm">Choose the original journal’s JSON export (version 1, USD). Empty workspace only.
      Up to 16 MiB and 10,000 trades, subject to reconstruction limits. No HTML, CSV or modern backups.</p>
    <fieldset disabled={pending} className="grid min-w-0 gap-4 md:grid-cols-3">
      <label className="min-w-0">Legacy JSON file<input type="file" ref={input} accept=".json,application/json"
        className="mt-2 block w-full min-w-0 text-sm file:mr-2 file:rounded file:bg-slate-700 file:p-2"
        onChange={e=>{reset();const f=e.target.files?.[0];setFile(f);if (f && f.size>legacyLimits.bytes) setError(errors.limit);}}/></label>
      <label>Original time zone (if timed)<input type="text" placeholder="Europe/Sofia" maxLength={64} value={zone}
        onChange={e=>{reset();setZone(e.target.value);}}/></label>
      <label>Map all “Other” accounts to<select value={other} onChange={e=>{reset();setOther(e.target.value);}}>
        <option value="">Reject if present</option><option value="personal">Personal</option><option value="demo">Demo</option>
        <option value="prop_firm">Prop Firm</option><option value="backtesting">Standalone Backtesting</option>
      </select></label>
    </fieldset>
    <button className="secondary" disabled={!file || pending || file.size>legacyLimits.bytes}
      onClick={()=>submit(false)}>Preview legacy import</button>
    <p role="status" className="text-sm text-teal-200 empty:hidden">{pending?(confirmed?'Importing and reconciling…':'Validating without saving…'):
      done?'Import complete. Verified '+preview?.rows+' records and reconciled all balances.':''}</p>
    {error && <p role="alert" className="text-red-300">{error}</p>}
    {preview && summary && <div className="space-y-3 border-t border-slate-700 pt-4 text-sm">
      <h3 className="font-semibold text-teal-200">{done?'Imported history':'Read-only reconciliation'}</h3>
      <p>{summary.accounts.length} accounts · {summary.trades} trades · {summary.strategies} strategies · {summary.versions} observed definitions · {summary.templates} templates</p>
      {summary.accounts.map((a,i)=><div key={i} className="space-y-2 rounded-lg bg-slate-950/50 p-3 [overflow-wrap:anywhere]">
        <h4 className="font-semibold">{a.name} · {a.sourceType} → {a.type.replace('_',' ')}</h4>
        <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {Object.entries({'Opening':a.opening,'Original balance':a.original,'Journal P&L':a.journal,
            'Verified posting':a.posted,'Migration adjustment':a.adjustment,'Destination balance':a.destination,'Difference':a.discrepancy})
            .map(([label,v])=><div key={label}><dt className="muted">{label}</dt><dd className="tabular-nums">{formatUsd(v)}</dd></div>)}
        </dl>
      </div>)}
      <p className="muted">The original balance includes every trade. Import posts these results once, now, in file order.
        Historical trade dates stay unchanged. Versions identify observed rule snapshots, not publication dates.
        Single exits use recorded R only ({summary.single}). Combined costs go to fees. No prices or projects were stored.
        New account defaults use 1% risk.</p>
      <p className="muted">{summary.unmeasured} missing durations use zero (unmeasured). {summary.timed} timestamp pairs use {zone || 'the source zone'}.
        {' '}{summary.rounded} results need cent rounding. {summary.derived} trades have legacy numeric noise in derived fields.</p>
      {!done && (!preview.eligible?<p role="alert" className="text-amber-200">{errors.occupied}</p>:
        !preview.balanced?<p role="alert" className="text-amber-200">Balances differ after rounding. Check the source. No import or balancing adjustment is allowed.</p>:
        !preview.rows?<p>Empty file. Nothing to import.</p>:
        <div className="space-y-3 rounded-lg border border-amber-400/30 p-4">
          <label className="flex items-start gap-3"><input type="checkbox" className="mt-1 size-5! shrink-0 accent-teal-300"
            checked={confirmed} disabled={pending} onChange={e=>setConfirmed(e.target.checked)}/>
            I confirm these mappings and all postings into this empty workspace. This cannot be undone here.</label>
          <button disabled={!confirmed || pending} onClick={()=>submit(true)}>Import all legacy records</button>
        </div>)}
    </div>}
  </section>;
}
