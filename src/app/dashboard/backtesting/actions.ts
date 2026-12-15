'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { FormFeedback } from '@/lib/auth-input';
import { backtestingPath, projectStates, readProject, testingDay, workspaceHref } from '@/lib/backtesting';
import { accountsPath } from '@/lib/ledger';
import { isStrategyId } from '@/lib/strategies';
import { requireUser } from '@/lib/supabase/server';
import { journalPath, readTrade } from '@/lib/trades';

function failure(code?: string): FormFeedback {
  switch (code) {
    case 'TL009': return { message: 'Project settings changed in another tab. Open the latest workspace before continuing.' };
    case 'TL010': return { message: 'The virtual balance changed. Load the latest virtual balance and review the result before saving.' };
    case 'TL011': return { message: 'This project is closed. Reopen or restore it to continue quick entry.' };
    case 'TL003': return { message: 'This request was already used. Open a new form before changing the submitted position.' };
    case 'TL006': return { message: 'The account needs ledger reconciliation before settlement.' };
    case '22003': return { message: 'A resulting amount exceeds the supported range or precision.' };
    case '23503':
    case '42501': return { message: 'Check the Backtesting account, strategy version and selected rules.' };
    default: return { message: 'The workspace operation could not be saved. Check the values or retry the same form.' };
  }
}

export async function saveProject(id: string, revision: number, _previous: FormFeedback, form: FormData): Promise<FormFeedback> {
  const client = await requireUser();
  if (!isStrategyId(id) || !Number.isInteger(revision) || revision < 0) return failure();
  let input;
  try {
    input = readProject(form, revision === 0);
  } catch (error) {
    return { message: error instanceof Error ? error.message : 'Check project defaults.' };
  }
  try {
    const result = await client.rpc('save_backtesting_project', { p_id: id, p_expected: revision, p_input: input });
    if (result.error || result.data !== id) return failure(result.error?.code);
  } catch { return failure(); }
  revalidatePath(backtestingPath);
  revalidatePath(accountsPath);
  redirect(workspaceHref(id));
}

export async function changeProjectState(id: string, revision: number, _previous: FormFeedback, form: FormData): Promise<FormFeedback> {
  const client = await requireUser();
  const state = form.get('state');
  if (!isStrategyId(id) || !Number.isInteger(revision) || revision < 1 ||
      typeof state !== 'string' || !Object.hasOwn(projectStates, state)) return failure();
  try {
    const result = await client.rpc('set_backtesting_state', { p_id: id, p_expected: revision, p_state: state });
    if (result.error || typeof result.data !== 'number') return failure(result.error?.code);
  } catch { return failure(); }
  revalidatePath(backtestingPath);
  redirect(workspaceHref(id, 'settings'));
}

export async function saveBacktestingTrade(account: string, revision: number, request: string,
  _previous: FormFeedback, form: FormData): Promise<FormFeedback & { next?: string }> {
  const client = await requireUser();
  if (!isStrategyId(account) || !isStrategyId(request) || !Number.isInteger(revision) || revision < 0) return failure();
  let input;
  try {
    input = readTrade(form);
    if (input.account_id !== account) throw new Error('The project account cannot be changed through quick entry.');
    testingDay(input.trade_date);
  } catch (error) {
    return { message: error instanceof Error ? error.message : 'Check the trade details.' };
  }
  try {
    const result = await client.rpc('record_backtesting_trade', { p_account: account,
      p_expected: revision, p_id: request, p_input: input });
    if (result.error || result.data !== request) return failure(result.error?.code);
  } catch { return failure(); }
  revalidatePath(backtestingPath);
  revalidatePath(accountsPath);
  revalidatePath(journalPath);
  return { message: 'Trade recorded.', success: true,
    next: workspaceHref(account, 'quick', input.trade_date) + '&saved=' + request + '#quick-entry' };
}
