import { SampleFlag } from '../overview/sample';
import Link from 'next/link';
import type { AdvancedReport } from '@/lib/analytics/advanced-analysis';
import { advancedHref, heatMetrics, heatPageSize, type AdvancedQuery } from '@/lib/analytics/advanced-query';
import { displayMetric, metricValue, valueTone, type DisplayUnit } from '@/lib/analytics/dashboard-display';
import type { DashboardQuery } from '@/lib/analytics/dashboard-query';
import { labGroupPageSize } from '@/lib/analytics/lab-query';
import type { LabMetrics } from '@/lib/analytics/lab-analysis';
import { number } from '@/lib/analytics/metrics';
import type { Metric } from '@/lib/analytics/types';
import { PerformanceChart } from '../overview/chart';
import { Money } from '../strategy-lab/comparisons';
import { Pages } from '../overview/pages';
import type { Context } from './controls';
import styles from './workspace.module.css';

type Report<K extends AdvancedReport['kind']> = Extract<AdvancedReport, { kind: K }>;
type Group = Report<'groups'>['rows'][number];

function Value({ metric, unit, threshold, signed = false }: { metric: Metric; unit: DisplayUnit; threshold?: number; signed?: boolean }) {
  return <span title={metric.state === 'value' ? 'Exact value ' + metric.value : undefined}>
    <span data-tone={signed && metric.state === 'value' ? valueTone(metric.value) : undefined}>{displayMetric(metric, unit, signed)}</span>
    <small className="muted"> · n={metric.eligible}{threshold && metric.eligible < threshold ? <SampleFlag /> : null}</small>
  </span>;
}

const metricRows = [
  ['winRatePct', 'Win rate', 'percent'], ['profitFactor', 'Profit factor', 'number'],
  ['usdExpectancy', 'USD expectancy', 'usd'], ['netRExpectancy', 'Net R expectancy', 'r'],
  ['averagePlannedRr', 'Average planned RR', 'rr'], ['averageGrossR', 'Average gross realized R', 'r'],
  ['averageNetR', 'Average net realized R', 'r'], ['averageTradeReturnPct', 'Average trade return', 'percent'],
  ['averageDurationMinutes', 'Average duration', 'duration'],
] as const;

function Stats({ metrics, warning }: { metrics: LabMetrics; warning: number }) {
  return <dl className={styles.values}>
    <div><dt>Net P&amp;L</dt><dd><Money value={metrics.netPnl} /></dd></div>
    {metricRows.map(([name, label, unit]) => <div key={name}><dt>{label}</dt>
      <dd><Value metric={metrics[name]} unit={unit} threshold={warning} signed={['usd', 'r'].includes(unit)} /></dd>
    </div>)}
    {metrics.takeProfitRates.map(({ target, hits, hitRatePct }) => <div key={target}><dt>TP{target} hit rate ({hits} hits)</dt>
      <dd><Value metric={hitRatePct} unit="percent" threshold={warning} /></dd>
    </div>)}
  </dl>;
}

export function Overview({ report, scope }: { report: Report<'overview'>; scope: DashboardQuery }) {
  const { metrics, journal, settlement } = report.baseline;
  return <>
    <section className={'panel ' + styles.block} aria-labelledby="reference-title">
      <h2 id="reference-title">Reference population</h2>
      <p>{metrics.trades} positions · {metrics.wins} wins · {metrics.losses} losses · {metrics.zero} zero results</p>
      <p className="muted">{settlement.settled} settled · {settlement.legacyUnsettled} legacy unsettled</p>
      <Stats metrics={metrics} warning={report.lowSampleThreshold} />
      <p>Maximum journal USD drawdown <strong>{metricValue(journal.drawdownUsd.maximum.amount, 'usd')}</strong>
        {' · '}Journal recovery factor <Value metric={journal.recovery} unit="number" /></p>
    </section>
    <PerformanceChart periodLabel={scope.period.date_from ? scope.period.date_from + ' to ' + scope.period.date_to + ' UTC' : 'All time · UTC'}
      series={[{ key: 'journal', title: 'Journal cumulative P&L', unit: 'usd',
        note: 'Retrospective results by trade date and canonical journal order. The baseline starts at $0.00.',
        points: journal.points.map(({ at, value }) => ({ at, value })), pointCount: journal.pointCount,
        empty: metrics.trades ? undefined : 'There are no eligible positions for this chart.',
      }]} />
  </>;
}

