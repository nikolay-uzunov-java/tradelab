'use server';

import { redirect } from 'next/navigation';
import { isEmailToken, readEmail, readNewPassword, readPassword, type FormFeedback } from '@/lib/auth-input';
import { isolatedAuthClient } from '@/lib/supabase/isolated';
import { requireUser, serverClient } from '@/lib/supabase/server';

const recoveryMessage = 'If an account can receive a reset email, a link will arrive shortly. Check your spam folder too.';
const invalidRecovery = 'This reset link is invalid, expired or already used. Request a new link.';

export async function requestPasswordReset(_state: FormFeedback, form: FormData): Promise<FormFeedback> {
  const email = readEmail(form);
  if (!email) return { message: 'Enter a valid email address.' };

  const client = isolatedAuthClient();
  if (!client) return { message: 'Password recovery is temporarily unavailable.' };

  try {
    await client.auth.resetPasswordForEmail(email);
  } catch {
    // Match the response for an unknown account and avoid exposing delivery errors.
  }
  return { message: recoveryMessage, success: true };
}

export async function resetPassword(_state: FormFeedback, form: FormData): Promise<FormFeedback> {
  const tokenHash = form.get('token_hash');
  if (!isEmailToken(tokenHash)) return { message: invalidRecovery };
  const input = readNewPassword(form);
  if (input.error) return { message: input.error };

  const client = isolatedAuthClient();
  if (!client) return { message: 'Password recovery is temporarily unavailable.' };

  let recoveredUserId: string;
  try {
    const { data, error } = await client.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' });
    if (error || !data.session || !data.user || data.session.user.id !== data.user.id) {
      return { message: invalidRecovery };
    }
    recoveredUserId = data.user.id;
    const result = await client.auth.updateUser({ password: input.password });
    if (result.error) {
      await client.auth.signOut({ scope: 'local' });
      return { message: 'Could not reset the password. Request a new link and choose a different password.' };
    }
  } catch {
    await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
    return { message: 'Could not complete the reset. Try signing in or request a new link.' };
  }

  const localCleared = await clearMatchingBrowserSession(recoveredUserId);
  const revoked = await revokeSessions(client);
  redirect(revoked && localCleared ? '/login?status=password-reset' : '/login?status=password-session-warning');
}

export async function changePassword(_state: FormFeedback, form: FormData): Promise<FormFeedback> {
  const sessionClient = await requireUser();
  const currentPassword = readPassword(form, 'current_password');
  if (!currentPassword) return { message: 'Enter your current password.' };
  const input = readNewPassword(form);
  if (input.error) return { message: input.error };
  if (input.password === currentPassword) return { message: 'Choose a different password.' };

  const client = isolatedAuthClient();
  if (!client) return { message: 'Could not change your password. Try again shortly.' };

  try {
    const { data: { user }, error } = await sessionClient.auth.getUser();
    if (error || !user?.email) return { message: 'Sign in again before changing your password.' };

    const { data, error: loginError } = await client.auth.signInWithPassword({ email: user.email, password: currentPassword });
    if (loginError || !data.session || data.user?.id !== user.id || data.session.user.id !== user.id) {
      await client.auth.signOut({ scope: 'local' });
      return { message: 'Could not verify your current password. Check it and try again.' };
    }
    const result = await client.auth.updateUser({ password: input.password, current_password: currentPassword });
    if (result.error) {
      await client.auth.signOut({ scope: 'local' });
      return { message: 'Could not change your password. Choose a different password or sign in again.' };
    }
  } catch {
    await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
    return { message: 'Could not change your password. Try again shortly.' };
  }

  const revoked = await revokeSessions(client);
  const localCleared = await sessionClient.auth.signOut({ scope: 'local' })
    .then(({ error }) => !error, () => false);
  redirect(revoked && localCleared ? '/login?status=password-changed' : '/login?status=password-session-warning');
}

async function clearMatchingBrowserSession(userId: string) {
  try {
    const browser = await serverClient();
    if (!browser) return true;
    const { data } = await browser.auth.getClaims();
    if (data?.claims.sub !== userId) return true;
    const { error } = await browser.auth.signOut({ scope: 'local' });
    return !error;
  } catch {
    return false;
  }
}

async function revokeSessions(client: NonNullable<ReturnType<typeof isolatedAuthClient>>) {
  try {
    const { error } = await client.auth.signOut({ scope: 'global' });
    return !error;
  } catch {
    return false;
  }
}
