import { PasswordForm } from '@/app/(auth)/password-form';
import { BackupPanel } from './backup-panel';
import { RestorePanel } from './restore-panel';

export default function Settings() {
  return (
    <>
      <header className="page-heading"><h1>Settings</h1></header>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <section className="panel">
          <h2 className="mb-3">Change password</h2>
          <p className="muted mb-4">After saving, sign in again with your new password.</p>
          <PasswordForm mode="change" />
        </section>
        <BackupPanel />
        <RestorePanel />
      </div>
    </>
  );
}