export function GroupSummary({ group, query }: { group: Group; query: AdvancedQuery }) {
  return <>
    <p>{group.metrics.wins} wins · {group.metrics.losses} losses · {group.metrics.zero} zero results
      {group.lowSample && <span className={styles.badge}>Small sample</span>}</p>
    <Stats metrics={group.metrics} warning={query.warning} />
    <p>Maximum journal USD drawdown <strong>{metricValue(group.maxDrawdown, 'usd')}</strong>
      {' · '}Journal recovery factor <Value metric={group.recovery} unit="number" /></p>
    {group.versions.length > 0 && <p>Contributing historical versions {group.versions.join(', ')}.</p>}
    {group.changed && <p className={styles.notice}>A selected rule definition changed across contributing versions. Review its history in Strategy Lab.</p>}
  </>;
}

export function GroupTable({ scope, query, report }: Context & { report: Report<'groups'> }) {
  const { rows } = report;
  return <section className={'panel ' + styles.block} aria-labelledby="groups-title">
    <h2 id="groups-title">Observed groups</h2>
    <p className="muted">{report.observedGroups} observed groups · {report.excludedSmall} excluded by minimum sample.
      {' '}{report.eligible} positions across all groups before sample filtering.</p>
    {query.min > 0 && <Link prefetch={false} href={advancedHref(scope, query, { min: 0, groupPage: 1 })}>Show all observed groups</Link>}
    {rows.length ? <>
      {['rr', 'duration', 'sessions', 'direction'].includes(query.view) && <GroupChart rows={rows} query={query} />}
      <div className={styles.scroller} role="region" aria-label="Observed group table" tabIndex={0}>
        <table className={styles.table + ' ' + styles.groups}>
          <caption className={styles.sr}>Trade statistics for observed {query.view} groups</caption>
          <thead><tr>{['Group', 'Positions', 'Net P&L', 'Win rate', 'Profit factor', 'USD expectancy', 'Net R expectancy',
            'Planned RR', 'Average return', 'Max. USD drawdown'].map((title) => <th key={title} scope="col">{title}</th>)}</tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id}>
            <th scope="row"><Link prefetch={false} href={advancedHref(scope, query, { group: row.id, tradePage: 1 })}>{row.title}</Link>
              {row.lowSample && <SampleFlag />}
              {row.changed && <small className={styles.badge}>Rule definition changed</small>}</th>
            <td><span className={styles.mobile} aria-hidden="true">Positions</span>{row.eligible}</td>
            <td><span className={styles.mobile} aria-hidden="true">Net P&L</span><Money value={row.metrics.netPnl} /></td>
            <td><span className={styles.mobile} aria-hidden="true">Win rate</span><Value metric={row.metrics.winRatePct} unit="percent" /></td>
            <td><span className={styles.mobile} aria-hidden="true">Profit factor</span><Value metric={row.metrics.profitFactor} unit="number" /></td>
            <td><span className={styles.mobile} aria-hidden="true">USD expectancy</span><Value metric={row.metrics.usdExpectancy} unit="usd" signed /></td>
            <td><span className={styles.mobile} aria-hidden="true">Net R expectancy</span><Value metric={row.metrics.netRExpectancy} unit="r" signed
              threshold={row.metrics.netRExpectancy.eligible < row.eligible ? query.warning : undefined} /></td>
            <td><span className={styles.mobile} aria-hidden="true">Planned RR</span><Value metric={row.metrics.averagePlannedRr} unit="rr" /></td>
            <td><span className={styles.mobile} aria-hidden="true">Average return</span><Value metric={row.metrics.averageTradeReturnPct} unit="percent" signed
              threshold={row.metrics.averageTradeReturnPct.eligible < row.eligible ? query.warning : undefined} /></td>
            <td><span className={styles.mobile} aria-hidden="true">Max. USD drawdown</span>{metricValue(row.maxDrawdown, 'usd')}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </> : <p>No observed groups on this page. Reduce the minimum sample or widen the scope.</p>}
    <Pages label="Group pages" page={query.groupPage} total={report.eligibleGroups} size={labGroupPageSize}
      href={(page) => advancedHref(scope, query, { groupPage: page })} />
  </section>;
}

