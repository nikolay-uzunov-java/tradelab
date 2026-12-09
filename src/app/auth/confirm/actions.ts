'use server';

import { redirect } from 'next/navigation';
import { isEmailToken } from '@/lib/auth-input';
import { serverClient } from '@/lib/supabase/server';

export async function confirmEmail(form: FormData) {
  const tokenHash = form.get('token_hash');
  if (!isEmailToken(tokenHash)) {
    redirect('/login?status=confirmation-failed');
  }

  const client = await serverClient();
  if (!client) redirect('/login?status=configuration');

  const confirmed = await client.auth.verifyOtp({ token_hash: tokenHash, type: 'email' })
    .then(({ error }) => !error, () => false);
  if (!confirmed) redirect('/login?status=confirmation-failed');

  redirect('/dashboard');
}
