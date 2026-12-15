import { describe, it, expect } from 'vitest';
import { composeAdvancedAnalytics } from './advanced-analysis';
import { readAdvancedQuery, advancedSearch } from './advanced-query';
import { compareTimeframes, durationBand, durationStatistics, fixedMinutes, netBand, rrBand, targetStatistics } from './advanced-statistics';
import { dashboardPeriod, readDashboardQuery } from './dashboard-query';
import { displayMetric } from './dashboard-display';
import type { AnalyticsTrade, AnalyticsTarget, JournalSnapshot } from './types';
import type { JournalParams } from '../journal-query';

const strategy = '00000000-0000-4000-8000-000000000100';
const a = '00000000-0000-4000-8000-000000000101';
const b = '00000000-0000-4000-8000-000000000102';
const c = '00000000-0000-4000-8000-000000000103';

function target(position: number, planned: string, outcome: AnalyticsTarget['outcome'], realized: string, allocation = '100'): AnalyticsTarget {
  return { position, planned_rr: planned, outcome, realized_r: realized, allocation_pct: allocation };
}

function trade(i: number, overrides: Partial<AnalyticsTrade> = {}): AnalyticsTrade {
  return {
    id: '00000000-0000-4000-8000-' + String(i).padStart(12, '0'), account_type: 'demo',
    strategy_id: strategy, strategy_version: i <= 3 ? 1 : 2, trade_date: '2025-01-01',
    created_at: '2025-01-01T12:00:00Z', exit_at: null, instrument: 'BTCUSDT', direction: 'long',
    session_name: 'London', higher_timeframe: '4h', lower_timeframe: '5m', duration_minutes: 30,
    net_pnl: '150', net_r: '3', gross_r: '3', planned_rr: '3', return_pct: '15', fees: '0',
    commissions: '0', settled: i !== 2, rule_ids: [], targets: [target(1, '3', 'tp', '3')], ...overrides,
  };
}

const eth = { instrument: 'ETHUSDT', direction: 'short', session_name: 'New York', higher_timeframe: '1h', lower_timeframe: '1m' } as const;
const fixture: JournalSnapshot = {
  account_types: ['demo'], use_exit_time: false,
  versions: [
    { strategy_id: strategy, version: 1, name: 'Research', rules: [{ id: a, name: 'A', description: null }, { id: b, name: 'B', description: null }] },
    { strategy_id: strategy, version: 2, name: 'Research revised', rules: [{ id: a, name: 'A renamed', description: null }, { id: c, name: 'C', description: null }] },
  ],
  trades: [
    trade(1, { rule_ids: [b, a] }),
    trade(2, { duration_minutes: 15, rule_ids: [a], net_pnl: '-50', net_r: '-1', gross_r: '-1', return_pct: '-5',
      targets: [target(1, '3', 'sl', '-1')] }),
    trade(3, { ...eth, duration_minutes: 60, rule_ids: [b], targets: [target(1, '2', 'tp', '2', '50'), target(2, '4', 'tp', '4', '50')] }),
    trade(4, { ...eth, duration_minutes: 120, rule_ids: [a, c], net_pnl: '50', net_r: '1', gross_r: '1', return_pct: '5',
      targets: [target(1, '2', 'tp', '2', '50'), target(2, '4', 'be', '0', '50')] }),
    trade(5, { direction: 'short', duration_minutes: 5, rule_ids: [c], net_pnl: '-5', net_r: '-0.1', gross_r: '0', return_pct: '-0.5', fees: '5',
      targets: [target(1, '3', 'be', '0')] }),
    trade(6, { instrument: 'SOLUSDT', session_name: 'Asia', higher_timeframe: '1h', duration_minutes: 0,
      net_pnl: '0', net_r: '0', gross_r: '0', planned_rr: '2', return_pct: '0', targets: [target(1, '2', 'be', '0')] }),
  ],
};

function groups(params: JournalParams, snapshot = fixture) {
  const report = composeAdvancedAnalytics(snapshot, readAdvancedQuery(params), { strategy });
  if (report.kind !== 'groups') throw Error('Expected groups.');
  return report;
}

function totals(rows: ReturnType<typeof groups>['rows']) {
  return Object.fromEntries(rows.map((row) => [row.title, [row.eligible, row.metrics.netPnl]]));
}

