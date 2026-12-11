import { describe, expect, it } from 'vitest';
import { referenceA } from './reference-fixtures';
import { compareRules, groupJournal, normalizeLabel } from './groups';
import { journalAnalytics } from './journal';
import { tradingMetrics } from './metrics';
import { realizedAccount, retrospectiveJournal } from './series';
import type { AccountSnapshot, AnalyticsTrade, JournalSnapshot } from './types';

function trade(id: number, pnl: number | string, extra: Partial<AnalyticsTrade> = {}): AnalyticsTrade {
  return {
    id: String(id), account_type: 'personal', strategy_id: 'a', strategy_version: 1,
    trade_date: '2025-01-01', created_at: '2025-01-01T00:00:00Z', exit_at: null,
    instrument: 'BTC/USD', direction: 'long', session_name: 'London',
    higher_timeframe: '1h', lower_timeframe: '5m', duration_minutes: 0,
    net_pnl: String(pnl), planned_rr: '2', gross_r: '1', net_r: '1', return_pct: '1.50',
    fees: '0.00', commissions: '0.00', rule_ids: [], settled: true,
    targets: [{ position: 1, outcome: 'tp' }], ...extra,
  };
}

function snapshot(trades: AnalyticsTrade[], versions: JournalSnapshot['versions'] = []): JournalSnapshot {
  return { trades, versions, use_exit_time: false, account_types: [...new Set(trades.map((t) => t.account_type))] };
}

type Movement = AccountSnapshot['movements'][number];
function movement(sequence: number, kind: Movement['movement_type'], amount: string, before: string, after: string,
  effective_date: string | null = null): Movement {
  return {
    sequence: String(sequence), id: String(sequence), movement_type: kind, recorded_at: '2025-01-02T00:00:00Z',
    amount, balance_before: before, balance_after: after, trade_id: null, trade_revision: null, effective_date,
  };
}
function account(movements: Movement[], opening: AccountSnapshot['opening'] = null, cache?: string): AccountSnapshot {
  return {
    account_id: 'a', account_type: 'personal', opening, movements,
    current_balance: cache ?? movements.at(-1)?.balance_after ?? opening?.balance_after ?? '0',
  };
}
function validBalance(input: AccountSnapshot) {
  const result = realizedAccount(input);
  if (result.state !== 'value') throw new Error(result.reason);
  return result;
}

