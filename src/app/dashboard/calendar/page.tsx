import { CsvScope } from '@/app/dashboard/csv-scope';
import { CsvDownload } from '@/app/dashboard/csv-download';
import Link from 'next/link';
import { accountTypes } from '@/lib/accounts';
import { calendarHref, calendarPath } from '@/lib/analytics/calendar';
import { loadCalendar } from '@/lib/analytics/calendar-server';
import { analyticsError } from '@/lib/analytics/dashboard-display';
import { settlementOptions } from '@/lib/analytics/dashboard-query';
import type { JournalParams } from '@/lib/journal-query';
import { OverviewFilters } from '../overview/filters';
import { Activity, Journal } from './reports';
import styles from './calendar.module.css';

export default async function TradingCalendar({ searchParams }: { searchParams: Promise<JournalParams> }) {
  const result = await loadCalendar(await searchParams);
  if (result.state === 'invalid' || result.state === 'unavailable') return <>
    <h1>Trading Calendar</h1>
    <p className="panel" role="alert">{result.state === 'invalid' ? result.message : analyticsError()} <Link href={calendarPath}>Reset calendar</Link></p>
  </>;
  const { period, query, options, project } = result;
  const { day, month, today, previous, next } = period;
  const activity = period.view === 'activity';
  const scope = query.account
    ? (project ? project.name + ' · Project' : query.account.name) + ' · ' + accountTypes[query.account.account_type]
    : query.values.types.map(type => accountTypes[type]).join(' + ');
  const href = (m: string) => calendarHref(query, m, undefined, activity);
  const showing = calendarHref(query, month, day, activity);
  return <div className={styles.calendar}>
    <header className={styles.bar}>
      <h1>Trading Calendar</h1>
      <nav className={styles.tabs} aria-label="Calendar views">
        <Link aria-current={!activity ? 'page' : undefined} href={calendarHref(query, month, day)}>Journal</Link>
        {query.account && <Link aria-current={activity ? 'page' : undefined}
          href={calendarHref(query, month, day, true)}>Account activity</Link>}
      </nav>
    </header>
    {!options.accounts.length ? <section className="panel empty"><h2>No trading accounts</h2>
      <Link href="/dashboard/accounts">Create an account</Link></section> : <>
      <OverviewFilters key={showing} action={calendarPath} label="Calendar filters" options={options} values={query.values}
        calendarMonth={month} calendarDay={day} hidden={activity ? [['view', 'activity']] : []} />
      {result.state === 'select' ? <p className="panel">Choose an account or explicitly select the account types to include.</p> : <>
        <header className={styles.bar}>
          <div><h2 className={styles.month}>{period.title}</h2>
            <strong>{scope}</strong> · UTC {activity ? 'posting dates' : 'trade dates · ' + settlementOptions[query.values.settlement]}
            {result.state === 'journal' && !query.account && <p className="muted">Contributing types · {result.types.map(t => accountTypes[t]).join(', ') || 'None'}</p>}
          </div>
          <nav aria-label="Month navigation" className={styles.controls}>
            {previous && <Link aria-label="Previous month" href={href(previous)}>‹</Link>}
            <Link href={href(today.slice(0, 7))}>Current month</Link>
            {next && <Link aria-label="Next month" href={href(next)}>›</Link>}
          </nav>
        </header>
        {result.state === 'single' && <p className="panel">Choose one account for ledger activity or <Link href={calendarHref(query, month)}>open the journal calendar</Link>.</p>}
        {result.state === 'failed' && <p className="panel" role="alert">{analyticsError(result.reason)} Try narrowing the trade filters.</p>}
        {result.state === 'journal' && <CsvScope report="calendar" query={query} />}
        {result.state === 'activity' && query.account && <CsvDownload report="ledger"
          params={new URLSearchParams({account:query.account.id,from:period.from,to:period.to}).toString()}
          description="Full account activity for this UTC posting month · Journal filters excluded" />}
        {result.state === 'activity' && <Activity result={result} />}
        {result.state === 'journal' && <Journal result={result} scope={scope} />}
      </>}
    </>}
  </div>;
}
