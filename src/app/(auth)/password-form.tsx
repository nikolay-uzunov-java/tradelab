'use client';

import { useActionState } from 'react';
import { Feedback, SubmitButton, useSubmitGuard } from '@/app/form-feedback';
import { NewPasswordFields, PasswordField } from '@/app/password-fields';
import { changePassword, requestPasswordReset, resetPassword } from './password-actions';

export function PasswordForm({ mode, tokenHash, configured = true }: {
  mode: 'request' | 'reset' | 'change'; tokenHash?: string; configured?: boolean;
}) {
  const actions = { request: requestPasswordReset, reset: resetPassword, change: changePassword };
  const [feedback, action, pending] = useActionState(actions[mode], { message: '' });
  const guard = useSubmitGuard(pending);
  return (
    <form action={action} onSubmit={guard} className="form-grid" aria-busy={pending}>
      {mode === 'request' ? (
        <label>Email <input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      ) : (
        <>
          {mode === 'change' && <PasswordField name="current_password" label="Current password" />}
          {mode === 'reset' && <input type="hidden" name="token_hash" value={tokenHash} />}
          <NewPasswordFields />
        </>
      )}
      <SubmitButton disabled={!configured} label={mode === 'request' ? 'Send reset link' : 'Save new password'}
        busy={mode === 'request' ? 'Sending…' : 'Saving…'} />
      <Feedback feedback={feedback} />
    </form>
  );
}
