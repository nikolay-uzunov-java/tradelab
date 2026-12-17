import type { JournalParams } from '../journal-query';
import { dashboardHref, type DashboardQuery } from './dashboard-query';
import { overviewJournalPageSize, recentJournalTrades } from './dashboard';
import { sampleInfo } from './groups';
import { number, quotient, tradingMetrics } from './metrics';
import { realizedAccount } from './series';
import type { AccountSnapshot, AnalyticsTrade, JournalSnapshot } from './types';

export const calendarPath = '/dashboard/calendar';
export type CalendarSnapshot = JournalSnapshot & {
  details: Record<string, { account: string; project: string | null; risk: string; fixed: boolean }>;
};
export const utcDate = (date: Date) => date.toISOString().slice(0, 10);
const dayLength = 86400000;

export function calendarPeriod(params: JournalParams, now = new Date()) {
  const today = utcDate(now);
  const { month = today.slice(0, 7), day, view = 'journal' } = params;
  if (typeof month !== 'string' || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month) ||
    (view !== 'activity' && view !== 'journal')) throw Error('Choose a valid calendar month and view.');
  const from = month + '-01';
  const first = new Date(from + 'T00:00:00Z');
  const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
  const to = utcDate(new Date(next.getTime() - dayLength));
  if (day !== undefined && (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day < from || day > to))
    throw Error('Choose a date in the selected month.');
  if (params.page !== undefined && (!day || view === 'activity')) throw Error('Select a trading day before paging.');
  const start = first.getTime() - ((first.getUTCDay() + 6) % 7) * dayLength;
  const weeks = Array.from({ length: Math.ceil((next.getTime() - start) / (7 * dayLength)) }, (_, week) =>
    Array.from({ length: 7 }, (_, index) => utcDate(new Date(start + (week * 7 + index) * dayLength))));
  return { month, from, to, today, day, view, weeks,
    title: first.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
    previous: month === '1000-01' ? null : utcDate(new Date(first.getTime() - dayLength)).slice(0, 7),
    next: month === '9999-12' ? null : utcDate(next).slice(0, 7) };
}
export type CalendarPeriod = ReturnType<typeof calendarPeriod>;

export function calendarHref(query: DashboardQuery, month = query.values.to?.slice(0, 7), day?: string, activity = false) {
  const params = new URLSearchParams(dashboardHref(query).split('?')[1]);
  for (const key of ['period', 'from', 'to']) params.delete(key);
  if (month) params.set('month', month);
  if (day) params.set('day', day);
  if (activity) params.set('view', 'activity');
  return calendarPath + '?' + params;
}

export function dayJournalHref(query: DashboardQuery, date: string) {
  return dashboardHref({ ...query, values: { ...query.values, from: date, to: date } }, { journal: true });
}

function summary(trades: AnalyticsTrade[]) {
  const { netPnl, trades: count, wins, losses, zero, winRatePct } = tradingMetrics(trades);
  return { netPnl, trades: count, wins, losses, zero, winRatePct };
}

export function calendarReport(snapshot: CalendarSnapshot, period: CalendarPeriod, page = 1) {
  const grouped = new Map<string, AnalyticsTrade[]>();
  for (const trade of snapshot.trades) {
    const group = grouped.get(trade.trade_date);
    if (group) group.push(trade);
    else grouped.set(trade.trade_date, [trade]);
  }
  const metrics = tradingMetrics(snapshot.trades);
  const days = [...grouped].map(([date, trades]) => ({ date, ...summary(trades) }));
  const profitable = days.filter(d => number(d.netPnl).gt(0)).length;
  const losing = days.filter(d => number(d.netPnl).lt(0)).length;
  const ranked = [...days].sort((a, b) => number(b.netPnl).cmp(a.netPnl) || a.date.localeCompare(b.date));
  const weeks = period.weeks.map(dates => {
    const included = dates.filter(d => d.startsWith(period.month));
    return { dates, from: included[0], to: included[included.length - 1], partial: included.length < 7,
      tradingDays: included.filter(d => grouped.has(d)).length, ...summary(included.flatMap(d => grouped.get(d) ?? [])) };
  });
  const monthly = { metrics, days, weeks, profitable, losing, zero: days.length - profitable - losing,
    best: ranked.at(0), worst: ranked.at(-1), sample: sampleInfo(metrics.trades),
    profitableRate: quotient(number(profitable).mul(100), days.length, days.length),
    averageDay: quotient(number(metrics.netPnl), days.length, days.length, true) };
  const selected = period.day;
  if (!selected) return { monthly, daily: null };
  const trades = grouped.get(selected) ?? [];
  const recent = recentJournalTrades({ ...snapshot, trades }, (page - 1) * overviewJournalPageSize, overviewJournalPageSize);
  const membership = new Map(trades.map(t => [t.id, t.settled]));
  const rows = recent.trades.map(t => {
    if (!snapshot.details[t.id]) throw Error('Incomplete calendar snapshot.');
    return { ...t, ...snapshot.details[t.id], settled: membership.get(t.id) };
  });
  const extrema = trades.reduce<{ best?: string; worst?: string }>((result, t) => {
    if (!result.best || number(t.net_pnl).gt(result.best)) result.best = t.net_pnl;
    if (!result.worst || number(t.net_pnl).lt(result.worst)) result.worst = t.net_pnl;
    return result;
  }, {});
  const daily = { ...extrema, metrics: tradingMetrics(trades), rows, hasNext: recent.hasNext };
  return { monthly, daily };
}

export function calendarActivity(snapshot: AccountSnapshot) {
  const total = realizedAccount(snapshot);
  if (total.state !== 'value') return total;
  const groups = new Map<string, { opening: AccountSnapshot['opening']; movements: AccountSnapshot['movements'][number][] }>();
  let prior = snapshot.opening;
  for (const movement of snapshot.movements) {
    const date = utcDate(new Date(movement.recorded_at));
    const group = groups.get(date) ?? { opening: prior, movements: [] };
    group.movements.push(movement);
    groups.set(date, group);
    prior = movement;
  }
  const days = [];
  for (const [date, group] of groups) {
    const report = realizedAccount({ ...snapshot, ...group, current_balance: null });
    if (report.state !== 'value') return report;
    days.push({ date, ...report.capitalChanges, pnl: report.tradingPerformance.pnl,
      count: report.actualBalance.eligible, ending: report.actualBalance.ending });
  }
  return { state: 'value' as const, days, ...total.capitalChanges, pnl: total.tradingPerformance.pnl,
    opening: total.actualBalance.opening, ending: total.actualBalance.ending };
}
