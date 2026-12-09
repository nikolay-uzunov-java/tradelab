'use client';

import { useActionState } from 'react';
import { accountTypes, type Account } from '@/lib/accounts';
import { saveAccount } from './actions';

export function AccountForm({ account }: { account?: Account }) {
  const [state, action, pending] = useActionState(saveAccount.bind(null, account?.id ?? null), { message: '' });

  return (
    <form action={action} className="form-grid">
      <label>Account name <input name="name" defaultValue={account?.name} maxLength={80} required /></label>
      <label>Account type
        <select name="account_type" defaultValue={account?.account_type ?? 'personal'}>
          {Object.entries(accountTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <label>Initial balance (USD)
        <input name="initial_balance" defaultValue={account?.initial_balance} inputMode="decimal" maxLength={40} required />
      </label>
      <label>Current balance (USD)
        <input name="current_balance" defaultValue={account?.current_balance} inputMode="decimal" maxLength={40}
          placeholder={account ? undefined : 'Defaults to initial balance'} required={Boolean(account)} />
      </label>
      <label>Default risk (%)
        <input name="default_risk_pct" defaultValue={account?.default_risk_pct ?? '1'} inputMode="decimal" maxLength={40} required />
      </label>
      <button disabled={pending}>{pending ? 'Saving…' : account ? 'Save changes' : 'Create account'}</button>
      {state.message && <p role={state.success ? 'status' : 'alert'}>{state.message}</p>}
    </form>
  );
}
