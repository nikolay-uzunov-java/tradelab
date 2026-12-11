import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/supabase/server';
import { isStrategyId } from '@/lib/strategies';
import type { LoadedTemplate, TradeTemplate } from '@/lib/templates';
import type { TradeOptions } from '@/lib/trades';
import { TradeForm } from './trade-form';

export default async function NewTrade({ searchParams }: { searchParams: Promise<{ template?: string | string[] }> }) {
  const client = await requireUser();
  const { template } = await searchParams;
  if (template !== undefined && !isStrategyId(template)) notFound();
  const [{ data, error }, choices, initial] = await Promise.all([
    client.rpc('journal_options'),
    client.rpc('search_trade_templates'),
    template ? client.rpc('load_trade_template', { p_id: template }) : null,
  ]);
  if (template && !initial?.error && !initial?.data) notFound();
  const options = data as TradeOptions | null;
  return (
    <>
      <header className="page-heading"><h1>New trade</h1><p className="muted">Record a completed position.</p></header>
      {error || initial?.error || !options ? <p role="alert">Trade options could not be loaded. Try again.</p> :
        !options.accounts.length || !options.strategies.length ?
          <section className="panel form-grid">
            <h2>Set up your journal</h2>
            <p>Add an account and a strategy before recording a trade.</p>
            <div className="strategy-toolbar">
              {!options.accounts.length && <Link href="/dashboard/accounts">Manage accounts</Link>}
              {!options.strategies.length && <Link href="/dashboard/strategies/new">Create a strategy</Link>}
            </div>
          </section> :
          <>
            {choices.error && <p role="alert">Template choices could not be loaded.</p>}
            <TradeForm key={template ?? 'new'} id={randomUUID()} today={new Date().toISOString().slice(0, 10)} options={options}
              templates={choices.data as TradeTemplate[] | undefined} initialTemplate={initial?.data as LoadedTemplate | undefined}
              templateRequest={randomUUID()} />
          </>}
    </>
  );
}
