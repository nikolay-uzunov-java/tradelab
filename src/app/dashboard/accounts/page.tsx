import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { accountsPath, type AccountSummary } from '@/lib/ledger';
import { requireUser } from '@/lib/supabase/server';
import { AccountForm } from './account-form';
import { AccountTotals } from './account-totals';

export default async function Accounts() {
  const client = await requireUser();
  const { data, error } = await client.rpc('account_ledger_summary');
  const accounts = data as AccountSummary[] | null;

  return (
    <>
      <header className="page-heading"><h1>Accounts</h1><p className="muted">Balances and default risk in USD</p></header>
      {error ? <p role="alert">Accounts could not be loaded. Verify the database setup and try again.</p> : (
        <>
          <section className="panel mb-4 max-w-xl">
            <h2 className="mb-4">New account</h2>
            <AccountForm requestId={randomUUID()} />
          </section>
          <div className="strategy-list">
            {accounts?.map((account) => (
              <section className="panel form-grid" key={account.id}>
                <h2 className="break-words">{account.name}</h2>
                <AccountTotals account={account} />
                <div className="strategy-toolbar">
                  <Link href={accountsPath + '/' + account.id}>Financial history</Link>
                  <Link href={accountsPath + '/' + account.id + '?movement=deposit#record-movement'}>Deposit</Link>
                  <Link href={accountsPath + '/' + account.id + '?movement=withdrawal#record-movement'}>Withdraw</Link>
                  <Link href={accountsPath + '/' + account.id + '?movement=adjustment#record-movement'}>Adjust balance</Link>
                </div>
                <details>
                  <summary className="cursor-pointer">Edit account settings</summary>
                  <div className="mt-3"><AccountForm account={account} requestId={account.id} /></div>
                </details>
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}
