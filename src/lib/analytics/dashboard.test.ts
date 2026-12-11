import { describe, expect, it } from 'vitest';
import { referenceA } from './reference-fixtures';
import { composeDashboardJournal, recentJournalTrades } from './dashboard';
import { buildChartSeries, chartCoordinates, displayMetric, metricValue } from './dashboard-display';
import { dashboardHref, dashboardPeriod, readDashboardQuery, type DashboardOptions } from './dashboard-query';
import type { AnalyticsTrade, JournalSnapshot } from './types';

const account = '00000000-0000-4000-8000-000000000101';
const strategy = '00000000-0000-4000-8000-000000000102';
const options: DashboardOptions = {
  accounts: [{ id: account, name: 'Test USD', account_type: 'personal', current_balance: '1000.00' }],
  strategies: [{ id: strategy, name: 'Versioned', archived: true, current_version: 3 }],
};

describe('Overview URL and scope', () => {
  const now = new Date('2024-03-01T00:02:00Z');

  it.each([
    ['today', '2024-03-01'], ['week', '2024-02-24'], ['month30', '2024-02-01'],
    ['month', '2024-03-01'], ['year', '2024-01-01'],
  ] as const)('uses inclusive UTC boundaries for %s', (preset, from) => {
    expect(dashboardPeriod(preset, undefined, undefined, now)).toEqual({ date_from: from, date_to: '2024-03-01' });
  });

  it('auto-selects a single owned account and requires a scope for multiple accounts', () => {
    expect(readDashboardQuery({}, options).scope).toEqual({ accountId: account });
    const multiple = { ...options, accounts: [...options.accounts, { ...options.accounts[0], id: strategy }] };
    expect(readDashboardQuery({}, multiple).scope).toBeUndefined();
    expect(readDashboardQuery({ account: 'types', types: ['backtesting', 'personal'] }, multiple).scope)
      .toEqual({ accountTypes: ['personal', 'backtesting'] });
  });

  it.each([
    { account: strategy }, { account, types: 'demo' }, { account: 'types', types: ['demo', 'demo'] },
    { account: 'types', types: 'live' }, { account: ['types', account] }, { strategy: account },
    { strategy, version: '4' }, { version: '1' }, { direction: 'sell' }, { settlement: 'closed' },
    { period: 'custom', from: '2024-02-31', to: '2024-03-01' }, { instrument: 'a'.repeat(81) },
    { period: 'custom', from: '2024-03-01', to: '2024-02-29' },
  ])('rejects invalid input %j', (params) => expect(() => readDashboardQuery(params, options)).toThrow());

  it('preserves exact versions and pins resolved UTC dates in links to the journal', () => {
    const query = readDashboardQuery({ account, strategy, version: '2', period: 'week', settlement: 'legacy_unsettled',
      htf: '1M', instrument: 'BTC/USD' }, options, now);
    expect(query.filters).toMatchObject({ strategy_id: strategy, strategy_version: 2, htf: '1M' });
    expect(query.tradeFilters).toBe(true);
    const url = new URL(dashboardHref(query, { journal: true, page: 2 }), 'https://example.test');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      overview: '1', account, strategy, version: '2', period: 'custom', from: '2024-02-24', to: '2024-03-01',
      settlement: 'legacy_unsettled', htf: '1M', instrument: 'BTC/USD', page: '2',
    });
  });
});

function trade(value: number, index: number): AnalyticsTrade {
  return {
    id: 'trade-' + index, account_type: 'personal', strategy_id: strategy, strategy_version: index < 3 ? 1 : 2,
    trade_date: '2025-01-01', created_at: '2025-01-01T00:00:00Z', exit_at: null,
    instrument: 'BTC/USD', direction: 'long', session_name: 'London', higher_timeframe: '1D', lower_timeframe: '1h',
    duration_minutes: 1445, net_pnl: String(value), net_r: '1', gross_r: '1', planned_rr: '2', return_pct: '1.50',
    fees: '0', commissions: '0', settled: index !== 0, rule_ids: [], targets: [{ position: 1, outcome: 'tp' }],
  };
}

