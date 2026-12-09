import Link from 'next/link';
import { isEmailToken } from '@/lib/auth-input';
import { PasswordForm } from '../password-form';

export const dynamic = 'force-dynamic';

export default async function ResetPassword({ searchParams }: {
  searchParams: Promise<{ token_hash?: string | string[]; type?: string | string[] }>;
}) {
  const { token_hash: tokenHash, type } = await searchParams;
  return (
    <main className="auth-page">
      <section className="panel auth-card">
        <h1>Reset password</h1>
        {type === 'recovery' && isEmailToken(tokenHash) ? <PasswordForm mode="reset" tokenHash={tokenHash} /> :
          <p role="alert">Open the link from your password reset email.</p>}
        <Link href="/forgot-password">Request a new link</Link>
        <Link href="/login">Return to sign in</Link>
      </section>
    </main>
  );
}
