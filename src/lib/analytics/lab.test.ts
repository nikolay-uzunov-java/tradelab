import { describe, expect, it } from 'vitest';
import { compareRank, composeStrategyLab, definitionDiff, labMetrics, matchCombination, observedDifference,
  rankedMetric, rankObservedGroups } from './lab-analysis';
import { positionSummary, rankingValue, tradingMetrics } from './metrics';
import { retrospectiveJournal } from './series';
import { labReference } from './lab-fixture';
import { describeObservedDifference } from './lab-insights';
import { labHref, readLabQuery } from './lab-query';
import { readDashboardQuery } from './dashboard-query';
import type { AnalyticsTrade, JournalSnapshot } from './types';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const strategy = id(100);
const account = id(101);
const A = id(1), B = id(2), C = id(3);
const keys = { A, B, C };
const rules = [{ id: A, name: 'Liquidity Sweep', description: null }, { id: B, name: 'Volume', description: null },
  { id: C, name: 'Retest', description: null }];
const versions = [
  { strategy_id: strategy, version: 1, name: 'Original', rules: rules.slice(0, 2) },
  { strategy_id: strategy, version: 2, name: 'Updated', rules: [{ ...rules[0], name: 'Sweep confirmation' }, rules[2]] },
];

function trade(index: number, version: number, rule_ids: readonly string[], pnl: number): AnalyticsTrade {
  return {
    id: id(200 + index), account_type: 'demo', strategy_id: strategy, strategy_version: version,
    trade_date: '2025-01-0' + (index % 9 + 1), created_at: '2025-01-01T00:00:00Z', exit_at: null,
    instrument: 'ETH/USD', direction: 'long', session_name: 'London', higher_timeframe: '4h', lower_timeframe: '5m',
    duration_minutes: 9, net_pnl: String(pnl), planned_rr: '2', gross_r: String(pnl / 50),
    net_r: String(pnl / 50), return_pct: String(pnl / 10), fees: '0.00', commissions: '0.00',
    rule_ids, settled: index !== 0, targets: [{ position: 1, outcome: 'custom' }],
  };
}
const fixture: JournalSnapshot = {
  account_types: ['demo'], use_exit_time: false, versions,
  trades: labReference.map(({ version, selections, pnl }, i) => trade(i, version, selections.map((key) => keys[key]), pnl)),
};

function groups(tab: 'combinations' | 'count' | 'versions', extra = {}, source = fixture) {
  const result = composeStrategyLab(source, strategy, readLabQuery({ tab, ...extra }));
  if (result.kind !== 'groups') throw Error('Expected groups.');
  return result;
}

describe('bounded research calculations', () => {
  const mixed = [
    { ...trade(1,1,[A],1), net_pnl:'0.01', planned_rr:'2.00000000000000000000000001',
      net_r:'-0.123456789012', return_pct:null, fees:'0.03' },
    { ...trade(2,1,[],0), net_r:null, return_pct:'0.000000000001', fees:'0.2' },
    { ...trade(3,2,[C],-1), net_pnl:'-0.02', net_r:'0.25', return_pct:'-1.000000000000' },
  ];

  it('matches full metrics for each ranking key including mixed scales and missing denominators', () => {
    for (const trades of [[], mixed, mixed.slice(0,1), mixed.slice(1,2), mixed.slice(2), fixture.trades]) {
      const metrics = labMetrics(trades);
      expect(metrics).toMatchObject(positionSummary(trades));
      for (const key of ['trades','pnl','profit','win','netr','returns','expectancy','rr'] as const) {
        expect(rankingValue(trades, key)).toEqual(rankedMetric(metrics, key));
      }
    }
    expect(tradingMetrics(mixed)).toMatchObject({ netPnl:'-0.01', fees:'0.23',
      averageNetR:{ eligible:2, value:'0.063271605494' },
      averageTradeReturnPct:{ eligible:2, value:'-0.4999999999995' },
      averagePlannedRr:{ value:'2.0000000000000000000000000033333' } });
  });

  it('ranks the complete high-cardinality population with deterministic ties', () => {
    const groups = Array.from({ length: 20000 }, (_, i) => ({ identity:id(20000-i), trades:[mixed[i === 19999 ? 0 : 1]] }));
    const ordered = rankObservedGroups(groups, { sort:'netr', order:'desc' }, false);
    expect(ordered[0].group.identity).toBe(id(1));
    expect(ordered[0].ranking).toMatchObject({ value:'-0.123456789012' });
    expect(ordered[1].ranking.state).toBe('undefined');
    expect(ordered.at(-1)?.group.identity).toBe(id(20000));
  });

  it('keeps unsampled peak and trough through the journal limit', () => {
    const trades = Array.from({length:20000}, (_,i) => trade(i, 1, [], [9,-15,6][i] ?? 0));
    const series = retrospectiveJournal(trades, false);
    expect(series.points).toHaveLength(240);
    expect(series.points.every(point => point.id !== trades[1].id)).toBe(true);
    expect(series.drawdownUsd).toMatchObject({ maximum:{ amount:'15.00', peak:{id:trades[0].id}, trough:{id:trades[1].id} },
      current:{ amount:'9.00' } });
    expect(rankObservedGroups([{identity:'a',trades}],{sort:'drawdown',order:'desc'},false)[0].ranking)
      .toEqual({state:'value',eligible:20000,value:'15.00'});
  });

  it('rejects oversized or repeated URL controls and preserves the last page', () => {
    expect(readLabQuery({tab:'combinations',gpage:'2000',tpage:'667'}).groupPage).toBe(2000);
    expect(readLabQuery({tab:'rules',gpage:'2001'}).groupPage).toBe(2001);
    for (const params of [{gpage:'2001'},{tpage:'668'},{gpage:'9'.repeat(10000)},{rank:['pnl','win']}]) {
      expect(() => readLabQuery(params)).toThrow();
    }
  });
});

