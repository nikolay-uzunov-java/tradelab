export type Portion = { allocation_pct: string; planned_rr: string; outcome: 'tp' | 'sl' | 'be' | 'custom'; actual_r?: string };

export const portion = (allocation_pct: string, planned_rr: string, outcome: Portion['outcome'] = 'tp', actual_r?: string): Portion =>
  ({ allocation_pct, planned_rr, outcome, actual_r });

export const financialCases = [
  { title: 'Single TP 3R', exits: [portion('100', '3')], expected: '150.00', display: '+$150.00' },
  { title: 'Full stop', exits: [portion('100', '3', 'sl')], expected: '-50.00', display: '-$50.00' },
  { title: 'Full break even', exits: [portion('100', '3', 'be')], expected: '0.00', display: '$0.00' },
  { title: 'Two take profits', exits: [portion('50', '2.5'), portion('50', '5.5')], expected: '200.00', display: '+$200.00' },
  { title: 'TP and stop', exits: [portion('50', '2.5'), portion('50', '5.5', 'sl')], expected: '37.50', display: '+$37.50' },
  { title: 'TP and break even', exits: [portion('50', '3.7'), portion('50', '5.5', 'be')], expected: '92.50', display: '+$92.50' },
  { title: 'Higher TP and stop', exits: [portion('50', '3.7'), portion('50', '5.5', 'sl')], expected: '67.50', display: '+$67.50' },
  { title: 'TP and custom 1.5R', exits: [portion('50', '2.5'), portion('50', '5.5', 'custom', '1.5')], expected: '100.00', display: '+$100.00' },
  { title: 'Fees and commissions', exits: [portion('50', '2.5'), portion('50', '5.5')], fees: '2', commissions: '1.25', expected: '196.75', display: '+$196.75' },
  { title: 'Historical balance', exits: [portion('100', '3')], balance: '1250.75', expected: '187.61', display: '+$187.61' },
  { title: 'Half-cent boundary', exits: [portion('100', '1')], balance: '1', risk: '0.5', fees: '0.01', expected: '-0.01', display: '-$0.01' },
  { title: 'Asymmetric precision', exits: [portion('33.333333333333', '2', 'custom', '-0.25'), portion('66.666666666667', '4')], expected: '129.17', display: '+$129.17' },
  { title: 'Zero denominator', exits: [portion('100', '3')], balance: '0', fees: '1', expected: '-1.00', display: '-$1.00' },
];

export function tradeInput(accountId: string, strategyId: string, overrides: Record<string, unknown> = {}) {
  return {
    account_id: accountId, strategy_id: strategyId, strategy_version: 1,
    rule_ids: [], instrument: 'ETH/USDT', direction: 'long', trade_date: '2026-12-10', session_name: 'London',
    outcome_label: 'Journal test', higher_timeframe: '4h', lower_timeframe: '3m',
    duration_days: 0, duration_hours: 0, duration_minutes: 5,
    entry_at: '2026-12-10T09:00:00Z', exit_at: '2026-12-10T09:05:00Z',
    entry_price: '0.000000000001', stop_price: '0.000000000002',
    balance_before: '1000', risk_pct: '5', fees: '0', commissions: '0',
    exits: [portion('100', '3')], ...overrides,
  };
}
