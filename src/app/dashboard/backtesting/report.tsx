import Link from 'next/link';
import { analyticsError, buildChartSeries, displayMetric, metricValue, type DisplayUnit } from '@/lib/analytics/dashboard-display';
import type { tradingMetrics } from '@/lib/analytics/metrics';
import type { Metric } from '@/lib/analytics/types';
import { backtestingPath, shiftTestingDay, testingDayPageSize, workspaceHref, workspaceName, type BacktestingWorkspace,
  type dailyBacktesting } from '@/lib/backtesting';
import type { workspaceReport } from '@/lib/backtesting-server';
import { displayDecimal } from '@/lib/trades';
import { Money } from '../journal/result';
import { PerformanceChart } from '../overview/chart';
import { DetailedStats, Distribution, Drawdowns } from '../overview/sections';
import { Pagination } from '../strategies/pagination';
import styles from './workspace.module.css';

export type Report = Awaited<ReturnType<typeof workspaceReport>>;
type TradeMetrics = ReturnType<typeof tradingMetrics>;

export function Measure({ metric, unit }: { metric: Metric; unit: DisplayUnit }) {
  return <span title={metric.state === 'value' ? 'Exact value ' + metric.value : undefined}>
    {displayMetric(metric, unit, unit === 'usd' || unit === 'r')}
    <small className="muted"> · n={metric.eligible}</small>
  </span>;
}

export function WorkspaceStats({ workspace, result }: { workspace: BacktestingWorkspace; result: Report }) {
  const { journal, posted } = result;
  const report = journal.state === 'value' ? journal.report : null;
  const ledger = posted.state === 'value' ? posted : null;
  const adjusted = ledger?.tradingPerformance.adjusted;
  const target = workspace.project?.defaults.trade_target;
  return <>
    <section className={'panel ' + styles.panel} aria-labelledby="workspace-statistics">
      <h2 id="workspace-statistics">Project performance</h2>
      <p className="muted">All active journal positions by trade date and all ledger postings by posting time. These are separate snapshots.</p>
      {journal.state === 'unavailable' && <p role="alert">{analyticsError(journal.reason)}</p>}
      {posted.state === 'unavailable' && <p role="alert">Posted performance. {analyticsError(posted.reason)}</p>}
      <dl className={styles.stats}>
        <div><dt>Initial virtual balance</dt><dd>{metricValue(workspace.initial_balance, 'usd')}</dd></div>
        <div><dt>Current virtual balance</dt><dd><strong>{metricValue(workspace.current_balance, 'usd')}</strong></dd></div>
        <div><dt>Journal net P&amp;L</dt><dd>{report ? <Money value={report.metrics.netPnl} /> : 'Unavailable'}</dd></div>
        <div><dt>Posted trading P&amp;L</dt><dd>{ledger ? <Money value={ledger.tradingPerformance.pnl} /> : 'Unavailable'}</dd></div>
        <div><dt>Adjusted realized return</dt><dd>{adjusted?.state === 'value' ? metricValue(adjusted.returnPct, 'percent', true)
          : adjusted ? 'Undefined' : 'Unavailable'}</dd></div>
      </dl>
      {report && <>
        <DailyMetrics metrics={report.metrics} />
        {target && <label>Research progress · {report.metrics.trades} of {target} positions
          <progress className="block" max={target} value={Math.min(target, report.metrics.trades)} /></label>}
        {report.settlement.legacyUnsettled > 0 && <p>{report.settlement.legacyUnsettled} legacy unsettled positions contribute only to journal results.</p>}
        {report.sample.lowSample && <p className={styles.notice}>Small sample · {report.sample.eligible} positions. The warning below 30 positions is a heuristic.</p>}
      </>}
    </section>
    <PerformanceChart series={buildChartSeries(report, ledger, posted.state === 'unavailable' ? analyticsError(posted.reason) : undefined)}
      periodLabel="All time · UTC" />
    <Drawdowns journal={report} account={ledger} />
    {report && <><Distribution report={report} /><DetailedStats report={report} /></>}
  </>;
}

