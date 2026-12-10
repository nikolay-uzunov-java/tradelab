'use client';

import { startTransition, useActionState, useState } from 'react';
import { Feedback, useSubmitGuard } from '@/app/form-feedback';
import { manualMovements, movementNames, type ManualMovement } from '@/lib/ledger';
import { saveMovement } from '../actions';

export function MovementForm({ account, requestId, initial }: {
  account: string; requestId: string; initial: ManualMovement;
}) {
  const [type, setType] = useState(initial);
  const [feedback, action, pending] = useActionState(saveMovement.bind(null, account, requestId), { message: '' });
  const guard = useSubmitGuard(pending);
  return (
    <form action={action} aria-busy={pending} className="form-grid" onSubmit={(event) => {
      guard(event);
      if (event.defaultPrevented) return;
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      startTransition(() => action(values));
    }}>
      <fieldset disabled={pending} className="form-grid">
        <div className="journal-fields">
          <label>Movement
            <select name="movement_type" value={type} onChange={(event) => setType(event.target.value as ManualMovement)}>
              {manualMovements.map((value) => <option value={value} key={value}>{movementNames[value]}</option>)}
            </select>
          </label>
          <label>Amount (USD)
            <input name="amount" inputMode="decimal" maxLength={40} required
              placeholder={type === 'adjustment' ? 'Positive or negative' : 'Positive amount'} />
          </label>
          <label>Effective date <input name="effective_date" type="date" min="1000-01-01" max="9999-12-31" /></label>
        </div>
        <label>Reason <textarea name="reason" maxLength={500} required={type === 'adjustment'} rows={2} /></label>
        {type === 'adjustment' && <label className="journal-rule"><input type="checkbox" name="confirmed" required />
          <span>I confirm this change to the recorded account balance.</span>
        </label>}
      </fieldset>
      <button type="submit" disabled={pending}>{pending ? 'Recording…' : 'Record movement'}</button>
      <Feedback feedback={feedback} />
    </form>
  );
}
