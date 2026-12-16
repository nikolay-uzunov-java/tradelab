import { decimal, roundUsd } from './finance';
import { isStrategyId, strategyNumber, type Rule } from './strategies';

export const journalPath = '/dashboard/journal';
export const tradePageSize = 30;
export const exitOutcomes = { tp: 'Take Profit', sl: 'Stop Loss', be: 'Break Even', custom: 'Custom R' } as const;

export type ExitDraft = {
  allocation_pct: string; planned_rr: string; outcome: string; actual_r: string; take_profit_price: string;
};
export type FinancialDraft = {
  balance_before: string; risk_pct: string; fixed_risk_amount?: string; fees: string; commissions: string; exits: ExitDraft[];
};
export type TradeOptions = {
  accounts: { id: string; name: string; current_balance: string; default_risk_pct: string }[];
  strategies: { id: string; name: string; archived: boolean; current_version: number }[];
};
export type TradeStrategy = { id: string; name: string; archived: boolean; current_version: number; version: number; versions: number[]; rules: Rule[] };

export function displayDecimal(value: string) {
  return value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value;
}

function amount(value: string, label: string, digits: number, scale: number, nonnegative = true) {
  let parsed;
  try {
    parsed = decimal(value.trim());
  } catch {
    throw new Error(label + ' must be a decimal number using a period.');
  }
  if ((nonnegative && parsed.lt(0)) || parsed.abs().gte('1' + '0'.repeat(digits)) || parsed.decimalPlaces() > scale) {
    throw new Error(label + ' is outside the supported range or precision.');
  }
  return parsed;
}

function price(value: string, label: string) {
  if (!value.trim()) return null;
  const parsed = amount(value, label, 18, 12);
  if (!parsed.gt(0)) throw new Error(label + ' must be greater than zero.');
  return parsed.toFixed();
}

export function readRiskPercentage(value: string) {
  const riskPct = amount(value, 'Risk percentage', 3, 12);
  if (riskPct.gt(100)) throw new Error('Risk percentage must be between 0 and 100.');
  return riskPct;
}

export function readFixedRisk(value: string) {
  return amount(value, 'Fixed USD risk', 16, 2);
}

export function calculateRisk(balanceBefore: string, riskPercentage: string, fixedRisk?: string) {
  const balance = amount(balanceBefore, 'Balance before trade', 16, 2);
  if (fixedRisk !== undefined) {
    const risk = readFixedRisk(fixedRisk);
    if (risk.gt(balance)) throw new Error('Fixed USD risk cannot exceed the balance before the trade.');
    const riskPct = balance.isZero() ? decimal('0') : risk.mul(100).div(balance).toDecimalPlaces(12);
    return { balance, riskPct, risk };
  }
  const riskPct = readRiskPercentage(riskPercentage);
  return { balance, riskPct, risk: balance.mul(riskPct).div(100) };
}

export type TargetPlan = Pick<ExitDraft, 'allocation_pct' | 'planned_rr'>;

export function validateTargetPlan(targets: TargetPlan[]) {
  if (targets.length < 1 || targets.length > 2) throw new Error('Choose one or two active targets.');
  let allocation = decimal('0');
  const plan = targets.map((exit, index) => {
    const target = 'TP' + (index + 1);
    const portion = amount(exit.allocation_pct, target + ' allocation', 3, 12);
    const rr = amount(exit.planned_rr, target + ' planned RR', 4, 12);
    if (!portion.gt(0) || portion.gt(100)) throw new Error(target + ' allocation must be greater than 0 and at most 100.');
    if (!rr.gt(0)) throw new Error(target + ' planned RR must be greater than zero.');
    allocation = allocation.plus(portion);
    return { portion, rr };
  });
  if (!allocation.eq(100)) throw new Error('Active allocations must add up to exactly 100%.');
  return plan;
}

