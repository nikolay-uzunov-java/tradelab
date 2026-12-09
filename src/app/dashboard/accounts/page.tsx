import type { Account } from '@/lib/accounts';
import { requireUser } from '@/lib/supabase/server';
import { AccountForm } from './account-form';

export default async function Accounts() {
  const client = await requireUser();
  const { data, error } = await client.from('trading_account_details')
    .select('id,name,account_type,currency,initial_balance,current_balance,default_risk_pct')
    .order('created_at', { ascending: false }).returns<Account[]>();

  return (
    <>
      <header className="page-heading"><h1>Accounts</h1><p className="muted">Balances and default risk in USD</p></header>
      {error ? <p role="alert">Accounts could not be loaded. Verify the database setup and try again.</p> : (
        <div className="account-grid">
          <section className="panel">
            <h2 className="mb-4">New account</h2>
            <AccountForm />
          </section>
          {data?.map((account) => (
            <section className="panel" key={account.id}>
              <h2 className="mb-4 break-words">{account.name}</h2>
              <AccountForm account={account} />
            </section>
          ))}
        </div>
      )}
    </>
  );
}
