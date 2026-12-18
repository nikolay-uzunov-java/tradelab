import type { AccountSnapshot, AnalyticsTarget, AnalyticsTrade, JournalSnapshot } from './types';
import type { CalendarSnapshot } from './calendar';

// Positional wire contract of 202612170001_compact_analytics.sql. Never convert exact amounts to JS numbers.
type TargetRow = [number, AnalyticsTarget['outcome'], string, string, string];
type TradeRow = [string, AnalyticsTrade['account_type'], string, number, string, string, string | null, string,
  AnalyticsTrade['direction'], string, string, string, number, string, string | null, string, string,
  string | null, string, string, boolean, string[], TargetRow[]];
type Movement = AccountSnapshot['movements'][number];
type MovementRow = [string, string, Movement['movement_type'], string, string, string, string, string | null,
  string | null, number | null];

export type JournalWire = Omit<JournalSnapshot,'trades'> & { trades: TradeRow[] };
export type CalendarWire = JournalWire & Pick<CalendarSnapshot,'details'>;
export type AccountWire = Omit<AccountSnapshot,'movements'> & { movements: MovementRow[] };

function target(row: TargetRow): AnalyticsTarget {
  if (row.length !== 5) throw Error('Invalid target snapshot');
  const [position, outcome, allocation_pct, planned_rr, realized_r] = row;
  return { position, outcome, allocation_pct, planned_rr, realized_r };
}

function trade(row: TradeRow): AnalyticsTrade {
  if (row.length !== 23) throw Error('Invalid position snapshot');
  const [id, account_type, strategy_id, strategy_version, trade_date, created_at, exit_at, instrument, direction,
    session_name, higher_timeframe, lower_timeframe, duration_minutes, net_pnl, net_r, gross_r, planned_rr, return_pct,
    fees, commissions, settled, rule_ids, targets] = row;
  return { id, account_type, strategy_id, strategy_version, trade_date, created_at, exit_at, instrument, direction,
    session_name, higher_timeframe, lower_timeframe, duration_minutes, net_pnl, net_r, gross_r, planned_rr, return_pct,
    fees, commissions, settled, rule_ids, targets: targets.map(target) };
}

export function decodeJournal(data: CalendarWire): CalendarSnapshot;
export function decodeJournal(data: JournalWire): JournalSnapshot;
export function decodeJournal(data: JournalWire): JournalSnapshot {
  return { ...data, trades: data.trades.map(trade) };
}

export function decodeAccount(data: AccountWire): AccountSnapshot {
  return { ...data, movements: data.movements.map(row => {
    if (row.length !== 10) throw Error('Invalid ledger snapshot');
    const [id, sequence, movement_type, amount, balance_before, balance_after, recorded_at, effective_date, trade_id, trade_revision] = row;
    return { id, sequence, movement_type, amount, balance_before, balance_after, recorded_at, effective_date, trade_id, trade_revision };
  }) };
}
