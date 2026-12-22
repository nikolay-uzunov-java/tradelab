import type Decimal from 'decimal.js';
import { roundUsd } from '../finance';
import { number, quotient, undefinedMetric } from './metrics';
import type { AccountSnapshot, AnalyticsTrade } from './types';

type Point = { id: string | null; at: string | null; value: string };
type Drawdown = { amount: string; peak: Point; trough: Point };
const maxPoints = 240;

function adjustedPercent(value: Decimal) {
  const rounded = value.toDecimalPlaces(24).toSignificantDigits(32);
  return rounded.isZero() ? '0' : rounded.toString();
}

/** All points enter the calculation. Sampling limits the chart response only. */
function sample(points: readonly Point[]) {
  if (points.length <= maxPoints) return points;
  return Array.from({ length: maxPoints }, (_, i) =>
    points[Math.floor(i * (points.length - 1) / (maxPoints - 1))]);
}

function drawdowns(points: readonly Point[], percentage = false) {
  let peak = points[0];
  let peakValue = number(peak.value);
  let largest = number(0);
  let maximum: Drawdown = { amount: percentage ? '0' : '0.00', peak, trough: peak };
  let current = maximum;
  for (const point of points) {
    const value = number(point.value);
    if (value.gt(peakValue)) {
      peak = point;
      peakValue = value;
    }
    const drop = peakValue.minus(value);
    const amount = percentage && !drop.isZero() ? drop.div(peakValue).mul(100) : drop;
    const record = amount.gt(largest);
    // Compare every point at full precision. Only format a new extreme or the final drawdown.
    if (!record && point !== points.at(-1)) continue;
    current = { amount: percentage ? adjustedPercent(amount) : roundUsd(amount), peak, trough: point };
    if (record) {
      largest = amount;
      maximum = current;
    }
  }
  return { maximum, current };
}

const dollars = (id: string | null, at: string | null, value: Decimal): Point =>
  ({ id, at, value: value.toFixed(2) });

export function retrospectiveJournal(trades: readonly AnalyticsTrade[], useExitTime: boolean) {
  let cumulative = number(0);
  const points = [dollars(null, null, cumulative)];
  for (const trade of trades) {
    cumulative = cumulative.plus(trade.net_pnl);
    points.push(dollars(trade.id, useExitTime ? trade.exit_at : trade.trade_date, cumulative));
  }
  const drawdownUsd = drawdowns(points);
  return {
    kind: 'retrospective_journal' as const, initialPnl: '0.00', netPnl: roundUsd(cumulative),
    order: useExitTime ? 'trade_date_then_exit' : 'trade_date_then_created',
    eligible: trades.length, points: sample(points), pointCount: points.length, drawdownUsd,
    recovery: quotient(cumulative, drawdownUsd.maximum.amount, trades.length),
  };
}

const trading = new Set([
  'trade_settlement', 'trade_correction', 'trade_delete', 'trade_restore',
  'trade_move_out', 'trade_move_in', 'legacy_settlement',
]);

export const isTradingMovement = (kind: string) => trading.has(kind);

