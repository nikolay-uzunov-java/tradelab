'use client';

import { useActionState } from 'react';
import { Feedback, SubmitButton, useSubmitGuard } from '@/app/form-feedback';
import { accountTypes, formatRisk, type Account } from '@/lib/accounts';
import { saveAccount } from './actions';

export function AccountForm({ account, requestId }: { account?: Account; requestId: string }) {
  const [state, action, pending] = useActionState(saveAccount.bind(null, account?.id ?? null, requestId), { message: '' });
  const guard = useSubmitGuard(pending);
  const values = state.values ?? account;

  return (
    <form action={action} onSubmit={guard} className="form-grid" aria-busy={pending}>
      <label>Account name <input name="name" defaultValue={values?.name} maxLength={80} required /></label>
      <label>Account type
        <select name="account_type" defaultValue={values?.account_type ?? 'personal'}>
          {Object.entries(accountTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      {!account && <label>Initial balance (USD)
        <input name="initial_balance" defaultValue={state.values?.initial_balance} inputMode="decimal" maxLength={40} required />
      </label>}
      <label>Default risk (%)
        <input name="default_risk_pct" defaultValue={formatRisk(values?.default_risk_pct ?? '1')} inputMode="decimal" maxLength={40} required />
      </label>
      <SubmitButton label={account ? 'Save changes' : 'Create account'} busy="Saving…" />
      <Feedback feedback={state} />
    </form>
  );
}
