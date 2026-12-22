'use client';

import { useState } from 'react';
import { accountTypes } from '@/lib/accounts';
import type { DashboardOptions } from '@/lib/analytics/dashboard-query';
import { reports, type Report } from '@/lib/csv/query';
import { CsvDownload } from '../csv-download';

type Props = {
  accounts: Omit<DashboardOptions['accounts'][number], 'current_balance'>[];
  strategies: DashboardOptions['strategies'];
};

export function CsvPanel({ accounts, strategies }: Props) {
  const [report,setReport] = useState<Report>('journal');
  return <details className="min-w-0 border-t border-slate-700 pt-4">
    <summary className="cursor-pointer font-semibold">CSV export</summary>
    <p className="muted my-3">Download unencrypted financial reports for analysis. Keep them private. Use JSON for backup and restore.
      Import high-precision columns as text to avoid spreadsheet rounding.</p>
    <label>Report
      <select value={report} onChange={event=>setReport(event.target.value as Report)}>
        {Object.entries(reports).map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </select>
    </label>
    <Selection key={report} report={report} accounts={accounts} strategies={strategies}/>
  </details>;
}

function Selection({report,accounts,strategies}: Props & {report:Report}) {
  const [account,setAccount] = useState('');
  const [strategy,setStrategy] = useState('');
  const [custom,setCustom] = useState(report==='calendar');
  const analytical = report!=='ledger' && report!=='backtesting';
  const choices = accounts.filter(a=>report!=='backtesting' || a.account_type==='backtesting');
  if (!choices.length) return <p className="mt-4">Create a matching account to export this report.</p>;
  const selected = strategies.find(s=>s.id===strategy);
  return <>
    <form id="csv-options" onSubmit={e=>e.preventDefault()} className="my-4 grid min-w-0 gap-4 sm:grid-cols-2">
      {report==='backtesting' ? <fieldset className="max-h-52 space-y-2 overflow-auto">
        <legend>Choose 1–4 Backtesting workspaces</legend>
        {choices.map(a=><label key={a.id} className="flex items-center gap-2 wrap-anywhere">
          <input type="checkbox" className="!w-auto" name="account" value={a.id}/>{a.name}</label>)}
      </fieldset> : <label className="min-w-0">Report account
        <select name="account" required value={account} onChange={event=>setAccount(event.target.value)}>
          <option value="">Select an account</option>
          {analytical && <option value="types">Choose account types</option>}
          {choices.map(a=><option key={a.id} value={a.id}>{a.name} · {accountTypes[a.account_type]}</option>)}
        </select>
      </label>}
      {account==='types' && <fieldset className="space-y-1">
        <legend>Include these types together</legend>
        {Object.entries(accountTypes).map(([key,label])=><label key={key} className="flex items-center gap-2">
          <input type="checkbox" className="!w-auto" name="types" value={key}/>{label}</label>)}
      </fieldset>}
      {report!=='calendar' && <label>UTC period<select name={analytical?'period':undefined} value={custom?'custom':'all'}
        onChange={event=>setCustom(event.target.value==='custom')}>
        <option value="all">All time</option><option value="custom">Custom range</option>
      </select></label>}
      {report==='calendar' && <input type="hidden" name="period" value="custom"/>}
      {custom && <><label>From (inclusive)<input name="from" required type="date"/></label>
        <label>To (inclusive)<input name="to" required type="date"/></label></>}
      {analytical && <>
        <label>Report strategy<select name="strategy" value={strategy} onChange={e=>setStrategy(e.target.value)}>
          <option value="">All strategies</option>
          {strategies.map(s=><option key={s.id} value={s.id}>{s.name}{s.archived?' · Archived':''}</option>)}
        </select></label>
        {selected && <label>Exact version<input key={strategy} name="version" placeholder="All versions" type="number" min={1} max={selected.current_version}/></label>}
        <label>Instrument<input name="instrument" maxLength={80}/></label>
        <label>Session<input name="session" maxLength={80}/></label>
        <label>HTF<input name="htf" maxLength={40}/></label>
        <label>LTF<input name="ltf" maxLength={40}/></label>
        <label>Direction<select name="direction"><option value="">Both directions</option>
          <option value="long">Long</option><option value="short">Short</option>
        </select></label>
        <label>Settlement<select name="settlement"><option value="all">All active trades</option>
          <option value="settled">Settled</option><option value="legacy_unsettled">Legacy unsettled</option>
        </select></label>
      </>}
    </form>
    <CsvDownload report={report} formId="csv-options" description={{
      journal:'Active trades by historical date. Use Deleted trades in the journal for a separate report.',
      strategy:'One row per observed historical strategy version. Small samples need caution.',
      backtesting:'One row per workspace. Historical trades and UTC postings use separate dates. Balances are current.',
      calendar:'All dates in the range, including days without positions. Up to 3,660 days.',
      ledger:'Actual account movements by UTC posting date in ledger sequence.',
    }[report]}/>
  </>;
}