export function DailyMetrics({ metrics }: { metrics: TradeMetrics }) {
  return <dl className={styles.stats}>
    <div><dt>Positions</dt><dd>{metrics.trades}</dd></div>
    <div><dt>Wins / losses / zero</dt><dd>{metrics.wins} / {metrics.losses} / {metrics.zero}</dd></div>
    <div><dt>Net P&amp;L</dt><dd><Money value={metrics.netPnl} /></dd></div>
    <div><dt>Win rate</dt><dd><Measure metric={metrics.winRatePct} unit="percent" /></dd></div>
    <div><dt>Profit factor</dt><dd><Measure metric={metrics.profitFactor} unit="number" /></dd></div>
    <div><dt>USD expectancy</dt><dd><Measure metric={metrics.usdExpectancy} unit="usd" /></dd></div>
    <div><dt>Net R expectancy</dt><dd><Measure metric={metrics.netRExpectancy} unit="r" /></dd></div>
    <div><dt>Total costs</dt><dd>{metricValue(metrics.totalCosts, 'usd')}</dd></div>
    <div><dt>Average recorded duration</dt><dd><Measure metric={metrics.averageDurationMinutes} unit="duration" /></dd></div>
  </dl>;
}

export function DayNavigation({ id, day, view }: { id: string; day: string; view: 'quick' | 'days' }) {
  const previous = shiftTestingDay(day, -1), next = shiftTestingDay(day, 1);
  const today = new Date().toISOString().slice(0, 10);
  return <section className={'panel ' + styles.panel} aria-label="Historical testing date">
    <form method="get" action={workspaceHref(id)} className={styles.bar}>
      <input type="hidden" name="view" value={view} />
      <label>Testing date <input type="date" name="day" required min="1000-01-01" max={today} defaultValue={day} /></label>
      <button type="submit">Show testing date</button>
    </form>
    <div className={styles.bar}>
      {previous && <Link href={workspaceHref(id, view, previous)}>Previous date</Link>}
      {next && next <= today && <Link href={workspaceHref(id, view, next)}>Next date</Link>}
    </div>
    <p className="muted">Testing dates describe the historical journal. Ledger activity uses the actual UTC posting time.</p>
  </section>;
}

export function TestingDays({ id, day, report, page }: {
  id: string; day: string; report: ReturnType<typeof dailyBacktesting>; page: number;
}) {
  return <>
    <DayNavigation id={id} day={day} view="days" />
    <section className={'panel ' + styles.panel} aria-labelledby="selected-day">
      <h2 id="selected-day">Testing day · {day}</h2>
      {report.selected && <DailyMetrics metrics={report.selected} />}
      <Link href={workspaceHref(id, 'quick', day)}>Open quick entry for this day</Link>
    </section>
    <section className={'panel ' + styles.panel} aria-labelledby="observed-days">
      <h2 id="observed-days">Recorded testing days</h2>
      {report.rows.length ? <div className={styles.scroll} role="region" aria-label="Testing day summaries" tabIndex={0}>
        <table className={styles.table}>
          <thead><tr>{['Testing date', 'Positions', 'Wins / losses / zero', 'Net P&L', 'Win rate', 'Profit factor',
            'Net R expectancy', 'Costs', 'Average duration'].map((head) => <th key={head} scope="col">{head}</th>)}</tr></thead>
          <tbody>{report.rows.map(({ date, metrics }) => <tr key={date}>
            <th scope="row"><Link href={workspaceHref(id, 'days', date)}>{date}</Link></th>
            <td>{metrics.trades}</td><td>{metrics.wins} / {metrics.losses} / {metrics.zero}</td><td><Money value={metrics.netPnl} /></td>
            <td><Measure metric={metrics.winRatePct} unit="percent" /></td><td><Measure metric={metrics.profitFactor} unit="number" /></td>
            <td><Measure metric={metrics.netRExpectancy} unit="r" /></td><td>{metricValue(metrics.totalCosts, 'usd')}</td>
            <td><Measure metric={metrics.averageDurationMinutes} unit="duration" /></td>
          </tr>)}</tbody>
        </table>
      </div> : <p>No recorded days on this page.</p>}
      <Pagination page={page} hasNext={page * testingDayPageSize < report.total} hrefPrefix={workspaceHref(id, 'days', day) + '&page='} />
    </section>
  </>;
}

