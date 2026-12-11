'use client';

import { useActionState } from 'react';
import { Feedback, SubmitButton, useSubmitGuard } from '@/app/form-feedback';
import { deleteTemplate } from './actions';

export function RemoveTemplate({ id, revision, request }: { id: string; revision: number; request: string }) {
  const [feedback, action, pending] = useActionState(
    () => deleteTemplate(id, revision, request), { message: '' },
  );
  const guard = useSubmitGuard(pending);
  return (
    <form action={action} aria-busy={pending} onSubmit={(event) => {
      if (!window.confirm('Delete this template? Saved trades retain their configuration.')) {
        event.preventDefault();
        return;
      }
      guard(event);
    }}>
      <SubmitButton label="Delete" busy="Deleting…" />
      <Feedback feedback={feedback} />
    </form>
  );
}