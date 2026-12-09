'use server';

import { redirect } from 'next/navigation';
import { serverClient, requireUser } from '@/lib/supabase/server';

export async function authenticate(form: FormData) {
  const register = form.get('mode') === 'register';
  const page = register ? '/register' : '/login';
  const client = await serverClient();
  if (!client) redirect(page + '?status=configuration');

  const email = String(form.get('email') ?? '').trim();
  const password = String(form.get('password') ?? '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !password ||
      new TextEncoder().encode(password).length > 72 || (register && password.length < 12)) {
    redirect(page + '?status=invalid');
  }

  if (register) {
    const { error } = await client.auth.signUp({ email, password });
    if (error) redirect('/register?status=failed');
    redirect('/login?status=check-email');
  }

  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) redirect('/login?status=failed');
  redirect('/dashboard');
}

export async function signOut() {
  const client = await requireUser();
  const { error } = await client.auth.signOut({ scope: 'local' });
  if (error) redirect('/dashboard?status=logout-failed');
  redirect('/login');
}
