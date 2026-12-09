import Link from 'next/link';
import { supabaseConfig } from '@/lib/supabase/config';
import { PasswordForm } from '../password-form';

export const dynamic = 'force-dynamic';

export default function ForgotPassword() {
  const configured = Boolean(supabaseConfig());
  return (
    <main className="auth-page">
      <section className="panel auth-card">
        <h1>Forgot password</h1>
        <p>Enter your email address to request a password reset link.</p>
        {!configured && <p role="status">Password recovery is temporarily unavailable.</p>}
        <PasswordForm mode="request" configured={configured} />
        <Link href="/login">Return to sign in</Link>
      </section>
    </main>
  );
}
