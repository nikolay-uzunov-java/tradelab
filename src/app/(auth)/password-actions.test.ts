import { beforeEach, describe, expect, it, vi } from 'vitest';

const { auth, currentAuth, isolatedAuthClient, requireUser, serverClient } = vi.hoisted(() => ({
  auth: {
    resetPasswordForEmail: vi.fn(), verifyOtp: vi.fn(), updateUser: vi.fn(),
    signInWithPassword: vi.fn(), signOut: vi.fn(),
  },
  currentAuth: { getUser: vi.fn(), getClaims: vi.fn(), signOut: vi.fn() },
  isolatedAuthClient: vi.fn(),
  requireUser: vi.fn(),
  serverClient: vi.fn(),
}));

vi.mock('@/lib/supabase/isolated', () => ({ isolatedAuthClient }));
vi.mock('@/lib/supabase/server', () => ({ requireUser, serverClient }));
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(url); } }));

import { changePassword, requestPasswordReset, resetPassword } from './password-actions';

const initialState = { message: '' };
const user = { id: 'verified-user', email: 'account@example.test' };
const session = { user };
const password = 'new-password-123';

function fields(values: Record<string, string> = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    email: user.email, token_hash: 'test-hash', password, confirm_password: password,
    current_password: 'old-password-456', next: 'https://other.example.test', ...values,
  })) form.set(key, value);
  return form;
}

beforeEach(() => {
  vi.resetAllMocks();
  isolatedAuthClient.mockReturnValue({ auth });
  serverClient.mockResolvedValue(null);
  requireUser.mockResolvedValue({ auth: currentAuth });
  currentAuth.getUser.mockResolvedValue({ data: { user }, error: null });
  currentAuth.signOut.mockResolvedValue({ error: null });
  auth.signInWithPassword.mockResolvedValue({ data: { user, session }, error: null });
  auth.verifyOtp.mockResolvedValue({ data: { user, session }, error: null });
  auth.updateUser.mockResolvedValue({ error: null });
  auth.signOut.mockResolvedValue({ error: null });
});

describe('request reset', () => {
  it('handles absent accounts and provider errors with the same response and ignores redirect input', async () => {
    auth.resetPasswordForEmail.mockResolvedValueOnce({ error: null })
      .mockResolvedValueOnce({ error: { message: 'Sensitive provider failure' } })
      .mockRejectedValueOnce(new Error('SMTP failed'));
    const sent = await requestPasswordReset(initialState, fields());
    expect(sent.success).toBe(true);
    expect(await requestPasswordReset(initialState, fields())).toEqual(sent);
    expect(await requestPasswordReset(initialState, fields())).toEqual(sent);
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith(user.email);
  });

  it('rejects invalid email before contacting Supabase', async () => {
    expect(await requestPasswordReset(initialState, fields({ email: 'bad email' })))
      .toEqual({ message: 'Enter a valid email address.' });
    expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });
});

describe('reset password', () => {
  it('validates password confirmation before consuming the token', async () => {
    expect(await resetPassword(initialState, fields({ confirm_password: 'different' })))
      .toEqual({ message: 'The passwords do not match.' });
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });

  it.each(['otp_expired', 'otp_already_used'])('rejects %s without updating the password', async (code) => {
    auth.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error: { code } });
    expect((await resetPassword(initialState, fields())).message).toContain('invalid, expired or already used');
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('requires a recovery session belonging to the verified user', async () => {
    auth.verifyOtp.mockResolvedValue({ data: { user, session: { user: { id: 'other' } } }, error: null });
    await resetPassword(initialState, fields());
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('updates from the isolated recovery session, revokes sessions and uses a fixed redirect', async () => {
    await expect(resetPassword(initialState, fields())).rejects.toThrow('/login?status=password-reset');
    expect(auth.verifyOtp).toHaveBeenCalledWith({ token_hash: 'test-hash', type: 'recovery' });
    expect(auth.updateUser).toHaveBeenCalledWith({ password });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'global' });
    expect(currentAuth.signOut).not.toHaveBeenCalled();
  });

  it('clears an existing browser session for the recovered identity', async () => {
    serverClient.mockResolvedValue({ auth: currentAuth });
    currentAuth.getClaims.mockResolvedValue({ data: { claims: { sub: user.id } } });
    await expect(resetPassword(initialState, fields())).rejects.toThrow('/login?status=password-reset');
    expect(currentAuth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('reports a session cleanup failure without claiming that the password update failed', async () => {
    auth.signOut.mockResolvedValue({ error: new Error('private details') });
    await expect(resetPassword(initialState, fields())).rejects.toThrow('/login?status=password-session-warning');
  });
});

describe('change password', () => {
  it('rejects unauthenticated callers before reauthentication', async () => {
    requireUser.mockRejectedValue(new Error('/login'));
    await expect(changePassword(initialState, fields())).rejects.toThrow('/login');
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it('does not disclose provider errors or change password when current credentials fail', async () => {
    auth.signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error: new Error('private details') });
    expect((await changePassword(initialState, fields())).message).toContain('Could not verify');
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('rejects reauthentication as a different user', async () => {
    auth.signInWithPassword.mockResolvedValue({ data: { user: { id: 'other' }, session }, error: null });
    await changePassword(initialState, fields());
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('reauthenticates the verified identity, updates its password and signs out', async () => {
    await expect(changePassword(initialState, fields())).rejects.toThrow('/login?status=password-changed');
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: user.email, password: 'old-password-456' });
    expect(auth.updateUser).toHaveBeenCalledWith({ password, current_password: 'old-password-456' });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'global' });
    expect(currentAuth.signOut).toHaveBeenCalledWith({ scope: 'local' });
  });
});
