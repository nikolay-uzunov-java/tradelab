import { CsvDownload } from '@/app/dashboard/csv-download';
import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { analyticsError } from '@/lib/analytics/dashboard-display';
import { tradingMetrics } from '@/lib/analytics/metrics';
import { readJournalSnapshot } from '@/lib/analytics/server';
import { asTradeAccount, backtestingPath, dailyBacktesting, projectStates, testingDay, testingDayPageSize,
  workspaceHref, workspaceName, type BacktestingWorkspace } from '@/lib/backtesting';
import { readWorkspaces, workspaceReport } from '@/lib/backtesting-server';
import { formatUsd } from '@/lib/financial-display';
import { readJournalQuery, type JournalParams } from '@/lib/journal-query';
import { isStrategyId, strategyNumber } from '@/lib/strategies';
import { requireUser } from '@/lib/supabase/server';
import { journalPath, type TradeHistoryRow, type TradeOptions, type TradeStrategy } from '@/lib/trades';
import { TradeForm } from '../../journal/new/trade-form';
import { WorkspaceHistory } from '../history';
import { ProjectForm, ProjectLifecycle } from '../project-form';
import { DailyMetrics, DayNavigation, TestingDays, WorkspaceLinks, WorkspaceStats } from '../report';
import styles from '../workspace.module.css';

const views = { overview: 'Overview', quick: 'Quick Trade Entry', days: 'Testing days', history: 'Trade history', settings: 'Project settings' };
type View = keyof typeof views;
type Client = Awaited<ReturnType<typeof requireUser>>;

export default async function BacktestingWorkspacePage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<JournalParams>;
}) {
  const client = await requireUser();
  const [{ id }, search] = await Promise.all([params, searchParams]);
  if (!isStrategyId(id)) notFound();
  const workspaces = await readWorkspaces(client, [id]);
  if (!workspaces) return <p role="alert">The workspace could not be loaded. Try again.</p>;
  const workspace = workspaces[0];
  if (!workspace) notFound();
  const rawView = search.view ?? 'overview';
  const project = workspace.project;
  if (typeof rawView !== 'string' || !Object.hasOwn(views, rawView)) {
    return <p role="alert" className="panel">Choose a valid workspace view. <Link href={workspaceHref(id)}>Reset workspace filters</Link></p>;
  }
  const view = rawView as View;
  let day: string;
  try {
    day = testingDay(search.day, project?.defaults.date_from);
  } catch {
    return <p role="alert" className="panel">Choose a valid historical testing date in UTC. <Link href={workspaceHref(id)}>Reset workspace filters</Link></p>;
  }
  return <div className={styles.workspace}>
      <Link href={backtestingPath}>All workspaces</Link>
      <header className={styles.heading}>
        <div><h1 className="wrap-anywhere">{workspaceName(workspace)}</h1>
          <p className="muted">{project ? 'Managed Backtesting project · ' + projectStates[project.state] : 'Standalone Backtesting account'}</p></div>
        <p>Current virtual balance <strong>{formatUsd(workspace.current_balance)}</strong></p>
      </header>
      <nav className={styles.tabs} aria-label="Workspace views">
        {(Object.entries(views) as [View, string][]).map(([key, title]) =>
          <Link key={key} href={workspaceHref(id, key, day)} prefetch={false} aria-current={key === view ? 'page' : undefined}>{title}</Link>)}
      </nav>
      <WorkspaceLinks workspace={workspace} day={view === 'quick' || view === 'days' ? day : undefined} calendarDay={day} />
      {view === 'overview' && <CsvDownload report="backtesting" params={'account=' + id}
        description="This Backtesting workspace · All time · Journal and posted results" />}
      {view === 'overview' && <WorkspaceStats workspace={workspace} result={await workspaceReport(client, id)} />}
      {view === 'quick' && <QuickEntry client={client} workspace={workspace} day={day} saved={search.saved} />}
      {view === 'days' && <DailyOverview client={client} id={id} day={day} page={search.page} />}
      {view === 'history' && <History client={client} workspace={workspace} search={search} />}
      {view === 'settings' && <Settings client={client} workspace={workspace} />}
  </div>;
}

