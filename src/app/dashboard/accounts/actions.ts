'use server';

import { revalidatePath } from 'next/cache';
import { readAccount } from '@/lib/accounts';
import { requireUser } from '@/lib/supabase/server';

export async function saveAccount(id: string | null, _state: { message: string; success?: boolean }, form: FormData) {
  const client = await requireUser();
  let account;
  try {
    account = readAccount(form, id !== null);
  } catch (error) {
    return { message: error instanceof Error ? error.message : 'Check the account details.' };
  }

  if (id !== null && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    return { message: 'Invalid account.' };
  }

  const query = client.from('trading_accounts');
  const { data, error } = await (id === null ? query.insert(account) : query.update(account).eq('id', id))
    .select('id').single();
  if (error || !data) return { message: 'Could not save this account. Check your access and try again.' };

  revalidatePath('/dashboard/accounts');
  return { message: 'Account saved.', success: true };
}
