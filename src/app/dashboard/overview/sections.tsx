import Link from 'next/link';
import type { ReactNode } from 'react';
import { accountTypes } from '@/lib/accounts';
import type { DashboardJournal } from '@/lib/analytics/dashboard';
import { analyticsError, displayMetric, metricValue, valueTone, type DisplayUnit } from '@/lib/analytics/dashboard-display';
import { dashboardHref, type DashboardQuery } from '@/lib/analytics/dashboard-query';
import type { realizedAccount } from '@/lib/analytics/series';
import type { Metric } from '@/lib/analytics/types';
import styles from './overview.module.css';

type Account = Extract<ReturnType<typeof realizedAccount>, { state: 'value' }>;
type Statistic = { label: string; value: ReactNode; note?: string };
type Recent = DashboardJournal['recent'];

function ExactValue({ value, unit, signed }: { value: string; unit: DisplayUnit; signed?: boolean }) {
  const tone = signed && valueTone(value);
  return <span data-tone={tone || undefined} title={'Exact value ' + value}>{metricValue(value, unit, signed)}</span>;
}

function Result({ metric, unit, signed }: { metric: Metric; unit: DisplayUnit; signed?: boolean }) {
  return metric.state === 'value' ? <ExactValue value={metric.value} unit={unit} signed={signed} />
    : <span className="muted" title={metric.state === 'unbounded' ? 'Positive P&L with no losing trades' : 'No eligible denominator'}>
      {displayMetric(metric, unit)}
    </span>;
}

function stat(label: string, metric: Metric, unit: DisplayUnit, signed = false, denominator = 'eligible trades'): Statistic {
  return { label, value: <Result metric={metric} unit={unit} signed={signed} />, note: metric.eligible + ' ' + denominator };
}

function amount(label: string, value: string, signed = false, note?: string): Statistic {
  return { label, value: <ExactValue value={value} unit="usd" signed={signed} />, note };
}

function StatGrid({ rows, className }: { rows: Statistic[]; className: string }) {
  return <dl className={className}>{rows.map(({ label, value, note }) =>
    <div key={label}><dt>{label}</dt><dd>{value}{note && <small>{note}</small>}</dd></div>)}</dl>;
}

export function OverviewKpis({ journal, query, account, ledgerError }: {
  journal: DashboardJournal | null; query: DashboardQuery; account: Account | null; ledgerError?: string;
}) {
  const journalRows: Statistic[] = journal ? [
    amount('Journal net P&L', journal.metrics.netPnl, true, 'Current eligible positions'),
    stat('Win rate', journal.metrics.winRatePct, 'percent'),
    stat('Profit factor', journal.metrics.profitFactor, 'number'),
    stat('Expectancy per trade', journal.metrics.usdExpectancy, 'usd', true),
    { label: 'Total trades', value: journal.metrics.trades.toLocaleString('en-US') },
  ] : [];
  const adjusted = account?.tradingPerformance.adjusted;
  const returnRow: Statistic = adjusted?.state === 'value'
    ? { label: 'Adjusted realized return', value: <ExactValue unit="percent" value={adjusted.returnPct} signed />,
        note: 'Cash-flow-adjusted' }
    : { label: 'Adjusted realized return', value: adjusted?.state === 'undefined' ? 'Undefined' : 'Unavailable',
        note: 'Requires continuous positive capital' };
  const accountRows = [
    ...(query.account ? [amount('Current balance', query.account.current_balance, false, 'Latest account snapshot')] : []),
    ...(account ? [
      amount('Period-ending balance', account.actualBalance.ending, false, 'By posting date'),
      amount('Posted trading P&L', account.tradingPerformance.pnl, true, 'By posting date'),
      returnRow,
      ...(adjusted?.state === 'value' ? [{ label: 'Max. adjusted drawdown',
        value: <ExactValue value={adjusted.drawdownPct.maximum.amount} unit="percent" />, note: 'Full adjusted index' }] : []),
    ] : []),
  ];

  return <>
    {journalRows.length > 0 && <section aria-label="Journal metrics"><StatGrid rows={journalRows} className={styles.kpis} /></section>}
    {query.account && <section className={'panel ' + styles.accountBand} aria-labelledby="account-metrics">
      <header className={styles.sectionHeader}>
        <h2 id="account-metrics">Realized account performance</h2>
        <p>Account and posting period{query.tradeFilters ? ' only · excludes trade filters' : ''}</p>
      </header>
      {ledgerError && <p role="alert">{analyticsError(ledgerError)}</p>}
      <StatGrid rows={accountRows} className={styles.accountStats} />
    </section>}
  </>;
}

