import { CsvDownload } from '@/app/dashboard/csv-download';
import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { accountsPath, ledgerDate, manualMovements, movementNames, type AccountSummary, type LedgerMovement } from '@/lib/ledger';
import { isStrategyId, strategyOffset } from '@/lib/strategies';
import { requireUser } from '@/lib/supabase/server';
import { journalPath } from '@/lib/trades';
import { Money, Usd } from '../../journal/result';
import { Pagination } from '../../strategies/pagination';
import { AccountTotals } from '../account-totals';
import { MovementForm } from './movement-form';

export default async function AccountHistory({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ type?: string; from?: string; to?: string; page?: string; saved?: string; movement?: string }>;
}) {
  const client = await requireUser();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!isStrategyId(id)) notFound();
  const href = accountsPath + '/' + id;
  const { page, offset } = strategyOffset(query.page);
  const initial = manualMovements.find((movement) => movement === query.movement) ?? 'deposit';
  let type: string | null = null;
  let from: string | null = null;
  let to: string | null = null;
  let invalid = false;
  try {
    if (query.type && (typeof query.type !== 'string' || !Object.hasOwn(movementNames, query.type))) throw new Error();
    type = query.type || null;
    from = ledgerDate(query.from);
    to = ledgerDate(query.to);
    if (from && to && from > to) throw new Error();
  } catch {
    invalid = true;
  }
  const [summary, history] = await Promise.all([
    client.rpc('account_ledger_summary', { p_account: id }),
    invalid ? { data: null, error: null } : client.rpc('account_ledger_history', {
      p_account: id, p_type: type, p_from: from, p_to: to, p_offset: offset,
    }),
  ]);
  if (summary.error) return <p role="alert">Account history could not be loaded.</p>;
  const account = (summary.data as AccountSummary[] | null)?.[0];
  if (!account) notFound();
  const movements = (history.data ?? []) as LedgerMovement[];
  const requestId = randomUUID();
  const filters = new URLSearchParams({ type: type ?? '', from: from ?? '', to: to ?? '' });

  return (
    <>
      <Link href={accountsPath}>All accounts</Link>
      <header className="page-heading mt-3"><h1 className="wrap-anywhere">{account.name}</h1><p className="muted">Financial history</p></header>
      <div className="form-grid">
        <section className="panel"><AccountTotals account={account} /></section>
        {query.saved === '1' && <p role="status">Movement recorded.</p>}
        <section className="panel form-grid" id="record-movement">
          <h2>Record cash movement</h2>
          <p className="muted">These entries update your trading journal balance. No money is transferred.</p>
          <MovementForm key={requestId} account={id} requestId={requestId} initial={initial} />
        </section>
        <section className="panel form-grid">
          <h2>Ledger history</h2>
          <form action={href} method="get" className="form-grid" aria-label="Filter movements">
            <div className="journal-fields">
              <label>Movement type <select name="type" defaultValue={type ?? ''}>
                <option value="">All movements</option>
                {Object.entries(movementNames).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
              </select></label>
              <label>From date <input name="from" type="date" defaultValue={from ?? ''} /></label>
              <label>To date <input name="to" type="date" defaultValue={to ?? ''} /></label>
            </div>
            <div className="strategy-toolbar"><button>Apply filters</button><Link href={href}>Reset filters</Link></div>
          </form>
          {!invalid && !history.error && <CsvDownload report="ledger" params={'account=' + id + '&basis=effective&' + filters}
            description={['Ledger in sequence order', type || 'All movements', (from || 'Beginning') + ' – ' + (to || 'Latest'),
              'Effective date or UTC posting date'].join(' · ')} />}
          {invalid ? <p role="alert">Check the movement type and date range.</p> : history.error ?
            <p role="alert">Ledger history could not be loaded.</p> : movements.length ? (
              <ol className="strategy-list">
                {movements.slice(0, 30).map((movement) => (
                  <li className="strategy-rule form-grid" key={movement.id}>
                    <h3>{movementNames[movement.movement_type]}</h3>
                    <dl className="journal-metrics">
                      <div><dt>Recorded date (UTC)</dt><dd><time dateTime={movement.recorded_at} title={new Date(movement.recorded_at).toISOString()}>
                        {new Date(movement.recorded_at).toISOString().slice(0, 10)}
                      </time></dd></div>
                      {movement.effective_date && <div><dt>Effective date</dt><dd><time dateTime={movement.effective_date}>
                        {movement.effective_date}
                      </time></dd></div>}
                      <div><dt>Amount</dt><dd><Money value={movement.amount} /></dd></div>
                      <div><dt>Balance before</dt><dd><Usd value={movement.balance_before} /></dd></div>
                      <div><dt>Balance after</dt><dd><Usd value={movement.balance_after} /></dd></div>
                    </dl>
                    {movement.reason && <p className="wrap-anywhere">{movement.reason}</p>}
                    {movement.trade_id && <Link href={journalPath + '/' + movement.trade_id + '?revision=' + movement.trade_revision}>
                      Related trade · Revision {movement.trade_revision}
                    </Link>}
                  </li>
                ))}
              </ol>
            ) : <p className="muted">No movements match these filters.</p>}
          {!invalid && !history.error && <Pagination page={page} hasNext={movements.length > 30} hrefPrefix={href + '?' + filters + '&page='} />}
        </section>
      </div>
    </>
  );
}
