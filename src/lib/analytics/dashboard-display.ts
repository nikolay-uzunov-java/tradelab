import { FinancialDecimal } from '../finance';
import { formatRatio, formatUsd } from '../financial-display';
import type { DashboardJournal } from './dashboard';
import type { realizedAccount } from './series';
import type { Metric } from './types';

type Account = Extract<ReturnType<typeof realizedAccount>, { state: 'value' }>;
export type DisplayUnit = 'usd' | 'percent' | 'r' | 'rr' | 'duration' | 'number' | 'index';

export function metricValue(value: string, unit: DisplayUnit, signed = false) {
  if (unit === 'usd') return formatUsd(value, signed);
  if (unit === 'duration') {
    const minutes = new FinancialDecimal(value).toNearest(1).toNumber();
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    return [days && days + 'd', hours && hours + 'h', (minutes % 60 !== 0 || !minutes) && minutes % 60 + 'm'].filter(Boolean).join(' ');
  }

  const number = new FinancialDecimal(value);
  const absolute = number.abs();
  const outsideDisplayScale = absolute.gte('1000000000000') || (!number.isZero() && absolute.lt('0.005'));
  const precision = outsideDisplayScale ? number.toExponential(2) : formatRatio(value);
  const marker = signed && new FinancialDecimal(precision).gt(0) ? '+' : '';
  const suffix = { percent: '%', r: ' R', rr: ' RR', index: '×', number: '' }[unit];
  return marker + precision + suffix;
}

export function displayMetric(metric: Metric, unit: DisplayUnit, signed = false) {
  switch (metric.state) {
    case 'value': return metricValue(metric.value, unit, signed);
    case 'undefined': return 'Undefined';
    case 'unavailable': return 'Unavailable';
    case 'unbounded': return 'No losses';
  }
}

export function valueTone(value: string | null) {
  if (value === null) return undefined;
  const amount = new FinancialDecimal(value);
  return amount.gt(0) ? 'positive' : amount.lt(0) ? 'negative' : undefined;
}

export function analyticsError(reason?: string) {
  if (reason === 'narrow_analytics_scope') return 'This scope exceeds the analytics limit. Choose a narrower date period or account scope.';
  return 'Analytics could not be loaded. Refresh the page to try again.';
}

export type ChartPoint = { at: string | null; value: string };
export type ChartSeries = {
  key: 'journal' | 'balance' | 'trading' | 'adjusted';
  title: string; note: string; unit: 'usd' | 'index'; points: readonly ChartPoint[];
  pointCount: number; empty?: string;
};

function points(items: readonly ChartPoint[]) {
  return items.map(({ at, value }) => ({ at, value }));
}

export function buildChartSeries(journal: Pick<DashboardJournal, 'journal' | 'sample'> | null, account: Account | null, ledgerUnavailable?: string): ChartSeries[] {
  const series: ChartSeries[] = [];
  if (journal) {
    series.push({
      key: 'journal', title: 'Journal P&L', unit: 'usd',
      note: 'Retrospective P&L of eligible positions by trade date. Legacy unsettled P&L is included when selected.',
      points: points(journal.journal.points), pointCount: journal.journal.pointCount,
      empty: journal.sample.eligible ? undefined : 'There are no eligible trades for this chart.',
    });
  }
  if (!account && !ledgerUnavailable) return series;
  const ledger = account?.actualBalance;
  const trading = account?.tradingPerformance;
  const adjusted = trading?.adjusted;
  series.push(
    {
      key: 'balance', title: 'Actual balance', unit: 'usd',
      note: 'Realized balance by posting sequence, including deposits, withdrawals and adjustments.',
      points: points(ledger?.points ?? []), pointCount: ledger?.pointCount ?? 0, empty: ledgerUnavailable,
    },
    {
      key: 'trading', title: 'Trading P&L', unit: 'usd',
      note: 'Cumulative signed trading postings in sequence, excluding capital movements.',
      points: points(trading?.points ?? []), pointCount: trading?.pointCount ?? 0, empty: ledgerUnavailable,
    },
    {
      key: 'adjusted', title: 'Adjusted return', unit: 'index',
      note: 'Cash-flow-adjusted realized return index by posting sequence. The funded baseline is 1.00×.',
      points: points(adjusted?.state === 'value' ? adjusted.index : []),
      pointCount: adjusted?.state === 'value' ? adjusted.pointCount : 0,
      empty: adjusted?.state === 'undefined'
        ? adjusted.reason === 'no_funded_capital' ? 'Adjusted return is undefined until the account has positive funded capital.'
          : 'Adjusted return is undefined across zero or negative capital. Choose a period with continuous positive capital.'
        : ledgerUnavailable,
    },
  );
  return series;
}

/** Decimal normalization keeps even very small and large values within safe canvas coordinates. */
export function chartCoordinates(series: ChartSeries) {
  if (!series.points.length) return null;
  const values = series.points.map((point) => new FinancialDecimal(point.value));
  if (values.some((value) => !value.isFinite())) return null;
  let min = FinancialDecimal.min(...values);
  let max = FinancialDecimal.max(...values);
  if (min.eq(max)) {
    const margin = max.isZero() ? new FinancialDecimal(1) : max.abs().mul('0.05');
    min = min.minus(margin);
    max = max.plus(margin);
  }
  const span = max.minus(min);
  const position = (value: string) => new FinancialDecimal(value).minus(min).div(span).toNumber();
  return {
    values: series.points.map(({ value }) => position(value)),
    ticks: Array.from({ length: 5 }, (_, i) => min.plus(span.mul(i).div(4)).toString()),
    baseline: position(series.unit === 'index' ? '1' : '0'),
  };
}
