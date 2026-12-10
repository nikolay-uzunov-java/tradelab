import { randomUUID } from 'node:crypto';
import { notFound, redirect } from 'next/navigation';
import { isStrategyId } from '@/lib/strategies';
import { journalPath, type TradeDetail, type TradeOptions, type TradeStrategy } from '@/lib/trades';
import { requireUser } from '@/lib/supabase/server';
import { TradeForm } from '../../new/trade-form';

export default async function EditTrade({ params }: { params: Promise<{ id: string }> }) {
  const client = await requireUser();
  const { id } = await params;
  if (!isStrategyId(id)) notFound();
  const [detail, options] = await Promise.all([
    client.rpc('trade_detail', { p_id: id }),
    client.rpc('journal_options'),
  ]);
  if (detail.error || options.error) return <p role="alert">The trade could not be loaded for editing.</p>;
  const trade = detail.data as TradeDetail | null;
  if (!trade) notFound();
  if (trade.deleted_at) redirect(journalPath + '/' + id);

  const strategy = await client.rpc('journal_strategy', { p_id: trade.strategy_id, p_version: trade.strategy_version });
  if (strategy.error || !strategy.data || !options.data) {
    return <p role="alert">The saved strategy version or trade options could not be loaded.</p>;
  }
  return (
    <>
      <header className="page-heading"><h1>Edit trade</h1><p className="muted">Editing revision {trade.revision}.</p></header>
      <TradeForm id={id} today={trade.trade_date} options={options.data as TradeOptions}
        edit={{ trade, strategy: strategy.data as TradeStrategy, requestId: randomUUID() }} />
    </>
  );
}
