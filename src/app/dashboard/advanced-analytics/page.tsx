import Link from 'next/link';
import { accountTypes } from '@/lib/accounts';
import { advancedHref, advancedPath, advancedSearch, advancedViews, type AdvancedView } from '@/lib/analytics/advanced-query';
import { readAdvancedAnalytics } from '@/lib/analytics/advanced-server';
import { analyticsError } from '@/lib/analytics/dashboard-display';
import { dashboardHref, settlementOptions } from '@/lib/analytics/dashboard-query';
import { labPath, labTradePageSize } from '@/lib/analytics/lab-query';
import type { JournalParams } from '@/lib/journal-query';
import { OverviewFilters } from '../overview/filters';
import { TradeHistory } from '../overview/sections';
import { Controls, Pages } from './controls';
import { DurationDetails, GroupSummary, GroupTable, Heatmap, Overview, TargetDetails } from './results';
import styles from './workspace.module.css';

export default async function AdvancedAnalytics({ searchParams }: { searchParams: Promise<JournalParams> }) {
  const result = await readAdvancedAnalytics(await searchParams);
  const scope = 'scope' in result ? result.scope : undefined;
  const options = 'options' in result ? result.options : undefined;
  const query = 'query' in result ? result.query : undefined;
  const reason = 'reason' in result ? result.reason : undefined;
  const search = scope && query ? [...advancedSearch(scope, query)] : [];
  const hidden = search.filter(([key]) =>
    ['view', 'mode', 'rank', 'order', 'min', 'warning', 'heat', 'dim'].includes(key));
  return <div className={styles.workspace}>
    <header className="page-heading"><h1>Advanced Analytics</h1>
      <p className="muted">Research trading conditions, partial exits and observed performance in completed journal positions.</p>
    </header>
    {options?.accounts.length ? <OverviewFilters
      key={scope && query ? advancedHref(scope, query) : advancedPath}
      label="Advanced Analytics scope" action={advancedPath}
      options={{ accounts: options.accounts.map(({ id, name, account_type }) => ({ id, name, account_type })),
        strategies: options.strategies }} values={scope?.values} hidden={hidden}
      strategyScopedHidden={search.filter(([key]) => key === 'match' || key === 'rule')} /> : null}
    {result.state === 'invalid' && <p role="alert" className="panel">{result.message} <Link href={advancedPath}>Reset filters</Link></p>}
    {result.state === 'unavailable' && <p role="alert" className="panel">
      {reason === 'lab_definition_limit' ? 'The historical rule catalog exceeds the research limit.'
        : analyticsError(reason)}
    </p>}
    {result.state === 'choose' && <section className="panel empty">
      <h2>{result.options.accounts.length ? 'Choose an account scope' : 'No trading accounts'}</h2>
      {result.options.accounts.length ? <p>Select one account or explicitly choose which account types to include.</p>
        : <Link className="button" href="/dashboard/accounts">Create an account</Link>}
    </section>}
    {result.state === 'value' && <Reports result={result} />}
  </div>;
}

function Reports({ result: { scope, query, report, options, picker } }: {
  result: Extract<Awaited<ReturnType<typeof readAdvancedAnalytics>>, { state: 'value' }>;
}) {
  const strategy = options.strategies.find(({ id }) => id === scope.filters.strategy_id);
  const account = scope.account ? scope.account.name + ' · ' + accountTypes[scope.account.account_type]
    : scope.values.types.map((type) => accountTypes[type]).join(' + ');
  return <>
    <div className={styles.scope}>
      <strong>{account}</strong>
      <span>{scope.period.date_from ? scope.period.date_from + ' to ' + scope.period.date_to + ' UTC' : 'All time · UTC'}</span>
      <span>{strategy ? strategy.name + (strategy.archived ? ' (archived)' : '') +
        (scope.filters.strategy_version ? ' · V' + scope.filters.strategy_version : ' · All versions') : 'All strategies'}</span>
      <span>{settlementOptions[scope.values.settlement]}</span>
      <span>{report.eligible} eligible positions</span>
      <Link href={labPath + dashboardHref(scope).slice('/dashboard'.length)}>Compare rules in Strategy Lab</Link>
    </div>
    <p className="muted">Contributing account types {report.accountTypes.map((type) => accountTypes[type]).join(', ') || 'None'}.</p>
    <nav className={styles.tabs} aria-label="Advanced Analytics views">
      {(Object.entries(advancedViews) as [AdvancedView, string][]).map(([view, title]) =>
        <Link key={view} prefetch={false} aria-current={query.view === view ? 'page' : undefined}
          href={query.view === view ? advancedHref(scope, query, { group: undefined, tradePage: 1 })
            : advancedHref(scope, query, { view, mode: undefined, dimensions: [], match: undefined,
              ruleIds: [], group: undefined, groupPage: 1, tradePage: 1, htfPage: 1, ltfPage: 1, rulePage: 1 })}>{title}</Link>)}
    </nav>
    {report.lowSample && report.eligible > 0 && <p className={styles.notice}>
      Small sample · {report.eligible} eligible positions below the threshold of {query.warning}.
    </p>}
    <details className="panel"><summary>Interpreting these results</summary>
      <p>These are retrospective journal results based on current active positions. Drawdown is measured in USD from cumulative journal P&amp;L.</p>
      <p>Sample warnings use a heuristic. Each grouping partitions the eligible positions once. Groups from different reports can overlap.</p>
      <p>Historical version changes, risk size, selection bias and overfitting can affect associations. Statistical significance and causation require separate evidence.</p>
    </details>
    {report.matching && <p className={styles.notice}>{query.match === 'exact' ? 'Exact' : 'Contains'} · {report.eligible} matches among {report.matching.reference}
      {' eligible positions · '}{report.matching.absent} excluded because rules were absent in their version · {report.matching.unmatched} eligible non-matches.</p>}
    {!report.eligible && <section className="panel empty">
      <h2>No eligible positions</h2><p>Change the filters or record a completed trade.</p>
      <Link href="/dashboard/journal/new">Record a trade</Link>
    </section>}
    {report.kind === 'overview' && <Overview report={report} scope={scope} />}
    {report.kind === 'groups' && <>
      <Controls scope={scope} query={query} picker={picker} />
      {report.heatmap && <Heatmap scope={scope} query={query} map={report.heatmap} />}
      {report.duration && <DurationDetails details={report.duration} warning={query.warning} />}
      {report.targets && <TargetDetails details={report.targets} warning={query.warning} />}
      <GroupTable scope={scope} query={query} report={report} />
    </>}
    {report.kind === 'trades' && <section className={'panel ' + styles.block} aria-labelledby="membership-title">
      <Link prefetch={false} href={advancedHref(scope, query, { group: undefined, tradePage: 1 })}>Back to analysis</Link>
      <h2 id="membership-title">{report.group.title}</h2>
      <p>{report.trades.total} matching positions · Newest trade date first, then {report.trades.usedExitTime ? 'exit time' : 'creation time'}.</p>
      <GroupSummary group={report.group} query={query} />
      <TradeHistory report={report.trades} />
      <Pages label="Position pages" page={query.tradePage} total={report.trades.total} size={labTradePageSize}
        href={(page) => advancedHref(scope, query, { tradePage: page })} />
    </section>}
  </>;
}