describe('independent Strategy Lab fixture', () => {
  it('reconciles journal baseline and disjoint partitions', () => {
    const report = composeStrategyLab(fixture, strategy, readLabQuery({}));
    if (report.kind !== 'overview') throw Error('Expected overview.');
    expect(report.baseline.metrics).toMatchObject({
      trades: 6, wins: 3, losses: 2, zero: 1, winRatePct: { value: '50' },
      positiveNetPnl: '300.00', absoluteNegativeNetPnl: '150.00', netPnl: '150.00',
      profitFactor: { value: '2' }, usdExpectancy: { value: '25.00' },
    });
    expect(report.baseline.settlement).toEqual({ settled: 5, legacyUnsettled: 1 });
    const combos = groups('combinations');
    expect(combos.observedGroups).toBe(6);
    expect(combos.rows.map(({ metrics }) => metrics.netPnl).sort()).toEqual(['-100.00', '-50.00', '0.00', '100.00', '150.00', '50.00']);
    const counts = groups('count');
    expect(counts.rows.map(({ id, metrics }) => [id, metrics.trades, metrics.netPnl]).sort())
      .toEqual([['0', 1, '0.00'], ['1', 3, '-100.00'], ['2', 2, '250.00']]);
    const versioned = groups('versions');
    expect(versioned.rows.map(({ id, metrics }) => [id, metrics.trades, metrics.netPnl, metrics.winRatePct]).sort())
      .toEqual([['1', 4, '100.00', { state: 'value', eligible: 4, value: '50' }],
        ['2', 2, '50.00', { state: 'value', eligible: 2, value: '50' }]]);
    for (const partition of [combos, counts, versioned]) {
      expect(partition.rows.reduce((sum, row) => sum + Number(row.metrics.netPnl), 0)).toBe(150);
    }
  });

  it('distinguishes selected, eligible unselected and historical absence', () => {
    const report = composeStrategyLab(fixture, strategy, readLabQuery({ tab: 'rules' }));
    if (report.kind !== 'rules') throw Error('Expected comparisons.');
    const [a, b, c] = report.rules.groups;
    expect(a).toMatchObject({
      eligible: 6, excludedMissingRule: 0, definitionChanged: true,
      selected: { eligible: 3, metrics: { netPnl: '200.00', wins: 2 } },
      unselected: { eligible: 3, metrics: { netPnl: '-50.00', wins: 1 } },
    });
    expect(b).toMatchObject({
      eligible: 4, excludedMissingRule: 2, selected: { eligible: 2, metrics: { netPnl: '150.00', winRatePct: { value: '100' } } },
      unselected: { eligible: 2, metrics: { netPnl: '-50.00', winRatePct: { value: '0' } } },
    });
    expect(c).toMatchObject({
      eligible: 2, excludedMissingRule: 4, selected: { eligible: 2, metrics: { netPnl: '50.00', winRatePct: { value: '50' } } },
      unselected: { eligible: 0, metrics: { winRatePct: { state: 'undefined' }, usdExpectancy: { state: 'undefined' } } },
    });
    expect(observedDifference(a.selected.metrics.winRatePct, a.unselected.metrics.winRatePct)).toMatchObject({
      delta: expect.stringMatching(/^33\.3333/), observed: 3, reference: 3,
    });
    expect(observedDifference(a.selected.metrics.usdExpectancy, a.unselected.metrics.usdExpectancy)?.delta)
      .toMatch(/^83\.3333/);
    expect(observedDifference(c.selected.metrics.winRatePct, c.unselected.metrics.winRatePct)).toBeNull();
  });

  it('describes the metric and both samples without causal wording', () => {
    const input = {
      name: 'Win rate', unit: 'pp' as const, first: 'selected', second: 'eligible unselected',
      observed: { state: 'value' as const, value: '60', eligible: 5 },
      reference: { state: 'value' as const, value: '40', eligible: 10 },
    };
    expect(describeObservedDifference(input)).toBe(
      'Observed win rate in this scope was 20.00 percentage points higher for selected (n=5) compared with eligible unselected (n=10).',
    );
    expect(describeObservedDifference({ ...input, observed: { state: 'undefined', eligible: 0, reason: 'empty' } }))
      .toBe('Win rate comparison is undefined in this scope (selected n=0, eligible unselected n=10).');
  });

  it('applies exact, contains, empty and missing-version scopes without generating groups', () => {
    const exact = matchCombination(fixture, [A], 'exact');
    expect(exact.matches.map((position) => position.net_pnl)).toEqual(['-50']);
    expect(matchCombination(fixture, [A], 'contains').matches.map((position) => position.net_pnl)).toEqual(['100', '-50', '150']);
    expect(matchCombination(fixture, [A, B], 'exact').matches.map((position) => position.net_pnl)).toEqual(['100']);
    expect(matchCombination(fixture, [B, A], 'exact').matches.map((position) => position.net_pnl)).toEqual(['100']);
    expect(matchCombination(fixture, [B], 'contains')).toMatchObject({ excluded: 2, reference: { length: 4 } });
    expect(matchCombination(fixture, [], 'exact').matches).toHaveLength(1);
    expect(matchCombination(fixture, [], 'contains').matches).toHaveLength(6);
    expect(matchCombination(fixture, [B, C], 'contains').reference).toHaveLength(0);
    expect(definitionDiff(versions[0], versions[1])).toMatchObject({
      added: [{ id: C }], removed: [{ id: B }], changed: [{ before: { id: A }, after: { id: A }, renamed: true }],
    });
  });
});

