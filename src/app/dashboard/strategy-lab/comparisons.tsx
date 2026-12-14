import Link from 'next/link';
import type { ReactNode } from 'react';
import { displayMetric, metricValue, valueTone, type DisplayUnit } from '@/lib/analytics/dashboard-display';
import type { DashboardQuery } from '@/lib/analytics/dashboard-query';
import type { LabMetrics, LabReport } from '@/lib/analytics/lab-analysis';
import { describeObservedDifference } from '@/lib/analytics/lab-insights';
import { labGroupPageSize, labHref, labSearch, labTradePageSize, type LabQuery } from '@/lib/analytics/lab-query';
import { number, quotient } from '@/lib/analytics/metrics';
import type { Metric } from '@/lib/analytics/types';
import { PerformanceChart } from '../overview/chart';
import { TradeHistory } from '../overview/sections';
import styles from './lab.module.css';

export type Report<K extends LabReport['kind']> = Extract<LabReport, { kind: K }>;
export type Context = { scope: DashboardQuery; query: LabQuery };
const metricsToShow = [
  ['winRatePct', 'Win rate', 'percent'], ['usdExpectancy', 'USD expectancy', 'usd'],
  ['netRExpectancy', 'Net R expectancy', 'r'], ['profitFactor', 'Profit factor', 'number'],
  ['averagePlannedRr', 'Average planned RR', 'rr'], ['averageTradeReturnPct', 'Average trade return', 'percent'],
] as const;

export function HiddenParams({ scope, query, omit }: Context & { omit: readonly string[] }) {
  return [...labSearch(scope, query)].filter(([key]) => !omit.includes(key)).map(([key, value]) =>
    <input key={key + ':' + value} type="hidden" name={key} value={value} />);
}

export function Money({ value }: { value: string }) {
  return <span data-tone={valueTone(value)} title={value}>{metricValue(value, 'usd', true)}</span>;
}

export function Result({ metric, unit }: { metric: Metric; unit: DisplayUnit }) {
  return <span title={metric.state === 'value' ? 'Exact value ' + metric.value : undefined}>{displayMetric(metric, unit)}</span>;
}

export function MetricList({ metrics }: { metrics: LabMetrics }) {
  const rows = [...metricsToShow.map(([key, label, unit]) => [label, metrics[key], unit] as const),
    ...metrics.takeProfitRates.map(({ target, hitRatePct, hits }) => [
      'TP' + target + ' hit rate (' + hits + ' hits)', hitRatePct, 'percent',
    ] as const)];
  return <dl className={styles.values}>{rows.map(([label, metric, unit]) => <div key={label}>
    <dt>{label}</dt><dd><Result metric={metric} unit={unit} /> <small>n={metric.eligible}</small></dd>
  </div>)}</dl>;
}

export function LabOverview({ report, scope }: { report: Report<'overview'>; scope: DashboardQuery }) {
  const { metrics, journal, settlement } = report.baseline;
  return <>
    <section className={'panel ' + styles.block} aria-labelledby="baseline-title">
      <h2 id="baseline-title">Reference baseline</h2>
      <dl className={styles.values}>
        <div><dt>Eligible positions</dt><dd>{metrics.trades}</dd></div>
        <div><dt>Net P&amp;L</dt><dd><Money value={metrics.netPnl} /></dd></div>
        <div><dt>Win rate</dt><dd><Result metric={metrics.winRatePct} unit="percent" /></dd></div>
        <div><dt>Profit factor</dt><dd><Result metric={metrics.profitFactor} unit="number" /></dd></div>
        <div><dt>USD expectancy</dt><dd><Result metric={metrics.usdExpectancy} unit="usd" /></dd></div>
      </dl>
      <p>{metrics.wins} wins · {metrics.losses} losses · {metrics.zero} zero results</p>
      <p className="muted">{settlement.settled} settled · {settlement.legacyUnsettled} legacy unsettled</p>
      <p className="muted">Contributing versions {report.contributing.length ? report.contributing.join(', ') : 'None'}</p>
      <details><summary>Baseline metrics</summary>
        <MetricList metrics={metrics} />
        <p>Average duration <Result metric={metrics.averageDurationMinutes} unit="duration" /> · n={metrics.averageDurationMinutes.eligible}</p>
      </details>
      <p>Maximum journal USD drawdown <strong>{metricValue(journal.drawdownUsd.maximum.amount, 'usd')}</strong>
        {' · '}Recovery factor <Result metric={journal.recovery} unit="number" /></p>
    </section>
    <PerformanceChart periodLabel={scope.period.date_from ? scope.period.date_from + ' to ' + scope.period.date_to + ' UTC' : 'All time · UTC'}
      series={[{
        key: 'journal', title: 'Journal cumulative P&L', unit: 'usd',
        note: 'Retrospective results by trade date and canonical journal order. The baseline starts at $0.00.',
        points: journal.points.map(({ at, value }) => ({ at, value })), pointCount: journal.pointCount,
        empty: report.eligible ? undefined : 'There are no eligible positions for this chart.',
      }]} />
  </>;
}

