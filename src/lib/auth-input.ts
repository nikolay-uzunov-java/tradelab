export type FormFeedback = { message: string; success?: boolean };

export function readEmail(form: FormData) {
  const value = form.get('email');
  const email = typeof value === 'string' ? value.trim() : '';
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export function readPassword(form: FormData, field = 'password') {
  const value = form.get(field);
  return typeof value === 'string' && value.length > 0 && !value.includes('\0') &&
    new TextEncoder().encode(value).length <= 72 ? value : null;
}

export function readNewPassword(form: FormData) {
  const password = readPassword(form);
  if (!password || [...password].length < 12) {
    return { error: 'Use at least 12 characters and at most 72 UTF-8 bytes.' } as const;
  }
  if (password !== form.get('confirm_password')) {
    return { error: 'The passwords do not match.' } as const;
  }
  return { password } as const;
}

export function isEmailToken(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,512}$/.test(value);
}
