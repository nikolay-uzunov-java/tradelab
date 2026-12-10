import { decimal, roundUsd } from './finance';

export const accountTypes = {
  personal: 'Personal',
  demo: 'Demo',
  backtesting: 'Backtesting',
  prop_firm: 'Prop Firm',
} as const;

export function readAccountSettings(form: FormData) {
  const field = (name: string) => {
    const value = form.get(name);
    if (value !== null && typeof value !== 'string') throw new Error('Enter text values for account details.');
    return (value ?? '').trim();
  };
  const name = field('name');
  const accountType = field('account_type');
  if (!name || name.includes(String.fromCharCode(0)) || [...name].length > 80) throw new Error('Enter an account name of up to 80 characters.');
  if (!Object.hasOwn(accountTypes, accountType)) throw new Error('Choose an account type.');

  const risk = readBalance(field('default_risk_pct'), 'default risk');
  if (risk.lt(0) || risk.gt(100) || risk.decimalPlaces() > 12) {
    throw new Error('Enter risk from 0 to 100 with up to 12 decimal places.');
  }

  return {
    name,
    account_type: accountType as keyof typeof accountTypes,
    default_risk_pct: risk.toFixed(),
  };
}

export function readOpeningBalance(form: FormData) {
  const raw = form.get('initial_balance');
  const initial = readBalance(typeof raw === 'string' ? raw.trim() : '', 'initial balance');
  const rounded = roundUsd(initial);
  if (initial.lt(0) || decimal(rounded).gte('10000000000000000')) {
    throw new Error('Enter a nonnegative opening balance within the supported USD range.');
  }
  return rounded;
}

function readBalance(value: string, label: string) {
  try {
    return decimal(value);
  } catch {
    throw new Error('Enter a valid ' + label + ' using a decimal point.');
  }
}

export function formatRisk(value: string) {
  return /^\d+\.\d+$/.test(value) ? value.replace(/0+$/, '').replace(/\.$/, '') : value;
}

export type Account = ReturnType<typeof readAccountSettings> & { id: string; currency: 'USD'; initial_balance: string; current_balance: string };