export function ComparisonCard({ workspace, result, period }: { workspace: BacktestingWorkspace; result: Report; period: string }) {
  const journal = result.journal.state === 'value' ? result.journal : null;
  const metrics = journal?.report.metrics;
  const posted = result.posted.state === 'value' ? result.posted.tradingPerformance : null;
  const defaults = workspace.project?.defaults;
  const adjusted = posted?.adjusted;
  return <article className={'panel ' + styles.panel}>
    <h2 className="wrap-anywhere"><Link href={workspaceHref(workspace.id)}>{workspaceName(workspace)}</Link></h2>
    <p className="muted">{period}</p>
    <p className="muted">{defaults ? 'Project default · ' + (defaults.risk_mode === 'fixed' ? metricValue(defaults.risk_value, 'usd') + ' fixed'
      : displayDecimal(defaults.risk_value) + '%') + ' · ' + workspace.project?.strategy_name + ' V' + workspace.project?.strategy_version
      : 'Standalone · Account default ' + displayDecimal(workspace.default_risk_pct) + '%'}</p>
    {journal && <p className="muted">Journal versions ({journal.versionCount}) {journal.versions.map(({ name, version }) => name + ' V' + version).join(', ') || 'None'}
      {journal.versionCount > journal.versions.length && ' · First five shown'}</p>}
    <dl className={styles.stats}>
      <div><dt>Initial balance</dt><dd>{metricValue(workspace.initial_balance, 'usd')}</dd></div>
      <div><dt>Current balance</dt><dd>{metricValue(workspace.current_balance, 'usd')}</dd></div>
      <div><dt>Posted trading P&amp;L</dt><dd>{posted ? <Money value={posted.pnl} /> : 'Unavailable'}</dd></div>
      <div><dt>Adjusted realized return</dt><dd>{adjusted?.state === 'value' ? metricValue(adjusted.returnPct, 'percent', true)
        : adjusted ? 'Undefined' : 'Unavailable'}</dd></div>
      <div><dt>Maximum posted trading drawdown</dt><dd>{posted ? metricValue(posted.drawdownUsd.maximum.amount, 'usd') : 'Unavailable'}</dd></div>
      <div><dt>Posted trading recovery factor</dt><dd>{posted ? <Measure metric={posted.recovery} unit="number" /> : 'Unavailable'}</dd></div>
    </dl>
    {metrics ? <>
      <DailyMetrics metrics={metrics} />
      <dl className={styles.stats}>
        <div><dt>Average planned RR</dt><dd><Measure metric={metrics.averagePlannedRr} unit="rr" /></dd></div>
        {metrics.takeProfitRates.map(({ target, hitRatePct }) => <div key={target}>
          <dt>TP{target} hit rate</dt><dd><Measure metric={hitRatePct} unit="percent" /></dd></div>)}
      </dl>
      {journal.report.sample.lowSample && <p className={styles.notice}>Small sample · {metrics.trades} positions.</p>}
    </> : <p role="alert">{analyticsError(result.journal.state === 'unavailable' ? result.journal.reason : undefined)}</p>}
  </article>;
}

export function WorkspaceLinks({ workspace, day, calendarDay = day }: { workspace: BacktestingWorkspace; day?: string; calendarDay?: string }) {
  const params = new URLSearchParams({ account: workspace.id });
  if (day) { params.set('period', 'custom'); params.set('from', day); params.set('to', day); }
  const lab = new URLSearchParams(params);
  if (workspace.project) lab.set('strategy', workspace.project.strategy_id);
  const suffix = '?' + params.toString();
  return <nav className={styles.bar} aria-label="Account integrations">
    <Link href={'/dashboard' + suffix}>Dashboard</Link>
    <Link href={{ pathname: '/dashboard/calendar', query: { account: workspace.id, month: calendarDay?.slice(0, 7), day: calendarDay } }}>Trading Calendar</Link>
    <Link href={'/dashboard/journal?account=' + workspace.id + (day ? '&from=' + day + '&to=' + day : '')}>Trade Journal</Link>
    <Link href={'/dashboard/strategy-lab?' + lab.toString()}>Strategy Lab</Link>
    <Link href={'/dashboard/advanced-analytics' + suffix}>Advanced Analytics</Link>
    <Link href={'/dashboard/accounts/' + workspace.id}>Balance Ledger</Link>
    <Link href={backtestingPath + '/compare?account=' + workspace.id}>Compare</Link>
  </nav>;
}
