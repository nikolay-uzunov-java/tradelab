import type { StrategyDetail, StrategySummary } from '@/lib/strategies';
import { requireUser } from '@/lib/supabase/server';

export async function listStrategies(archived: boolean, offset: number) {
  const client = await requireUser();
  const { data, error } = await client.rpc('list_strategies', { p_archived: archived, p_offset: offset });
  return { data: data as StrategySummary[] | null, error };
}

export async function strategyDetail(id: string, version: number | null, offset = 0) {
  const client = await requireUser();
  const { data, error } = await client.rpc('strategy_detail', { p_id: id, p_version: version, p_offset: offset });
  return { data: data as StrategyDetail | null, error };
}
