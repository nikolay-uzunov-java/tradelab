import Decimal from 'decimal.js';
import { FinancialDecimal, roundUsd } from '../finance';
import type { AnalyticsTrade, Metric } from './types';

export const number = (value: Decimal.Value) => new FinancialDecimal(value);
export const ratio = (value: Decimal) => value.toSignificantDigits(32).toFixed();
export const defined = (value: string, eligible: number): Metric => ({ state: 'value', value, eligible });
export const undefinedMetric = (reason: string, eligible = 0): Metric => ({ state: 'undefined', reason, eligible });

export function quotient(numerator: Decimal, denominator: Decimal.Value, eligible: number, asMoney = false): Metric {
  const divisor = number(denominator);
  if (divisor.isZero()) return undefinedMetric('no_eligible_denominator', eligible);
  const result = numerator.div(divisor);
  return defined(asMoney ? roundUsd(result) : ratio(result), eligible);
}

// PostgreSQL sends fixed-scale decimal strings. Sum their integer coefficients exactly,
// then convert once for division. Other scales (including hand-built fixtures) retain Decimal arithmetic.
class Average {
  private units = BigInt(0);
  private extra = number(0);
  count = 0;

  constructor(private readonly scale = 0) {}

  get sum() {
    return this.units === BigInt(0) ? this.extra : this.extra.plus(this.units.toString() + 'e-' + this.scale);
  }

  add(value: Decimal.Value | null) {
    if (value === null) return;
    const dot = typeof value === 'string' ? value.length - this.scale - 1 : -1;
    if (typeof value === 'string' && dot > 0 && value[dot] === '.') {
      this.units += BigInt(value.slice(0, dot) + value.slice(dot + 1));
    } else {
      this.extra = this.extra.plus(value);
    }
    this.count++;
  }

  result(asMoney = false) {
    return quotient(this.sum, this.count, this.count, asMoney);
  }
}

// Calendar partitions and ranking need only a subset of the full position metrics.
class Outcomes {
  wins = new Average();
  losses = new Average();

  add(raw: string) {
    const pnl = number(raw);
    if (!pnl.isZero()) (pnl.isPositive() ? this.wins : this.losses).add(pnl);
    return pnl;
  }

  summary(trades: number) {
    const wins = this.wins.count, losses = this.losses.count;
    return { trades, wins, losses, zero: trades - wins - losses,
      netPnl: roundUsd(this.wins.sum.plus(this.losses.sum)),
      winRatePct: quotient(number(wins).mul(100), trades, trades) };
  }

  profitFactor(eligible: number): Metric {
    return this.losses.count === 0 && this.wins.count > 0
      ? { state: 'unbounded', reason: 'no_losses', eligible }
      : quotient(this.wins.sum, this.losses.sum.abs(), eligible);
  }
}

export function positionSummary(trades: readonly AnalyticsTrade[]) {
  const outcomes = new Outcomes();
  for (const trade of trades) outcomes.add(trade.net_pnl);
  return outcomes.summary(trades.length);
}

export function rankingValue(trades: readonly AnalyticsTrade[],
  metric: 'trades' | 'profit' | 'win' | 'pnl' | 'netr' | 'rr' | 'returns' | 'expectancy'): Metric {
  const count = trades.length;
  if (metric === 'trades') return defined(String(count), count);
  if (metric === 'profit' || metric === 'win' || metric === 'pnl') {
    const outcomes = new Outcomes();
    for (const trade of trades) outcomes.add(trade.net_pnl);
    if (metric === 'profit') return outcomes.profitFactor(count);
    const summary = outcomes.summary(count);
    return metric === 'win' ? summary.winRatePct : defined(summary.netPnl, count);
  }
  const field = {netr:'net_r', rr:'planned_rr', returns:'return_pct', expectancy:'net_pnl'} as const;
  const average = new Average(metric === 'rr' ? 26 : metric === 'expectancy' ? 2 : 12);
  for (const trade of trades) average.add(trade[field[metric]]);
  return average.result();
}

/** Input order is the canonical snapshot order. Groups must preserve this order. */
export function tradingMetrics(trades: readonly AnalyticsTrade[], { exactUsdExpectancy = false } = {}) {
  const eligible = trades.length;
  const outcomes = new Outcomes();
  const { wins, losses } = outcomes;
  const planned = new Average(26), gross = new Average(26), net = new Average(12);
  const returns = new Average(12), duration = new Average();
  const targets = [{ included: 0, hits: 0 }, { included: 0, hits: 0 }];
  const feeTotal = new Average(2), commissionTotal = new Average(2);
  let largestWin = number(0), largestLoss = number(0);
  let currentWin = 0, currentLoss = 0, longestWin = 0, longestLoss = 0;

  for (const trade of trades) {
    const pnl = outcomes.add(trade.net_pnl);
    if (pnl.gt(0)) {
      if (pnl.gt(largestWin)) largestWin = pnl;
      currentWin++;
      currentLoss = 0;
      longestWin = Math.max(longestWin, currentWin);
    } else if (pnl.lt(0)) {
      if (pnl.lt(largestLoss)) largestLoss = pnl;
      currentLoss++;
      currentWin = 0;
      longestLoss = Math.max(longestLoss, currentLoss);
    } else {
      currentWin = currentLoss = 0;
    }
    planned.add(trade.planned_rr);
    gross.add(trade.gross_r);
    net.add(trade.net_r);
    returns.add(trade.return_pct);
    duration.add(trade.duration_minutes);
    feeTotal.add(trade.fees);
    commissionTotal.add(trade.commissions);
    for (const target of trade.targets) {
      const tally = targets[target.position - 1];
      if (!tally) continue;
      tally.included++;
      if (target.outcome === 'tp') tally.hits++;
    }
  }

  const fees = feeTotal.sum, commissions = commissionTotal.sum;
  const total = wins.sum.plus(losses.sum);
  const rate = (count: number, denominator = eligible) => quotient(number(count).mul(100), denominator, denominator);
  const averageNetR = net.result();
  return {
    ...outcomes.summary(eligible),
    lossRatePct: rate(losses.count), zeroRatePct: rate(eligible - wins.count - losses.count),
    positiveNetPnl: roundUsd(wins.sum), absoluteNegativeNetPnl: roundUsd(losses.sum.abs()),
    averageWin: wins.result(true), averageLoss: losses.result(true),
    largestWin: wins.count ? defined(roundUsd(largestWin), wins.count) : undefinedMetric('no_wins'),
    largestLoss: losses.count ? defined(roundUsd(largestLoss), losses.count) : undefinedMetric('no_losses'),
    profitFactor: outcomes.profitFactor(eligible),
    payoffRatio: wins.count && losses.count
      ? quotient(wins.sum.mul(losses.count), losses.sum.abs().mul(wins.count), wins.count + losses.count)
      : undefinedMetric('requires_wins_and_losses', wins.count + losses.count),
    usdExpectancy: quotient(total, eligible, eligible, !exactUsdExpectancy), netRExpectancy: averageNetR,
    averagePlannedRr: planned.result(), averageGrossR: gross.result(), averageNetR,
    averageTradeReturnPct: returns.result(), averageDurationMinutes: duration.result(),
    fees: roundUsd(fees), commissions: roundUsd(commissions), totalCosts: roundUsd(fees.plus(commissions)),
    streaks: { longestWin, longestLoss, currentWin, currentLoss },
    takeProfitRates: targets.map(({ included, hits }, index) => ({
      target: index + 1, hits, hitRatePct: rate(hits, included),
    })),
  };
}
