import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { requireUser } from '@/lib/supabase/server';
import type { TradeOptions } from '@/lib/trades';
import { TradeForm } from './trade-form';

export default async function NewTrade() {
  const client = await requireUser();
  const { data, error } = await client.rpc('journal_options');
  const options = data as TradeOptions | null;
  return (
    <>
      <header className="page-heading"><h1>New trade</h1><p className="muted">Record a completed position.</p></header>
      {error || !options ? <p role="alert">Trade options could not be loaded. Try again.</p> :
        !options.accounts.length || !options.strategies.length ?
          <section className="panel form-grid">
            <h2>Set up your journal</h2>
            <p>Add an account and a strategy before recording a trade.</p>
            <div className="strategy-toolbar">
              {!options.accounts.length && <Link href="/dashboard/accounts">Manage accounts</Link>}
              {!options.strategies.length && <Link href="/dashboard/strategies/new">Create a strategy</Link>}
            </div>
          </section> :
          <TradeForm id={randomUUID()} today={new Date().toISOString().slice(0, 10)} options={options} />}
    </>
  );
}
