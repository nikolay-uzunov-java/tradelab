'use client';

import { useActionState } from 'react';
import { Feedback, SubmitButton, useSubmitGuard } from '@/app/form-feedback';
import { settleLegacyTrade } from '../actions';

export function LegacySettlement({ id, revision, request }: { id: string; revision: number; request: string }) {
  const [feedback, action, pending] = useActionState(settleLegacyTrade.bind(null, id, revision, request), { message: '' });
  const guard = useSubmitGuard(pending);
  return (
    <form action={action} onSubmit={guard} className="panel form-grid" aria-busy={pending}>
      <h2>Settle legacy trade</h2>
      <p>Settling adds this trade’s net P&amp;L to the current account balance.</p>
      <label className="journal-rule">
        <input type="checkbox" name="confirmed" required />
        <span>I confirm this P&amp;L has not already been included in the account balance.</span>
      </label>
      <SubmitButton label="Settle legacy trade" busy="Settling…" />
      <Feedback feedback={feedback} />
    </form>
  );
}
