import { decimal, roundUsd } from './finance';

export const accountTypes = {
  personal: 'Personal',
  demo: 'Demo',
  backtesting: 'Backtesting',
  prop_firm: 'Prop Firm',
} as const;

export function readAccount(form: FormData, editing = false) {
  const field = (name: string) => {
    const value = form.get(name);
    if (value !== null && typeof value !== 'string') throw new Error('Enter text values for account details.');
    return (value ?? '').trim();
  };
  const name = field('name');
  const accountType = field('account_type');
  if (!name || name.includes(String.fromCharCode(0)) || [...name].length > 80) throw new Error('Enter an account name of up to 80 characters.');
  if (!Object.hasOwn(accountTypes, accountType)) throw new Error('Choose an account type.');

  const initial = readBalance(field('initial_balance'), 'initial balance');
  const currentValue = field('current_balance');
  const current = currentValue || editing ? readBalance(currentValue, 'current balance') : initial;
  const risk = readBalance(field('default_risk_pct'), 'default risk');
  const limit = '9999999999999999.99';
  if (initial.lt(0) || decimal(roundUsd(initial)).gt(limit) || decimal(roundUsd(current)).abs().gt(limit)) {
    throw new Error('Enter balances within the supported USD range. Initial balance must be nonnegative.');
  }
  if (risk.lt(0) || risk.gt(100) || risk.decimalPlaces() > 12) {
    throw new Error('Enter risk from 0 to 100 with up to 12 decimal places.');
  }

  return {
    name,
    account_type: accountType as keyof typeof accountTypes,
    initial_balance: roundUsd(initial),
    current_balance: roundUsd(current),
    default_risk_pct: risk.toFixed(),
  };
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

export type Account = ReturnType<typeof readAccount> & { id: string; currency: 'USD' };
