import type { accountTypes } from '../accounts';
import type { LedgerMovement } from '../ledger';

export type AccountType = keyof typeof accountTypes;
export type JournalScope =
  | { accountId: string; accountTypes?: never }
  | { accountId?: never; accountTypes: readonly [AccountType, ...AccountType[]] };

export type Period = { date_from?: string; date_to?: string };
export type JournalFilters = Period & {
  strategy_id?: string;
  strategy_version?: number;
  instrument?: string;
  direction?: 'long' | 'short';
  session?: string;
  htf?: string;
  ltf?: string;
  settlement?: 'all' | 'settled' | 'legacy_unsettled';
};

export type AnalyticsTarget = {
  position: number;
  outcome: 'tp' | 'sl' | 'be' | 'custom';
  allocation_pct?: string;
  planned_rr?: string;
  realized_r?: string;
};

export type AnalyticsTrade = {
  id: string;
  account_type: AccountType;
  strategy_id: string;
  strategy_version: number;
  trade_date: string;
  created_at: string;
  exit_at: string | null;
  instrument: string;
  direction: 'long' | 'short';
  session_name: string;
  higher_timeframe: string;
  lower_timeframe: string;
  duration_minutes: number;
  net_pnl: string;
  net_r: string | null;
  gross_r: string;
  planned_rr: string;
  return_pct: string | null;
  fees: string;
  commissions: string;
  settled: boolean;
  rule_ids: readonly string[];
  targets: readonly AnalyticsTarget[];
};

export type HistoricalVersion = {
  strategy_id: string;
  version: number;
  name: string;
  rules: readonly { id: string; name: string; description: string | null }[];
};

export type JournalSnapshot = {
  account_types: readonly AccountType[];
  use_exit_time: boolean;
  trades: readonly AnalyticsTrade[];
  versions: readonly HistoricalVersion[];
};

export type AccountSnapshot = {
  account_id: string;
  account_type: AccountType;
  current_balance: string | null;
  opening: Pick<LedgerMovement, 'id' | 'sequence' | 'recorded_at' | 'balance_after'> | null;
  movements: readonly Omit<LedgerMovement, 'reason'>[];
};

export type Metric =
  | { state: 'value'; value: string; eligible: number }
  | { state: 'unbounded' | 'undefined' | 'unavailable'; reason: string; eligible: number };
