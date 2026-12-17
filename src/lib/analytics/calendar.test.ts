import { describe, expect, it } from 'vitest';
import { calendarActivity, calendarHref, calendarPeriod, calendarReport, dayJournalHref, type CalendarSnapshot } from './calendar';
import { readDashboardQuery } from './dashboard-query';
import type { AccountSnapshot, AnalyticsTrade } from './types';

const december = calendarPeriod({ month: '2026-12', day: '2026-12-01' });
function fixture(inputs: [number, string][]): CalendarSnapshot {
  const trades = inputs.map(([day, net_pnl], i): AnalyticsTrade => ({
    id: String(i), trade_date: '2026-12-' + String(day).padStart(2, '0'), account_type: 'backtesting',
    strategy_id: 'a', strategy_version: 1, created_at: '2026-12-16', exit_at: null, instrument: 'TEST', direction: 'long',
    session_name: 'London', higher_timeframe: '1M', lower_timeframe: '1m', duration_minutes: 5, net_pnl,
    net_r: null, gross_r: '0', planned_rr: '3', return_pct: null, fees: i === 3 ? '2' : '0',
    commissions: i === 3 ? '1' : '0', settled: i !== 0, rule_ids: [],
    targets: i === 3 ? [{ position: 1, outcome: 'tp' }, { position: 2, outcome: 'be' }] : [{ position: 1, outcome: 'custom' }],
  }));
  return { trades, account_types: ['backtesting'], use_exit_time: false,
    versions: [{ strategy_id: 'a', version: 1, name: 'Original', rules: [] }],
    details: Object.fromEntries(trades.map(t => [t.id, { risk: '50', fixed: true, account: 'Virtual', project: null }])) };
}

