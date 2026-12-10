'use client';

import { useActionState } from 'react';
import { Feedback, SubmitButton, useSubmitGuard } from '@/app/form-feedback';
import { changeTradeStatus } from '../actions';

export function TradeStatus({ id, revision, requestId, deleted }: {
  id: string; revision: number; requestId: string; deleted: boolean;
}) {
  const [state, action, pending] = useActionState(
    () => changeTradeStatus(id, revision, !deleted, requestId), { message: '' },
  );
  const guard = useSubmitGuard(pending);
  const label = deleted ? 'Restore trade' : 'Delete trade';

  return (
    <form action={action} onSubmit={(event) => {
      if (!window.confirm(deleted ? 'Restore this trade to the active journal?' : 'Move this trade to Deleted trades? You can restore it later.')) {
        event.preventDefault();
        return;
      }
      guard(event);
    }} className="form-grid" aria-busy={pending}>
      <SubmitButton label={label} busy={deleted ? 'Restoring…' : 'Deleting…'} />
      <Feedback feedback={state} />
    </form>
  );
}
