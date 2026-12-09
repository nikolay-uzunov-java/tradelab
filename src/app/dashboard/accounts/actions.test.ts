import { beforeEach, expect, it, vi } from 'vitest';

const { requireUser, from, insert, update, eq, select, single, revalidatePath } = vi.hoisted(() => ({
  requireUser: vi.fn(), from: vi.fn(), insert: vi.fn(), update: vi.fn(),
  eq: vi.fn(), select: vi.fn(), single: vi.fn(), revalidatePath: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({ requireUser }));
vi.mock('next/cache', () => ({ revalidatePath }));
import { saveAccount } from './actions';

const id = '00000000-0000-4000-8000-000000000001';
const initial = { message: '' };

function account(values: Record<string, string> = {}) {
  const form = new FormData();
  for (const [field, value] of Object.entries({
    name: 'Test', account_type: 'demo', initial_balance: '100.005',
    current_balance: '', default_risk_pct: '2.500000000000', ...values,
  })) form.set(field, value);
  return form;
}

beforeEach(() => {
  vi.resetAllMocks();
  requireUser.mockResolvedValue({ from });
  from.mockReturnValue({ insert, update });
  insert.mockReturnValue({ select });
  update.mockReturnValue({ eq });
  eq.mockReturnValue({ select });
  select.mockReturnValue({ single });
  single.mockResolvedValue({ data: { id }, error: null });
});

it('creates an account with exact USD and risk strings', async () => {
  expect(await saveAccount(null, initial, account())).toMatchObject({ message: 'Account created.', success: true });
  expect(insert).toHaveBeenCalledWith({
    name: 'Test', account_type: 'demo', initial_balance: '100.01', current_balance: '100.01', default_risk_pct: '2.5',
  });
});

it('preserves submitted values and provides field feedback on edit validation errors', async () => {
  const result = await saveAccount(id, initial, account());
  expect(result.message).toContain('current balance');
  expect(result.values).toMatchObject({ name: 'Test', initial_balance: '100.005' });
  expect(update).not.toHaveBeenCalled();
});

it('keeps database errors private and only reports success after a returned row', async () => {
  single.mockResolvedValueOnce({ data: null, error: { message: 'private database details' } });
  const result = await saveAccount(id, initial, account({ current_balance: '95.00' }));
  expect(result.message).toBe('Could not save this account. Check your access and try again.');
  expect(revalidatePath).not.toHaveBeenCalled();

  expect(await saveAccount(id, initial, account({ current_balance: '95.00' }))).toMatchObject({
    message: 'Changes saved.', success: true, values: { current_balance: '95.00' },
  });
  expect(eq).toHaveBeenCalledWith('id', id);
  expect(revalidatePath).toHaveBeenCalledWith('/dashboard/accounts');
});