describe('independent analytics reference fixtures', () => {
  it('matches fixture A journal metrics and funded account drawdowns', () => {
    const pnl = referenceA;
    const report = journalAnalytics(snapshot(pnl.map((p, i) => trade(i, p))));
    expect(report.sample).toEqual({ eligible: 10, lowSample: true, lowSampleThreshold: 30 });
    expect(report.metrics).toMatchObject({
      trades: 10, wins: 4, losses: 5, zero: 1, positiveNetPnl: '700.00',
      absoluteNegativeNetPnl: '250.00', netPnl: '450.00',
      winRatePct: { value: '40', eligible: 10 }, lossRatePct: { value: '50', eligible: 10 },
      zeroRatePct: { value: '10', eligible: 10 }, profitFactor: { value: '2.8' },
      payoffRatio: { value: '3.5' }, usdExpectancy: { value: '45.00' },
      largestWin: { value: '250.00' }, largestLoss: { value: '-50.00' },
      averageWin: { value: '175.00' }, averageLoss: { value: '-50.00' },
      streaks: { longestWin: 2, longestLoss: 2, currentWin: 0, currentLoss: 1 },
    });
    expect(report.journal.drawdownUsd.maximum).toMatchObject({
      amount: '100.00', peak: { id: '0', value: '150.00' }, trough: { id: '2', value: '50.00' },
    });
    expect(report.journal.recovery).toMatchObject({ value: '4.5' });

    const balances = ['1000', '1150', '1100', '1050', '1250', '1350', '1300', '1300', '1250', '1500', '1450'];
    const result = validBalance(account([
      movement(1, 'opening', '1000', '0', '1000'),
      ...pnl.flatMap((p, i) => p === 0 ? [] : [
        movement(i + (i > 6 ? 1 : 2), 'trade_settlement', String(p), balances[i], balances[i + 1]),
      ]),
    ]));
    expect(result.actualBalance.ending).toBe('1450.00');
    expect(result.actualBalance.drawdownUsd.maximum.amount).toBe('100.00');
    expect(result.actualBalance.drawdownUsd.current.amount).toBe('50.00');
    expect(result.tradingPerformance.recovery).toMatchObject({ value: '4.5' });
    const adjusted = result.tradingPerformance.adjusted;
    if (adjusted.state !== 'value') throw Error(adjusted.reason);
    expect(adjusted.returnPct).toBe('45');
    expect(adjusted.drawdownPct.maximum.amount).toMatch(/^8[.]695652173913/);
    expect(adjusted.drawdownPct.maximum.peak.id).toBe('2');
  });

  it('matches fixture B and isolates external capital changes', () => {
    const result = validBalance(account([
      movement(1, 'opening', '1000', '0', '1000'),
      movement(2, 'trade_settlement', '100', '1000', '1100'),
      movement(3, 'deposit', '900', '1100', '2000'),
      movement(4, 'trade_settlement', '-200', '2000', '1800'),
      movement(5, 'withdrawal', '-500', '1800', '1300', '2020-01-01'),
    ]));
    expect(result.actualBalance).toMatchObject({
      ending: '1300.00', drawdownUsd: { maximum: { amount: '700.00' } },
    });
    expect(result.capitalChanges).toMatchObject({ deposits: '900.00', withdrawals: '500.00' });
    expect(result.tradingPerformance).toMatchObject({
      pnl: '-100.00', eligible: 2, drawdownUsd: { maximum: { amount: '200.00' } },
      adjusted: { state: 'value', returnPct: '-1', pointCount: 3, drawdownPct: { maximum: { amount: '10' } } },
    });
  });
});

describe('denominators and precise analytics', () => {
  it.each([
    { pnl: [], profit: 'undefined', wins: 0, loss: undefined, zeros: 0 },
    { pnl: [2, 1], profit: 'unbounded', wins: 2, loss: '0', zeros: 0 },
    { pnl: [-2, -1], profit: 'value', wins: 0, loss: '100', zeros: 0 },
    { pnl: [0, 0], profit: 'undefined', wins: 0, loss: '0', zeros: 2 },
  ])('defines ratio states correctly for $pnl', ({ pnl, profit, wins, loss, zeros }) => {
    const m = tradingMetrics(pnl.map((p, i) => trade(i, p)));
    expect(m.profitFactor.state).toBe(profit);
    expect(m.wins).toBe(wins);
    expect(m.zero).toBe(zeros);
    if (loss === undefined) {
      expect(m.lossRatePct.state).toBe('undefined');
      expect(m.netPnl).toBe('0.00');
    } else expect(m.lossRatePct).toMatchObject({ value: loss, eligible: pnl.length });
    expect(JSON.stringify(m)).not.toMatch(/NaN|Infinity/);
  });

  it('uses net value after costs, separates denominators and counts explicitly recorded TP only', () => {
    const m = tradingMetrics([
      trade(1, '-0.01', { gross_r: '0', fees: '.01', net_r: null, duration_minutes: 0,
        return_pct: null, targets: [{ position: 1, outcome: 'be' }] }),
      trade(2, '0', { net_r: '0', return_pct: '0', duration_minutes: 3,
        targets: [{ position: 1, outcome: 'custom' }, { position: 2, outcome: 'tp' }] }),
      trade(3, '0.02', { net_r: '2', duration_minutes: 0, commissions: '.01',
        targets: [{ position: 1, outcome: 'tp' }, { position: 2, outcome: 'sl' }] }),
    ]);
    expect(m).toMatchObject({
      trades: 3, losses: 1, wins: 1, netPnl: '0.01', totalCosts: '0.02',
      averageNetR: { value: '1', eligible: 2 }, averageTradeReturnPct: { value: '0.75', eligible: 2 },
      averageDurationMinutes: { value: '1', eligible: 3 }, usdExpectancy: { value: '0.00', eligible: 3 },
      takeProfitRates: [
        { target: 1, hits: 1, hitRatePct: { eligible: 3 } },
        { target: 2, hits: 1, hitRatePct: { eligible: 2, value: '50' } },
      ],
    });
    expect(tradingMetrics([trade(1, '1.00'), trade(2, '1.01')]).usdExpectancy).toMatchObject({ value: '1.01' });
    expect(tradingMetrics([trade(1, '-1.00'), trade(2, '-1.01')]).usdExpectancy).toMatchObject({ value: '-1.01' });
    expect(tradingMetrics([trade(1, '1')]).takeProfitRates[1].hitRatePct).toMatchObject({ state: 'undefined', eligible: 0 });
  });

  it('does not drop cents on a very large stored position and zero breaks streaks', () => {
    const result = journalAnalytics(snapshot([
      trade(1, '9007199254740993.01', { settled: false }), trade(2, 0), trade(3, '-9007199254740993.00'),
    ]));
    expect(result.metrics.netPnl).toBe('0.01');
    expect(result.settlement).toEqual({ settled: 2, legacyUnsettled: 1 });
    expect(result.metrics.streaks).toEqual({ longestWin: 1, longestLoss: 1, currentWin: 0, currentLoss: 1 });
  });
});

