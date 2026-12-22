import { CsvDownload } from '@/app/dashboard/csv-download';
import Link from 'next/link';
import { readJournalQuery, type JournalParams } from '@/lib/journal-query';
import { journalPath, tradePageSize, type TradeOptions, type TradeSummary } from '@/lib/trades';
import { requireUser } from '@/lib/supabase/server';
import { Pagination } from '../strategies/pagination';
import { JournalFilters } from './filters';
import { Money } from './result';
import { OverviewJournalPage } from './overview-page';

export default async function TradingJournal({ searchParams }: { searchParams: Promise<JournalParams> }) {
  const params = await searchParams;
  if (params.overview === '1') return <OverviewJournalPage params={params} />;
  const client = await requireUser();
  let query;
  let invalid: string | null = null;
  try {
    query = readJournalQuery(params);
  } catch (error) {
    query = readJournalQuery({});
    invalid = error instanceof Error ? error.message : 'Check the journal filters.';
  }
  const { page, offset, filters, deleted, sort, order, pagination } = query;
  const [results, options] = await Promise.all([
    invalid ? { data: null, error: null } : client.rpc('search_trades', {
      p_filters: filters, p_sort: sort, p_desc: order === 'desc', p_offset: offset,
    }),
    client.rpc('journal_options'),
  ]);
  const trades = results.data as TradeSummary[] | null;
  const narrowed = Object.keys(filters).some((key) => key !== 'state');
  const choices = options.data as TradeOptions | null;
  const accountName = choices?.accounts.find(a=>a.id===filters.account)?.name ?? 'Selected account';
  const dateScope = (filters.from || 'Beginning') + ' – ' + (filters.to || 'Latest');
  const calendar = new URLSearchParams();
  for (const [key, value] of Object.entries({ account: filters.account, strategy: filters.strategy,
    version: filters.version, direction: filters.direction, month: (filters.to ?? filters.from)?.slice(0, 7),
    day: filters.from === filters.to ? filters.from : undefined })) {
    if (value) calendar.set(key, String(value));
  }

  return (
    <>
      <header className="page-heading"><h1>{deleted ? 'Deleted trades' : 'Trade Journal'}</h1></header>
      <div className="strategy-toolbar mb-4">
        <Link href={journalPath + '/new'} className="button">New trade</Link>
        {!deleted && <Link href={'/dashboard/calendar?' + calendar}>Trading Calendar</Link>}
        <Link href={deleted ? journalPath : journalPath + '?state=deleted'}>{deleted ? 'Active trades' : 'Deleted trades'}</Link>
      </div>
      {options.error && <p role="alert">Account and strategy filter options could not be loaded.</p>}
      <JournalFilters key={pagination} query={query} options={options.data as TradeOptions | null} />
      {!invalid && !results.error && <CsvDownload report="journal" params={'mode=history&' + pagination}
        description={[deleted ? 'Deleted only' : 'Active only', 'All pages with applied filters', dateScope,
          filters.account ? accountName : 'All account types including Backtesting'].join(' · ')} />}
      {invalid ? <p role="alert">{invalid}</p> : results.error ?
        <p role="alert">Trades could not be loaded. Try again or verify the database setup.</p> :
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
        ) : <section className="panel empty"><h2>{page > 1 ? 'No trades on this page' :
          narrowed ? 'No trades match the filters' : deleted ? 'No deleted trades' : 'No trades recorded'}</h2></section>}
      {!invalid && !results.error && <Pagination page={page} hasNext={(trades?.length ?? 0) > tradePageSize}
        hrefPrefix={journalPath + '?' + pagination + '&page='} />}
    </>
  );
}
