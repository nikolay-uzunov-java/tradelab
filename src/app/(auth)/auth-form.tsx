import Link from 'next/link';
import { supabaseConfig } from '@/lib/supabase/config';
import { authenticate } from './actions';

const messages: Record<string, string> = {
  configuration: 'Add your Supabase configuration to enable authentication.',
  invalid: 'Check your email address and password length.',
  failed: 'Authentication failed. Check your details and confirm your email before signing in.',
  'check-email': 'Check your inbox for the confirmation link.',
  'confirmation-failed': 'The confirmation link is invalid or expired.',
};

export function AuthForm({ register = false, status }: { register?: boolean; status?: string }) {
  const configured = Boolean(supabaseConfig());
  const message = status && Object.hasOwn(messages, status) ? messages[status] : null;
  return (
    <main className="auth-page">
      <section className="panel auth-card">
        <Link className="brand" href="/">TradeLab</Link>
        <h1>{register ? 'Create your account' : 'Sign in'}</h1>
        {!configured && <p role="status">{messages.configuration}</p>}
        {message && (configured || status !== 'configuration') && <p role="status">{message}</p>}
        <form action={authenticate} className="form-grid">
          <input type="hidden" name="mode" value={register ? 'register' : 'login'} />
          <label>Email <input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
          <label>Password
            <input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'}
              minLength={register ? 12 : undefined} maxLength={72} required />
          </label>
          {register && <p className="muted text-sm">Use at least 12 characters and at most 72 UTF-8 bytes.</p>}
          <button disabled={!configured}>{register ? 'Create account' : 'Sign in'}</button>
        </form>
        <Link href={register ? '/login' : '/register'}>{register ? 'Sign in instead' : 'Create an account'}</Link>
      </section>
    </main>
  );
}
