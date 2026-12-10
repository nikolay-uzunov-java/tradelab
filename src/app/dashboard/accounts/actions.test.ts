import { beforeEach, expect, it, vi } from 'vitest';

const { requireUser, from, rpc, update, eq, select, single, redirect, revalidatePath } = vi.hoisted(() => ({
  requireUser: vi.fn(), from: vi.fn(), rpc: vi.fn(), update: vi.fn(),
  eq: vi.fn(), select: vi.fn(), single: vi.fn(), redirect: vi.fn(), revalidatePath: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({ requireUser }));
vi.mock('next/cache', () => ({ revalidatePath }));
vi.mock('next/navigation', () => ({ redirect }));
import { saveAccount, saveMovement } from './actions';

const id = '00000000-0000-4000-8000-000000000001';
const initial = { message: '' };

function form(values: Record<string, string> = {}) {
  const data = new FormData();
  for (const [field, value] of Object.entries({
    name: 'Test', account_type: 'demo', initial_balance: '100.005',
    current_balance: '95.00', default_risk_pct: '2.500000000000', ...values,
  })) data.set(field, value);
  return data;
}

beforeEach(() => {
  vi.resetAllMocks();
  requireUser.mockResolvedValue({ from, rpc });
  from.mockReturnValue({ update });
  rpc.mockResolvedValue({ data: id, error: null });
  update.mockReturnValue({ eq });
  eq.mockReturnValue({ select });
  select.mockReturnValue({ single });
  single.mockResolvedValue({ data: { id }, error: null });
});

it('creates an account and opening entry with exact USD and risk strings', async () => {
  expect(await saveAccount(null, id, initial, form())).toMatchObject({ message: 'Account created.', success: true });
  expect(rpc).toHaveBeenCalledWith('create_ledger_account', {
    p_id: id, p_name: 'Test', p_type: 'demo', p_opening: '100.01', p_risk: '2.5',
  });
  expect(from).not.toHaveBeenCalled();
});

it('preserves submitted values and provides feedback on edit validation errors', async () => {
  const result = await saveAccount(id, id, initial, form({ default_risk_pct: '101' }));
  expect(result.message).toContain('risk from 0 to 100');
  expect(result.values).toMatchObject({ name: 'Test', default_risk_pct: '101' });
  expect(update).not.toHaveBeenCalled();
});

it('keeps database errors private and updates only account metadata', async () => {
  single.mockResolvedValueOnce({ data: null, error: { message: 'private database details' } });
  expect((await saveAccount(id, id, initial, form())).message)
    .toBe('Could not save this account. Check your access and try again.');
  expect(revalidatePath).not.toHaveBeenCalled();
  expect(await saveAccount(id, id, initial, form())).toMatchObject({ message: 'Changes saved.', success: true });
  expect(update).toHaveBeenCalledWith({ name: 'Test', account_type: 'demo', default_risk_pct: '2.5' });
  expect(eq).toHaveBeenCalledWith('id', id);
  expect(revalidatePath).toHaveBeenCalledWith('/dashboard/accounts');
});

it('requires confirmed adjustments and reports insufficient funds without leaking database messages', async () => {
  expect((await saveMovement(id, id, initial, form({ movement_type: 'adjustment', amount: '-1', reason: 'Audit' }))).message)
    .toContain('confirm the balance adjustment');
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ data: null, error: { code: 'TL007', message: 'Private' } });
  const withdrawal = form({ movement_type: 'withdrawal', amount: '20' });
  expect((await saveMovement(id, id, initial, withdrawal)).message).toContain('too low');
  expect(redirect).not.toHaveBeenCalled();
  expect(rpc).toHaveBeenCalledWith('record_account_movement', {
    p_account: id, p_request: id, p_type: 'withdrawal', p_amount: '20.00', p_date: null, p_reason: null, p_confirmed: false,
  });
  await saveMovement(id, id, initial, withdrawal);
  expect(redirect).toHaveBeenCalledWith('/dashboard/accounts/' + id + '?saved=1');
});
