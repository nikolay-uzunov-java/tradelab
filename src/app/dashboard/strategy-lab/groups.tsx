import { SampleFlag } from '../overview/sample';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { metricValue } from '@/lib/analytics/dashboard-display';
import { rankedMetric } from '@/lib/analytics/lab-analysis';
import { labHref, labPath, labSorts, type LabQuery } from '@/lib/analytics/lab-query';
import { number } from '@/lib/analytics/metrics';
import { HiddenParams, historyLink, LabPages, MetricList, Money, Result, SideBySide, type Context, type Report } from './comparisons';
import styles from './lab.module.css';

const units = {
  trades: 'number', pnl: 'usd', win: 'percent', profit: 'number', expectancy: 'usd',
  netr: 'r', rr: 'rr', returns: 'percent', drawdown: 'usd',
} as const;

export function RankingControls({ scope, query }: Context) {
  return <form method="get" action={labPath} className={'panel form-grid ' + styles.controls} aria-label="Rank and filter groups">
    <HiddenParams scope={scope} query={query} omit={['rank', 'order', 'min', 'warning', 'size', 'chart', 'gpage', 'group', 'side', 'tpage']} />
    <label>Rank by <select name="rank" defaultValue={query.sort}>
      {Object.entries(labSorts).filter(([key]) => query.tab !== 'rules' || key === 'trades').map(([key, label]) =>
        <option key={key} value={key}>{query.tab === 'rules' ? 'Eligible trade count' : label}</option>)}
    </select></label>
    <label>Sort direction <select name="order" defaultValue={query.order}>
      <option value="desc">Highest first</option><option value="asc">Lowest first</option>
    </select></label>
    <label>Minimum trades per group <input name="min" type="number" min={0} max={20000} defaultValue={query.min} /></label>
    <label>Small-sample warning threshold <input name="warning" type="number" min={1} max={20000} defaultValue={query.warning} /></label>
    {query.tab === 'combinations' && <label>Exact number of rules <input name="size" type="number" min={0}
      defaultValue={query.size} placeholder="Any count" /></label>}
    {query.tab === 'count' && <label>Chart metric <select name="chart" defaultValue={query.chart}>
      {Object.entries(labSorts).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
    </select></label>}
    <button>Apply ranking</button>
  </form>;
}

export function Explorer({ scope, query, report, picker }: Context & {
  report: Report<'groups'>; picker: { id: string; name: string; version: number }[];
}) {
  const results = report.explorer;
  return <section className={'panel ' + styles.block} aria-labelledby="explorer-title">
    <h2 id="explorer-title">Combination Explorer</h2>
    <form method="get" action={labPath} className="form-grid" aria-label="Explore a combination">
      <HiddenParams scope={scope} query={query} omit={['match', 'rule', 'group', 'side', 'tpage', 'gpage']} />
      <fieldset className={styles.modes}>
        <legend>Match mode</legend>
        <label><input type="radio" name="match" value="exact" defaultChecked={query.match !== 'contains'} />Exact</label>
        <label><input type="radio" name="match" value="contains" defaultChecked={query.match === 'contains'} />Contains</label>
      </fieldset>
      <p className="muted">Exact requires the same selections. An empty exact set matches trades with no rules selected. Contains accepts additional selections. An empty contains set matches the entire scope.</p>
      {picker.length > 0 && <fieldset className={styles.picker}>
        <legend>Rules from this strategy</legend>
        <div>{picker.map((rule) => <label key={rule.id}>
          <input type="checkbox" name="rule" value={rule.id} defaultChecked={query.ruleIds.includes(rule.id)} />
          <span>{rule.name} <small className="muted">· V{rule.version} · {rule.id.slice(0, 8)}</small></span>
        </label>)}</div>
      </fieldset>}
      <button>Explore selection</button>
    </form>
    {results && <>
      <p><strong>{query.match === 'exact' ? 'Exact match' : 'Contains match'}</strong> · {results.observed.trades} matching positions · {results.excluded} positions excluded because a requested rule did not exist.</p>
      <p className="muted">The eligible reference includes matching positions and all other positions in versions that contained every requested rule.</p>
      <SideBySide first="Matching subset" second="Eligible reference" left={results.observed} right={results.baseline}
        warning={query.warning} actions={{
          left: <Link prefetch={false} href={labHref(scope, query, { group: 'matches', tradePage: 1 })}>View matching trades</Link>,
          right: null,
        }} />
    </>}
  </section>;
}

function Cell({ label, children }: { label: string; children: ReactNode }) {
  return <td><span className={styles.mobile} aria-hidden="true">{label}</span>{children}</td>;
}

export function GroupResults({ scope, query, report }: Context & { report: Report<'groups'> }) {
  const title = query.tab === 'versions' ? 'Historical versions' : query.tab === 'count' ? 'Selected rule counts' : 'Observed exact combinations';
  return <section className={'panel ' + styles.block} aria-labelledby="groups-title">
    <h2 id="groups-title">{title}</h2>
    <p className="muted">{report.eligibleGroups} of {report.observedGroups} groups · {report.excludedSmall} excluded by minimum sample
      {report.excludedSize ? ' · ' + report.excludedSize + ' excluded by rule count' : ''}</p>
    {query.sort !== 'trades' && report.leader?.metric.state === 'value' && <p className={styles.insight}>
      {report.leader.title} ranks first by {labSorts[query.sort].toLowerCase()} {query.order === 'desc' ? '(highest first)' : '(lowest first)'} in this scope.
      {' '}Observed value <Result metric={report.leader.metric} unit={units[query.sort]} /> · n={report.leader.metric.eligible} · compared across {report.eligibleGroups} qualifying groups.
    </p>}
    {query.tab === 'count' && report.rows.length > 0 && <RuleCountChart report={report} query={query} />}
    {report.rows.length ? <table className={styles.table} role="table">
      <thead><tr>{[title, 'Trades · W/L/Z', 'Win rate', 'Net P&L', 'USD expectancy', 'Profit factor', 'Avg. RR'].map((head) =>
        <th key={head} scope="col">{head}</th>)}</tr></thead>
      <tbody>{report.rows.map((row) => <tr key={row.id} role="row">
        <th scope="row">
          {row.version ? <Link href={historyLink(scope, row.version.number)}>{row.title} · {row.version.name}</Link> : row.title}
          <small>{row.version ? row.version.ruleCount + ' defined rules' :
            row.contributing.length > 0 ? 'Versions ' + row.contributing.join(', ') : 'No contributing versions'}</small>
          {row.lowSample && <SampleFlag />}
          {row.rules.some((rule) => rule.changed) && <small className={styles.warning}>Historical definitions changed</small>}
          {row.eligible > 0 && <Link prefetch={false} href={labHref(scope, query, { group: row.id, tradePage: 1 })}>View trades<span className="sr-only"> for {row.title}</span></Link>}
          <details><summary>Group details</summary>
            <MetricList metrics={row.metrics} />
            <p>Maximum journal USD drawdown {row.maxDrawdown === undefined ? 'Undefined' : metricValue(row.maxDrawdown, 'usd')}</p>
            {row.recovery && <p>Recovery factor <Result metric={row.recovery} unit="number" /></p>}
            {row.availability.length > 0 && <p>Available rules {row.availability.map((item) => 'V' + item.version + ' (' + item.rules + ')').join(', ')}</p>}
            {row.rules.map((rule) => <div className={styles.history} key={rule.id}>
              <p>{rule.name} · <code>{rule.id}</code>{rule.changed && <strong className={styles.warning}> · Definition changed</strong>}</p>
              <ul>{rule.history.map((item) => <li key={item.version}><Link href={historyLink(scope, item.version)}>V{item.version}</Link> · {item.name}
                {item.description && <p>{item.description}</p>}</li>)}</ul>
            </div>)}
          </details>
        </th>
        <Cell label="Trades · W/L/Z">{row.eligible}<small>{row.metrics.wins}/{row.metrics.losses}/{row.metrics.zero}</small></Cell>
        <Cell label="Win rate"><Result metric={row.metrics.winRatePct} unit="percent" /></Cell>
        <Cell label="Net P&L"><Money value={row.metrics.netPnl} /></Cell>
        <Cell label="USD expectancy"><Result metric={row.metrics.usdExpectancy} unit="usd" /></Cell>
        <Cell label="Profit factor"><Result metric={row.metrics.profitFactor} unit="number" /></Cell>
        <Cell label="Avg. RR"><Result metric={row.metrics.averagePlannedRr} unit="rr" /></Cell>
      </tr>)}</tbody>
    </table> : <p>No groups on this page. Adjust the minimum sample, rule count or scope.</p>}
    <LabPages scope={scope} query={query} total={report.eligibleGroups} />
  </section>;
}

function RuleCountChart({ report, query }: { report: Report<'groups'>; query: LabQuery }) {
  const series = [...report.rows].sort((a, b) => a.ruleCount! - b.ruleCount!).map((row) => ({
    row, metric: rankedMetric(row.metrics, query.chart, row.maxDrawdown),
  }));
  const scale = series.reduce((max, point) => {
    if (point.metric.state !== 'value') return max;
    const value = number(point.metric.value).abs();
    return value.gt(max) ? value : max;
  }, number(0));
  return <figure className={styles.chart} aria-labelledby="count-chart-title">
    <figcaption id="count-chart-title">{labSorts[query.chart]} by selected rule count · groups on this page</figcaption>
    <ol>{series.map(({ row, metric }) => {
      const amount = metric.state === 'value' ? number(metric.value) : null;
      const width = amount && scale.gt(0) ? amount.abs().div(scale).mul(50).toFixed(3) + '%' : '0%';
      return <li key={row.id}><span>{row.title} · n={row.eligible}</span>
        <span className={styles.bar} aria-hidden="true"><span data-negative={amount?.lt(0) || undefined} style={{ width }} /></span>
        <span><Result metric={metric} unit={units[query.chart]} /></span>
      </li>;
    })}</ol>
    <p className="muted">The number of available rules can vary across versions.</p>
  </figure>;
}

export function VersionDefinitions({ scope, query, report }: Context & { report: Report<'groups'> }) {
  const { versionOptions, diff } = report;
  if (versionOptions.length < 2) return null;
  return <section className={'panel ' + styles.block} aria-labelledby="definitions-title">
    <h2 id="definitions-title">Compare historical definitions</h2>
    <p className="muted">Version results may reflect different accounts, instruments, periods and trade selection.</p>
    <form method="get" action={labPath} aria-label="Choose versions to compare" className={'form-grid ' + styles.controls}>
      <HiddenParams scope={scope} query={query} omit={['baseVersion', 'targetVersion', 'group', 'side', 'tpage']} />
      {([['baseVersion', 'Reference version', diff?.from], ['targetVersion', 'Comparison version', diff?.to]] as const).map(([key, label, value]) =>
        <label key={key}>{label}<select name={key} defaultValue={value}>{versionOptions.map(({ version, name }) =>
          <option value={version} key={version}>V{version} · {name}</option>)}</select></label>)}
      <button>Compare definitions</button>
    </form>
    {diff && <div className={styles.comparison}>
      {([['Added', diff.added], ['Removed', diff.removed]] as const).map(([label, rules]) => <section key={label} className={styles.side}>
        <h3>{label} ({rules.length})</h3>
        <ul className={styles.history}>{rules.map((rule) => <li key={rule.id}>{rule.name} <code>{rule.id}</code>
          {rule.description && <p>{rule.description}</p>}</li>)}</ul>
      </section>)}
      <section className={styles.side}>
        <h3>Changed ({diff.changed.length})</h3>
        <ul className={styles.history}>{diff.changed.map(({ before, after, renamed }) => <li key={after.id}>
          {renamed ? 'Renamed · ' + before.name + ' to ' + after.name : after.name} <code>{after.id}</code>
          <p>V{diff.from} {before.description ?? 'No description'}</p><p>V{diff.to} {after.description ?? 'No description'}</p>
        </li>)}</ul>
      </section>
    </div>}
  </section>;
}
