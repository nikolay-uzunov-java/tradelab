import { describe, expect, it } from 'vitest';
import { formatRisk, readAccountSettings, readOpeningBalance } from './accounts';

function form(values: Record<string, string> = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    name: ' Main ', account_type: 'prop_firm', initial_balance: '100199.94995',
    default_risk_pct: '0.123456789012', ...values,
  })) data.set(key, value);
  return data;
}

const readAccount = (data: FormData) => ({ ...readAccountSettings(data), initial_balance: readOpeningBalance(data) });

describe('account inputs', () => {
  it('rounds balances and preserves default risk and currency-independent input', () => {
    expect(readAccount(form())).toEqual({
      name: 'Main', account_type: 'prop_firm', initial_balance: '100199.95',
      default_risk_pct: '0.123456789012',
    });
  });
  it('supports the 100% risk boundary and ignores submitted balance fields during edits', () => {
    expect(readAccountSettings(form({ initial_balance: '-5', current_balance: '-5.005', default_risk_pct: '100' })))
      .toEqual({ name: 'Main', account_type: 'prop_firm', default_risk_pct: '100' });
  });
  it('requires an opening balance for creation', () => {
    expect(() => readOpeningBalance(form({ initial_balance: '' }))).toThrow();
  });

  it('rejects file uploads in account text fields', () => {
    const data = form();
    data.set('name', new Blob(['fixture']));
    expect(() => readAccount(data)).toThrow();
  });

  it.each<Record<string, string>>([
    { name: ' \t\u00a0' }, { account_type: '__proto__' }, { initial_balance: '-0.001' },
    { initial_balance: '9999999999999999.995' }, { default_risk_pct: '0.0000000000001' },
    { default_risk_pct: '101' },
  ])('rejects invalid input %j', (values) => expect(() => readAccount(form(values))).toThrow());
});

it.each([
  ['5.000000000000', '5'],
  ['2.500000000000', '2.5'],
  ['1.000000000000', '1'],
  ['0.000000000001', '0.000000000001'],
  ['0.123456789012', '0.123456789012'],
  ['100', '100'],
])('formats risk %s as %s without rounding', (value, expected) => {
  expect(formatRisk(value)).toBe(expected);
});