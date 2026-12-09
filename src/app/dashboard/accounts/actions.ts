'use server';

import { revalidatePath } from 'next/cache';
import { readAccount } from '@/lib/accounts';
import { requireUser } from '@/lib/supabase/server';

type AccountFeedback = { message: string; success?: boolean; values?: Record<string, string> };

export async function saveAccount(id: string | null, _state: AccountFeedback, form: FormData): Promise<AccountFeedback> {
  const values = Object.fromEntries(
    ['name', 'account_type', 'initial_balance', 'current_balance', 'default_risk_pct'].map((field) => {
      const value = form.get(field);
      return [field, typeof value === 'string' ? value.slice(0, 100) : ''];
    }),
  );
  const client = await requireUser();
  let account;
  try {
    account = readAccount(form, id !== null);
  } catch (error) {
    return { message: error instanceof Error ? error.message : 'Check the account details.', values };
  }

  if (id !== null && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    return { message: 'Invalid account.' };
  }

  const query = client.from('trading_accounts');
  const saved = await (id === null ? query.insert(account) : query.update(account).eq('id', id))
    .select('id').single().then(({ data, error }) => Boolean(data && !error), () => false);
  if (!saved) return { message: 'Could not save this account. Check your access and try again.', values };

  revalidatePath('/dashboard/accounts');
  return { message: id ? 'Changes saved.' : 'Account created.', success: true, values: id ? account : undefined };
}
