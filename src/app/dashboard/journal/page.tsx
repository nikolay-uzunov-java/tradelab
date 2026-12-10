import Link from 'next/link';
import { strategyOffset } from '@/lib/strategies';
import { journalPath, tradePageSize, type TradeSummary } from '@/lib/trades';
import { requireUser } from '@/lib/supabase/server';
import { Pagination } from '../strategies/pagination';
import { Money } from './result';

export default async function TradingJournal({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const client = await requireUser();
  const { page, offset } = strategyOffset((await searchParams).page);
  const { data, error } = await client.rpc('list_trades', { p_offset: offset });
  const trades = data as TradeSummary[] | null;
  return (
    <>
      <header className="page-heading"><h1>Trade Journal</h1></header>
      <Link href={journalPath + '/new'} className="button mb-4">New trade</Link>
      {error ? <p role="alert">Trades could not be loaded. Try again or verify the database setup.</p> :
        trades?.length ? (
          <ul className="strategy-list">
            {trades.slice(0, tradePageSize).map((trade) => (
              <li className="panel journal-list-item" key={trade.id}>
                <div className="wrap-anywhere">
                  <h2><Link href={journalPath + '/' + trade.id}>{trade.instrument}</Link></h2>
                  <p className="muted"><time dateTime={trade.trade_date}>{trade.trade_date}</time> · {trade.direction === 'long' ? 'Long' : 'Short'} · {trade.account}</p>
                  <p className="muted">{trade.strategy} · Version {trade.strategy_version}</p>
                </div>
                <p>Net P&amp;L <Money value={trade.net_pnl} /></p>
              </li>
            ))}
          </ul>
        ) : <section className="panel empty"><h2>{page === 1 ? 'No trades recorded' : 'No trades on this page'}</h2></section>}
      {!error && <Pagination page={page} hasNext={(trades?.length ?? 0) > tradePageSize} hrefPrefix={journalPath + '?page='} />}
    </>
  );
}
