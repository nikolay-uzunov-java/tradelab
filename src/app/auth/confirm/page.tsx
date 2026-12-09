import Link from 'next/link';
import { confirmEmail } from './actions';

export const dynamic = 'force-dynamic';

export default async function ConfirmEmail({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string | string[]; type?: string | string[] }>;
}) {
  const { token_hash: tokenHash, type } = await searchParams;
  const valid = type === 'email' && typeof tokenHash === 'string' && /^[a-zA-Z0-9_-]{1,512}$/.test(tokenHash);

  return (
    <main className="auth-page">
      <section className="panel auth-card">
        <h1>Confirm your email</h1>
        {valid ? (
          <form action={confirmEmail}>
            <input type="hidden" name="token_hash" value={tokenHash} />
            <button type="submit">Confirm email</button>
          </form>
        ) : <p role="alert">Open the confirmation link from your signup email.</p>}
        <Link href="/login">Return to sign in</Link>
      </section>
    </main>
  );
}
