import { PasswordForm } from '@/app/(auth)/password-form';

export default function Settings() {
  return (
    <>
      <header className="page-heading"><h1>Settings</h1></header>
      <section className="panel max-w-lg">
        <h2 className="mb-3">Change password</h2>
        <p className="muted mb-4">After saving, sign in again with your new password.</p>
        <PasswordForm mode="change" />
      </section>
    </>
  );
}
