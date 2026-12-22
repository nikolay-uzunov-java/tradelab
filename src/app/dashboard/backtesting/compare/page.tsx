import { CsvDownload } from '@/app/dashboard/csv-download';
import Link from 'next/link';
import { dashboardPeriod } from '@/lib/analytics/dashboard-query';
import type { Period } from '@/lib/analytics/types';
import { backtestingPath, comparisonIds, workspaceName, workspacePageSize } from '@/lib/backtesting';
import { readWorkspaces, workspaceReport } from '@/lib/backtesting-server';
import type { JournalParams } from '@/lib/journal-query';
import { strategyNumber } from '@/lib/strategies';
import { requireUser } from '@/lib/supabase/server';
import { Pagination } from '../../strategies/pagination';
import { ComparisonCard } from '../report';
import styles from '../workspace.module.css';

const path = backtestingPath + '/compare';

export default async function CompareBacktests({ searchParams }: { searchParams: Promise<JournalParams> }) {
  const client = await requireUser();
  const params = await searchParams;
  let ids: string[], period: Period, page: number;
  try {
    ids = comparisonIds(params);
    if (Array.isArray(params.from) || Array.isArray(params.to)) throw Error('Use one date range.');
    period = params.from || params.to ? dashboardPeriod('custom', params.from, params.to) : {};
    const validPage = params.page === undefined ? 1 : strategyNumber(params.page);
    if (!validPage || validPage > Math.floor(2147483647 / workspacePageSize)) throw Error('Choose a valid workspace page.');
    page = validPage;
  } catch (error) {
    return <p role="alert" className="panel">{error instanceof Error ? error.message : 'Check the selected workspaces.'}
      {' '}<Link href={path}>Reset comparison</Link></p>;
  }

  const [catalog, selected] = await Promise.all([
    readWorkspaces(client, null, (page - 1) * workspacePageSize),
    ids.length ? readWorkspaces(client, ids) : [],
  ]);
  if (!catalog || !selected) return <p role="alert">Comparison workspaces could not be loaded.</p>;
  if (selected.length !== ids.length) return <p role="alert">A selected Backtesting workspace is unavailable.
    {' '}<Link href={path}>Reset comparison</Link></p>;

  const visible = catalog.slice(0, workspacePageSize);
  const elsewhere = selected.filter((item) => !visible.some((candidate) => candidate.id === item.id));
  const options = [...elsewhere, ...visible];
  const selection = new URLSearchParams();
  for (const id of ids) selection.append('account', id);
  if (period.date_from && period.date_to) {
    selection.set('from', period.date_from);
    selection.set('to', period.date_to);
  }
  const reports = ids.length >= 2 ? await Promise.all(ids.map(async (id) => ({
    workspace: selected.find((item) => item.id === id)!, report: await workspaceReport(client, id, period),
  }))) : [];
  const label = period.date_from ? period.date_from + ' to ' + period.date_to + ' UTC' : 'All time · UTC';
  return <div className={styles.workspace}>
    <Link href={backtestingPath}>All workspaces</Link>
    <header className="page-heading"><h1>Compare Backtesting workspaces</h1>
      <p className="muted">Compare two to four independent virtual accounts.</p></header>
    <form className={'panel ' + styles.panel} method="get" action={path} aria-label="Comparison selection">
      <input type="hidden" name="page" value={page} />
      <fieldset className={styles.options}><legend>Workspaces</legend>
        {options.map((workspace) => <label key={workspace.id}><input type="checkbox" name="account" value={workspace.id}
          defaultChecked={ids.includes(workspace.id)} /> {workspaceName(workspace)}</label>)}
      </fieldset>
      <div className="journal-fields">
        <label>From date <input type="date" name="from" defaultValue={period.date_from} /></label>
        <label>To date <input type="date" name="to" defaultValue={period.date_to} /></label>
      </div>
      <div className={styles.bar}><button type="submit">Apply comparison</button><Link href={path}>Reset</Link></div>
      <Pagination page={page} hasNext={catalog.length > workspacePageSize} hrefPrefix={path + '?' + selection.toString() + '&page='} />
    </form>
    <div className="panel form-grid">
      <p>Journal metrics use historical trade dates. Posted metrics use actual UTC posting dates. Current balances are latest values.</p>
      <p>Each account has independent journal and ledger snapshots. Opening capital and risk configuration affect absolute USD results. Sample sizes provide context for observed differences.</p>
    </div>
    {reports.length >= 2 && <CsvDownload report="backtesting" params={selection.toString()}
      description={'One row per selected workspace · ' + label} />}
    {reports.length ? <div className={styles.cards}>{reports.map(({ workspace, report }) =>
      <ComparisonCard key={workspace.id} workspace={workspace} result={report} period={label} />)}</div>
      : <p>Select at least two workspaces to see the comparison.</p>}
  </div>;
}
