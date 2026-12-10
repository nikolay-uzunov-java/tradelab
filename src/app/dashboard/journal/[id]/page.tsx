import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isStrategyId, strategyPath } from '@/lib/strategies';
import { displayDecimal, exitOutcomes, journalPath, type TradeDetail } from '@/lib/trades';
import { requireUser } from '@/lib/supabase/server';
import { Result, Usd } from '../result';

export default async function ViewTrade({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }>;
}) {
  const client = await requireUser();
  const { id } = await params;
  if (!isStrategyId(id)) notFound();
  const { data, error } = await client.rpc('trade_detail', { p_id: id });
  if (error) return <p role="alert">The trade could not be loaded. Try again.</p>;
  const trade = data as TradeDetail | null;
  if (!trade) notFound();

  return (
    <>
      <Link href={journalPath}>All trades</Link>
      <header className="page-heading mt-3">
        <h1 className="wrap-anywhere">{trade.instrument}</h1>
        <p className="muted">{trade.trade_date} · {trade.direction === 'long' ? 'Long' : 'Short'} · {trade.session_name}</p>
      </header>
      {(await searchParams).saved === '1' && <p role="status" className="mb-3">Trade recorded.</p>}
      <div className="form-grid">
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
            <div><dt>Balance before trade</dt><dd><Usd value={trade.balance_before} /></dd></div>
            <div><dt>Risk percentage</dt><dd>{displayDecimal(trade.risk_pct)}%</dd></div>
            <div><dt>Fees</dt><dd><Usd value={trade.fees} /></dd></div>
            <div><dt>Commissions</dt><dd><Usd value={trade.commissions} /></dd></div>
          </dl>
          <Result metrics={trade} />
        </section>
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
      </div>
    </>
  );
}
