import { readOpeningBalance } from './accounts';
import { isStrategyId, strategyNumber } from './strategies';
import { readActiveTargetPlan, readFixedRisk, readRiskPercentage, readTradeDate, readTradeText, validateTargetPlan,
  type TargetPlan, type TradeOptions } from './trades';
import type { JournalParams } from './journal-query';
import { tradingMetrics } from './analytics/metrics';
import type { AnalyticsTrade, JournalSnapshot } from './analytics/types';

export const backtestingPath = '/dashboard/backtesting';
export const workspacePageSize = 20;
export const testingDayPageSize = 10;
export const projectStates = { active: 'Active', completed: 'Completed', archived: 'Archived' } as const;
export type ProjectState = keyof typeof projectStates;
export type RiskMode = 'percentage' | 'fixed';
export type BacktestingDefaults = {
  instrument: string; higher_timeframe: string; lower_timeframe: string; session_name: string | null;
  direction: 'long' | 'short' | null; risk_mode: RiskMode; risk_value: string;
  rule_ids: string[]; targets: TargetPlan[]; date_from: string | null; date_to: string | null; trade_target: number | null;
};
export type BacktestingProject = {
  name: string; description: string | null; strategy_id: string; strategy_version: number; strategy_name: string;
  defaults: BacktestingDefaults; state: ProjectState; revision: number; updated_at: string;
};
export type BacktestingWorkspace = {
  id: string; account_name: string; initial_balance: string; current_balance: string; default_risk_pct: string;
  project: BacktestingProject | null;
};

export function workspaceName(workspace: BacktestingWorkspace) {
  return workspace.project?.name ?? workspace.account_name;
}

export function asTradeAccount(workspace: BacktestingWorkspace): TradeOptions['accounts'][number] {
  return { id: workspace.id, name: workspace.account_name, current_balance: workspace.current_balance, default_risk_pct: workspace.default_risk_pct };
}

export function readProject(form: FormData, creation: boolean) {
  const name = readTradeText(form, 'name', 'Project name', 80);
  const description = readTradeText(form, 'description', 'Description and research notes', 4000, true) || null;
  const strategy_id = form.get('strategy_id');
  const strategy_version = strategyNumber(form.get('strategy_version'));
  if (!isStrategyId(strategy_id) || !strategy_version) throw new Error('Choose a strategy and published version.');
  const direction = form.get('direction') || null;
  if (direction !== null && direction !== 'long' && direction !== 'short') throw new Error('Choose a valid default direction.');
  const mode = form.get('risk_mode');
  if (mode !== 'fixed' && mode !== 'percentage') throw new Error('Choose a risk mode.');
  const riskValue = readTradeText(form, 'risk_value', 'Default risk', 40);
  const risk = mode === 'fixed' ? readFixedRisk(riskValue) : readRiskPercentage(riskValue);
  const initial_balance = creation ? readOpeningBalance(form) : undefined;
  if (initial_balance !== undefined && mode === 'fixed' && risk.gt(initial_balance)) {
    throw new Error('Fixed USD risk cannot exceed the opening balance.');
  }
  const parseDate = (key: string) => {
    const value = readTradeText(form, key, 'Research date', 10, true);
    return value ? readTradeDate(value) : null;
  };
  const date_from = parseDate('date_from'), date_to = parseDate('date_to');
  if (date_from && date_to && date_from > date_to) throw new Error('The research start must be on or before its end date.');
  const rawTarget = readTradeText(form, 'trade_target', 'Target trade count', 7, true);
  const trade_target = strategyNumber(rawTarget);
  if (rawTarget && (!trade_target || trade_target > 1000000)) throw new Error('Enter a target between 1 and 1,000,000 trades.');
  const rule_ids = [...new Set(form.getAll('rule_id').map((id) => {
    if (!isStrategyId(id)) throw new Error('Invalid strategy rule.');
    return id.toLowerCase();
  }))].sort();
  const targets = validateTargetPlan(readActiveTargetPlan(form))
    .map(({ portion, rr }) => ({ allocation_pct: portion.toFixed(), planned_rr: rr.toFixed() }));
  return {
    name, description, strategy_id, strategy_version, direction, risk_mode: mode, risk_value: risk.toFixed(),
    instrument: readTradeText(form, 'instrument', 'Instrument', 80),
    session_name: readTradeText(form, 'session_name', 'Trading session', 80, true) || null,
    higher_timeframe: readTradeText(form, 'higher_timeframe', 'Higher timeframe', 40),
    lower_timeframe: readTradeText(form, 'lower_timeframe', 'Lower timeframe', 40),
    initial_balance, date_from, date_to, trade_target, rule_ids, targets,
  };
}

export function testingDay(raw: string | string[] | undefined, defaultDate?: string | null, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  if (raw === undefined) return defaultDate && defaultDate <= today ? defaultDate : today;
  if (typeof raw !== 'string' || readTradeDate(raw) > today) throw new Error('Choose a historical testing date in UTC.');
  return raw;
}

export function shiftTestingDay(day: string, offset: -1 | 1) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  const next = date.toISOString().slice(0, 10);
  return /^[1-9]\d{3}-/.test(next) ? next : null;
}

export function dailyBacktesting(snapshot: JournalSnapshot, offset: number, selectedDay?: string) {
  const days = new Map<string, AnalyticsTrade[]>();
  for (const trade of snapshot.trades) {
    const day = days.get(trade.trade_date);
    if (day) day.push(trade);
    else days.set(trade.trade_date, [trade]);
  }
  // SQL journals ascend by trade date and their existing canonical tie-breakers.
  const entries = [...days].reverse().slice(offset, offset + testingDayPageSize);
  return {
    total: days.size,
    selected: selectedDay === undefined ? undefined : tradingMetrics(days.get(selectedDay) ?? []),
    rows: entries.map(([date, trades]) => ({ date, metrics: tradingMetrics(trades) })),
  };
}

export function comparisonIds(params: JournalParams) {
  const values = Array.isArray(params.account) ? params.account.filter(Boolean) : params.account ? [params.account] : [];
  const ids = values.map((value) => value.toLowerCase());
  if (ids.length > 4 || new Set(ids).size !== ids.length || ids.some((value) => !isStrategyId(value))) {
    throw new Error('Choose two to four distinct Backtesting workspaces.');
  }
  return ids;
}

export function workspaceHref(id: string, view?: string, day?: string) {
  const query = new URLSearchParams();
  if (view) query.set('view', view);
  if (day) query.set('day', day);
  return backtestingPath + '/' + id + (query.size ? '?' + query.toString() : '');
}