describe('Advanced Analytics financial reference', () => {
  it('uses shared journal metrics and authoritative net position results', () => {
    const report = composeAdvancedAnalytics(fixture, readAdvancedQuery({}));
    if (report.kind !== 'overview') throw Error('Expected overview.');
    const { metrics } = report.baseline;
    expect(metrics).toMatchObject({
      trades: 6, wins: 3, losses: 2, zero: 1, netPnl: '295.00', positiveNetPnl: '350.00', absoluteNegativeNetPnl: '55.00',
      winRatePct: { value: '50', eligible: 6 }, usdExpectancy: { value: '49.17', eligible: 6 },
      averageTradeReturnPct: { value: '4.9166666666666666666666666666667', eligible: 6 }, fees: '5.00',
      profitFactor: { value: '6.3636363636363636363636363636364', eligible: 6 },
      netRExpectancy: { value: '0.98333333333333333333333333333333', eligible: 6 },
      averagePlannedRr: { value: '2.8333333333333333333333333333333', eligible: 6 },
    });
    expect(report.baseline.settlement).toEqual({ settled: 5, legacyUnsettled: 1 });
    expect(displayMetric(metrics.profitFactor, 'number')).toBe('6.36');
    expect(displayMetric(metrics.netRExpectancy, 'r')).toBe('0.98 R');
  });

  it('partitions timeframes, instruments, directions, sessions and planned RR independently', () => {
    expect(totals(groups({ view: 'timeframes' }).rows)).toEqual({ '4h + 5m': [3, '95.00'], '1h + 1m': [2, '200.00'], '1h + 5m': [1, '0.00'] });
    expect(totals(groups({ view: 'instruments' }).rows)).toEqual({ BTCUSDT: [3, '95.00'], ETHUSDT: [2, '200.00'], SOLUSDT: [1, '0.00'] });
    expect(totals(groups({ view: 'direction' }).rows)).toEqual({ Long: [3, '100.00'], Short: [3, '195.00'] });
    expect(totals(groups({ view: 'sessions' }).rows)).toEqual({ London: [3, '95.00'], 'New York': [2, '200.00'], Asia: [1, '0.00'] });
    expect(totals(groups({ view: 'rr' }).rows)).toEqual({ '3 to <4': [5, '295.00'], '2 to <3': [1, '0.00'] });
    expect(totals(groups({ view: 'targets' }).rows)).toEqual({ 'Single target': [4, '95.00'], 'Multiple targets': [2, '200.00'] });
    expect(totals(groups({ view: 'targets', mode: 'outcomes' }).rows)).toMatchObject({
      'TP1 TP / TP2 TP': [1, '150.00'], 'TP1 TP / TP2 BE': [1, '50.00'], 'TP1 BE': [2, '-5.00'],
    });
  });

  it('keeps unobserved heatmap cells apart from observed zero and pages distinct axes', () => {
    const map = groups({ view: 'timeframes', heat: 'pnl' }).heatmap!;
    expect(map.rows.labels).toEqual(['1h', '4h']);
    expect(map.columns.labels).toEqual(['1m', '5m']);
    expect(map.cells).toMatchObject([
      [{ count: 2, metric: { value: '200.00' } }, { count: 1, metric: { value: '0.00' } }],
      [null, { count: 3, metric: { value: '95.00' } }],
    ]);
    const custom = [...Array(32)].map((_, i) => trade(i, { higher_timeframe: 'Custom ' + i }));
    const bounded = groups({ view: 'timeframes', hpage: '2' }, { ...fixture, trades: custom });
    expect(bounded.heatmap?.rows).toMatchObject({ total: 32 });
    expect(bounded.heatmap?.rows.labels).toHaveLength(8);
    expect(bounded.rows).toHaveLength(10);
    expect(JSON.stringify(bounded)).not.toContain('rule_ids');
  });

  it('reports exact slot denominators, conditional TP2 and allocation-weighted gross R', () => {
    const detail = targetStatistics(fixture.trades);
    expect(detail).toMatchObject({ conditionalHits: 1, conditionalRate: { value: '50', eligible: 2 } });
    expect(detail.targets).toMatchObject([
      { position: 1, eligible: 6, counts: { tp: 3, sl: 1, be: 2, custom: 0 }, hitRate: { value: '50' } },
      { position: 2, eligible: 2, counts: { tp: 1, sl: 0, be: 1, custom: 0 }, hitRate: { value: '50' },
        planned: { value: '4' }, realized: { value: '2' }, allocation: { value: '50' }, weighted: { value: '1' } },
    ]);
    const custom = trade(1, { targets: [target(1, '2', 'custom', '1.25', '30'), target(2, '7', 'tp', '5.5', '70')] });
    expect(targetStatistics([custom])).toMatchObject({ conditionalRate: { state: 'undefined', eligible: 0 },
      targets: [{ counts: { tp: 0, custom: 1 }, weighted: { value: '0.375' } }, { weighted: { value: '3.85' }, planned: { value: '7' } }] });
    expect(targetStatistics([trade(1, { targets: [{ position: 1, outcome: 'tp' }] })]).targets[0].planned.state).toBe('unavailable');
  });

  it('includes zero duration in overall and excludes it separately from approximate candles', () => {
    expect(durationStatistics(fixture.trades)).toMatchObject({
      all: { value: '38.333333333333333333333333333333', eligible: 6 },
      positive: { value: '46', eligible: 5 }, wins: { value: '70', eligible: 3 }, losses: { value: '10', eligible: 2 },
      min: { value: '0' }, median: { value: '22.5' }, max: { value: '120' },
      ltf: { average: { value: '38', eligible: 5 }, excludedUnknown: 0, excludedZero: 1 },
    });
    const uncommon = [trade(1, { lower_timeframe: '1M' }), trade(2, { lower_timeframe: 'Custom' }),
      trade(3, { lower_timeframe: '1m', duration_minutes: 1 }), trade(4, { lower_timeframe: '1M', duration_minutes: 0 })];
    expect(durationStatistics(uncommon).ltf).toMatchObject({ average: { value: '1', eligible: 1 }, excludedUnknown: 2, excludedZero: 1 });
  });
});