export function calculateTrade(draft: FinancialDraft) {
  const { balance, riskPct, risk } = calculateRisk(draft.balance_before, draft.risk_pct, draft.fixed_risk_amount);
  const fees = amount(draft.fees, 'Fees', 16, 2);
  const commissions = amount(draft.commissions, 'Commissions', 16, 2);
  const plan = validateTargetPlan(draft.exits);
  let planned = decimal('0');
  let grossR = decimal('0');
  const exits = draft.exits.map((exit, index) => {
    const target = 'TP' + (index + 1);
    const { portion, rr } = plan[index];
    if (!Object.hasOwn(exitOutcomes, exit.outcome)) throw new Error('Choose an actual exit result for ' + target + '.');
    const actual = exit.outcome === 'custom' || (exit.outcome === 'tp' && exit.actual_r.trim()) ?
      amount(exit.actual_r, target + ' realized R', 4, 12, exit.outcome !== 'custom') : null;
    const realized = exit.outcome === 'sl' ? decimal('-1') : exit.outcome === 'be' ? decimal('0') : actual ?? rr;
    const fraction = portion.div(100);
    planned = planned.plus(fraction.mul(rr));
    grossR = grossR.plus(fraction.mul(realized));
    return {
      allocation_pct: portion.toFixed(), planned_rr: rr.toFixed(), outcome: exit.outcome,
      actual_r: actual?.toFixed() ?? null, take_profit_price: price(exit.take_profit_price, target + ' price'),
    };
  });

  const gross = risk.mul(grossR);
  const net = decimal(roundUsd(gross.minus(fees).minus(commissions)));
  const ratio = (value: typeof net, denominator: typeof net) =>
    denominator.gt(0) ? value.div(denominator).toDecimalPlaces(12).toFixed() : null;

  return {
    input: { balance_before: balance.toFixed(), risk_pct: riskPct.toFixed(), fees: fees.toFixed(), commissions: commissions.toFixed(), exits,
      ...(draft.fixed_risk_amount === undefined ? {} : { fixed_risk_amount: risk.toFixed() }) },
    metrics: {
      risk_amount: risk.toFixed(), planned_rr: planned.toFixed(), gross_r: grossR.toFixed(),
      gross_pnl: roundUsd(gross), net_pnl: net.toFixed(2), net_r: ratio(net, risk),
      return_pct: ratio(net.mul(100), balance), balance_after: balance.plus(net).toFixed(2),
    },
  };
}

function readField(form: FormData, key: string) {
  const value = form.get(key);
  if (value === null) return '';
  if (typeof value !== 'string') throw new Error('Enter text values for trade details.');
  return value;
}

export function readTradeText(form: FormData, key: string, label: string, max: number, optional = false) {
  const value = readField(form, key).replace(/^[\s\u0085]+|[\s\u0085]+$/g, '');
  if ((!optional && !value) || [...value].length > max || value.includes('\0')) {
    throw new Error(label + (optional ? ' must contain at most ' : ' is required and must contain at most ') + max + ' characters.');
  }
  return value;
}

function dateTime(value: string, timestamp: boolean) {
  const pattern = timestamp ? /^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}$/ : /^[1-9]\d{3}-\d{2}-\d{2}$/;
  if (!pattern.test(value)) throw new Error('Enter a valid trade date and UTC timestamps.');
  const iso = timestamp ? value + ':00Z' : value + 'T00:00:00Z';
  const date = new Date(iso);
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, value.length) !== value) {
    throw new Error('Enter a valid trade date and UTC timestamps.');
  }
  return date;
}

export function readTradeDate(value: string) {
  dateTime(value, false);
  return value;
}

export function readTradeConfiguration(form: FormData) {
  const accountId = form.get('account_id');
  const strategyId = form.get('strategy_id');
  const version = strategyNumber(form.get('strategy_version'));
  if (!isStrategyId(accountId) || !isStrategyId(strategyId) || !version) {
    throw new Error('Select an account, a strategy and a strategy version.');
  }
  const ruleIds = form.getAll('rule_id').map((id) => {
    if (!isStrategyId(id)) throw new Error('Invalid strategy rule.');
    return id.toLowerCase();
  });
  const direction = form.get('direction');
  if (direction !== 'long' && direction !== 'short') throw new Error('Choose Long or Short.');
  return {
    account_id: accountId, strategy_id: strategyId, strategy_version: version,
    rule_ids: [...new Set(ruleIds)].sort(), direction,
    instrument: readTradeText(form, 'instrument', 'Instrument', 80),
    session_name: readTradeText(form, 'session_name', 'Trading session', 80),
    higher_timeframe: readTradeText(form, 'higher_timeframe', 'Higher timeframe', 40),
    lower_timeframe: readTradeText(form, 'lower_timeframe', 'Lower timeframe', 40),
  };
}

