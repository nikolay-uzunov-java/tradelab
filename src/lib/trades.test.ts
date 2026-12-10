import { expect, it } from 'vitest';
import { calculateTrade, readTrade, type ExitDraft } from './trades';

function exit(allocation_pct: string, planned_rr: string, outcome = 'tp', actual_r = ''): ExitDraft {
  return { allocation_pct, planned_rr, outcome, actual_r, take_profit_price: '' };
}

function metrics(exits: ExitDraft[], fees = '0', balance = '1000', risk = '5', commissions = '0') {
  return calculateTrade({ balance_before: balance, risk_pct: risk, fees, commissions, exits }).metrics;
}

it.each([
  [[exit('100', '3')], '150.00'],
  [[exit('100', '3', 'sl')], '-50.00'],
  [[exit('100', '3', 'be')], '0.00'],
  [[exit('50', '2.5'), exit('50', '5.5')], '200.00'],
  [[exit('50', '2.5'), exit('50', '5.5', 'sl')], '37.50'],
  [[exit('50', '3.7'), exit('50', '8', 'be')], '92.50'],
  [[exit('50', '3.7'), exit('50', '8', 'sl')], '67.50'],
] satisfies [ExitDraft[], string][])('computes journal example %#', (exits, expected) => {
  expect(metrics(exits).net_pnl).toBe(expected);
});

it('keeps planned and realized R separate and deducts both cost fields', () => {
  expect(metrics([exit('50', '2.5'), exit('50', '5.5')], '2', '1000', '5', '1.25')).toMatchObject({
    risk_amount: '50', planned_rr: '4', gross_r: '4', gross_pnl: '200.00', net_pnl: '196.75',
    net_r: '3.935', return_pct: '19.675', balance_after: '1196.75',
  });
  expect(metrics([exit('100', '3', 'tp', '2.75')])).toMatchObject({ planned_rr: '3', gross_r: '2.75' });
});

it('keeps precise unusual allocations and signed custom outcomes', () => {
  expect(metrics([exit('33.333333333333', '2', 'custom', '-0.25'), exit('66.666666666667', '4')]))
    .toMatchObject({ gross_r: '2.5833333333333475', planned_rr: '3.33333333333334', net_pnl: '129.17' });
});

it('rounds gross and net independently without rounding intermediate risk or gross', () => {
  expect(metrics([exit('100', '1')], '0.01', '1', '0.5')).toMatchObject({
    risk_amount: '0.005', gross_pnl: '0.01', net_pnl: '-0.01', balance_after: '0.99', net_r: '-2',
  });
  expect(metrics([exit('100', '1', 'sl')], '0', '1', '0.5').net_pnl).toBe('-0.01');
});

it('returns undefined ratios for zero denominators but includes fees', () => {
  expect(metrics([exit('100', '3')], '1', '0', '5')).toMatchObject({
    risk_amount: '0', net_pnl: '-1.00', balance_after: '-1.00', net_r: null, return_pct: null,
  });
  expect(metrics([exit('100', '3')], '1', '100', '0')).toMatchObject({ net_r: null, return_pct: '-1' });
});

it('keeps large and very small decimal values exact', () => {
  expect(metrics([exit('100', '1')], '0', '9999999999999999.99', '100').net_pnl).toBe('9999999999999999.99');
  expect(metrics([exit('100', '1')], '0.01', '0.01', '0.000000000001').net_r).toBe('-100000000000000');
});

it.each(['Infinity', 'NaN', '1e3', '10000000000000000', '0.001', '-1'])('rejects invalid balances %s', (value) => {
  expect(() => metrics([exit('100', '1')], '0', value)).toThrow('Balance before trade');
});

it('rejects nonexact allocations and unsupported custom R', () => {
  expect(() => metrics([exit('50', '1'), exit('49.999999999999', '1')])).toThrow('exactly 100');
  expect(() => metrics([exit('100', '2', 'custom', '10000')])).toThrow('realized R');
  expect(() => metrics([exit('100', '2', 'tp', '-1')])).toThrow('realized R');
});

const account = '00000000-0000-4000-8000-000000000001';
const strategy = '00000000-0000-4000-8000-000000000002';
const rule = '00000000-0000-4000-8000-000000000003';

function entry() {
  const values = new FormData();
  for (const [key, value] of Object.entries({
    account_id: account, strategy_id: strategy, strategy_version: '1', direction: 'short',
    instrument: 'ETH/USDT', trade_date: '2026-12-10', session_name: 'London', outcome_label: 'Custom label',
    higher_timeframe: '4h', lower_timeframe: '3m', duration_days: '0', duration_hours: '0', duration_minutes: '5',
    entry_at: '2026-12-10T09:00', exit_at: '2026-12-10T09:05',
    balance_before: '1000.00', risk_pct: '5', fees: '0', commissions: '0',
    target_count: '1', tp1_outcome: 'tp', tp1_planned_rr: '3', tp2_planned_rr: 'ignored',
  })) values.set(key, value);
  values.append('rule_id', rule);
  values.append('rule_id', rule);
  return values;
}

it('records exact version and rule set, UTC timestamps, and ignores inactive targets', () => {
  expect(readTrade(entry())).toMatchObject({
    strategy_version: 1, rule_ids: [rule], entry_at: '2026-12-10T09:00:00Z',
    outcome_label: 'Custom label', exits: [{ allocation_pct: '100', planned_rr: '3' }],
  });
  expect(readTrade(entry()).exits).toHaveLength(1);
});

it('rejects invalid timezone inputs, dates and mismatched or negative duration', () => {
  for (const [field, value] of [
    ['entry_at', '2026-12-10T09:00+02:00'], ['trade_date', '2026-02-31'],
    ['exit_at', '2026-12-10T08:59'], ['duration_minutes', '-5'], ['duration_hours', '1'],
  ]) {
    const form = entry();
    form.set(field, value);
    expect(() => readTrade(form)).toThrow();
  }
});
