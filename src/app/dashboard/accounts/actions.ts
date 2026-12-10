'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { readAccountSettings, readOpeningBalance } from '@/lib/accounts';
import type { FormFeedback } from '@/lib/auth-input';
import { accountsPath, readMovement } from '@/lib/ledger';
import { isStrategyId } from '@/lib/strategies';
import { journalPath } from '@/lib/trades';
import { requireUser } from '@/lib/supabase/server';

type AccountFeedback = FormFeedback & { values?: Record<string, string> };

export async function saveAccount(id: string | null, requestId: string, _state: AccountFeedback, form: FormData): Promise<AccountFeedback> {
  const value = (name: string) => {
    const field = form.get(name);
    return typeof field === 'string' ? field.slice(0, 100) : '';
  };
  const values = Object.fromEntries(['name', 'account_type', 'initial_balance', 'default_risk_pct'].map((name) => [name, value(name)]));
  const client = await requireUser();
  if (!isStrategyId(id ?? requestId)) return { message: 'Invalid account.' };

  let account;
  let opening = '';
  try {
    account = readAccountSettings(form);
    if (!id) opening = readOpeningBalance(form);
  } catch (error) {
    return { message: error instanceof Error ? error.message : 'Check the account details.', values };
  }

  const saved = id ? await client.from('trading_accounts').update(account).eq('id', id).select('id').single()
    .then(({ data, error }) => Boolean(data && !error), () => false)
    : await client.rpc('create_ledger_account', {
      p_id: requestId, p_name: account.name, p_type: account.account_type, p_opening: opening, p_risk: account.default_risk_pct,
    }).then(({ data, error }) => data === requestId && !error, () => false);
  if (!saved) return { message: 'Could not save this account. Check your access and try again.', values };

  revalidatePath(accountsPath);
  revalidatePath(journalPath);
  return { message: id ? 'Changes saved.' : 'Account created.', success: true, values: id ? account : undefined };
}

export async function saveMovement(account: string, request: string, _state: FormFeedback, form: FormData): Promise<FormFeedback> {
  const client = await requireUser();
  if (!isStrategyId(account) || !isStrategyId(request)) return { message: 'Invalid movement request.' };

  let input;
  try {
    input = readMovement(form);
  } catch (error) {
    return { message: error instanceof Error ? error.message : 'Check the movement details.' };
  }
  const { data, error } = await client.rpc('record_account_movement', {
    p_account: account, p_request: request, p_type: input.type, p_amount: input.amount,
    p_date: input.date, p_reason: input.reason, p_confirmed: input.type === 'adjustment',
  });
  if (error?.code === 'TL007') return { message: 'The available balance is too low for this withdrawal.' };
  if (error?.code === 'TL006') return { message: 'This account requires reconciliation before posting another movement.' };
  if (error?.code === '22003') return { message: 'The resulting balance exceeds the supported USD range.' };
  if (error || !data) return { message: 'Could not record this movement. Check your access and the entered values.' };

  revalidatePath(accountsPath);
  revalidatePath(journalPath);
  redirect(accountsPath + '/' + account + '?saved=1');
}
