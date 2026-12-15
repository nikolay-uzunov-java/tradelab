import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { templatesPath } from '@/lib/templates';
import { isStrategyId, strategyNumber, strategyOffset, strategyPath } from '@/lib/strategies';
import { displayDecimal, exitOutcomes, journalPath, tradePageSize, type TradeDetail } from '@/lib/trades';
import { requireUser } from '@/lib/supabase/server';
import { Result, Usd } from '../result';
import { Pagination } from '../../strategies/pagination';
import { TradeStatus } from './trade-status';
import { LegacySettlement } from './legacy-settlement';

type Revision = { revision: number; operation: 'created' | 'edited' | 'deleted' | 'restored'; recorded_at: string };
const savedMessages: Record<string, string> = {
  '1': 'Trade recorded.', edit: 'Trade changes saved.', deleted: 'Trade deleted.', restored: 'Trade restored.', settled: 'Legacy trade settled.',
};

export default async function ViewTrade({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; revision?: string; historyPage?: string }>;
}) {
  const client = await requireUser();
  const { id } = await params;
  if (!isStrategyId(id)) notFound();
  const query = await searchParams;
  const revision = strategyNumber(query.revision);
  if (query.revision !== undefined && !revision) notFound();
  const { page, offset } = strategyOffset(query.historyPage);
  const historyRequest = client.from('trade_revisions').select('revision,operation,recorded_at').eq('trade_id', id)
    .order('revision', { ascending: false }).range(offset, offset + tradePageSize);
  const detailRequest = revision
    ? client.from('trade_revisions').select('snapshot').eq('trade_id', id).eq('revision', revision).maybeSingle()
    : client.rpc('trade_detail', { p_id: id });
  const [detail, history] = await Promise.all([detailRequest, historyRequest]);
  if (detail.error) return <p role="alert">The trade could not be loaded. Try again.</p>;
  const trade = (revision ? detail.data?.snapshot : detail.data) as TradeDetail | null;
  if (!trade) notFound();

  const href = journalPath + '/' + id;
  const saved = query.saved && Object.hasOwn(savedMessages, query.saved) ? savedMessages[query.saved] : null;
  const revisions = (history.data ?? []) as Revision[];

  return (
    <>
      <Link href={trade.deleted_at && !revision ? journalPath + '?state=deleted' : journalPath}>All trades</Link>
      <header className="page-heading mt-3">
        <h1 className="wrap-anywhere">{trade.instrument}</h1>
        <p className="muted">{trade.trade_date} · {trade.direction === 'long' ? 'Long' : 'Short'} · {trade.session_name}</p>
      </header>
      {saved && !revision && <p role="status" className="mb-3">{saved}</p>}
      <div className="form-grid">
        {revision ? <div className="strategy-toolbar">
          <p>Historical revision {revision}</p><Link href={href}>View current trade</Link>
        </div> : <div className="strategy-toolbar">
          <p className="muted">{trade.deleted_at ? 'Deleted' : 'Active'} · Revision {trade.revision}</p>
          {!trade.deleted_at && <>
            <Link className="button" href={href + '/edit'}>Edit trade</Link>
            {trade.fixed_risk_amount == null && <Link href={templatesPath + '/new?trade=' + id}>Save as template</Link>}
          </>}
          <TradeStatus key={trade.revision} id={id} revision={trade.revision}
            requestId={randomUUID()} deleted={Boolean(trade.deleted_at)} />
        </div>}
        <section className="panel form-grid">
          <h2>Position</h2>
          <dl className="journal-metrics">
            <div><dt>Account</dt><dd>{trade.account}</dd></div>
            <div><dt>Strategy</dt><dd><Link href={strategyPath + '/' + trade.strategy_id + '?version=' + trade.strategy_version}>
              {trade.strategy} · Version {trade.strategy_version}
            </Link></dd></div>
            <div><dt>Outcome label</dt><dd>{trade.outcome_label}</dd></div>
            <div><dt>Entry price</dt><dd>{trade.entry_price ? displayDecimal(trade.entry_price) : '—'}</dd></div>
            <div><dt>Stop-loss price</dt><dd>{trade.stop_price ? displayDecimal(trade.stop_price) : '—'}</dd></div>
            <div><dt>Timeframes (higher / lower)</dt><dd>{trade.higher_timeframe} / {trade.lower_timeframe}</dd></div>
            <div><dt>Duration</dt><dd>{trade.duration_days}d {trade.duration_hours}h {trade.duration_minutes}m</dd></div>
            <div><dt>Entry (UTC)</dt><dd>{trade.entry_at ? new Date(trade.entry_at).toISOString().slice(0, 16).replace('T', ' ') : '—'}</dd></div>
            <div><dt>Exit (UTC)</dt><dd>{trade.exit_at ? new Date(trade.exit_at).toISOString().slice(0, 16).replace('T', ' ') : '—'}</dd></div>
          </dl>
          {trade.notes && <><h2>Notes</h2><p className="wrap-anywhere whitespace-pre-wrap">{trade.notes}</p></>}
        </section>
        <section className="panel form-grid">
          <h2>Risk and result</h2>
          <dl className="journal-metrics">
            {!revision && <>
              <div><dt>Settlement state</dt><dd>{trade.settlement_enabled ?
                (trade.deleted_at ? 'Settlement reversed' : 'Settled') : 'Legacy unsettled'}</dd></div>
              {trade.account_current_balance !== undefined &&
                <div><dt>Actual current account balance</dt><dd><Usd value={trade.account_current_balance} /></dd></div>}
              <div><dt>Ledger</dt><dd><Link href={'/dashboard/accounts/' + trade.account_id}>Financial history</Link></dd></div>
            </>}
            <div><dt>Balance before trade</dt><dd><Usd value={trade.balance_before} /></dd></div>
            {trade.fixed_risk_amount != null && <div><dt>Risk mode</dt><dd>Fixed USD</dd></div>}
            <div><dt>{trade.fixed_risk_amount != null ? 'Implied risk percentage' : 'Risk percentage'}</dt>
              <dd>{displayDecimal(trade.risk_pct)}%</dd></div>
            <div><dt>Fees</dt><dd><Usd value={trade.fees} /></dd></div>
            <div><dt>Commissions</dt><dd><Usd value={trade.commissions} /></dd></div>
          </dl>
          <Result metrics={trade} />
        </section>
        {!revision && !trade.deleted_at && !trade.settlement_enabled &&
          <LegacySettlement id={id} revision={trade.revision} request={randomUUID()} />}
        <section className="panel form-grid">
          <h2>Exits</h2>
          <ol className="strategy-list">
            {trade.exits.map((exit) => <li className="strategy-rule form-grid" key={exit.position}>
              <h3>TP{exit.position} · {exitOutcomes[exit.outcome as keyof typeof exitOutcomes]}</h3>
              <dl className="journal-metrics">
                <div><dt>Allocation</dt><dd>{displayDecimal(exit.allocation_pct)}%</dd></div>
                <div><dt>Planned RR</dt><dd>{displayDecimal(exit.planned_rr)} R</dd></div>
                <div><dt>Realized R</dt><dd>{displayDecimal(exit.realized_r)} R</dd></div>
                <div><dt>Target price</dt><dd>{exit.take_profit_price ? displayDecimal(exit.take_profit_price) : '—'}</dd></div>
              </dl>
            </li>)}
          </ol>
        </section>
        <section className="panel form-grid">
          <h2>Fulfilled rules</h2>
          {trade.rules.length ? <ul className="list-disc space-y-3 pl-5">
            {trade.rules.map((rule) => <li key={rule.id} className="wrap-anywhere">
              <strong>{rule.name}</strong>{rule.description && <p className="muted whitespace-pre-wrap">{rule.description}</p>}
            </li>)}
          </ul> : <p className="muted">No rules selected.</p>}
        </section>
        <section className="panel form-grid">
          <h2>Revision history</h2>
          {history.error ? <p role="alert">Revision history could not be loaded.</p> :
            revisions.length ? <ol className="strategy-list">
              {revisions.slice(0, tradePageSize).map((entry) => (
                <li key={entry.revision} className="strategy-toolbar">
                  <Link href={href + '?revision=' + entry.revision + (page > 1 ? '&historyPage=' + page : '')}
                    aria-current={entry.revision === revision ? 'page' : undefined}>Revision {entry.revision}</Link>
                  <span>{entry.operation}</span>
                  <time className="muted" dateTime={entry.recorded_at}>
                    {new Date(entry.recorded_at).toISOString().slice(0, 19).replace('T', ' ')} UTC
                  </time>
                </li>
              ))}
            </ol> : <p className="muted">No revisions on this page.</p>}
          {!history.error && <Pagination page={page} hasNext={revisions.length > tradePageSize}
            hrefPrefix={href + '?' + (revision ? 'revision=' + revision + '&' : '') + 'historyPage='} />}
        </section>
      </div>
    </>
  );
}
