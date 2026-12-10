'use client';

import { useActionState, type FormEvent } from 'react';
import { Feedback, useSubmitGuard } from '@/app/form-feedback';
import { manageStrategy } from './actions';

export function ManageStrategy({ id, duplicateId, version, archived, current }: {
  id: string; duplicateId: string; version: number; archived: boolean; current: boolean;
}) {
  const [feedback, action, pending] = useActionState(manageStrategy.bind(null, id, version, duplicateId), { message: '' });
  const guard = useSubmitGuard(pending);
  function confirm(event: FormEvent<HTMLFormElement>) {
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    if (submitter instanceof HTMLButtonElement && submitter.value === 'archive' &&
        !window.confirm('Archive this strategy? Its version history will remain available.')) {
      event.preventDefault();
      return;
    }
    guard(event);
  }

  return (
    <form action={action} onSubmit={confirm} aria-busy={pending} className="form-grid">
      <div className="strategy-toolbar">
        <ManageButton label="Duplicate strategy" value="duplicate" pending={pending} />
        {current && <ManageButton label={archived ? 'Restore strategy' : 'Archive strategy'}
          value={archived ? 'restore' : 'archive'} pending={pending} />}
      </div>
      <Feedback feedback={feedback} />
    </form>
  );
}

function ManageButton({ label, value, pending }: { label: string; value: string; pending: boolean }) {
  return <button className="secondary" type="submit" name="operation" value={value}
    disabled={pending}>{pending ? 'Working…' : label}</button>;
}