export function Distribution({ report }: { report: Pick<DashboardJournal, 'metrics'> | null }) {
  const metrics = report?.metrics;
  const outcomes = metrics ? [
    { label: 'Winning', count: metrics.wins, rate: metrics.winRatePct, tone: 'positive' },
    { label: 'Losing', count: metrics.losses, rate: metrics.lossRatePct, tone: 'negative' },
    { label: 'Zero result', count: metrics.zero, rate: metrics.zeroRatePct, tone: 'neutral' },
  ] : [];
  return <section className={'panel ' + styles.distribution} aria-labelledby="distribution-title">
    <header className={styles.sectionHeader}><h2 id="distribution-title">Trade distribution</h2><p>By net P&L</p></header>
    {metrics?.trades ? <>
      <div className={styles.distributionBar} aria-hidden="true">
        {outcomes.map(({ label, rate, tone }) => rate.state === 'value' && (
          <span key={label} data-tone={tone} style={{ width: rate.value + '%' }} />
        ))}
      </div>
      <dl>
        {outcomes.map(({ label, count, rate, tone }) => <div key={label}>
          <dt><span data-tone={tone} aria-hidden="true" />{label}</dt>
          <dd><strong>{count}</strong> <Result metric={rate} unit="percent" /></dd>
        </div>)}
      </dl>
      <p className="muted">{metrics.trades.toLocaleString('en-US')} eligible trades</p>
    </> : <p className={styles.chartEmpty}>{metrics ? 'There are no eligible results to break down.' : 'Trade results are unavailable.'}</p>}
  </section>;
}

type Drawdown = Account['tradingPerformance']['drawdownUsd'];
type DrawdownPoint = Drawdown['maximum']['peak'];

function timeLabel(point: DrawdownPoint) {
  if (!point.at) return 'opening baseline';
  if (!point.at.includes('T')) return point.at;
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(point.at)) + ' UTC';
}

function DrawdownDetails({ label, drawdown, unit, pointUnit, recovery }: {
  label: string; drawdown: Drawdown; unit: 'usd' | 'percent'; pointUnit: 'usd' | 'index'; recovery?: Metric;
}) {
  const { maximum, current } = drawdown;
  const formatPoint = (point: DrawdownPoint) => <>
    {metricValue(point.value, pointUnit)} · {point.at
      ? <time dateTime={point.at} title={point.at}>{timeLabel(point)}</time>
      : timeLabel(point)}
  </>;
  return <div className={styles.drawdown}>
    <h3>{label}</h3>
    <dl>
      <div><dt>Maximum drawdown</dt><dd><ExactValue value={maximum.amount} unit={unit} /></dd></div>
      <div><dt>Current drawdown</dt><dd><ExactValue value={current.amount} unit={unit} /></dd></div>
      {recovery && <div><dt>Recovery factor</dt><dd><Result metric={recovery} unit="number" /></dd></div>}
    </dl>
    <p>Peak {formatPoint(maximum.peak)}</p><p>Trough {formatPoint(maximum.trough)}</p>
  </div>;
}