export function readActiveTargetPlan(form: FormData): TargetPlan[] {
  const targets = readField(form, 'target_count');
  if (targets !== '1' && targets !== '2') throw new Error('Choose one or two active targets.');
  return Array.from({ length: Number(targets) }, (_, index) => {
    const field = (key: string) => readField(form, 'tp' + (index + 1) + '_' + key);
    return {
      allocation_pct: targets === '1' ? '100' : field('allocation_pct'),
      planned_rr: field('planned_rr'),
    };
  });
}

function readActiveTargets(form: FormData): ExitDraft[] {
  return readActiveTargetPlan(form).map((target, index) => {
    const field = (key: string) => readField(form, 'tp' + (index + 1) + '_' + key);
    return { ...target, outcome: field('outcome'), actual_r: field('actual_r'), take_profit_price: field('take_profit_price') };
  });
}

export function readTrade(form: FormData) {
  const configuration = readTradeConfiguration(form);
  const tradeDate = readTradeDate(readField(form, 'trade_date'));
  const entry = readField(form, 'entry_at');
  const exit = readField(form, 'exit_at');
  const entryDate = entry ? dateTime(entry, true) : null;
  const exitDate = exit ? dateTime(exit, true) : null;
  function duration(key: string, max: number) {
    const raw = readField(form, key);
    if (!/^\d{1,6}$/.test(raw) || Number(raw) > max) throw new Error('Enter valid nonnegative duration values.');
    return Number(raw);
  }
  const days = duration('duration_days', 999999);
  const hours = duration('duration_hours', 23);
  const minutes = duration('duration_minutes', 59);
  if (entryDate && exitDate && (exitDate.valueOf() - entryDate.valueOf()) / 60000 !== days * 1440 + hours * 60 + minutes) {
    throw new Error('Exit must be at or after entry, and the UTC timestamps must match the entered duration.');
  }

  const mode = readField(form, 'risk_mode');
  if (mode && mode !== 'percentage' && mode !== 'fixed') throw new Error('Choose a supported risk mode.');
  const financial = calculateTrade({
    balance_before: readField(form, 'balance_before'), risk_pct: readField(form, 'risk_pct'),
    fixed_risk_amount: mode === 'fixed' ? readField(form, 'fixed_risk_amount') : undefined,
    fees: readField(form, 'fees'), commissions: readField(form, 'commissions'), exits: readActiveTargets(form),
  });

  return {
    ...financial.input, ...configuration, trade_date: tradeDate,
    entry_price: price(readField(form, 'entry_price'), 'Entry price'), stop_price: price(readField(form, 'stop_price'), 'Stop-loss price'),
    notes: readTradeText(form, 'notes', 'Notes', 8000, true) || null,
    outcome_label: readTradeText(form, 'outcome_label', 'Outcome label', 80),
    duration_days: days, duration_hours: hours, duration_minutes: minutes,
    entry_at: entry ? entry + ':00Z' : null, exit_at: exit ? exit + ':00Z' : null,
  };
}

export type TradeSummary = {
  id: string; instrument: string; trade_date: string; direction: 'long' | 'short'; account: string;
  strategy: string; strategy_version: number; net_pnl: string;
};

export type TradeHistoryRow = TradeSummary & Pick<TradeDetail, 'planned_rr' | 'risk_amount' | 'net_r' | 'return_pct' | 'fixed_risk_amount'>;

type TradeInput = ReturnType<typeof readTrade>;
type TradeMetrics = ReturnType<typeof calculateTrade>['metrics'];
export type TradeDetail = Omit<TradeInput, 'exits' | 'rule_ids' | 'fixed_risk_amount'> & TradeSummary & TradeMetrics & {
  fixed_risk_amount?: string | null;
  revision: number;
  deleted_at: string | null;
  settlement_enabled?: boolean;
  account_current_balance?: string;
  rules: Rule[];
  exits: (Omit<ExitDraft, 'actual_r' | 'take_profit_price'> & {
    position: number; realized_r: string; take_profit_price: string | null;
  })[];
};
