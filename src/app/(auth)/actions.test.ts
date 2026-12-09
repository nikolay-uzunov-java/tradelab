import { beforeEach, expect, it, vi } from 'vitest';

const { auth, serverClient, requireUser } = vi.hoisted(() => ({
  auth: { signUp: vi.fn(), signInWithPassword: vi.fn(), signOut: vi.fn() },
  serverClient: vi.fn(), requireUser: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({ serverClient, requireUser }));
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(url); } }));

import { authenticate, signOut } from './actions';

function credentials(password = 'valid-test-password', confirmation = password) {
  const data = new FormData();
  data.set('email', 'member@example.test');
  data.set('password', password);
  data.set('confirm_password', confirmation);
  return data;
}

beforeEach(() => {
  vi.resetAllMocks();
  serverClient.mockResolvedValue({ auth });
  requireUser.mockResolvedValue({ auth });
});

it.each([['short', 'short'], ['valid-test-password', 'different'], ['🔐'.repeat(19), '🔐'.repeat(19)]])(
  'rejects invalid new passwords before signup', async (password, confirmation) => {
    expect((await authenticate(true, { message: '' }, credentials(password, confirmation))).success).toBeUndefined();
    expect(auth.signUp).not.toHaveBeenCalled();
  },
);

it('uses the same registration response for successful and account-specific provider outcomes', async () => {
  auth.signUp.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { code: 'user_already_exists' } });
  const result = await authenticate(true, { message: '' }, credentials());
  expect(result.success).toBe(true);
  expect(await authenticate(true, { message: '' }, credentials())).toEqual(result);
});

it('does not reveal login errors and redirects only to the dashboard on success', async () => {
  auth.signInWithPassword.mockResolvedValueOnce({ error: { message: 'private details' } }).mockResolvedValueOnce({ error: null });
  expect((await authenticate(false, { message: '' }, credentials())).message).not.toContain('private details');
  await expect(authenticate(false, { message: '' }, credentials())).rejects.toThrow('/dashboard');
});

it('signs out the verified browser session', async () => {
  auth.signOut.mockResolvedValue({ error: null });
  await expect(signOut()).rejects.toThrow('/login');
  expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
});