function GroupChart({ rows, query }: { rows: Report<'groups'>['rows']; query: AdvancedQuery }) {
  const title = query.view === 'duration' || query.mode === 'net_band' ? 'Position distribution' : 'Observed net R expectancy';
  const unit = title === 'Position distribution' ? 'number' : 'r';
  const values = rows.map((row) => unit === 'number' ? { state: 'value' as const, value: String(row.eligible), eligible: row.eligible }
    : row.metrics.netRExpectancy);
  const magnitude = values.reduce((max, value) => value.state === 'value' && number(value.value).abs().gt(max)
    ? number(value.value).abs() : max, number(0));
  return <figure className={styles.bars}>
    <figcaption>{title} · Current table page</figcaption>
    <ul>{rows.map((row, i) => {
      const value = values[i];
      const width = value.state === 'value' && magnitude.gt(0) ? number(value.value).abs().div(magnitude).mul(50).toFixed(2) : '0';
      const negative = value.state === 'value' && number(value.value).lt(0);
      return <li key={row.id}><span>{row.title}</span>
        <span className={styles.barTrack} aria-hidden="true"><i data-negative={negative} style={{ width: width + '%' }} /></span>
        <Value metric={value} unit={unit} signed={unit === 'r'}
          threshold={value.eligible < row.eligible ? query.warning : undefined} />
      </li>;
    })}</ul>
  </figure>;
}

const heatUnits = { trades: 'number', win: 'percent', pnl: 'usd', netr: 'r', profit: 'number' } as const;

