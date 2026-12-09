'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { Feedback, SubmitButton, useSubmitGuard } from '@/app/form-feedback';
import { NewPasswordFields, PasswordField } from '@/app/password-fields';
import { authenticate } from './actions';

const messages: Record<string, string> = {
  'confirmation-failed': 'The confirmation link is invalid or expired.',
  'password-reset': 'Your password was reset. Sign in with your new password.',
  'password-changed': 'Your password was changed. Sign in with your new password.',
  'password-session-warning': 'Your password was updated. Sign in again. Some other sessions may continue until they expire.',
};

export function AuthForm({ register = false, status, configured }: {
  register?: boolean; status?: string; configured: boolean;
}) {
  const [feedback, action, pending] = useActionState(authenticate.bind(null, register), { message: '' });
  const message = status && Object.hasOwn(messages, status) ? messages[status] : null;
  const guard = useSubmitGuard(pending);
  return (
    <main className="auth-page">
      <section className="panel auth-card">
        <Link className="brand" href="/">TradeLab</Link>
        <h1>{register ? 'Create your account' : 'Sign in'}</h1>
        {!configured && <p role="status">Add your Supabase configuration to enable authentication.</p>}
        {message && <p role={status === 'confirmation-failed' ? 'alert' : 'status'}>{message}</p>}
        <form action={action} onSubmit={guard} className="form-grid" aria-busy={pending}>
          <label>Email <input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
          {register ? <NewPasswordFields label="Password" /> : <PasswordField name="password" label="Password" />}
          <SubmitButton disabled={!configured} label={register ? 'Create account' : 'Sign in'}
            busy={register ? 'Creating account…' : 'Signing in…'} />
        </form>
        <Feedback feedback={feedback} />
        {!register && <Link href="/forgot-password">Forgot password?</Link>}
        <Link href={register ? '/login' : '/register'}>{register ? 'Sign in instead' : 'Create an account'}</Link>
      </section>
    </main>
  );
}
