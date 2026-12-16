import Link from 'next/link';
import { backtestingPath, projectStates, workspaceHref, workspaceName, workspacePageSize } from '@/lib/backtesting';
import { readWorkspaces } from '@/lib/backtesting-server';
import { formatUsd } from '@/lib/financial-display';
import { strategyNumber } from '@/lib/strategies';
import { requireUser } from '@/lib/supabase/server';
import { Pagination } from '../strategies/pagination';
import styles from './workspace.module.css';

export default async function BacktestingPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const client = await requireUser();
  const rawPage = (await searchParams).page;
  const page = rawPage === undefined ? 1 : strategyNumber(rawPage);
  const rows = page && page <= Math.floor(2147483647 / workspacePageSize)
    ? await readWorkspaces(client, null, (page - 1) * workspacePageSize) : null;
  return <div className={styles.workspace}>
    <header className={styles.heading}>
      <div><h1 id="backtesting-title">Backtesting Workspace</h1><p className="muted">Record historical positions and research performance in virtual USD accounts.</p></div>
      <div className={styles.bar}><Link className="button" href={backtestingPath + '/new'}>Create project</Link>
        <Link href={backtestingPath + '/compare'}>Compare workspaces</Link></div>
    </header>
    {!rows ? <p role="alert" className="panel">Workspaces could not be loaded. <Link href={backtestingPath}>Start at page one</Link></p>
      : rows.length ? <div className={styles.cards}>{rows.slice(0, workspacePageSize).map((workspace) =>
        <article className={'panel ' + styles.panel} key={workspace.id}>
          <small className="muted">{workspace.project ? 'Managed project · ' + projectStates[workspace.project.state] : 'Standalone Backtesting account'}</small>
          <h2 className="wrap-anywhere"><Link href={workspaceHref(workspace.id)}>{workspaceName(workspace)}</Link></h2>
          <p>Virtual balance <strong>{formatUsd(workspace.current_balance)}</strong></p>
          {workspace.project && <p className="muted wrap-anywhere">{workspace.project.strategy_name} · Version {workspace.project.strategy_version}</p>}
        </article>)}</div>
        : <section className="panel empty"><h2>No workspaces on this page</h2><p>Create a project to open a dedicated virtual account.</p></section>}
    {rows && page && <Pagination page={page} hasNext={rows.length > workspacePageSize} hrefPrefix={backtestingPath + '?page='} />}
  </div>;
}