export function Heatmap({ scope, query, map }: Context & { map: NonNullable<Report<'groups'>['heatmap']> }) {
  const unit = heatUnits[query.heat];
  const cells = map.cells.flat();
  const max = cells.reduce((largest, entry) =>
    entry?.metric.state === 'value' && number(entry.metric.value).abs().gt(largest) ? number(entry.metric.value).abs() : largest, number(0));
  return <section className={'panel ' + styles.block} aria-labelledby="heat-title">
    <h2 id="heat-title">Timeframe heatmap</h2>
    <p className="muted">{heatMetrics[query.heat]} · Full scope before group sample filtering. Select any observed pair to inspect its positions.</p>
    {map.rows.labels.length && map.columns.labels.length ?
      <div className={styles.scroller} role="region" aria-label="Timeframe heatmap table" tabIndex={0}>
        <table className={styles.heatmap}>
          <caption className={styles.sr}>Higher and lower timeframe pairs with their metrics and position counts</caption>
          <thead><tr><th scope="col">HTF / LTF</th>{map.columns.labels.map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{map.rows.labels.map((htf, i) => <tr key={htf}><th scope="row">{htf}</th>
            {map.cells[i].map((cell, j) => {
              const ltf = map.columns.labels[j];
              const value = cell?.metric;
              const level = value?.state === 'unbounded' ? 4 : value?.state === 'value' && max.gt(0)
                ? number(value.value).abs().div(max).mul(4).ceil().toNumber() : 0;
              const text = value ? displayMetric(value, unit, unit === 'usd' || unit === 'r') : undefined;
              return <td key={ltf}>{cell && value ?
                <Link prefetch={false} href={advancedHref(scope, query, { group: cell.id, tradePage: 1 })}
                  data-level={level} data-negative={value.state === 'value' && number(value.value).lt(0)}
                  aria-label={htf + ' and ' + ltf + ', ' + heatMetrics[query.heat] + ' ' + text + ', ' + cell.count +
                    ' positions, ' + value.eligible + ' metric-eligible'}
                  title={value.state === 'value' ? 'Exact value ' + value.value : undefined}>
                  <strong>{text}</strong><small>n={cell.count}{value.eligible !== cell.count ? ' · metric n=' + value.eligible : ''}</small>
                  {value.eligible < query.warning && <SampleFlag />}
                </Link> : <span className="muted">No positions</span>}</td>;
            })}
          </tr>)}</tbody>
        </table>
      </div> : <p>No observed timeframe pairs on these axis pages.</p>}
    <div className={styles.axes}>
      <Pages label="Higher timeframe pages" page={query.htfPage} total={map.rows.total} size={heatPageSize}
        href={(page) => advancedHref(scope, query, { htfPage: page })} />
      <Pages label="Lower timeframe pages" page={query.ltfPage} total={map.columns.total} size={heatPageSize}
        href={(page) => advancedHref(scope, query, { ltfPage: page })} />
    </div>
  </section>;
}
export function DurationDetails({ details, warning }: { details: NonNullable<Report<'groups'>['duration']>; warning: number }) {
  const rows = [
    ['Average duration', details.all], ['Average positive duration', details.positive],
    ['Average winning duration', details.wins], ['Average losing duration', details.losses],
    ['Average zero-result duration', details.zero], ['Minimum duration', details.min],
    ['Median duration', details.median], ['Maximum duration', details.max],
  ] as const;
  return <section className={'panel ' + styles.block} aria-labelledby="duration-title">
    <h2 id="duration-title">Recorded durations and approximate candles</h2>
    <p className="muted">Zero recorded duration may mean unmeasured duration. The overall duration includes those positions.</p>
    <dl className={styles.values}>{rows.map(([label, metric]) =>
      <div key={label}><dt>{label}</dt><dd><Value metric={metric} unit="duration"
        threshold={metric.eligible < details.all.eligible ? warning : undefined} /></dd></div>)}</dl>
    <dl className={styles.values}>{(['htf', 'ltf'] as const).map((dimension) => {
      const { average, excludedUnknown, excludedZero } = details[dimension];
      return <div key={dimension}><dt>Average approximate {dimension.toUpperCase()} candles</dt>
        <dd><Value metric={average} unit="number" threshold={average.eligible < details.all.eligible ? warning : undefined} /></dd>
        <dd className="muted">{excludedUnknown} unsupported or variable timeframe · {excludedZero} zero duration excluded</dd>
      </div>;
    })}</dl>
    <p className="muted">Elapsed-time equivalents use each position’s duration and fixed timeframe. Session closures, gaps and bar alignment can affect observed candles.</p>
  </section>;
}

export function TargetDetails({ details, warning }: { details: NonNullable<Report<'groups'>['targets']>; warning: number }) {
  return <section className={'panel ' + styles.block} aria-labelledby="target-title">
    <h2 id="target-title">Recorded target outcomes</h2>
    <p className="muted">Only explicit TP counts as a hit. Position P&amp;L and costs are counted once. Target contributions are gross weighted R.</p>
    <div className={styles.scroller} role="region" aria-label="Target statistics table" tabIndex={0}>
      <table className={styles.table}>
        <thead><tr>{['Target', 'Positions', 'TP', 'SL', 'BE', 'Custom', 'Hit rate', 'Planned RR', 'Realized R', 'Allocation', 'Weighted gross R']
          .map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{details.targets.map((target) => <tr key={target.position}>
          <th scope="row">TP{target.position}</th><td>{target.eligible}</td><td>{target.counts.tp}</td>
          <td>{target.counts.sl}</td><td>{target.counts.be}</td><td>{target.counts.custom}</td>
          <td><Value metric={target.hitRate} unit="percent" threshold={warning} /></td>
          <td><Value metric={target.planned} unit="rr" /></td>
          <td><Value metric={target.realized} unit="r" /></td>
          <td><Value metric={target.allocation} unit="percent" /></td>
          <td><Value metric={target.weighted} unit="r" /></td>
        </tr>)}</tbody>
      </table>
    </div>
    <p>Conditional TP2 hit rate with recorded TP1 hit <strong><Value metric={details.conditionalRate} unit="percent" threshold={warning} /></strong>
      {' · '}{details.conditionalHits} TP2 hits.</p>
    <p className="muted">The conditional rate uses two-target positions with an explicit TP1 hit. It describes the recorded outcomes without inferring intratrade sequence.</p>
  </section>;
}