export function Drawdowns({ journal, account }: { journal: Pick<DashboardJournal, 'sample' | 'journal'> | null; account: Account | null }) {
  const adjusted = account?.tradingPerformance.adjusted;
  return <section className={'panel ' + styles.section} aria-labelledby="drawdowns-title">
    <header className={styles.sectionHeader}><h2 id="drawdowns-title">Drawdown &amp; recovery</h2><p>Peaks and troughs from full series</p></header>
    <div className={styles.drawdowns}>
      {journal && journal.sample.eligible > 0 && <DrawdownDetails label="Retrospective journal P&L" drawdown={journal.journal.drawdownUsd}
        unit="usd" pointUnit="usd" recovery={journal.journal.recovery} />}
      {account && <>
        <DrawdownDetails label="Actual balance · includes cash flows" drawdown={account.actualBalance.drawdownUsd} unit="usd" pointUnit="usd" />
        <DrawdownDetails label="Cash-flow-neutral trading P&L" drawdown={account.tradingPerformance.drawdownUsd}
          unit="usd" pointUnit="usd" recovery={account.tradingPerformance.recovery} />
        {adjusted?.state === 'value' && <DrawdownDetails label="Cash-flow-adjusted return index"
          drawdown={adjusted.drawdownPct} unit="percent" pointUnit="index" />}
        {adjusted?.state === 'undefined' && <div className={styles.drawdown}>
          <h3>Cash-flow-adjusted return index</h3><p>Percentage drawdown is undefined for the selected capital history.</p>
        </div>}
      </>}
      {!journal?.sample.eligible && !account && <p className="muted">No eligible series for drawdown.</p>}
    </div>
  </section>;
}

export function DetailedStats({ report }: { report: Pick<DashboardJournal, 'metrics'> }) {
  const m = report.metrics;
  const rows = [
    amount('Positive net P&L', m.positiveNetPnl), amount('Absolute losing P&L', m.absoluteNegativeNetPnl),
    stat('Average winning trade', m.averageWin, 'usd', true, 'winning trades'),
    stat('Average losing trade', m.averageLoss, 'usd', true, 'losing trades'),
    stat('Largest winning trade', m.largestWin, 'usd', true, 'winning trades'),
    stat('Largest losing trade', m.largestLoss, 'usd', true, 'losing trades'),
    stat('Payoff ratio', m.payoffRatio, 'number', false, 'nonzero trades'),
    stat('Net R expectancy', m.netRExpectancy, 'r', true),
    stat('Average planned RR', m.averagePlannedRr, 'rr'),
    stat('Average gross realized R', m.averageGrossR, 'r', true),
    stat('Average net realized R', m.averageNetR, 'r', true),
    stat('Average trade return', m.averageTradeReturnPct, 'percent', true),
    amount('Fees', m.fees), amount('Commissions', m.commissions),
    { label: 'Winning streak', value: m.streaks.longestWin + ' longest', note: m.streaks.currentWin + ' current' },
    { label: 'Losing streak', value: m.streaks.longestLoss + ' longest', note: m.streaks.currentLoss + ' current' },
    stat('Average duration', m.averageDurationMinutes, 'duration'),
    ...m.takeProfitRates.map((target) => ({
      ...stat('TP' + target.target + ' hit rate', target.hitRatePct, 'percent'),
      note: target.hits + ' of ' + target.hitRatePct.eligible + ' positions with TP' + target.target,
    })),
  ];
  return <section className={'panel ' + styles.section} aria-labelledby="detail-stats">
    <header className={styles.sectionHeader}><h2 id="detail-stats">Trading statistics</h2><p>Eligible journal positions</p></header>
    <StatGrid rows={rows} className={styles.detailStats} />
    <p className={styles.sectionNote}>Average trade return is an arithmetic per-trade measure. Recorded zero duration may mean unmeasured duration.</p>
  </section>;
}

function TableCell({ label, children }: { label: string; children: ReactNode }) {
  return <td><span className={styles.cellLabel} aria-hidden="true">{label}</span>{children}</td>;
}