async function QuickEntry({ client, workspace, day, saved }: { client: Client; workspace: BacktestingWorkspace;
  day: string; saved?: string | string[];
}) {
  const { project, id } = workspace;
  if (project && project.state !== 'active') return <section className="panel form-grid">
    <h2>Quick Trade Entry</h2><p>Reopen or restore this project to record trades in the workspace.</p>
    <Link href={workspaceHref(id, 'settings')}>Project settings</Link>
  </section>;

  const [choices, exact, journal] = await Promise.all([
    client.rpc('journal_options'),
    project ? client.rpc('journal_strategy', { p_id: project.strategy_id, p_version: project.strategy_version }) : null,
    readJournalSnapshot(client, { accountId: id }, { date_from: day, date_to: day }),
  ]);
  const options = choices.data as TradeOptions | null;
  const strategy = exact?.data as TradeStrategy | null;
  const recorded = isStrategyId(saved) && journal.state === 'value' && journal.snapshot.trades.some((trade) => trade.id === saved);
  return <>
    <DayNavigation id={id} day={day} view="quick" />
    <section className={'panel ' + styles.panel} aria-label="Selected day statistics">
      <h2>Testing day · {day}</h2>
      {journal.state === 'value' ? <DailyMetrics metrics={tradingMetrics(journal.snapshot.trades)} />
        : <p role="alert">{analyticsError(journal.reason)}</p>}
    </section>
    <section className={styles.panel} id="quick-entry" aria-labelledby="quick-title">
      <h2 id="quick-title">Quick Trade Entry</h2>
      {recorded && <p role="status">Trade recorded. <Link href={journalPath + '/' + saved}>View saved trade</Link></p>}
      {choices.error || !options || (project && (exact?.error || !strategy)) ? <p role="alert">Trade defaults could not be loaded.</p>
        : !options.strategies.length ? <p>Publish a <Link href="/dashboard/strategies/new">strategy</Link> before recording trades.</p>
        : <TradeForm key={day + ':' + (recorded ? saved : '') + ':' + (project?.revision ?? 0)}
          id={randomUUID()} today={day} options={{ accounts: [asTradeAccount(workspace)], strategies: options.strategies }}
          quick={{ accountId: id, revision: project?.revision ?? 0, defaults: project?.defaults ?? null, strategy: strategy ?? null, focus: recorded }} />}
    </section>
  </>;
}

async function DailyOverview({ client, id, day, page: rawPage }: {
  client: Client; id: string; day: string; page?: string | string[];
}) {
  const page = rawPage === undefined ? 1 : strategyNumber(rawPage);
  if (!page || page > 2000) return <p role="alert">Choose a valid testing days page.</p>;
  const result = await readJournalSnapshot(client, { accountId: id }, {});
  if (result.state === 'unavailable') return <>
    <DayNavigation id={id} day={day} view="days" />
    <p role="alert">{analyticsError(result.reason)} Open Quick Trade Entry to view a single day.</p>
  </>;
  return <TestingDays id={id} day={day} page={page} report={dailyBacktesting(result.snapshot, (page - 1) * testingDayPageSize, day)} />;
}

async function History({ client, workspace, search }: { client: Client; workspace: BacktestingWorkspace; search: JournalParams }) {
  let query;
  try { query = readJournalQuery({ ...search, account: workspace.id }); }
  catch { return <p role="alert">Check the journal filters. <Link href={workspaceHref(workspace.id, 'history')}>Reset history</Link></p>; }
  const [history, options] = await Promise.all([
    client.rpc('search_trades', { p_filters: query.filters, p_sort: query.sort, p_desc: query.order === 'desc', p_offset: query.offset }),
    client.rpc('journal_options'),
  ]);
  return <WorkspaceHistory query={query} options={options.data as TradeOptions | null} workspace={workspace}
    rows={history.error ? null : (history.data ?? []) as TradeHistoryRow[]} />;
}

async function Settings({ client, workspace }: { client: Client; workspace: BacktestingWorkspace }) {
  const project = workspace.project;
  if (!project) return <section className="panel form-grid">
    <h2>Standalone account</h2><p>Its existing ledger and journal are available for historical testing. Managed defaults are available in new projects.</p>
    <Link href={'/dashboard/accounts/' + workspace.id}>Open account</Link>
  </section>;
  const [choices, exact] = await Promise.all([
    client.rpc('journal_options'),
    client.rpc('journal_strategy', { p_id: project.strategy_id, p_version: project.strategy_version }),
  ]);
  const options = choices.data as TradeOptions | null;
  const strategy = exact.data as TradeStrategy | null;
  return <>
    <ProjectLifecycle key={project.revision} id={workspace.id} project={project} />
    <section className={'panel ' + styles.panel} aria-labelledby="settings-title">
      <h2 id="settings-title">Project settings</h2>
      <p className="wrap-anywhere">Default strategy {project.strategy_name} · Version {project.strategy_version}</p>
      {strategy && strategy.current_version > strategy.version && <p className={styles.notice}>
        Version {strategy.current_version} is available. The project still uses Version {strategy.version}.
      </p>}
      {project.description && <p className="whitespace-pre-wrap wrap-anywhere">{project.description}</p>}
      <p className="muted">The planned research period and target count are organizational settings. The journal includes all positions on this account.</p>
    </section>
    {project.state === 'active' && (choices.error || exact.error || !strategy || !options
      ? <p role="alert">Project settings could not be loaded.</p>
      : <ProjectForm id={workspace.id} options={options.strategies} project={project} strategy={strategy} />)}
  </>;
}
