import Link from 'next/link';
import type { ReactNode } from 'react';
import { workspaceHref } from '@/lib/backtesting';
import { formatUsd } from '@/lib/financial-display';
import { calendarHref, dayJournalHref } from '@/lib/analytics/calendar';
import type { CalendarJournal, loadCalendar } from '@/lib/analytics/calendar-server';
import { analyticsError, metricValue, valueTone } from '@/lib/analytics/dashboard-display';
import { Measure } from '../backtesting/report';
import { Money } from '../journal/result';
import { Pagination } from '../strategies/pagination';
import styles from './calendar.module.css';

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
type Metrics = CalendarJournal['monthly']['metrics'];
type Stats = [string, ReactNode][];

function Statistics({ rows }: { rows: Stats }) {
  return <dl className={styles.stats}>{rows.map(([name, value]) =>
    <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;
}

function metrics(m: Metrics): Stats {
  return [
    ['Net journal P&L', <Money key="pnl" value={m.netPnl} />],
    ['Positions', m.trades], ['Wins / losses / zero', [m.wins, m.losses, m.zero].join(' / ')],
    ['Trade win rate', <Measure key="rate" metric={m.winRatePct} unit="percent" />],
    ['Profit factor', <Measure key="factor" metric={m.profitFactor} unit="number" />],
    ['USD expectancy', <Measure key="usd" metric={m.usdExpectancy} unit="usd" />],
    ['Net R expectancy', <Measure key="net" metric={m.netRExpectancy} unit="r" />],
    ['Total costs', formatUsd(m.totalCosts)],
    ...m.takeProfitRates.map(({ target, hits, hitRatePct }): Stats[number] =>
      ['TP' + target + ' hit rate', <span key={target}><Measure metric={hitRatePct} unit="percent" /> · {hits} hits</span>]),
  ];
}

function MonthGrid({ result }: { result: CalendarJournal }) {
  const { query, period, monthly } = result;
  const byDay = new Map(monthly.days.map(d => [d.date, d]));
  return <section aria-label="Daily and weekly performance" className={styles.grid}>
    <div className={styles.head}>{[...weekdays, 'Week total'].map(d => <span key={d}>{d}</span>)}</div>
    {monthly.weeks.map(week => <div key={week.from} className={styles.week}>
      {week.dates.map((date, index) => {
        if (!date.startsWith(period.month)) return <span key={date} className={styles.adjacent} aria-hidden="true">
          {date.slice(5, 10).replace('-', '/')}</span>;
        const d = byDay.get(date);
        const label = d ? formatUsd(d.netPnl, true) + ' · ' + d.trades + (d.trades === 1 ? ' position' : ' positions') : 'No trades';
        return <Link key={date} prefetch={false} aria-label={date + ' · ' + label}
          className={styles.cell} data-tone={d ? valueTone(d.netPnl) ?? 'flat' : 'empty'}
          aria-current={date === period.day ? 'date' : undefined}
          href={calendarHref(query, period.month, date) + '#day-report'}>
          <span className={styles.date}><span>{weekdays[index]} </span>{Number(date.slice(-2))}
            {date === period.today && <small> Today</small>}</span>
          {d ? <><Money value={d.netPnl} /><small>{d.trades} {d.trades === 1 ? 'trade' : 'trades'}</small>
            <small className={styles.split}>{d.wins}W · {d.losses}L · {d.zero}Z</small></> : <small>No trades</small>}
        </Link>;
      })}
      <div className={styles.weekTotal} role="group" aria-label={week.from + ' to ' + week.to}>
        <small>{week.from.slice(-2)}–{week.to.slice(-2)}{week.partial && ' · Partial'}</small>
        <Money value={week.netPnl} />
        <small>{week.trades} trades · {week.tradingDays} days</small>
        <small>{week.wins}W · {week.losses}L · {week.zero}Z</small>
        <small>Win {week.winRatePct.state === 'value' ? metricValue(week.winRatePct.value, 'percent') : 'Undefined'}</small>
      </div>
    </div>)}
  </section>;
}

export function Journal({ result, scope }: { result: CalendarJournal; scope: string }) {
  const { monthly: m, period, query } = result;
  const extreme = (day: typeof m.best) => day
    ? <Link href={calendarHref(query, period.month, day.date) + '#day-report'}>{day.date} · <Money value={day.netPnl} /></Link>
    : 'Undefined';
  return <>
    <section className={'panel ' + styles.summary} aria-label="Monthly performance">
      <Statistics rows={[...metrics(m.metrics).slice(0, 5), ['Trading days', m.days.length]]} />
      {m.metrics.trades === 0 ? <p>No eligible trades this month. Try another month or change the filters.</p>
        : m.sample.lowSample && <p className={styles.warning}>Small sample · {m.metrics.trades} positions. The threshold of {m.sample.lowSampleThreshold} is a heuristic.</p>}
    </section>
    <p className={styles.note}>Historical journal P&amp;L by trade date. Weeks run Monday to Sunday and include only this month. W / L / Z count wins, losses and zero results.</p>
    <MonthGrid result={result} />
    {result.daily && <Day result={result} scope={scope} />}
    <section className={'panel ' + styles.summary} aria-label="Monthly statistics">
      <h2>Month in detail</h2>
      <Statistics rows={[
        ['Profitable days', m.profitable], ['Losing days', m.losing], ['Zero-result days', m.zero],
        ['Profitable-day rate', <Measure key="profit" metric={m.profitableRate} unit="percent" />],
        ['Average per trading day', <Measure key="average" metric={m.averageDay} unit="usd" />],
        ['Best day', extreme(m.best)], ['Worst day', extreme(m.worst)],
        ['Positive P&L', formatUsd(m.metrics.positiveNetPnl)], ['Absolute losses', formatUsd(m.metrics.absoluteNegativeNetPnl)],
        ['Fees', formatUsd(m.metrics.fees)], ['Commissions', formatUsd(m.metrics.commissions)], ...metrics(m.metrics).slice(5),
      ]} />
      <p className={styles.note}>Day statistics include every date with positions, including flat days. TP rates use only positions containing that target.</p>
    </section>
  </>;
}

function Day({ result, scope }: { result: CalendarJournal; scope: string }) {
  const { period, query, daily, project } = result;
  const day = period.day;
  if (!day || !daily) return null;
  const account = query.account;
  return <section className={'panel ' + styles.summary} id="day-report" tabIndex={-1} aria-label="Selected trading day">
    <div className={styles.bar}><div><h2>{day} · Daily performance</h2><p>{scope}</p></div>
      <div className="strategy-toolbar">
        <Link href={dayJournalHref(query, day)}>Open filtered journal</Link>
        {account?.account_type === 'backtesting' && day <= period.today && (!project || project.state === 'active') &&
          <Link className="button" href={workspaceHref(account.id, 'quick', day)}>Quick Trade Entry</Link>}
      </div>
    </div>
    <Statistics rows={[...metrics(daily.metrics),
      ['Best trade', daily.best ? <Money value={daily.best} /> : 'Undefined'],
      ['Worst trade', daily.worst ? <Money value={daily.worst} /> : 'Undefined'],
      ['Average recorded duration', <Measure key="duration" metric={daily.metrics.averageDurationMinutes} unit="duration" />],
    ]} />
    {!daily.metrics.trades ? <p>No trades on this date.</p> : !daily.rows.length ? <p>This page has no positions.</p> : <>
      <p className={styles.note}>Latest first in journal order · {daily.metrics.trades} positions. A recorded zero duration may be unmeasured.</p>
      <ul className={styles.positions}>{daily.rows.map(t => <li key={t.id}>
        <div><Link href={'/dashboard/journal/' + t.id}>{t.instrument}</Link> · {t.direction === 'long' ? 'Long' : 'Short'}
          <small>{t.project ?? t.account} · {t.settled ? 'Posted' : 'Legacy unsettled'}</small></div>
        <div>{t.strategy}<small>Version {t.version}</small></div>
        <div title={'Exact risk ' + t.risk}>{formatUsd(t.risk)}<small>{t.fixed ? 'Fixed USD' : 'Percentage'} risk</small></div>
        <div><Money value={t.pnl} /><small>{t.netR === null ? 'Undefined net R' : metricValue(t.netR, 'r', true)}</small></div>
      </li>)}</ul>
    </>}
    <Pagination page={query.pageNumber} hasNext={daily.hasNext} hrefPrefix={calendarHref(query, period.month, day) + '&page='} />
  </section>;
}

type LedgerResult = Extract<Awaited<ReturnType<typeof loadCalendar>>, { state: 'activity' }>;
export function Activity({ result }: { result: LedgerResult }) {
  const { activity: a, query, period } = result;
  if (a.state !== 'value') return <p role="alert">{analyticsError(a.reason)}</p>;
  return <section className={'panel ' + styles.summary} aria-label="Account activity by posting date">
    <h2>Posted account activity</h2>
    <p className={styles.note}>Full account ledger by UTC posting date. Strategy, settlement and trade filters apply only to the journal. Deposits, withdrawals and adjustments are capital changes.</p>
    <Statistics rows={[
      ['Opening balance', formatUsd(a.opening)], ['Ending balance', formatUsd(a.ending)],
      ['Posted trading P&L', <Money key="trading" value={a.pnl} />], ['Opening funding', formatUsd(a.openingFunding)],
      ['Deposits', formatUsd(a.deposits)], ['Withdrawals', formatUsd(a.withdrawals)],
      ['Manual adjustments', formatUsd(a.manualAdjustments, true)], ['Migration adjustments', formatUsd(a.migrationAdjustments, true)],
    ]} />
    {a.days.length ? <div className={styles.scroll} tabIndex={0} role="region" aria-label="Daily ledger totals">
      <table><thead><tr>{['Posted UTC', 'Movements', 'Trading P&L', 'Deposits', 'Withdrawals', 'Manual', 'Migration', 'Funding', 'Closing balance']
        .map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{a.days.map(d => <tr key={d.date} aria-current={period.day === d.date ? 'date' : undefined}>
          <th scope="row"><Link href={'/dashboard/accounts/' + query.account!.id + '?from=' + d.date + '&to=' + d.date}>{d.date}</Link></th>
          <td>{d.count}</td><td><Money value={d.pnl} /></td><td>{formatUsd(d.deposits)}</td><td>{formatUsd(d.withdrawals)}</td>
          <td>{formatUsd(d.manualAdjustments, true)}</td><td>{formatUsd(d.migrationAdjustments, true)}</td>
          <td>{formatUsd(d.openingFunding)}</td><td>{formatUsd(d.ending)}</td>
        </tr>)}</tbody>
      </table></div> : <p>No postings this month.</p>}
  </section>;
}
