import { beforeEach, expect, it, vi } from 'vitest';

const { verifyOtp, serverClient } = vi.hoisted(() => ({
  verifyOtp: vi.fn(),
  serverClient: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({ serverClient }));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => { throw new Error(path); },
}));

import { confirmEmail } from './actions';

beforeEach(() => {
  vi.resetAllMocks();
  serverClient.mockResolvedValue({ auth: { verifyOtp } });
});

it('does not contact Auth when the form has no valid token', async () => {
  const form = new FormData();
  form.set('token_hash', 'invalid token');
  await expect(confirmEmail(form)).rejects.toThrow('/login?status=confirmation-failed');
  expect(serverClient).not.toHaveBeenCalled();
});

it('verifies a signup token and redirects within the application', async () => {
  const form = new FormData();
  form.set('token_hash', 'fixture-hash');
  verifyOtp.mockResolvedValue({ error: null });

  await expect(confirmEmail(form)).rejects.toThrow('/dashboard');
  expect(verifyOtp).toHaveBeenCalledWith({ token_hash: 'fixture-hash', type: 'email' });
});

it('redirects an expired or rejected token to sign in', async () => {
  const form = new FormData();
  form.set('token_hash', 'fixture-hash');
  verifyOtp.mockResolvedValue({ error: new Error('Rejected token') });

  await expect(confirmEmail(form)).rejects.toThrow('/login?status=confirmation-failed');
});
