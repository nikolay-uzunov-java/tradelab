import { CsvScope } from '@/app/dashboard/csv-scope';
import { SampleGuide } from '../overview/sample';
import Link from 'next/link';
import { accountTypes } from '@/lib/accounts';
import { advancedPath } from '@/lib/analytics/advanced-query';
import { analyticsError } from '@/lib/analytics/dashboard-display';
import { dashboardHref, settlementOptions } from '@/lib/analytics/dashboard-query';
import { labHref, labPath, labTabs, type LabTab } from '@/lib/analytics/lab-query';
import { readStrategyLab } from '@/lib/analytics/lab-server';
import type { JournalParams } from '@/lib/journal-query';
import { OverviewFilters } from '../overview/filters';
import { GroupTrades, LabOverview, RuleResults } from './comparisons';
import { Explorer, GroupResults, RankingControls, VersionDefinitions } from './groups';
import styles from './lab.module.css';

export default async function StrategyLab({ searchParams }: { searchParams: Promise<JournalParams> }) {
  const result = await readStrategyLab(await searchParams);
  const options = 'options' in result ? result.options : undefined;
  const scope = 'scope' in result ? result.scope : undefined;
  const lab = 'lab' in result ? result.lab : undefined;
  return <div className={styles.workspace}>
    <header className="page-heading"><h1>Strategy Lab</h1><p className="muted">Compare historical positions, rule selections and strategy versions.</p></header>
    {options?.accounts.length && options.strategies.length ? <OverviewFilters
      key={scope && lab ? labHref(scope, lab) : labPath}
      options={{ accounts: options.accounts.map(({ id, name, account_type }) => ({ id, name, account_type })), strategies: options.strategies }}
      values={scope?.values} requireStrategy action={labPath}
      hidden={lab ? [['tab', lab.tab], ['rank', lab.sort], ['order', lab.order], ['min', String(lab.min)],
        ['warning', String(lab.warning)], ['chart', lab.chart]] : []} /> : null}
    {result.state === 'invalid' && <p role="alert" className="panel">{result.message} <Link href={labPath}>Reset filters</Link></p>}
    {result.state === 'unavailable' && <p role="alert" className="panel">
      {'reason' in result && result.reason === 'lab_definition_limit'
        ? 'Strategy definitions exceed the research limit. Historical versions are available in Strategy Builder.'
        : analyticsError('reason' in result ? result.reason : undefined)}
    </p>}
    {result.state === 'choose' && <section className="panel empty">
      <h2>{!result.options.strategies.length ? 'No strategies yet' :
        !result.options.accounts.length ? 'No trading accounts' : 'Choose a strategy and account scope'}</h2>
      {!result.options.strategies.length ? <Link className="button" href="/dashboard/strategies/new">Create a strategy</Link> :
        !result.options.accounts.length ? <Link className="button" href="/dashboard/accounts">Create an account</Link> :
          <p>Choose an active or archived strategy, then select the accounts to include.</p>}
    </section>}
    {result.state === 'value' && <ResearchResults result={result} />}
  </div>;
}

function ResearchResults({ result: { scope, lab: query, report, options, picker } }: {
  result: Extract<Awaited<ReturnType<typeof readStrategyLab>>, { state: 'value' }>;
}) {
  const strategy = options.strategies.find(({ id }) => id === scope.filters.strategy_id)!;
  const label = scope.account ? scope.account.name + ' · ' + accountTypes[scope.account.account_type]
    : scope.values.types.map((type) => accountTypes[type]).join(' + ');
  return <>
    <p className={styles.scope}><strong>{strategy.name}{strategy.archived ? ' · Archived' : ''}</strong>
      <span>{scope.filters.strategy_version ? 'Version ' + scope.filters.strategy_version : 'All versions'}</span>
      <span>{label}</span><span>{scope.period.date_from ? scope.period.date_from + ' to ' + scope.period.date_to + ' UTC' : 'All time · UTC'}</span>
      <span>{settlementOptions[scope.values.settlement]}</span><span>{report.eligible} eligible positions</span></p>
    <CsvScope report="strategy" query={scope} />
    {!scope.account && <p className="muted">Contributing account types {report.accountTypes.map((type) => accountTypes[type]).join(', ') || 'None'}</p>}
    <Link href={advancedPath + dashboardHref(scope).slice('/dashboard'.length)}>Analyze trading conditions</Link>
    <nav aria-label="Strategy Lab views" className={styles.tabs}>
      {(Object.entries(labTabs) as [LabTab, string][]).map(([tab, title]) => <Link key={tab} prefetch={false}
        aria-current={query.tab === tab ? 'page' : undefined}
        href={labHref(scope, query, { tab, group: undefined, side: undefined, groupPage: 1, tradePage: 1,
          match: undefined, ruleIds: [], size: undefined, fromVersion: undefined, toVersion: undefined })}>{title}</Link>)}
    </nav>
    {report.eligible === 0 && <p className="panel">No eligible positions in this scope. Change the filters or record a completed trade.</p>}
    <SampleGuide count={report.eligible} threshold={query.warning} />
    <details className="panel"><summary>Interpreting these comparisons</summary>
      <p>Sample warnings use a heuristic threshold. Rule groups can overlap, while exact combinations, rule counts and versions each partition the journal scope.</p>
      <p>Selection bias, different risk sizes and historic definitions, changing market periods and overfitting can affect the observed results. Associations describe the filtered history. Future outcomes are uncertain.</p>
      <p>Ranking defaults to eligible trade count. No-loss profit factor ranks above finite values. Undefined and unavailable results follow the usable values in either direction.</p>
    </details>
    {report.kind === 'trades' && <GroupTrades scope={scope} query={query} report={report} />}
    {report.kind === 'overview' && <LabOverview key={labHref(scope, query)} report={report} scope={scope} />}
    {report.kind === 'rules' && <>
      <RankingControls scope={scope} query={query} /><RuleResults scope={scope} query={query} report={report} />
    </>}
    {report.kind === 'groups' && <>
      {query.tab === 'combinations' && <Explorer scope={scope} query={query} report={report} picker={picker} />}
      <RankingControls scope={scope} query={query} /><GroupResults scope={scope} query={query} report={report} />
      {query.tab === 'versions' && <VersionDefinitions scope={scope} query={query} report={report} />}
    </>}
  </>;
}
