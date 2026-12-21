import { FinancialDecimal as D } from '../finance';
import type Decimal from 'decimal.js';
import { calculateTrade, readFixedRisk, readRiskPercentage, validateTargetPlan } from '../trades';
import { check, fields, row, scalar, type BackupData } from './schema';

type Trade = BackupData['trades'][number];
type Exit = Omit<BackupData['trade_exits'][number], 'trade_id'>;
type Selection = { strategy_id: string; strategy_version: number };
const plan = { allocation_pct: 'd15_12', planned_rr: 'd16_12' } as const;
const exit = { ...plan, position: 'p', take_profit_price: '?d30_12', outcome: 'outcome', realized_r: 'd16_12' } as const;
const rule = { id: 'u', name: 's120', description: '?s4000' } as const;
const versionKey = (s: Selection) => s.strategy_id + ':' + s.strategy_version;

function group<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const id = key(item);
    const list = groups.get(id);
    if (list) list.push(item);
    else groups.set(id, [item]);
  }
  return groups;
}

function checkResults(t: Trade, exits: Exit[]) {
  check(t.duration_hours < 24 && t.duration_minutes < 60);
  const { input, metrics } = calculateTrade({
    balance_before: t.balance_before, risk_pct: t.risk_pct, fixed_risk_amount: t.fixed_risk_amount ?? undefined,
    fees: t.fees, commissions: t.commissions,
    exits: exits.map((e, i) => {
      check(e.position === i + 1);
      if (e.outcome === 'sl' || e.outcome === 'be') check(new D(e.realized_r).eq(e.outcome === 'sl' ? -1 : 0));
      return { ...e, take_profit_price: e.take_profit_price ?? '', actual_r: e.realized_r };
    }),
  });
  check(new D(input.risk_pct).eq(t.risk_pct));
  for (const key of Object.keys(metrics) as (keyof typeof metrics)[]) {
    const expected = metrics[key], value = t[key];
    check(expected === null ? value === null : value !== null && new D(value).eq(expected));
  }
}

function readHistory(snapshot: Record<string, unknown>) {
  // Early journal snapshots predate ledger and fixed-risk fields. Keep the original object untouched.
  const optional = {
    ...('settlement_enabled' in snapshot ? { settlement_enabled: 'b' } : {}),
    ...('account_current_balance' in snapshot ? { account_current_balance: 'd18_2' } : {}),
  };
  const entry = row({ fixed_risk_amount: null, ...snapshot }, {
    ...fields.trades, account: 's80', strategy: 's120', rules: 'array', exits: 'array', ...optional,
  });
  return { entry, rules: entry.rules.map(r => row(r, rule)), exits: entry.exits.map(e => row(e, exit)) };
}

function checkProjects(data: BackupData, accounts: Map<string, BackupData['trading_accounts'][number]>,
  membership: (s: Selection, rule: string) => boolean, valid: (s: Selection) => void) {
  const used = new Set<string>();
  for (const p of data.backtesting_projects) {
    valid(p);
    check(p.account_id === p.id && p.account_type === 'backtesting' &&
      accounts.get(p.account_id)?.account_type === 'backtesting' && !used.has(p.account_id));
    used.add(p.account_id);
    const config = row(p.defaults, {
      instrument: 's80', higher_timeframe: 's40', lower_timeframe: 's40', session_name: '?s80', direction: '?direction',
      risk_mode: 'risk', risk_value: p.defaults.risk_mode === 'fixed' ? 'd18_2' : 'd15_12',
      rule_ids: 'array', targets: 'array', date_from: '?date', date_to: '?date', trade_target: '?p',
    });
    if (config.risk_mode === 'fixed') readFixedRisk(config.risk_value);
    else readRiskPercentage(config.risk_value);
    check(!config.date_from || !config.date_to || config.date_from <= config.date_to);
    check(!config.trade_target || config.trade_target <= 1000000);
    check(new Set(config.rule_ids).size === config.rule_ids.length);
    for (const id of config.rule_ids) check(typeof id === 'string' && scalar(id, 'u') && membership(p, id));
    validateTargetPlan(config.targets.map(v => row(v, plan)));
  }
}

