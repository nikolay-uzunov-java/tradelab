import { CsvScope } from '@/app/dashboard/csv-scope';
import Link from 'next/link';
import { calendarHref } from '@/lib/analytics/calendar';
import { accountTypes } from '@/lib/accounts';
import { analyticsError, buildChartSeries } from '@/lib/analytics/dashboard-display';
import { loadDashboard } from '@/lib/analytics/dashboard-server';
import { dashboardHref, periods, settlementOptions } from '@/lib/analytics/dashboard-query';
import type { JournalParams } from '@/lib/journal-query';
import { PerformanceChart } from './overview/chart';
import { OverviewFilters } from './overview/filters';
import { DetailedStats, Distribution, Drawdowns, OverviewKpis, RecentTrades, StrategyPerformance } from './overview/sections';
import styles from './overview/overview.module.css';

function OverviewHeading() {
  return <header className={styles.heading}>
    <div><h1>Overview</h1><p>Trading performance and realized account activity</p></div>
    <Link href="/dashboard/journal/new" className="button">New trade</Link>
  </header>;
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<JournalParams> }) {
  const params = await searchParams;
  const result = await loadDashboard(params);

  if (result.state === 'unavailable') return <>
    <OverviewHeading /><p role="alert" className="panel">{analyticsError()}</p>
  </>;

  const { options } = result;
  const query = result.state === 'invalid' ? undefined : result.query;
  const accountOptions = options.accounts.map(({ id, name, account_type }) => ({ id, name, account_type }));
  return <div className={styles.overview}>
    <OverviewHeading />
    {params.status === 'logout-failed' && <p role="alert">Sign-out failed. Try again.</p>}
    {accountOptions.length > 0 && <OverviewFilters key={query ? dashboardHref(query) : 'invalid'}
      options={{ accounts: accountOptions, strategies: options.strategies }} values={query?.values} />}
    {result.state === 'invalid' && <p role="alert" className="panel">{result.message} <Link href="/dashboard">Reset filters</Link></p>}
    {!accountOptions.length && result.state === 'select_scope' && <section className="panel empty">
      <h2>No trading accounts</h2><p>Create a trading account to view your performance.</p>
      <Link href="/dashboard/accounts" className="button">Create an account</Link>
    </section>}
    {accountOptions.length > 0 && result.state === 'select_scope' && <section className="panel empty">
      <h2>Choose an account scope</h2><p>Select one account or the account types to include.</p>
    </section>}
    {result.state === 'value' && <DashboardReports result={result} />}
  </div>;
}

function DashboardReports({ result }: { result: Extract<Awaited<ReturnType<typeof loadDashboard>>, { state: 'value' }> }) {
  const { query, options } = result;
  const journal = result.journal.state === 'value' ? result.journal.report : null;
  const ledger = result.ledger?.state === 'value' ? result.ledger : null;
  const ledgerError = result.ledger?.state === 'unavailable' ? result.ledger.reason : undefined;
  const activeScope = query.account
    ? query.account.name + ' · ' + accountTypes[query.account.account_type]
    : query.values.types.map((type) => accountTypes[type]).join(' + ');
  const periodLabel = query.period.date_from
    ? query.period.date_from + ' to ' + query.period.date_to + ' UTC'
    : 'All time · UTC';
  const empty = journal?.sample.eligible === 0;
  const filtered = query.tradeFilters || Boolean(query.period.date_from);
  const series = buildChartSeries(journal, ledger, ledgerError && analyticsError(ledgerError));
  return <>
    <p className={styles.scope}><strong>{activeScope}</strong>
      <span>{periods[query.values.preset]}{query.period.date_from ? ' · ' + periodLabel : ' · UTC'}</span>
      <span>{settlementOptions[query.values.settlement]}</span>
      <Link href={calendarHref(query, query.values.to?.slice(0, 7), query.values.from === query.values.to ? query.values.from : undefined)}>Trading Calendar</Link>
      {!query.account && journal && <span>Contributing types {journal.accountTypes.length
        ? journal.accountTypes.map((type) => accountTypes[type]).join(', ') : 'None'}</span>}
    </p>
    {!query.account && <p className={styles.sectionNote}>Realized account balance, adjusted return and account drawdown are available for individual accounts.</p>}
    {result.journal.state === 'unavailable' && <p role="alert" className="panel">{analyticsError(result.journal.reason)}</p>}
    {empty && <section className="panel empty">
      <h2>{filtered ? 'No trades match the filters' : 'No trades recorded'}</h2>
      <p>{filtered ? 'Try another date range or change the trade filters.' : 'Record a completed position to start tracking results.'}</p>
      <Link className="button" href={filtered ? '/dashboard' : '/dashboard/journal/new'}>{filtered ? 'Reset filters' : 'Record a trade'}</Link>
    </section>}
    {journal && journal.sample.eligible > 0 && journal.settlement.settled === 0 &&
      <p className={styles.notice}>This journal selection contains only legacy unsettled trades. Their P&L has not been posted to the ledger.</p>}
    <OverviewKpis journal={journal} query={query} account={ledger} ledgerError={ledgerError} />
    <div className={styles.performance}>
      <PerformanceChart key={dashboardHref(query)} series={series} periodLabel={periodLabel} />
      <Distribution report={journal} />
    </div>
    {journal && journal.sample.eligible > 0 && journal.sample.lowSample && <p className={styles.notice}>
      Small sample · {journal.sample.eligible} eligible trades. Fewer than {journal.sample.lowSampleThreshold} is a heuristic warning.
      Selection bias, strategy changes and overlapping samples can affect comparisons.
    </p>}
    <Drawdowns journal={journal} account={ledger} />
    {journal && <>
      <DetailedStats report={journal} />
      <CsvScope report="strategy" query={query} />
      <StrategyPerformance report={journal} query={query} archived={new Set(options.strategies.filter((strategy) => strategy.archived).map(({ id }) => id))} />
      <RecentTrades report={journal.recent} query={query} />
    </>}
  </>;
}