export function realizedAccount(snapshot: AccountSnapshot) {
  const opening = number(snapshot.opening?.balance_after ?? '0');
  let balance = opening, netTrading = number(0);
  let deposits = number(0), withdrawals = number(0), manual = number(0), migration = number(0), funded = number(0);
  let sequence = BigInt(snapshot.opening?.sequence ?? '0');
  const openingPoint = dollars(snapshot.opening?.id ?? null, snapshot.opening?.recorded_at ?? null, opening);
  const actual = [openingPoint], tradingPnl = [dollars(openingPoint.id, openingPoint.at, number(0))];
  const index: Point[] = [];
  let factor = number(1);
  let segmentIndex = factor;
  let segmentCapital = opening;
  let returnReason = opening.lt(0) ? 'negative_opening_capital' : null;
  let hasCapital = opening.gt(0);
  let tradingCount = 0;
  if (hasCapital) index.push({ ...openingPoint, value: '1' });

  for (const movement of snapshot.movements) {
    const { id, recorded_at: at, movement_type: kind } = movement;
    const before = number(movement.balance_before);
    const after = number(movement.balance_after);
    const amount = number(movement.amount);
    sequence++;
    if (BigInt(movement.sequence) !== sequence || !balance.eq(before) || !before.plus(amount).eq(after)) {
      return { state: 'unavailable' as const, reason: 'ledger_window_not_contiguous' };
    }
    balance = after;
    actual.push(dollars(id, at, balance));
    const isTrading = isTradingMovement(kind);
    if (isTrading) {
      tradingCount++;
      netTrading = netTrading.plus(amount);
      tradingPnl.push(dollars(id, at, netTrading));
    } else {
      switch (kind) {
        case 'deposit': deposits = deposits.plus(amount); break;
        case 'withdrawal': withdrawals = withdrawals.plus(amount); break;
        case 'adjustment': manual = manual.plus(amount); break;
        case 'migration_adjustment': migration = migration.plus(amount); break;
        case 'opening': funded = funded.plus(amount); break;
      }
    }

    if (returnReason) continue;
    if (after.lt(0) || (hasCapital && after.isZero()) || (isTrading && !before.gt(0))) {
      returnReason = 'nonpositive_capital';
      continue;
    }
    if (!hasCapital && after.gt(0)) {
      hasCapital = true;
      segmentCapital = after;
      index.push({ id, at, value: '1' });
    } else if (hasCapital && isTrading) {
      // Consecutive trading factors telescope between capital changes.
      factor = segmentIndex.mul(after).div(segmentCapital);
      index.push({ id, at, value: factor.toString() });
    } else if (hasCapital) {
      segmentIndex = factor;
      segmentCapital = after;
    }
  }

  if (snapshot.current_balance !== null && !balance.eq(snapshot.current_balance)) {
    return { state: 'unavailable' as const, reason: 'ledger_does_not_match_account' };
  }

  const balanceDrawdown = drawdowns(actual);
  const tradingDrawdown = drawdowns(tradingPnl);
  const accountChange = balance.minus(opening);
  const adjusted = returnReason || !hasCapital
    ? { state: 'undefined' as const, reason: returnReason ?? 'no_funded_capital', eligible: tradingCount }
    : {
        state: 'value' as const, eligible: tradingCount,
        returnPct: adjustedPercent(factor.minus(1).mul(100)),
        index: sample(index), pointCount: index.length, drawdownPct: drawdowns(index, true),
      };

  return {
    state: 'value' as const, accountId: snapshot.account_id, accountType: snapshot.account_type,
    actualBalance: {
      opening: roundUsd(opening), ending: roundUsd(balance), change: roundUsd(accountChange),
      eligible: snapshot.movements.length, points: sample(actual), pointCount: actual.length,
      drawdownUsd: balanceDrawdown,
      balanceChangeRecovery: balanceDrawdown.maximum.amount === '0.00'
        ? undefinedMetric('no_drawdown', snapshot.movements.length)
        : quotient(accountChange, balanceDrawdown.maximum.amount, snapshot.movements.length),
    },
    tradingPerformance: {
      pnl: roundUsd(netTrading), eligible: tradingCount, points: sample(tradingPnl),
      pointCount: tradingPnl.length, drawdownUsd: tradingDrawdown,
      recovery: tradingDrawdown.maximum.amount === '0.00'
        ? undefinedMetric('no_drawdown', tradingCount)
        : quotient(netTrading, tradingDrawdown.maximum.amount, tradingCount),
      adjusted,
    },
    capitalChanges: {
      openingFunding: roundUsd(funded), deposits: roundUsd(deposits), withdrawals: roundUsd(withdrawals.abs()),
      manualAdjustments: roundUsd(manual), migrationAdjustments: roundUsd(migration),
    },
  };
}
