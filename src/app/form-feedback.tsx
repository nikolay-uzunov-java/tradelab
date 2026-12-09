'use client';

import { useEffect, useRef, type FormEvent } from 'react';
import { useFormStatus } from 'react-dom';

export function useSubmitGuard(pending: boolean) {
  const submitting = useRef(false);
  useEffect(() => {
    if (!pending) submitting.current = false;
  }, [pending]);

  return (event: FormEvent<HTMLFormElement>) => {
    if (pending || submitting.current) event.preventDefault();
    else submitting.current = true;
  };
}
import type { FormFeedback } from '@/lib/auth-input';

export function SubmitButton({ label, busy, disabled }: { label: string; busy: string; disabled?: boolean }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={disabled || pending}>{pending ? busy : label}</button>;
}

export function Feedback({ feedback }: { feedback: FormFeedback }) {
  return <p role={feedback.success ? 'status' : 'alert'} aria-atomic="true" hidden={!feedback.message}>{feedback.message}</p>;
}
