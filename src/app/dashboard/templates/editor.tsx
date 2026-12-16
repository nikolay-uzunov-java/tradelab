import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/supabase/server';
import { isStrategyId } from '@/lib/strategies';
import { configurationFromTrade, type LoadedTemplate, type TemplateConfiguration } from '@/lib/templates';
import type { TradeDetail, TradeOptions, TradeStrategy } from '@/lib/trades';
import { TemplateForm } from './template-form';

export async function TemplateEditor({ id, copy, trade }: { id?: string; copy?: string; trade?: string }) {
  const client = await requireUser();
  const source = id ?? copy ?? trade;
  if (source !== undefined && !isStrategyId(source)) notFound();
  const [options, prefill] = await Promise.all([
    client.rpc('journal_options'),
    source ? client.rpc(trade ? 'trade_detail' : 'load_trade_template', { p_id: source }) : null,
  ]);
  if (options.error || !options.data || prefill?.error) return <p role="alert">The template form could not be loaded.</p>;
  if (source && !prefill?.data) notFound();

  let initial: TemplateConfiguration | undefined;
  let strategy: TradeStrategy | undefined;
  let name: string | undefined;
  let description: string | null | undefined;
  let revision = 0;
  if (trade) {
    const original = prefill?.data as TradeDetail;
    if (original.deleted_at) notFound();
    if (original.fixed_risk_amount != null) return <p role="alert">This trade uses fixed USD risk. Create a percentage-risk template from Templates.</p>;
    initial = configurationFromTrade(original);
    const result = await client.rpc('journal_strategy', { p_id: initial.strategy_id, p_version: initial.strategy_version });
    if (result.error || !result.data) return <p role="alert">The saved strategy version could not be loaded.</p>;
    strategy = result.data as TradeStrategy;
  } else if (source) {
    const loaded = prefill?.data as LoadedTemplate;
    initial = loaded.template;
    strategy = loaded.strategy;
    name = copy ? [...('Copy of ' + loaded.template.name)].slice(0, 120).join('') : loaded.template.name;
    description = loaded.template.description;
    revision = id ? loaded.template.revision : 0;
  }

  const choices = options.data as TradeOptions;
  return <>
    <header className="page-heading"><h1>{id ? 'Edit template' : copy ? 'Duplicate template' : trade ? 'Save trade as template' : 'New template'}</h1></header>
    {!choices.accounts.length || !choices.strategies.length ? <section className="panel form-grid">
      <h2>Set up your templates</h2>
      <p>Add an account and a strategy before creating a template.</p>
      <div className="strategy-toolbar"><Link href="/dashboard/accounts">Manage accounts</Link>
        <Link href="/dashboard/strategies/new">Create a strategy</Link></div>
    </section> : <TemplateForm id={id ?? randomUUID()} request={randomUUID()} revision={revision}
      options={choices} initial={initial} initialStrategy={strategy} name={name} description={description} />}
  </>;
}