describe('ledger windows', () => {
  it('uses preceding ledger balance and posting sequence, with adjustments and transfers disclosed', () => {
    const result = validBalance(account([
      movement(6, 'migration_adjustment', '250', '1000', '1250'),
      movement(7, 'trade_move_out', '-100', '1250', '1150', '2024-12-01'),
      movement(8, 'adjustment', '-50', '1150', '1100'),
      movement(9, 'trade_restore', '110', '1100', '1210', '2024-01-01'),
    ], { id: '5', sequence: '5', recorded_at: '2025-01-01T00:00:00Z', balance_after: '1000' }));
    expect(result.actualBalance).toMatchObject({ opening: '1000.00', ending: '1210.00' });
    expect(result.capitalChanges).toMatchObject({ migrationAdjustments: '250.00', manualAdjustments: '-50.00' });
    expect(result.tradingPerformance).toMatchObject({
      pnl: '10.00', adjusted: { returnPct: '1.2', drawdownPct: { maximum: { amount: '8' } } },
    });
    expect(result.actualBalance.points.map((p) => p.id)).toEqual(['5', '6', '7', '8', '9']);
  });

  it('returns undefined after crossing zero and keeps actual USD drawdown', () => {
    const result = validBalance(account([
      movement(1, 'opening', '100', '0', '100'), movement(2, 'trade_settlement', '-100', '100', '0'),
      movement(3, 'trade_correction', '-1', '0', '-1'), movement(4, 'deposit', '201', '-1', '200'),
    ]));
    expect(result.tradingPerformance.adjusted).toMatchObject({ state: 'undefined', reason: 'nonpositive_capital' });
    expect(result.actualBalance.drawdownUsd.maximum.amount).toBe('101.00');
    expect(validBalance(account([])).tradingPerformance.adjusted).toMatchObject({ state: 'undefined', reason: 'no_funded_capital' });
  });

  it('starts on first funding and preserves exact zero after a round trip', () => {
    const result = validBalance(account([
      movement(1, 'opening', '0', '0', '0'), movement(2, 'deposit', '3', '0', '3'),
      movement(3, 'trade_settlement', '1', '3', '4'), movement(4, 'trade_settlement', '-1', '4', '3'),
    ]));
    expect(result.tradingPerformance.adjusted).toMatchObject({
      state: 'value', returnPct: '0', pointCount: 3, drawdownPct: { maximum: { amount: '25' } },
    });
  });

  it('marks ledger gaps and reconciliation failures unavailable', () => {
    const opened = movement(1, 'opening', '100', '0', '100');
    expect(realizedAccount(account([opened, movement(3, 'deposit', '5', '100', '105')]))).toEqual({
      state: 'unavailable', reason: 'ledger_window_not_contiguous',
    });
    expect(realizedAccount(account([opened], null, '105'))).toEqual({
      state: 'unavailable', reason: 'ledger_does_not_match_account',
    });
  });

  it('samples points without changing maximum USD drawdown or clipping the endpoints', () => {
    const trades = Array.from({ length: 600 }, (_, i) => trade(i, i === 123 ? -500 : 1));
    const series = retrospectiveJournal(trades, false);
    expect(series.points).toHaveLength(240);
    expect(series.pointCount).toBe(601);
    expect(series.points.at(-1)?.id).toBe('599');
    expect(series.drawdownUsd.maximum).toMatchObject({ amount: '500.00', trough: { id: '123' } });
  });
});