describe('Advanced scopes and edges', () => {
  it('assigns exact decimal boundaries and retains case-sensitive and custom labels', () => {
    expect(['0.999999999999', '1', '1.999999999999999999', '2', '3', '4', '5', '5.999999999999', '6'].map(rrBand))
      .toEqual([0, 1, 1, 2, 3, 4, 5, 5, 6]);
    expect([0, 1, 4, 5, 14, 15, 29, 30, 59, 60, 239, 240, 1439, 1440, 4319, 4320].map(durationBand))
      .toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8]);
    expect(['-1.0001', '-1', '-0.0001', '0', '0.0001', '1', '2', null].map(netBand)).toEqual([0, 1, 1, 2, 3, 4, 5, 6]);
    expect(['1M', '1m', '1h', '60m', '1D', '4h', 'D', ' custom '].map(fixedMinutes)).toEqual([null, 1, 60, 60, 1440, 240, null, null]);
    expect(['60m', '1M', '1m', '1h', 'Custom'].sort(compareTimeframes)).toEqual(['1m', '1h', '60m', '1M', 'Custom']);
    const symbols = ['BTCUSDT', 'BTCUSD', 'BTC/USD', 'BTC-USD', ' btc/usd '];
    expect(groups({ view: 'instruments' }, { ...fixture, trades: symbols.map((instrument, index) => trade(index, { instrument })) })
      .observedGroups).toBe(4);
  });

  it('keeps missing net R, no-loss, all-loss and empty results explicit', () => {
    const sample = [trade(1, { net_r: null, return_pct: null }), fixture.trades[1], fixture.trades[5]];
    const report = groups({ view: 'rr', mode: 'net_band', rank: 'profit' }, { ...fixture, trades: sample });
    expect(report.rows.map((row) => [row.title, row.metrics.profitFactor.state])).toEqual([
      ['Undefined net R', 'unbounded'], ['−1 to <0 R', 'value'], ['0 R', 'undefined'],
    ]);
    expect(report.rows[0].metrics.netRExpectancy).toMatchObject({ state: 'undefined', eligible: 0 });
    expect(report.rows[1].metrics.profitFactor).toMatchObject({ state: 'value', value: '0' });
    expect(groups({ view: 'targets' }, { ...fixture, trades: [] })).toMatchObject({
      observedGroups: 0, rows: [], targets: { conditionalRate: { state: 'undefined', eligible: 0 } },
    });
  });

  it('reconciles combined partitions, rule membership, ownership and canonical drill-down order', () => {
    const params = { view: 'combined', dim: ['rule_combination', 'htf', 'ltf'], match: 'contains', rule: a };
    const report = groups(params);
    expect(report).toMatchObject({ eligible: 3, scopeCount: 6, matching: { reference: 6, absent: 0, unmatched: 3 }, observedGroups: 3 });
    expect(report.rows.map((row) => row.metrics.netPnl).sort()).toEqual(['-50.00', '150.00', '50.00']);
    const missing = groups({ ...params, rule: b });
    expect(missing.matching).toEqual({ reference: 3, absent: 3, unmatched: 1 });
    expect(groups({ ...params, match: 'exact' }).eligible).toBe(1);
    expect(groups({ ...params, match: 'exact', rule: [] }).eligible).toBe(1);
    expect(groups({ ...params, rule: [] }).eligible).toBe(6);
    const all = groups({ ...params, match: undefined, rule: [] });
    expect(all.rows.reduce((sum, group) => sum + group.eligible, 0)).toBe(6);
    const ordered = groups({ ...params, rule: [a, b] });
    expect(ordered.rows[0].id).toBe(groups({ ...params, rule: [b, a] }).rows[0].id);
    const first = report.rows[0];
    const drill = composeAdvancedAnalytics(fixture, readAdvancedQuery({ ...params, group: first.id }), { strategy });
    expect(drill).toMatchObject({ kind: 'trades', trades: { total: first.eligible } });
    expect(() => composeAdvancedAnalytics(fixture, readAdvancedQuery({ ...params, group: 'f'.repeat(64) }), { strategy })).toThrow(/unavailable/);
    expect(() => composeAdvancedAnalytics(fixture, readAdvancedQuery(params))).toThrow(/owned strategy/);
    expect(() => groups({ ...params, rule: crypto.randomUUID() })).toThrow(/selected rule is unavailable/);
    const renamed = groups({ view: 'combined', dim: ['rule_combination'] }, {
      ...fixture, trades: [fixture.trades[1], { ...fixture.trades[3], rule_ids: [a] }],
    });
    expect(renamed.rows[0]).toMatchObject({ changed: true, versions: [1, 2], title: 'A renamed' });
  });

  it('ranks the complete population before paging and keeps minimum separate from warning threshold', () => {
    const trades = Array.from({ length: 41 }, (_, i) => trade(i, { instrument: i < 31 ? 'Repeated' : 'Symbol ' + i, net_pnl: String(i) }));
    const snapshot = { ...fixture, trades };
    const first = groups({ view: 'instruments', rank: 'pnl' }, snapshot);
    const second = groups({ view: 'instruments', rank: 'pnl', gpage: '2' }, snapshot);
    expect(first.rows.slice(0, 2).map((group) => group.title)).toEqual(['Repeated', 'Symbol 40']);
    expect(second.rows.map((group) => group.title)).toEqual(['Symbol 31']);
    const filtered = groups({ view: 'instruments', min: '2', warning: '32' }, snapshot);
    expect(filtered).toMatchObject({ excludedSmall: 10, eligibleGroups: 1, rows: [{ lowSample: true }] });
    const drill = composeAdvancedAnalytics(snapshot, readAdvancedQuery({ view: 'instruments', group: first.rows[0].id, tpage: '2' }));
    expect(drill).toMatchObject({ kind: 'trades', trades: { total: 31, trades: [{ id: trades[0].id }] } });
  });

  it('validates URL controls, preserves compatible filters and pins drill date windows', () => {
    for (const params of [
      { view: ['rr', 'duration'] }, { view: 'combined', dim: ['timeframes', 'htf'] },
      { view: 'combined', dim: ['rule_combination', 'rule_count'] }, { view: 'combined', dim: ['session', 'session'] },
      { view: 'targets', mode: 'htf' }, { view: 'rr', heat: 'toString' }, { view: 'combined', rule: a },
      { view: 'duration', min: '20001' }, { view: 'overview', group: '1'.repeat(64) },
    ]) expect(() => readAdvancedQuery(params)).toThrow();
    const scope = readDashboardQuery({ account: 'types', types: ['backtesting'], period: 'week', htf: '1M' },
      { accounts: [], strategies: [] }, new Date('2025-01-07T01:00Z'));
    const params = advancedSearch(scope, readAdvancedQuery({ view: 'timeframes', group: '0'.repeat(64) }));
    expect(params.get('period')).toBe('custom');
    expect(params.get('from')).toBe('2025-01-01');
    expect(params.get('to')).toBe('2025-01-07');
    expect(params.get('htf')).toBe('1M');
    expect(dashboardPeriod('week', undefined, undefined, new Date('2025-01-07T01:00Z')).date_from).toBe('2025-01-01');
  });
});
