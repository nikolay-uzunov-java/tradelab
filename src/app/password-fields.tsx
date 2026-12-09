'use client';

import { useId, useState } from 'react';

export function PasswordField({ name, label, newPassword = false, hint }: {
  name: string; label: string; newPassword?: boolean; hint?: string;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className="form-grid gap-1">
      <label htmlFor={id}>{label}</label>
      <div className="password-field">
        <input id={id} name={name} type={visible ? 'text' : 'password'}
          autoComplete={newPassword ? 'new-password' : 'current-password'}
          aria-describedby={hint} maxLength={72} required />
        <button type="button" className="secondary" aria-controls={id}
          aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
          onClick={() => setVisible(!visible)}>{visible ? 'Hide' : 'Show'}</button>
      </div>
    </div>
  );
}

export function NewPasswordFields({ label = 'New password' }: { label?: string }) {
  const hint = useId();
  return (
    <>
      <PasswordField name="password" label={label} newPassword hint={hint} />
      <p className="muted text-sm" id={hint}>Use at least 12 characters and at most 72 UTF-8 bytes.</p>
      <PasswordField name="confirm_password" label="Confirm password" newPassword />
    </>
  );
}
