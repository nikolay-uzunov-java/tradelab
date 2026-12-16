import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import type { TradeOptions } from '@/lib/trades';
import { backtestingPath } from '@/lib/backtesting';
import { requireUser } from '@/lib/supabase/server';
import { ProjectForm } from '../project-form';
import styles from '../workspace.module.css';

export default async function NewBacktestingProject() {
  const client = await requireUser();
  const { data, error } = await client.rpc('journal_options');
  const options = data as TradeOptions | null;
  return <div className={styles.workspace}>
    <Link href={backtestingPath}>All workspaces</Link>
    <header className="page-heading"><h1>Create Backtesting project</h1><p className="muted">Create a dedicated virtual USD account and choose your research defaults.</p></header>
    {error || !options ? <p role="alert">Strategy choices could not be loaded.</p>
      : !options.strategies.length ? <p>Publish a <Link href="/dashboard/strategies/new">strategy</Link> before creating a project.</p>
      : <ProjectForm id={randomUUID()} options={options.strategies} />}
  </div>;
}
