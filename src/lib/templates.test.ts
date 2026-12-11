import { expect, it } from 'vitest';
import { matchVersionRules, readTemplate, templateFilters } from './templates';
import { calculateRisk, readTrade, type TradeStrategy } from './trades';

const account = '00000000-0000-4000-8000-000000000001';
const strategy = '00000000-0000-4000-8000-000000000002';
const rule = '00000000-0000-4000-8000-000000000003';

function draft(patch: Record<string, string> = {}) {
  const values = new FormData();
  for (const [field, value] of Object.entries({
    template_name: '  Reversal  ', template_description: '  Setup  ', account_id: account, strategy_id: strategy,
    strategy_version: '3', direction: 'short', instrument: 'ETH/USDT', session_name: 'London',
    higher_timeframe: '1D', lower_timeframe: '7m', risk_pct: '5.123456789012', target_count: '1', tp1_planned_rr: '3.2',
    trade_date: '2026-12-10', outcome_label: 'Win', balance_before: '1000', fees: '2', commissions: '1.50',
    notes: 'Trade notes', entry_price: '100', stop_price: '90', tp1_take_profit_price: '130', tp1_actual_r: '3.3',
    duration_days: '0', duration_hours: '0', duration_minutes: '5', ...patch,
  })) values.set(field, value);
  values.append('rule_id', rule);
  values.append('rule_id', rule);
  return values;
}

it('normalizes only reusable input fields and accepts a plan with no actual outcomes', () => {
  expect(readTemplate(draft())).toEqual({
    name: 'Reversal', description: 'Setup', account_id: account, strategy_id: strategy, strategy_version: 3,
    direction: 'short', instrument: 'ETH/USDT', session_name: 'London', higher_timeframe: '1D', lower_timeframe: '7m',
    risk_pct: '5.123456789012', rule_ids: [rule], targets: [{ allocation_pct: '100', planned_rr: '3.2' }],
  });
  expect(() => readTrade(draft())).toThrow('Choose an actual exit result for TP1');
});

it('calculates refreshed monetary risk with the journal utility before choosing outcomes', () => {
  expect(calculateRisk('1500.00', '5').risk.toFixed(2)).toBe('75.00');
});

it('rejects invalid plans and preserves exact two-target allocations', () => {
  const halves = { target_count: '2', tp1_allocation_pct: '33.333333333333', tp2_allocation_pct: '66.666666666667', tp2_planned_rr: '2.5' };
  expect(readTemplate(draft(halves)).targets.map((target) => target.allocation_pct)).toEqual([
    '33.333333333333', '66.666666666667',
  ]);
  expect(() => readTemplate(draft({ ...halves, tp2_allocation_pct: '66.666666666666' }))).toThrow('exactly 100%');
  expect(() => readTemplate(draft({ risk_pct: '101' }))).toThrow('between 0 and 100');
  expect(() => readTemplate(draft({ template_name: ' \u00a0' }))).toThrow('Template name');
});

it('matches only stable rule identities and reports removed, changed and new unselected rules', () => {
  const original: TradeStrategy = { id: strategy, name: 'Setup', archived: true, current_version: 4, version: 3, versions: [4, 3], rules: [
    { id: rule, name: 'Old name', description: null }, { id: account, name: 'Removed', description: null },
  ] };
  expect(matchVersionRules(original, { ...original, version: 4, rules: [
    { id: strategy, name: 'New', description: null }, { id: rule, name: 'Renamed', description: null },
  ] }, [rule, account])).toEqual({ selected: [rule], removed: ['Removed'], changed: ['Renamed'], added: ['New'] });
});

it('normalizes template query parameters and uses deterministic pagination offsets', () => {
  expect(templateFilters({ page: '2', q: ' BTC ', account, strategy: ['invalid'], sort: 'unsupported' }))
    .toMatchObject({ page: 2, offset: 30, q: 'BTC', account, strategy: '', sort: 'updated' });
});