function Difference(props: Parameters<typeof describeObservedDifference>[0]) {
  return <p>{describeObservedDifference(props)}</p>;
}
export function SideBySide({ left, right, first, second, warning, actions }: {
  left: LabMetrics; right: LabMetrics; first: string; second: string; warning: number;
  actions?: { left: ReactNode; right: ReactNode };
}) {
  return <>
    <div className={styles.comparison}>
      {[{ label: first, metrics: left, link: actions?.left }, { label: second, metrics: right, link: actions?.right }].map(({ label, metrics, link }) =>
        <section key={label} aria-label={label} className={styles.side}>
          <h3>{label} <small>n={metrics.trades}</small></h3>
          <dl className={styles.values}>
            <div><dt>Win rate</dt><dd><Result metric={metrics.winRatePct} unit="percent" /> <small>n={metrics.winRatePct.eligible}</small></dd></div>
            <div><dt>Net P&amp;L</dt><dd>{metrics.trades ? <Money value={metrics.netPnl} /> : 'Undefined'}</dd></div>
            <div><dt>USD expectancy</dt><dd><Result metric={metrics.usdExpectancy} unit="usd" /> <small>n={metrics.usdExpectancy.eligible}</small></dd></div>
            <div><dt>Net R expectancy</dt><dd><Result metric={metrics.netRExpectancy} unit="r" /> <small>n={metrics.netRExpectancy.eligible}</small></dd></div>
          </dl>
          <details><summary>Metric details</summary><MetricList metrics={metrics} /></details>
          {link}
        </section>)}
    </div>
    {(left.trades < warning || right.trades < warning) && <p className={styles.warning}>Small comparison sample · warning threshold {warning} positions per group.</p>}
    <div className={styles.insight}>
      <Difference name="Win rate" observed={left.winRatePct} reference={right.winRatePct} unit="pp" first={first} second={second} />
      <Difference name="USD expectancy" observed={left.usdExpectancy} reference={right.usdExpectancy} unit="usd" first={first} second={second} />
      <Difference name="Net R expectancy" observed={left.netRExpectancy} reference={right.netRExpectancy} unit="r" first={first} second={second} />
    </div>
  </>;
}

export function historyLink(scope: DashboardQuery, version: number) {
  return '/dashboard/strategies/' + scope.filters.strategy_id + '?version=' + version;
}

export function RuleResults({ report, scope, query }: Context & { report: Report<'rules'> }) {
  const { rules } = report;
  return <section className={styles.block} aria-labelledby="rules-title">
    <h2 id="rules-title">Individual rule comparisons</h2>
    <p className="muted">{rules.totalGroups} rules in contributing versions · {rules.excludedGroups} excluded by minimum sample.</p>
    {!rules.groups.length && <p className="panel">No rule comparisons on this page.</p>}
    {rules.groups.map((rule) => {
      const current = rule.definitions.at(-1)!;
      const frequency = quotient(number(rule.selected.eligible).mul(100), rule.eligible, rule.eligible);
      return <article className={'panel ' + styles.block} key={rule.ruleId}>
        <header><h3>{current.definition.name}</h3><code className="muted">{rule.ruleId}</code></header>
        <p>{rule.eligible} eligible · {rule.selected.eligible} selected · {rule.unselected.eligible} unselected · {rule.excludedMissingRule} missing-rule exclusions</p>
        <p>Selection frequency <Result metric={frequency} unit="percent" /> · n={rule.eligible}</p>
        {rule.definitionChanged && <p className={styles.warning}>This rule’s definition changed across contributing versions ({rule.eligible} eligible positions in this scope).</p>}
        <details><summary>Historical definitions ({rule.definitions.length})</summary>
          <ul className={styles.history}>{rule.definitions.map(({ version, definition }) =>
            <li key={version}><Link href={historyLink(scope, version)}>V{version}</Link> · {definition.name}{definition.description && <p>{definition.description}</p>}</li>)}</ul>
        </details>
        <SideBySide left={rule.selected.metrics} right={rule.unselected.metrics} first="Selected" second="Eligible unselected"
          warning={query.warning} actions={{
            left: <Link prefetch={false} href={labHref(scope, query, { group: rule.ruleId, side: 'selected', tradePage: 1 })}>View selected trades</Link>,
            right: <Link prefetch={false} href={labHref(scope, query, { group: rule.ruleId, side: 'unselected', tradePage: 1 })}>View unselected trades</Link>,
          }} />
      </article>;
    })}
    <LabPages scope={scope} query={query} total={rules.totalGroups - rules.excludedGroups} />
  </section>;
}

export function LabPages({ scope, query, total, trades = false }: Context & { total: number; trades?: boolean }) {
  const page = trades ? query.tradePage : query.groupPage;
  const max = Math.max(1, Math.ceil(total / (trades ? labTradePageSize : labGroupPageSize)));
  if (page === 1 && max === 1) return null;
  const key = trades ? 'tradePage' : 'groupPage';
  return <nav className="strategy-toolbar" aria-label={trades ? 'Trade pages' : 'Group pages'}>
    {page > 1 && <Link prefetch={false} href={labHref(scope, query, { [key]: Math.min(max, page - 1) })}>Previous page</Link>}
    <span>Page {page} of {max}</span>
    {page < max && <Link prefetch={false} href={labHref(scope, query, { [key]: page + 1 })}>Next page</Link>}
  </nav>;
}

export function GroupTrades({ scope, query, report }: Context & { report: Report<'trades'> }) {
  const { trades } = report;
  return <section className={'panel ' + styles.block} aria-labelledby="matched-title">
    <Link prefetch={false} href={labHref(scope, query, { group: undefined, side: undefined, tradePage: 1 })}>Back to analysis</Link>
    <h2 id="matched-title">{trades.title}</h2>
    <p>{trades.total} matching positions · Newest trade date first, then {trades.usedExitTime ? 'exit time' : 'creation time'}.</p>
    <TradeHistory report={trades} />
    <LabPages scope={scope} query={query} total={trades.total} trades />
  </section>;
}