export function validateRelationships(data: BackupData) {
  const accounts = new Map(data.trading_accounts.map(a => [a.id, a]));
  const strategies = new Map(data.strategies.map(s => [s.id, s]));
  const versions = new Map<string, string>();
  let versionCount = 0;
  for (const s of strategies.values()) versionCount += s.current_version;
  for (const v of data.strategy_versions) {
    check(v.version <= (strategies.get(v.strategy_id)?.current_version ?? 0));
    versions.set(v.strategy_id + ':' + v.version, v.name);
  }
  check(versionCount === versions.size);
  const valid = (s: Selection) => check(versions.has(versionKey(s)));
  const rules = new Set<string>();
  for (const r of data.strategy_rules) {
    check(strategies.has(r.strategy_id));
    rules.add(r.strategy_id + ':' + r.id);
  }
  const definitions = new Map<string, BackupData['strategy_version_rules'][number]>();
  const membership = (s: Selection, id: string) => definitions.has(versionKey(s) + ':' + id);
  for (const r of data.strategy_version_rules) {
    const key = r.strategy_id + ':' + r.version;
    check(versions.has(key) && rules.has(r.strategy_id + ':' + r.rule_id) && !definitions.has(key + ':' + r.rule_id));
    definitions.set(key + ':' + r.rule_id, r);
  }
  checkProjects(data, accounts, membership, valid);
  const templates = new Map(data.trade_templates.map(t => [t.id, t]));
  const trades = new Map(data.trades.map(t => [t.id, t]));
  for (const r of [...data.trade_selected_rules, ...data.trade_template_rules]) {
    const parent = 'template_id' in r ? templates.get(r.template_id) : trades.get(r.trade_id);
    check(parent && versionKey(parent) === versionKey(r) && membership(r, r.rule_id));
  }
  const plans = group(data.trade_template_targets, t => t.template_id);
  for (const t of templates.values()) {
    valid(t);
    check(accounts.has(t.account_id));
    readRiskPercentage(t.risk_pct);
    const targets = plans.get(t.id) ?? [];
    validateTargetPlan(targets);
    check(targets.every((t, i) => t.position === i + 1));
    plans.delete(t.id);
  }
  check(!plans.size);
  const selected = group(data.trade_selected_rules, r => r.trade_id);
  const exits = group(data.trade_exits, r => r.trade_id);
  const histories = group(data.trade_revisions, r => r.trade_id);
  const settlements = new Map(data.trade_settlements.map(s => [s.trade_id, s]));
  const postings = new Map<string, Decimal>();
  for (const t of trades.values()) {
    const revisions = histories.get(t.id);
    check(revisions && revisions.length === t.revision);
    const settlement = settlements.get(t.id);
    if (settlement) {
      check(settlement.activated_revision <= t.revision && (settlement.mode !== 'automatic' || settlement.activated_revision === 1));
      settlements.delete(t.id);
    }
    let previous: Trade | undefined;
    for (const [i, revision] of revisions.entries()) {
      const { entry, rules, exits: portions } = readHistory(revision.snapshot);
      check(entry.id === t.id && entry.revision === i + 1 && revision.revision === i + 1 && accounts.has(entry.account_id));
      check(versions.get(versionKey(entry)) === entry.strategy);
      const operation = !previous ? 'created' : previous.deleted_at ? 'restored' : entry.deleted_at ? 'deleted' : 'edited';
      check(revision.operation === operation && !!entry.deleted_at === (operation === 'deleted'));
      const ids = new Set<string>();
      for (const r of rules) {
        const definition = definitions.get(versionKey(entry) + ':' + r.id);
        check(definition && definition.name === r.name && definition.description === r.description && !ids.has(r.id));
        ids.add(r.id);
      }
      checkResults(entry, portions);
      if (entry.revision === t.revision) {
        for (const key of Object.keys(fields.trades) as (keyof Trade)[]) check(t[key] === entry[key]);
        const actual = exits.get(t.id);
        check(actual && actual.length === portions.length);
        for (const [j, portion] of portions.entries()) {
          for (const key of Object.keys(exit) as (keyof Exit)[]) check(portion[key] === actual[j][key]);
        }
        const current = selected.get(t.id) ?? [];
        check(ids.size === current.length && current.every(r => ids.has(r.rule_id)));
      }
      if (settlement && entry.revision >= settlement.activated_revision) {
        const post = (kind: string, account: string, amount: Decimal) => {
          if (!amount.isZero()) postings.set([t.id, entry.revision, kind, account].join(':'), amount);
        };
        const pnl = new D(entry.net_pnl);
        if (entry.revision === settlement.activated_revision) {
          check(!entry.deleted_at);
          post(settlement.mode === 'legacy' ? 'legacy_settlement' : 'trade_settlement', entry.account_id, pnl);
        } else if (previous) {
          const prior = new D(previous.net_pnl);
          if (entry.deleted_at) post('trade_delete', previous.account_id, prior.negated());
          else if (previous.deleted_at) post('trade_restore', entry.account_id, pnl);
          else if (entry.account_id !== previous.account_id) {
            post('trade_move_out', previous.account_id, prior.negated());
            post('trade_move_in', entry.account_id, pnl);
          } else post('trade_correction', entry.account_id, pnl.minus(prior));
        }
      }
      previous = entry;
    }
    histories.delete(t.id);
    exits.delete(t.id);
  }
  check(!histories.size && !exits.size && !settlements.size);
  checkLedger(data, postings);
}

function checkLedger(data: BackupData, postings: Map<string, Decimal>) {
  const ledger = group(data.account_ledger, r => r.account_id);
  const seen = new Set<string>();
  for (const a of data.trading_accounts) {
    check(a.name.trim() && new D(a.initial_balance).gte(0));
    readRiskPercentage(a.default_risk_pct);
    const movements = ledger.get(a.id);
    check(movements?.length);
    let balance = new D(0);
    for (const [i, m] of movements.entries()) {
      check(!seen.has(m.id) && m.sequence === String(i + 1) && balance.eq(m.balance_before));
      seen.add(m.id);
      const amount = new D(m.amount);
      balance = balance.plus(amount);
      check(balance.eq(m.balance_after));
      check(i ? m.movement_type !== 'opening' && !amount.isZero() :
        m.movement_type === 'opening' && amount.eq(a.initial_balance));
      const trading = m.movement_type.startsWith('trade_') || m.movement_type === 'legacy_settlement';
      if (trading) {
        const key = [m.trade_id, m.trade_revision, m.movement_type, a.id].join(':');
        check(postings.get(key)?.eq(amount));
        postings.delete(key);
      } else {
        check(m.trade_id === null && m.trade_revision === null);
        if (m.movement_type === 'deposit') check(amount.gt(0));
        if (m.movement_type === 'withdrawal') check(amount.lt(0) && balance.gte(0));
        if (m.movement_type === 'adjustment') check(m.reason?.trim());
        if (m.movement_type === 'migration_adjustment') check(i === 1);
      }
    }
    check(balance.eq(a.current_balance));
    ledger.delete(a.id);
  }
  check(!ledger.size && !postings.size);
}