function snapshot(trades: AnalyticsTrade[]): JournalSnapshot {
  return {
    trades, account_types: ['personal'], use_exit_time: false,
    versions: [{ strategy_id: strategy, version: 1, name: 'Historical', rules: [] },
      { strategy_id: strategy, version: 2, name: 'Renamed', rules: [] }],
  };
}

describe('Dashboard report composition and display', () => {
  it('uses the independent reference trades for summary, bounded rows and historical labels', () => {
    const source = snapshot(referenceA.map(trade));
    const report = composeDashboardJournal(source, 'Reference');
    expect(report.metrics).toMatchObject({ wins: 4, losses: 5, zero: 1, netPnl: '450.00',
      averageWin: { value: '175.00' }, averageLoss: { value: '-50.00' }, payoffRatio: { value: '3.5' } });
    expect(report.recent.trades).toHaveLength(8);
    expect(report.recent.trades[0]).toMatchObject({ id: 'trade-9', strategy: 'Renamed' });
    expect(report.recent.trades.at(-1)).toMatchObject({ id: 'trade-2', strategy: 'Historical' });
    expect(recentJournalTrades(source, 8, 8).trades.map(({ id }) => id)).toEqual(['trade-1', 'trade-0']);
    expect(report.strategies.rows[0]).toMatchObject({ name: 'Renamed', version: 2, versions: 2, eligible: 10 });
    expect(report.settlement).toEqual({ settled: 9, legacyUnsettled: 1 });
  });

  it('keeps bounded chart output and full-series drawdown details', () => {
    const result = composeDashboardJournal(snapshot(Array.from({ length: 600 }, (_, i) => trade(i === 123 ? -500 : 1, i))));
    const [chart] = buildChartSeries(result, null);
    expect(chart.points).toHaveLength(240);
    expect(chart.pointCount).toBe(601);
    expect(chart.points[0]).toEqual({ at: null, value: '0.00' });
    expect(Object.keys(chart.points[1])).toEqual(['at', 'value']);
    expect(result.journal.drawdownUsd.maximum).toMatchObject({ amount: '500.00', trough: { id: 'trade-123' } });
  });

  it('formats exact amounts and separates genuine zero, undefined, unavailable and no losses', () => {
    expect(metricValue('100199.94995', 'usd', true)).toBe('+$100,199.95');
    expect(metricValue('0', 'usd', true)).toBe('$0.00');
    expect(metricValue('-1', 'percent', true)).toBe('-1.00%');
    expect(metricValue('-0.000001', 'percent', true)).toBe('-1.00e-6%');
    expect(metricValue('1505', 'duration')).toBe('1d 1h 5m');
    expect(displayMetric({ state: 'value', eligible: 1, value: '0' }, 'number')).toBe('0.00');
    expect(displayMetric({ state: 'undefined', eligible: 0, reason: 'denominator' }, 'percent')).toBe('Undefined');
    expect(displayMetric({ state: 'unavailable', eligible: 0, reason: 'error' }, 'percent')).toBe('Unavailable');
    expect(displayMetric({ state: 'unbounded', eligible: 1, reason: 'no_losses' }, 'number')).toBe('No losses');
  });

  it('normalizes extreme index points safely without changing series order', () => {
    const [journal] = buildChartSeries(composeDashboardJournal(snapshot([trade(1, 0)])), null);
    const chart = { ...journal, unit: 'index' as const, points: [{ at: null, value: '1' },
      { at: '2025-10-01', value: '1e500' }, { at: '2025-01-01', value: '1e499' }] };
    expect(chartCoordinates(chart)?.values).toEqual([0, 1, 0.1]);
    expect(metricValue('1e500', 'index')).toBe('1.00e+500×');
  });
});