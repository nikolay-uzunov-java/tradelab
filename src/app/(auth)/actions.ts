'use server';

import { redirect } from 'next/navigation';
import { readEmail, readNewPassword, readPassword, type FormFeedback } from '@/lib/auth-input';
import { serverClient, requireUser } from '@/lib/supabase/server';

const signupMessage = 'If registration can proceed, you will receive a confirmation email. Check your inbox or sign in.';

export async function authenticate(register: boolean, _state: FormFeedback, form: FormData): Promise<FormFeedback> {
  const email = readEmail(form);
  if (!email) return { message: 'Enter a valid email address.' };

  const client = await serverClient();
  if (!client) return { message: 'Authentication is temporarily unavailable.' };

  if (register) {
    const input = readNewPassword(form);
    if (input.error) return { message: input.error };
    try {
      await client.auth.signUp({ email, password: input.password });
    } catch {
      // Keep registration responses consistent across accounts and delivery errors.
    }
    return { message: signupMessage, success: true };
  }

  const password = readPassword(form);
  if (!password) return { message: 'Enter your password.' };
  try {
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) return { message: 'Could not sign in. Check your details and confirm your email before signing in.' };
  } catch {
    return { message: 'Could not sign in. Try again shortly.' };
  }
  redirect('/dashboard');
}

export async function signOut() {
  const client = await requireUser();
  const signedOut = await client.auth.signOut({ scope: 'local' }).then(({ error }) => !error, () => false);
  if (!signedOut) redirect('/dashboard?status=logout-failed');
  redirect('/login');
}