describe('Trading Calendar', () => {
  it('reconciles independent reference days, clipped weeks, costs and distinct denominators', () => {
    const { monthly: m, daily } = calendarReport(fixture([[1,'150'],[1,'-50'],[1,'150'],[1,'59.50'],[2,'-50'],
      [2,'-50'],[3,'0'],[5,'200'],[7,'-50'],[7,'100']]), december);
    expect(m.metrics).toMatchObject({ trades: 10, wins: 5, losses: 4, zero: 1, winRatePct: { value: '50' },
      positiveNetPnl: '659.50', absoluteNegativeNetPnl: '200.00', netPnl: '459.50', totalCosts: '3.00',
      usdExpectancy: { value: '45.95' }, profitFactor: { value: '3.2975' } });
    expect(m).toMatchObject({ profitable: 3, losing: 1, zero: 1, profitableRate: { value: '60', eligible: 5 },
      averageDay: { value: '91.90' }, best: { date: '2026-12-01', netPnl: '309.50' }, worst: { date: '2026-12-02', netPnl: '-100.00' } });
    expect(m.days.map(d => [d.trades, d.netPnl])).toEqual([[4,'309.50'],[2,'-100.00'],[1,'0.00'],[1,'200.00'],[2,'50.00']]);
    expect(m.weeks.map(w => w.netPnl)).toEqual(['409.50','50.00','0.00','0.00','0.00']);
    expect(m.weeks[0]).toMatchObject({ from: '2026-12-01', to: '2026-12-06', partial: true, tradingDays: 4, trades: 8 });
    expect(m.weeks.at(-1)).toMatchObject({ partial: true, to: '2026-12-31' });
    expect(daily).toMatchObject({ best: '150', worst: '-50', metrics: { trades: 4, netPnl: '309.50' } });
    expect(daily?.metrics.takeProfitRates[1].hitRatePct).toMatchObject({ value: '0', eligible: 1 });
    expect(daily?.rows.at(-1)).toMatchObject({ settled: false, strategy: 'Original' });
  });

  it('keeps weekends, Monday boundaries, leap years and UTC rollovers', () => {
    expect(december.weeks[0]).toEqual(['2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-06']);
    expect(december.next).toBe('2027-01');
    expect(calendarPeriod({ month: '2027-01' }).previous).toBe('2026-12');
    expect(calendarPeriod({ month: '2024-02' }).to).toBe('2024-02-29');
    expect(calendarPeriod({ month: '2025-02' }).to).toBe('2025-02-28');
    expect(calendarPeriod({}, new Date('2027-01-01T01:00:00+02:00')).month).toBe('2026-12');
    expect(calendarPeriod({ month: '2026-03' }).weeks).toHaveLength(6);
    expect(calendarPeriod({ month: '2021-02' }).weeks).toHaveLength(4);
  });

  it('rejects invalid months, out-of-month days, forged views and ambiguous paging', () => {
    for (const params of [{ month: '2026-13' }, { month: '2026-02', day: '2026-02-29' },
      { month: '2026-12', day: '2027-01-01' }, { day: ['2026-01-01'] }, { view: 'arbitrary' }, { page: '2' }])
      expect(() => calendarPeriod(params)).toThrow();
  });

  it('preserves explicit scope, case-sensitive timeframes and settlement in journal and calendar links', () => {
    const query = readDashboardQuery({ account: 'types', types: ['backtesting','personal'], htf: '1M', ltf: '1m',
      instrument: 'BTC/USD', settlement: 'legacy_unsettled' }, { accounts: [], strategies: [] });
    for (const href of [dayJournalHref(query, december.from), calendarHref(query, december.month, december.from)]) {
      const params = new URL(href, 'http://localhost').searchParams;
      expect(params.getAll('types')).toEqual(['personal','backtesting']);
      expect(params.get('htf')).toBe('1M');
      expect(params.get('ltf')).toBe('1m');
      expect(params.get('settlement')).toBe('legacy_unsettled');
      expect(params.get('instrument')).toBe('BTC/USD');
      expect(params.get('day') ?? params.get('from')).toBe('2026-12-01');
    }
  });

  it('separates flat trading days and empty days even with offsetting gains and losses', () => {
    const flat = calendarReport(fixture([[1,'1.01'],[1,'-1.01']]), december);
    expect(flat.monthly).toMatchObject({ zero: 1, profitableRate: { value: '0' }, averageDay: { value: '0.00' } });
    expect(flat.daily?.metrics.netRExpectancy.state).toBe('undefined');
    const empty = calendarReport(fixture([]), december);
    expect(empty.monthly).toMatchObject({ days: [], best: undefined, worst: undefined, profitableRate: { state: 'undefined' },
      averageDay: { state: 'undefined' }, metrics: { trades: 0, netPnl: '0.00' } });
    expect(empty.daily?.rows).toEqual([]);
  });

  it('retains the actual extrema and profit-factor states for one-sided months', () => {
    const win = calendarReport(fixture([[1,'1'],[1,'5']]), december);
    expect(win.daily).toMatchObject({ best: '5', worst: '1', metrics: { profitFactor: { state: 'unbounded' } } });
    const loss = calendarReport(fixture([[1,'-3'],[1,'-5']]), december);
    expect(loss.daily).toMatchObject({ best: '-3', worst: '-5', metrics: { profitFactor: { value: '0' } } });
  });

  it('pages only matching positions in reverse canonical order and rejects missing details', () => {
    const data = fixture(Array.from({ length: 65 }, () => [1,'2']));
    expect(calendarReport(data, december).daily?.rows).toHaveLength(30);
    expect(calendarReport(data, december, 3).daily?.rows.map(t => t.id)).toEqual(['4','3','2','1','0']);
    expect(() => calendarReport({ ...data, details: {} }, december)).toThrow();
  });

  it('groups postings at UTC midnight, preserves opening balances and checks reconciliation', () => {
    const data: AccountSnapshot = { account_id: 'a', account_type: 'demo', current_balance: null,
      opening: { sequence: '1', id: 'm', recorded_at: '2026-11-01T00:00Z', balance_after: '1000' },
      movements: [
        { id: 'a', sequence: '2', movement_type: 'deposit', amount: '100', balance_before: '1000', balance_after: '1100',
          effective_date: '2025-01-01', recorded_at: '2026-12-02T01:59:59+02:00', trade_id: null, trade_revision: null },
        { id: 'b', sequence: '3', movement_type: 'trade_correction', amount: '-5', balance_before: '1100', balance_after: '1095',
          effective_date: null, recorded_at: '2026-12-02T00:00:00Z', trade_id: 't', trade_revision: 2 },
      ] };
    expect(calendarActivity(data)).toMatchObject({ opening: '1000.00', ending: '1095.00', pnl: '-5.00',
      days: [{ date: '2026-12-01', deposits: '100.00', pnl: '0.00' }, { date: '2026-12-02', pnl: '-5.00' }] });
    expect(calendarActivity({ ...data, current_balance: '1' }).state).toBe('unavailable');
  });
});
