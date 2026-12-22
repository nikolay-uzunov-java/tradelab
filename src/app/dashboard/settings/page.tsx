import { PasswordForm } from '@/app/(auth)/password-form';
import { BackupPanel } from './backup-panel';
import { RestorePanel } from './restore-panel';
import { LegacyPanel } from './legacy-panel';

import { readDashboardContext } from '@/lib/analytics/dashboard-server';
import { CsvPanel } from './csv-panel';

export default async function Settings() {
  const csv = await readDashboardContext({});
  return (
    <>
      <header className="page-heading"><h1>Settings</h1></header>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <section className="panel">
          <h2 className="mb-3">Change password</h2>
          <p className="muted mb-4">After saving, sign in again with your new password.</p>
          <PasswordForm mode="change" />
        </section>
        <BackupPanel>
          {csv.state === 'value' ? <CsvPanel accounts={csv.options.accounts.map(({id,name,account_type})=>({
            id, name: csv.projects.get(id)?.name ?? name, account_type,
          }))} strategies={csv.options.strategies}/> : <p role="alert">CSV options unavailable. Refresh to retry.</p>}
        </BackupPanel>
        <RestorePanel />
        <LegacyPanel />
      </div>
    </>
  );
}
