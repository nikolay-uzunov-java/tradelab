'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { FormFeedback } from '@/lib/auth-input';
import { isStrategyId } from '@/lib/strategies';
import { journalPath, readTrade, type TradeStrategy } from '@/lib/trades';
import { requireUser } from '@/lib/supabase/server';

export async function loadTradeStrategy(id: string, version: number | null): Promise<TradeStrategy | null> {
  const client = await requireUser();
  if (!isStrategyId(id) || (version !== null && (!Number.isInteger(version) || version < 1 || version > 2147483647))) return null;
  const { data, error } = await client.rpc('journal_strategy', { p_id: id, p_version: version });
  return error ? null : data as TradeStrategy | null;
}

export async function saveTrade(id: string, _state: FormFeedback, form: FormData): Promise<FormFeedback> {
  const client = await requireUser();
  if (!isStrategyId(id)) return { message: 'Invalid trade request.' };
  let input;
  try {
    input = readTrade(form);
  } catch (error) {
    return { message: error instanceof Error ? error.message : 'Check the trade details.' };
  }
  const { data, error } = await client.rpc('record_trade', { p_id: id, p_input: input });
  if (error?.code === 'TL003') return { message: 'This form was already used. Open a new trade form to record another position.' };
  if (error?.code === '23503' || error?.code === '42501') {
    return { message: 'Check the selected account, strategy version and fulfilled rules.' };
  }
  if (error || data !== id) return { message: 'Could not record this trade. Check the values and try again.' };

  revalidatePath(journalPath);
  redirect(journalPath + '/' + id + '?saved=1');
}