describe('rankings, output limits and financial states', () => {
  it('ranks the complete population before paging and keeps minimum filtering separate from warnings', () => {
    const trades = Array.from({ length: 22 }, (_, i) => trade(i, 1, [id(301 + i)], i + 1));
    const source = { ...fixture, trades: [...trades, trade(25, 1, trades[0].rule_ids, 0)] };
    const first = groups('combinations', { rank: 'pnl' }, source);
    expect(first.rows).toHaveLength(10);
    expect(first.rows[0].metrics.netPnl).toBe('22.00');
    expect(groups('combinations', { rank: 'pnl', gpage: '2' }, source).rows[0].metrics.netPnl).toBe('12.00');
    const filtered = groups('combinations', { min: '2', warning: '3' }, source);
    expect(filtered).toMatchObject({ excludedSmall: 21, eligibleGroups: 1, rows: [{ eligible: 2, lowSample: true }] });
    expect(groups('combinations', { size: '2' }, source).excludedSize).toBe(22);
  });

  it('reconciles a bounded exact drill-down in canonical reverse order', () => {
    const original = fixture.trades[1];
    const source = { ...fixture, trades: Array.from({ length: 34 }, (_, index) => ({ ...original, id: id(500 + index) })) };
    const [group] = groups('combinations', {}, source).rows;
    const result = composeStrategyLab(source, strategy, readLabQuery({ tab: 'combinations', group: group.id, tpage: '2' }));
    expect(result).toMatchObject({ kind: 'trades', trades: { total: 34, hasNext: false,
      trades: [{ id: id(503) }, { id: id(502) }, { id: id(501) }, { id: id(500) }] } });
  });

  it('handles partial targets, fees and zero risk without reclassifying the authoritative result', () => {
    const metrics = labMetrics([{ ...fixture.trades[0], net_pnl: '-2.00', net_r: null, gross_r: '0',
      fees: '2.00', targets: [{ position: 1, outcome: 'tp' }, { position: 2, outcome: 'sl' }] }]);
    expect(metrics).toMatchObject({
      trades: 1, losses: 1, netPnl: '-2.00', netRExpectancy: { state: 'undefined', eligible: 0 },
      takeProfitRates: [{ hits: 1 }, { hits: 0 }],
    });
    const unbounded = labMetrics([fixture.trades[0]]).profitFactor;
    expect(unbounded.state).toBe('unbounded');
    expect(compareRank(unbounded, { state: 'value', eligible: 4, value: '4' }, 'desc')).toBeLessThan(0);
    expect(compareRank(metrics.netRExpectancy, { state: 'value', eligible: 4, value: '0' }, 'asc')).toBeGreaterThan(0);
    expect(observedDifference(unbounded, unbounded)).toBeNull();
  });

  it('keeps canonical sets independent of selection order and duplicates scoped by strategy identity', () => {
    const reordered = { ...fixture, trades: [...fixture.trades, { ...fixture.trades[0], rule_ids: [B, A, B] }] };
    expect(groups('combinations', {}, reordered).observedGroups).toBe(6);
    const foreign = { ...fixture.trades[0], strategy_id: id(800) };
    expect(() => groups('combinations', {}, { ...fixture, trades: [...fixture.trades, foreign] })).toThrow('does not match');
    const duplicate = composeStrategyLab({
      ...fixture, trades: [foreign], versions: fixture.versions.map((version) => ({ ...version, strategy_id: foreign.strategy_id })),
    }, foreign.strategy_id, readLabQuery({ tab: 'combinations' }));
    if (duplicate.kind !== 'groups') throw Error('Expected duplicated strategy groups.');
    expect(duplicate.rows).toHaveLength(1);
    expect(groups('combinations').rows.some((row) => row.id === duplicate.rows[0].id)).toBe(false);
  });

  it.each([{ tab: 'unknown' }, { rank: 'raw_sql' }, { min: '-1' }, { warning: '0' }, { gpage: ['2', '3'] },
    { tab: 'rules', group: 'not-an-id', side: 'selected' }, { tab: 'combinations', rule: 'forged' },
    { tab: 'combinations', group: 'matches' }, { tab: 'count', group: '01' }])('rejects invalid URL %j', (params) => {
    expect(() => readLabQuery(params)).toThrow();
  });

  it('validates owned scopes and preserves canonical matches and filters in drill URLs', () => {
    const options = { accounts: [{ id: account, name: 'Demo', account_type: 'demo' as const, current_balance: '1000.00' }],
      strategies: [{ id: strategy, name: 'Original', current_version: 2, archived: true }] };
    expect(() => readDashboardQuery({ account: id(500), strategy }, options)).toThrow('This account is unavailable');
    expect(() => readDashboardQuery({ strategy: id(500) }, options)).toThrow('This strategy or version is unavailable');
    const scope = readDashboardQuery({ account, strategy, version: '2', settlement: 'settled', htf: '1M' }, options);
    const query = readLabQuery({ tab: 'combinations', match: 'contains', rule: [C, A, C], min: '2', gpage: '2' });
    const href = new URL(labHref(scope, query, { group: 'matches' }), 'https://example.test');
    expect(href.searchParams.getAll('rule')).toEqual([A, C]);
    expect(Object.fromEntries(href.searchParams)).toMatchObject({
      version: '2', settlement: 'settled', htf: '1M', match: 'contains', group: 'matches', gpage: '2', min: '2',
    });
    expect(() => composeStrategyLab(fixture, strategy, readLabQuery({
      tab: 'combinations', match: 'contains', rule: id(999),
    }))).toThrow('A selected rule is unavailable');
  });
});