export function StrategyPerformance({ report, query, archived }: {
  report: DashboardJournal; query: DashboardQuery; archived: ReadonlySet<string>;
}) {
  const { rows, total } = report.strategies;
  return <section className={'panel ' + styles.section} aria-labelledby="strategies-title">
    <header className={styles.sectionHeader}><h2 id="strategies-title">Strategy performance</h2>
      <p>{rows.length ? 'Showing ' + rows.length + ' of ' + total + ' · most trades first' : 'No eligible strategies'}</p>
    </header>
    {rows.length > 0 && <div className={styles.tableRegion} tabIndex={0} role="region" aria-label="Strategy performance table">
      <table className={styles.table}>
        <thead><tr>{['Strategy', 'Trades', 'Win rate', 'Net P&L', 'Profit factor', 'Expectancy', 'Avg. RR'].map((head) =>
          <th key={head} scope="col">{head}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id}>
          <th scope="row">
            <Link href={'/dashboard/strategies/' + row.id + (row.version ? '?version=' + row.version : '')}>{row.name}</Link>
            <small>{[
              row.versions && row.versions > 1 ? row.versions + ' versions' : 'Version ' + (row.version ?? 'unavailable'),
              archived.has(row.id) && 'Archived',
            ].filter(Boolean).join(' · ')}</small>
            <Link className={styles.tableLink} href={dashboardHref(query, { journal: true, strategy: row.id })}>View trades<span className="sr-only"> for {row.name}</span></Link>
          </th>
          <TableCell label="Trades">{row.eligible}{row.lowSample && <small>Small sample</small>}</TableCell>
          <TableCell label="Win rate"><Result metric={row.winRatePct} unit="percent" /></TableCell>
          <TableCell label="Net P&L"><ExactValue value={row.netPnl} unit="usd" signed /></TableCell>
          <TableCell label="Profit factor"><Result metric={row.profitFactor} unit="number" /></TableCell>
          <TableCell label="Expectancy"><Result metric={row.usdExpectancy} unit="usd" signed /></TableCell>
          <TableCell label="Avg. RR"><Result metric={row.averagePlannedRr} unit="rr" /></TableCell>
        </tr>)}</tbody>
      </table>
    </div>}
  </section>;
}

export function TradeHistory({ report }: { report: Recent }) {
  if (!report.trades.length) return <p className="muted">No trades match this scope.</p>;
  return <div className={styles.tableRegion} tabIndex={0} role="region" aria-label="Eligible trades table">
    <table className={styles.table}>
      <thead><tr>{['Instrument', 'Trade date', 'Direction', 'Account / type', 'Strategy', 'Net P&L', 'Net R'].map((head) =>
        <th key={head} scope="col">{head}</th>)}</tr></thead>
      <tbody>{report.trades.map((trade) => <tr key={trade.id}>
        <th scope="row"><Link href={'/dashboard/journal/' + trade.id}>{trade.instrument}</Link></th>
        <TableCell label="Trade date"><time dateTime={trade.date}>{trade.date}</time></TableCell><TableCell label="Direction">{trade.direction === 'long' ? 'Long' : 'Short'}</TableCell>
        <TableCell label="Account / type">{trade.accountName ?? accountTypes[trade.accountType]}</TableCell>
        <TableCell label="Strategy">{trade.strategy} <small>Version {trade.version}</small></TableCell>
        <TableCell label="Net P&L"><ExactValue value={trade.pnl} unit="usd" signed /></TableCell>
        <TableCell label="Net R">{trade.netR === null ? 'Undefined' : <ExactValue value={trade.netR} unit="r" signed />}</TableCell>
      </tr>)}</tbody>
    </table>
  </div>;
}

export function RecentTrades({ report, query }: { report: Recent; query: DashboardQuery }) {
  return <section className={'panel ' + styles.section} aria-labelledby="recent-title">
    <header className={styles.sectionHeader}>
      <h2 id="recent-title">Recent trades</h2>
      <Link href={dashboardHref(query, { journal: true })}>Open filtered journal</Link>
    </header>
    <p className={styles.sectionNote}>Newest trade date first, then {report.usedExitTime ? 'exit time' : 'creation time'}.</p>
    <TradeHistory report={report} />
  </section>;
}
