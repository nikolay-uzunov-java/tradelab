import Link from 'next/link';
import { SubmitButton } from '@/app/form-feedback';
import { isEmailToken } from '@/lib/auth-input';
import { confirmEmail } from './actions';

export const dynamic = 'force-dynamic';

export default async function ConfirmEmail({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string | string[]; type?: string | string[] }>;
}) {
  const { token_hash: tokenHash, type } = await searchParams;
  const valid = type === 'email' && isEmailToken(tokenHash);

  return (
    <main className="auth-page">
      <section className="panel auth-card">
        <h1>Confirm your email</h1>
        {valid ? (
          <form action={confirmEmail}>
            <input type="hidden" name="token_hash" value={tokenHash} />
            <SubmitButton label="Confirm email" busy="Confirming…" />
          </form>
        ) : <p role="alert">Open the confirmation link from your signup email.</p>}
        <Link href="/login">Return to sign in</Link>
      </section>
    </main>
  );
}
