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

class Average {
  sum = number(0);
  count = 0;

  add(value: Decimal.Value | null) {
    if (value === null) return;
    this.sum = this.sum.plus(value);
    this.count++;
  }

  result(asMoney = false) {
    return quotient(this.sum, this.count, this.count, asMoney);
  }
}

/** Input order is the canonical snapshot order. Groups must preserve this order. */
export function tradingMetrics(trades: readonly AnalyticsTrade[], { exactUsdExpectancy = false } = {}) {
  const eligible = trades.length;
  const wins = new Average(), losses = new Average();
  const planned = new Average(), gross = new Average(), net = new Average();
  const returns = new Average(), duration = new Average();
  const targets = [{ included: 0, hits: 0 }, { included: 0, hits: 0 }];
  let fees = number(0), commissions = number(0);
  let largestWin = number(0), largestLoss = number(0);
  let currentWin = 0, currentLoss = 0, longestWin = 0, longestLoss = 0;

  for (const trade of trades) {
    const pnl = number(trade.net_pnl);
    if (pnl.gt(0)) {
      wins.add(pnl);
      largestWin = FinancialDecimal.max(largestWin, pnl);
      currentWin++;
      currentLoss = 0;
      longestWin = Math.max(longestWin, currentWin);
    } else if (pnl.lt(0)) {
      losses.add(pnl);
      largestLoss = FinancialDecimal.min(largestLoss, pnl);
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
    fees = fees.plus(trade.fees);
    commissions = commissions.plus(trade.commissions);
    for (const target of trade.targets) {
      const tally = targets[target.position - 1];
      if (!tally) continue;
      tally.included++;
      if (target.outcome === 'tp') tally.hits++;
    }
  }

  const total = wins.sum.plus(losses.sum);
  const zero = eligible - wins.count - losses.count;
  const rate = (count: number, denominator = eligible) => quotient(number(count).mul(100), denominator, denominator);
  const averageNetR = net.result();
  const profitFactor: Metric = losses.count === 0 && wins.count > 0
    ? { state: 'unbounded', reason: 'no_losses', eligible }
    : quotient(wins.sum, losses.sum.abs(), eligible);

  return {
    trades: eligible, wins: wins.count, losses: losses.count, zero,
    winRatePct: rate(wins.count), lossRatePct: rate(losses.count), zeroRatePct: rate(zero),
    positiveNetPnl: roundUsd(wins.sum), absoluteNegativeNetPnl: roundUsd(losses.sum.abs()),
    netPnl: roundUsd(total), averageWin: wins.result(true), averageLoss: losses.result(true),
    largestWin: wins.count ? defined(roundUsd(largestWin), wins.count) : undefinedMetric('no_wins'),
    largestLoss: losses.count ? defined(roundUsd(largestLoss), losses.count) : undefinedMetric('no_losses'),
    profitFactor,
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