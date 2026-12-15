import { journalGroupValues } from './groups';
import { defined, number, quotient, undefinedMetric } from './metrics';
import type { AnalyticsTarget, AnalyticsTrade, Metric } from './types';

export const rrLabels = ['Less than 1', '1 to <2', '2 to <3', '3 to <4', '4 to <5', '5 to <6', '6 and above'] as const;
export const durationLabels = ['Zero recorded', '>0 to <5 min', '5 to <15 min', '15 to <30 min',
  '30 to <60 min', '1 to <4 hours', '4 to <24 hours', '1 to <3 days', '3 days and above'] as const;
export const netLabels = ['Below −1 R', '−1 to <0 R', '0 R', '>0 to <1 R', '1 to <2 R', '2 R and above', 'Undefined net R'] as const;
export const outcomeLabels = { tp: 'TP', sl: 'SL', be: 'BE', custom: 'Custom R' } as const;

export function rrBand(value: string) {
  const rr = number(value);
  const index = [1, 2, 3, 4, 5, 6].findIndex((cut) => rr.lt(cut));
  return index < 0 ? 6 : index;
}

export function durationBand(minutes: number) {
  if (minutes === 0) return 0;
  const index = [5, 15, 30, 60, 240, 1440, 4320].findIndex((cut) => minutes < cut);
  return index < 0 ? 8 : index + 1;
}

export function netBand(value: string | null) {
  if (value === null) return 6;
  const realized = number(value);
  if (realized.lt(-1)) return 0;
  if (realized.lt(0)) return 1;
  if (realized.isZero()) return 2;
  if (realized.lt(1)) return 3;
  return realized.lt(2) ? 4 : 5;
}

const minuteUnits = { m: 1, h: 60, d: 1440, D: 1440, w: 10080, W: 10080 } as const;

export function fixedMinutes(label: string) {
  const parts = /^([1-9]\d{0,6})([mhdDwW])$/.exec(label);
  return parts ? Number(parts[1]) * minuteUnits[parts[2] as keyof typeof minuteUnits] : null;
}

export function compareTimeframes(a: string, b: string) {
  const first = fixedMinutes(a), second = fixedMinutes(b);
  if (first !== null && second !== null && first !== second) return first - second;
  if ((first === null) !== (second === null)) return first === null ? 1 : -1;
  return a < b ? -1 : a > b ? 1 : 0;
}

export function durationStatistics(trades: readonly AnalyticsTrade[]) {
  const byNet = { wins: { sum: 0, n: 0 }, losses: { sum: 0, n: 0 }, zero: { sum: 0, n: 0 } };
  const candles = {
    htf: { sum: number(0), eligible: 0, unknown: 0 },
    ltf: { sum: number(0), eligible: 0, unknown: 0 },
  };
  let positiveSum = 0, positive = 0, total = 0;
  const values = trades.map((trade) => {
    const duration = trade.duration_minutes;
    const pnl = number(trade.net_pnl);
    const group = pnl.gt(0) ? byNet.wins : pnl.lt(0) ? byNet.losses : byNet.zero;
    group.sum += duration;
    group.n++;
    total += duration;
    if (duration > 0) {
      positive++;
      positiveSum += duration;
      for (const dim of ['htf', 'ltf'] as const) {
        const tally = candles[dim];
        const interval = fixedMinutes(String(journalGroupValues(trade, dim)[0]));
        if (interval === null) tally.unknown++;
        else {
          tally.sum = tally.sum.plus(number(duration).div(interval));
          tally.eligible++;
        }
      }
    }
    return duration;
  }).sort((a, b) => a - b);
  const n = values.length;
  const mean = (sum: number, count: number) => quotient(number(sum), count, count);
  const candleMetrics = (value: typeof candles.htf) => ({
    average: quotient(value.sum, value.eligible, value.eligible),
    excludedUnknown: value.unknown, excludedZero: n - positive,
  });
  return {
    all: mean(total, n), positive: mean(positiveSum, positive),
    wins: mean(byNet.wins.sum, byNet.wins.n), losses: mean(byNet.losses.sum, byNet.losses.n),
    zero: mean(byNet.zero.sum, byNet.zero.n),
    min: n ? defined(String(values[0]), n) : undefinedMetric('no_trades'),
    max: n ? defined(String(values[n - 1]), n) : undefinedMetric('no_trades'),
    median: n ? quotient(number(values[Math.floor((n - 1) / 2)]).plus(values[Math.floor(n / 2)]), 2, n)
      : undefinedMetric('no_trades'),
    htf: candleMetrics(candles.htf), ltf: candleMetrics(candles.ltf),
  };
}

const detailedMetrics = ['planned_rr', 'realized_r', 'allocation_pct', 'weighted'] as const;
function targetCounters() {
  return { counts: { tp: 0, sl: 0, be: 0, custom: 0 }, eligible: 0,
    totals: { planned_rr: number(0), realized_r: number(0), allocation_pct: number(0), weighted: number(0) },
    samples: { planned_rr: 0, realized_r: 0, allocation_pct: 0, weighted: 0 } };
}

function addTarget(tally: ReturnType<typeof targetCounters>, target: AnalyticsTarget) {
  tally.eligible++;
  tally.counts[target.outcome]++;
  const decimals = { ...target,
    weighted: target.allocation_pct !== undefined && target.realized_r !== undefined
      ? number(target.allocation_pct).mul(target.realized_r).div(100) : undefined };
  for (const key of detailedMetrics) {
    const value = decimals[key];
    if (value === undefined) continue;
    tally.samples[key]++;
    tally.totals[key] = tally.totals[key].plus(value);
  }
}

export function targetStatistics(trades: readonly AnalyticsTrade[]) {
  const slots = [targetCounters(), targetCounters()];
  let conditionalEligible = 0, conditionalHits = 0;
  for (const trade of trades) {
    for (const target of trade.targets) {
      const tally = slots[target.position - 1];
      if (tally) addTarget(tally, target);
    }
    if (trade.targets.length === 2) {
      const first = trade.targets.find((target) => target.position === 1);
      const second = trade.targets.find((target) => target.position === 2);
      if (first?.outcome === 'tp' && second) {
        conditionalEligible++;
        if (second.outcome === 'tp') conditionalHits++;
      }
    }
  }
  const rate = (hits: number, n: number) => quotient(number(hits).mul(100), n, n);
  return {
    targets: slots.map(({ counts, eligible, totals, samples }, i) => {
      function average(key: typeof detailedMetrics[number]): Metric {
        if (samples[key] < eligible) return { state: 'unavailable', reason: 'snapshot_missing_exit_details', eligible: samples[key] };
        return quotient(totals[key], samples[key], samples[key]);
      }
      return { position: i + 1, counts, eligible, hitRate: rate(counts.tp, eligible),
        planned: average('planned_rr'), realized: average('realized_r'),
        allocation: average('allocation_pct'), weighted: average('weighted') };
    }),
    conditionalHits, conditionalRate: rate(conditionalHits, conditionalEligible),
  };
}