describe('strategy grouping', () => {
  const v1 = { strategy_id: 'a', version: 1, name: 'Old', rules: [{ id: 'b', name: 'Older definition', description: null }] };
  const v2 = { strategy_id: 'a', version: 2, name: 'New', rules: [
    { id: 'a', name: 'New rule', description: null }, { id: 'b', name: 'Revised definition', description: null },
  ] };

  it('uses canonical selections scoped to distinct strategies and includes the empty set', () => {
    const source = snapshot([
      trade(1, 150, { rule_ids: ['b', 'a', 'a'] }), trade(2, -50, { rule_ids: ['a', 'b'] }),
      trade(3, 10, { rule_ids: ['b', 'a'], strategy_id: 'b' }), trade(4, 0),
    ]);
    const result = groupJournal(source, 'rule_combination', { lowSampleThreshold: 2 });
    expect(result.totalGroups).toBe(3);
    expect(result.groups).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: ['a', 'a', 'b'], eligible: 2, lowSample: false, metrics: expect.objectContaining({ netPnl: '100.00' }) }),
      expect.objectContaining({ key: ['a'], eligible: 1, lowSample: true }),
      expect.objectContaining({ key: ['b', 'a', 'b'], eligible: 1 }),
    ]));
    expect(groupJournal(source, 'rule_combination', { offset: 1, limit: 1 }).groups).toHaveLength(1);
  });

  it('distinguishes selected, unselected, absent rules and definition changes by exact version', () => {
    const source = snapshot([
      trade(1, 150, { rule_ids: ['b'] }), trade(2, -50, { rule_ids: ['a'], strategy_version: 2 }),
      trade(3, 0, { strategy_version: 2 }), trade(4, 500, { strategy_id: 'b' }),
    ], [v1, v2]);
    const result = compareRules(source, 'a');
    expect(result.excludedOtherStrategies).toBe(1);
    expect(result.groups[0]).toMatchObject({
      ruleId: 'a', eligible: 2, excludedMissingRule: 1, definitionChanged: false,
      selected: { eligible: 1 }, unselected: { eligible: 1 },
    });
    expect(result.groups[1]).toMatchObject({
      ruleId: 'b', eligible: 3, excludedMissingRule: 0, definitionChanged: true,
      selected: { eligible: 1 }, unselected: { eligible: 2 },
    });
  });

  it('normalizes ASCII case and spaces without merging aliases', () => {
    expect(normalizeLabel(' BTC/USD ')).toBe('btc/usd');
    expect(normalizeLabel(' BTC-USD ')).toBe('btc-usd');
    expect(normalizeLabel('ÉTF  ')).toBe('Étf');
    const source = snapshot([trade(1, 10, { higher_timeframe: ' 1H ' }), trade(2, 20, { higher_timeframe: '60m' })]);
    expect(groupJournal(source, 'timeframes').totalGroups).toBe(2);
    const minuteAndMonth = snapshot([
      trade(1, 10, { higher_timeframe: '1M' }), trade(2, 20, { higher_timeframe: ' 1m ' }),
    ]);
    expect(groupJournal(minuteAndMonth, 'htf').groups.map((g) => g.key)).toEqual([['1M'], ['1m']]);
  });
});