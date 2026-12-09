'use server';

import { redirect } from 'next/navigation';
import { serverClient } from '@/lib/supabase/server';

export async function confirmEmail(form: FormData) {
  const tokenHash = form.get('token_hash');
  if (typeof tokenHash !== 'string' || !/^[a-zA-Z0-9_-]{1,512}$/.test(tokenHash)) {
    redirect('/login?status=confirmation-failed');
  }

  const client = await serverClient();
  if (!client) redirect('/login?status=configuration');

  const { error } = await client.auth.verifyOtp({ token_hash: tokenHash, type: 'email' });
  if (error) redirect('/login?status=confirmation-failed');

  redirect('/dashboard');
}
