import type { Account } from './accounts';
import { decimal } from './finance';

export const accountsPath = '/dashboard/accounts';

export const movementNames = {
  opening: 'Opening balance', migration_adjustment: 'Migration adjustment',
  deposit: 'Deposit', withdrawal: 'Withdrawal', adjustment: 'Balance adjustment',
  trade_settlement: 'Trade settlement', trade_correction: 'Trade correction',
  trade_delete: 'Trade deletion reversal', trade_restore: 'Trade restoration',
  trade_move_out: 'Trade transfer reversal', trade_move_in: 'Trade transfer settlement',
  legacy_settlement: 'Legacy trade settlement',
} as const;

export const manualMovements = ['deposit', 'withdrawal', 'adjustment'] as const;
export type ManualMovement = (typeof manualMovements)[number];

export type AccountSummary = Account & {
  deposits: string; withdrawals: string; trading: string; migration: string; adjustments: string;
  ledger_balance: string; reconciled: boolean;
};

export type LedgerMovement = {
  id: string; sequence: string; movement_type: keyof typeof movementNames; amount: string;
  balance_before: string; balance_after: string; recorded_at: string; effective_date: string | null;
  reason: string | null; trade_id: string | null; trade_revision: number | null;
};

export function ledgerDate(value: unknown) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) throw new Error('Enter a valid effective date.');
  const date = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error('Enter a valid effective date.');
  }
  return value;
}

export function readMovement(form: FormData) {
  const operation = form.get('movement_type');
  const raw = form.get('amount');
  const memo = form.get('reason') ?? '';
  if (!manualMovements.some((kind) => kind === operation) || typeof raw !== 'string' || typeof memo !== 'string') {
    throw new Error('Choose a movement and enter a USD amount.');
  }
  const type = operation as ManualMovement;
  const amount = decimal(raw.trim());
  if (amount.isZero() || amount.decimalPlaces() > 2 || amount.abs().gte('10000000000000000') ||
      (type !== 'adjustment' && amount.lt(0))) {
    throw new Error('Enter a valid non-zero USD amount with at most two decimal places. Deposits and withdrawals must be positive.');
  }
  const reason = memo.replace(/^[\s\u0085]+|[\s\u0085]+$/g, '') || null;
  if (reason && ([...reason].length > 500 || reason.includes('\0'))) throw new Error('Use a reason of at most 500 characters.');
  if (type === 'adjustment' && (!reason || form.get('confirmed') !== 'on')) {
    throw new Error('Enter a reason and confirm the balance adjustment.');
  }
  return { type, amount: amount.toFixed(2), date: ledgerDate(form.get('effective_date')), reason };
}
