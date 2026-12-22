import { CsvScope } from '@/app/dashboard/csv-scope';
import Link from 'next/link';
import { calendarHref } from '@/lib/analytics/calendar';
import { accountTypes } from '@/lib/accounts';
import { analyticsError } from '@/lib/analytics/dashboard-display';
import { dashboardHref, settlementOptions } from '@/lib/analytics/dashboard-query';
import { loadDashboardJournalPage } from '@/lib/analytics/dashboard-server';
import type { JournalParams } from '@/lib/journal-query';
import { Pagination } from '../strategies/pagination';
import { TradeHistory } from '../overview/sections';

export async function OverviewJournalPage({ params }: { params: JournalParams }) {
  const result = await loadDashboardJournalPage(params);
  return <>
    <header className="page-heading"><h1>Trade Journal</h1><p className="muted">Filtered from Overview</p></header>
    <div className="strategy-toolbar mb-4">
      <Link href={result.state === 'value' ? dashboardHref(result.query) : '/dashboard'}>Edit Overview filters</Link>
      <Link href="/dashboard/journal">Open standard journal</Link>
      {result.state === 'value' && <Link href={calendarHref(result.query, result.query.values.to?.slice(0, 7),
        result.query.values.from === result.query.values.to ? result.query.values.from : undefined)}>Trading Calendar</Link>}
      <Link href="/dashboard/journal/new" className="button">New trade</Link>
    </div>
    {result.state !== 'value'
      ? <p role="alert">{result.state === 'invalid' ? result.message : result.state === 'select_scope'
        ? 'Choose an account scope on Overview.' : analyticsError('reason' in result ? result.reason : undefined)}</p>
      : <>
        <p className="muted mb-4">{result.query.account?.name ?? result.query.values.types.map((type) => accountTypes[type]).join(' + ')}
          {' · '}{settlementOptions[result.query.values.settlement]}{' · '}{result.page.total} eligible trades</p>
        <CsvScope report="journal" query={result.query} />
        <section className="panel"><TradeHistory report={result.page} /></section>
        <Pagination page={result.query.pageNumber} hasNext={result.page.hasNext}
          hrefPrefix={dashboardHref(result.query, { journal: true }) + '&page='} />
      </>}
  </>;
}
