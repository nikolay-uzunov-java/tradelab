import { describe, expect, it } from 'vitest';
import { calculateTrade, type ExitDraft } from './trades';
import { comparisonIds, dailyBacktesting, readProject, shiftTestingDay, testingDay } from './backtesting';
import { displayMetric } from './analytics/dashboard-display';
import type { JournalSnapshot } from './analytics/types';

function target(rr: string, outcome = 'tp', allocation = '100', actual_r = ''): ExitDraft {
  return { planned_rr: rr, outcome, allocation_pct: allocation, actual_r, take_profit_price: '' };
}

function plan(overrides: Record<string, string> = {}) {
  const values = {
    name: 'Manual breakout', strategy_id: '00000000-0000-4000-8000-000000000311', strategy_version: '1',
    initial_balance: '1000', risk_mode: 'fixed', risk_value: '50', instrument: 'TEST/USD',
    higher_timeframe: '4h', lower_timeframe: '5m', target_count: '1', tp1_planned_rr: '3.7', ...overrides,
  };
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return form;
}

describe('Backtesting contracts', () => {
  it('validates explicit project models and stable date windows', () => {
    expect(readProject(plan(), true)).toMatchObject({ initial_balance: '1000.00', direction: null, risk_mode: 'fixed', risk_value: '50',
      date_from: null, date_to: null, rule_ids: [], targets: [{ allocation_pct: '100', planned_rr: '3.7' }] });
    const invalid: Record<string, string>[] = [
      { name: ' ' }, { risk_value: '50.001' }, { initial_balance: '49.99' }, { risk_mode: 'percentage', risk_value: '101' },
      { date_from: '2025-02-29' }, { date_from: '2025-01-03', date_to: '2025-01-02' },
      { target_count: '2', tp1_allocation_pct: '50', tp2_allocation_pct: '49.9999', tp2_planned_rr: '5' },
    ];
    for (const values of invalid) expect(() => readProject(plan(values), true)).toThrow();
  });

  it('stores the exact fixed amount when its descriptive percentage repeats', () => {
    const metricsFor = (exits: ExitDraft[], fees = '0') => calculateTrade({
      balance_before: '1092.50', risk_pct: '', fixed_risk_amount: '50', fees, commissions: '0', exits,
    });
    for (const [exits, pnl] of [
      [[target('3.7')], '185.00'],
      [[target('3', 'sl')], '-50.00'],
      [[target('3.7', 'tp', '50'), target('4', 'be', '50')], '92.50'],
      [[target('2', 'tp', '50'), target('3', 'tp', '50')], '125.00'],
      [[target('2', 'custom', '30', '-0.25'), target('3', 'custom', '70', '1.50')], '48.75'],
    ] as const) {
      const result = metricsFor([...exits]);
      expect(result.metrics).toMatchObject({ net_pnl: pnl, risk_amount: '50' });
      expect(result.input.fixed_risk_amount).toBe('50');
    }
    expect(metricsFor([target('3', 'be')], '5').metrics.net_pnl).toBe('-5.00');
  });

  it('retains full percentage precision and rounds after costs', () => {
    const base = { fees: '0', commissions: '0', risk_pct: '5' };
    expect(calculateTrade({ ...base, balance_before: '1000', exits: [target('3')] }).metrics).toMatchObject({
      risk_amount: '50', net_pnl: '150.00', balance_after: '1150.00',
    });
    expect(calculateTrade({ ...base, balance_before: '1150', exits: [target('3', 'sl')] }).metrics).toMatchObject({
      risk_amount: '57.5', net_pnl: '-57.50', balance_after: '1092.50',
    });
    expect(calculateTrade({ ...base, balance_before: '1092.50', fees: '2', commissions: '1',
      exits: [target('2', 'tp', '50'), target('4', 'be', '50')] }).metrics).toMatchObject({
      risk_amount: '54.625', gross_r: '1', net_pnl: '51.63', net_r: '0.945171624714', return_pct: '4.72585812357',
      balance_after: '1144.13',
    });
  });

  it('handles zero denominators and rejects negative, excessive and over-precision risk', () => {
    const base = { balance_before: '0', risk_pct: '', fixed_risk_amount: '0', fees: '1', commissions: '0', exits: [target('3')] };
    expect(calculateTrade(base).metrics).toMatchObject({ net_pnl: '-1.00', net_r: null, return_pct: null });
    for (const values of [
      { balance_before: '-1' }, { fixed_risk_amount: '0.001' }, { fixed_risk_amount: '1' },
      { fixed_risk_amount: '10000000000000000.00', balance_before: '9999999999999999.99' },
    ]) expect(() => calculateTrade({ ...base, ...values })).toThrow();
    expect(calculateTrade({ ...base, balance_before: '9999999999999999.99', fixed_risk_amount: '9999999999999999.99',
      fees: '0' }).metrics.risk_amount).toBe('9999999999999999.99');
  });

  it('navigates historical UTC dates and validates selected comparison IDs', () => {
    const now = new Date('2025-01-07T01:00Z');
    expect(testingDay(undefined, '2024-02-29', now)).toBe('2024-02-29');
    expect(testingDay('2024-01-01', '2025-01-01', now)).toBe('2024-01-01');
    expect(shiftTestingDay('2024-03-01', -1)).toBe('2024-02-29');
    expect(shiftTestingDay('1000-01-01', -1)).toBeNull();
    expect(() => testingDay('2025-01-08', undefined, now)).toThrow();
    const id = '00000000-0000-4000-8000-000000000321';
    expect(comparisonIds({ account: id })).toEqual([id]);
    expect(() => comparisonIds({ account: [id, id] })).toThrow();
  });

  it('reconciles daily positions and preserves metric states', () => {
    const snapshot: JournalSnapshot = {
      account_types: ['backtesting'], use_exit_time: false, versions: [],
      trades: ['125.00', '-50.00', '0.00'].map((net_pnl, i) => ({
        id: String(i), account_type: 'backtesting', strategy_id: 'test', strategy_version: 1, instrument: 'TEST',
        trade_date: i < 2 ? '2025-01-01' : '2025-01-02', created_at: '2026-01-01', exit_at: null,
        direction: 'long', session_name: 'London', higher_timeframe: '4h', lower_timeframe: '5m',
        duration_minutes: 0, net_pnl, net_r: null, gross_r: '0', planned_rr: '3',
        return_pct: null, fees: '0', commissions: '0', settled: true, rule_ids: [], targets: [],
      })),
    };
    const result = dailyBacktesting(snapshot, 0, '2025-01-01');
    expect(result.rows.map(({ date, metrics }) => [date, metrics.trades, metrics.netPnl]))
      .toEqual([['2025-01-02', 1, '0.00'], ['2025-01-01', 2, '75.00']]);
    expect(result.selected?.netRExpectancy).toMatchObject({ state: 'undefined', eligible: 0 });
    expect(displayMetric(result.selected!.netRExpectancy, 'r')).toBe('Undefined');
  });
});
