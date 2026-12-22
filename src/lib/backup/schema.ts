// The v1 schema is closed. New columns require an explicit portability decision.
export const fields = {
  trading_accounts: {
    id: 'u', name: 's80', account_type: 'type', currency: 'USD',
    initial_balance: 'd18_2', current_balance: 'd18_2', default_risk_pct: 'd15_12', created_at: 't',
  },
  strategies: {
    id: 'u', archived: 'b', current_version: 'p', created_at: 't',
    updated_at: 't',
  },
  strategy_versions: {
    strategy_id: 'u', version: 'p', name: 's120', description: '?s4000',
    created_at: 't',
  },
  strategy_rules: {
    strategy_id: 'u', id: 'u',
  },
  strategy_version_rules: {
    strategy_id: 'u', version: 'p', rule_id: 'u', name: 's120',
    description: '?s4000', position: 'p',
  },
  trades: {
    id: 'u', account_id: 'u', strategy_id: 'u', strategy_version: 'p',
    instrument: 's80', trade_date: 'date', direction: 'direction', session_name: 's80',
    entry_price: '?d30_12', stop_price: '?d30_12', notes: '?s8000', outcome_label: 's80',
    higher_timeframe: 's40', lower_timeframe: 's40', duration_days: 'n', duration_hours: 'n',
    duration_minutes: 'n', entry_at: '?t', exit_at: '?t', balance_before: 'd18_2',
    risk_pct: 'd15_12', risk_amount: 'd32_16', fixed_risk_amount: '?d18_2', planned_rr: 'd32_26',
    gross_r: 'd32_26', fees: 'd18_2', commissions: 'd18_2', gross_pnl: 'd24_2',
    net_pnl: 'd24_2', net_r: '?d64_12', return_pct: '?d64_12', balance_after: 'd24_2',
    created_at: 't', updated_at: 't', deleted_at: '?t', revision: 'p',
  },
  trade_selected_rules: {
    trade_id: 'u', strategy_id: 'u', strategy_version: 'p', rule_id: 'u',
  },
  trade_exits: {
    trade_id: 'u', position: 'p', allocation_pct: 'd15_12', planned_rr: 'd16_12',
    take_profit_price: '?d30_12', outcome: 'outcome', realized_r: 'd16_12',
  },
  trade_revisions: {
    trade_id: 'u', revision: 'p', operation: 'operation', recorded_at: 't',
    snapshot: 'object',
  },
  trade_settlements: {
    trade_id: 'u', activated_revision: 'p', mode: 'mode', activated_at: 't',
  },
  account_ledger: {
    id: 'u', account_id: 'u', sequence: 'sequence', movement_type: 'movement',
    amount: 'd25_2', balance_before: 'd18_2', balance_after: 'd18_2', recorded_at: 't',
    effective_date: '?date', reason: '?s500', trade_id: '?u', trade_revision: '?p',
  },
  trade_templates: {
    id: 'u', account_id: 'u', strategy_id: 'u', strategy_version: 'p',
    name: 's120', description: '?s4000', instrument: 's80', direction: 'direction',
    session_name: 's80', risk_pct: 'd15_12', higher_timeframe: 's40', lower_timeframe: 's40',
    revision: 'p', updated_at: 't',
  },
  trade_template_rules: {
    template_id: 'u', strategy_id: 'u', strategy_version: 'p', rule_id: 'u',
  },
  trade_template_targets: {
    template_id: 'u', position: 'p', allocation_pct: 'd15_12', planned_rr: 'd16_12',
  },
  backtesting_projects: {
    id: 'u', account_id: 'u', account_type: 'type', name: 's80',
    description: '?s4000', strategy_id: 'u', strategy_version: 'p', defaults: 'object',
    state: 'state', revision: 'p', created_at: 't', updated_at: 't',
  },
} as const;

export const order = {
  trading_accounts: ['id'],
  strategies: ['id'],
  strategy_versions: ['strategy_id', 'version'],
  strategy_rules: ['strategy_id', 'id'],
  strategy_version_rules: ['strategy_id', 'version', 'position'],
  trades: ['id'],
  trade_selected_rules: ['trade_id', 'rule_id'],
  trade_exits: ['trade_id', 'position'],
  trade_revisions: ['trade_id', 'revision'],
  trade_settlements: ['trade_id'],
  account_ledger: ['account_id', 'sequence'],
  trade_templates: ['id'],
  trade_template_rules: ['template_id', 'rule_id'],
  trade_template_targets: ['template_id', 'position'],
  backtesting_projects: ['id'],
} as const;

export const limits = { rows: 350_000, bytes: 128 * 1024 * 1024, milliseconds: 60_000 };
export const format = { product: 'TradeLab', formatVersion: 1, sourceSchema: '202612180001', currency: 'USD' } as const;

const enums: Record<string, string[]> = {
  direction: ['long', 'short'],
  type: ['personal', 'demo', 'backtesting', 'prop_firm'],
  USD: ['USD'],
  state: ['active', 'completed', 'archived'],
  mode: ['automatic', 'legacy'],
  risk: ['fixed', 'percentage'],
  operation: ['created', 'edited', 'deleted', 'restored'],
  outcome: ['tp', 'sl', 'be', 'custom'],
  movement: ['opening', 'migration_adjustment', 'deposit', 'withdrawal', 'adjustment',
    'trade_settlement', 'trade_correction', 'trade_delete', 'trade_restore', 'trade_move_out', 'trade_move_in', 'legacy_settlement'],
};

type Shape = Record<string, string>;
type Value<T extends string> = T extends `?${infer S}` ? Value<S> | null :
  T extends 'p' | 'n' ? number : T extends 'b' ? boolean :
  T extends 'object' ? Record<string, unknown> : T extends 'array' ? unknown[] : string;
export type Row<T extends Shape> = { -readonly [K in keyof T]: Value<T[K]> };
export type Entity = keyof typeof fields;
export type BackupData = { [K in Entity]: Row<(typeof fields)[K]>[] };
export type Manifest = Record<Entity, number>;
export const entities = Object.keys(fields) as Entity[];

export class BackupLimit extends Error {}
export function check(value: unknown): asserts value {
  if (!value) throw new Error('Invalid TradeLab backup');
}

export function record(value: unknown): asserts value is Record<string, unknown> {
  check(value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype);
}

export function keys(value: unknown, names: string[]): asserts value is Record<string, unknown> {
  record(value);
  check(Object.keys(value).length === names.length && names.every(k => Object.hasOwn(value, k)));
}

export function scalar(value: unknown, type: string): boolean {
  if (type.startsWith('?')) return value === null || scalar(value, type.slice(1));
  if (type === 'object') { record(value); return true; }
  if (type === 'array') return Array.isArray(value);
  if (type === 'b') return typeof value === 'boolean';
  if (type === 'n' || type === 'p') return typeof value === 'number' && Number.isInteger(value) &&
    value >= (type === 'p' ? 1 : 0) && value <= 2147483647;
  if (typeof value !== 'string') return false;
  if (type === 'u') return /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
  if (type === 'sequence') return /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= BigInt('9223372036854775807');
  if (type === 'date' || type === 't') {
    const pattern = type === 'date' ? /^\d{4}-\d\d-\d\d$/ :
      /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|\+00:00)$/;
    const date = new Date(value);
    return !value.startsWith('0000-') && pattern.test(value) && Number.isFinite(date.valueOf()) &&
      date.toISOString().slice(0,10) === value.slice(0,10);
  }
  if (/^s\d+$/.test(type)) return !value.includes('\0') && [...value].length <= Number(type.slice(1));
  const spec = /^d(\d+)_(\d+)$/.exec(type);
  if (!spec) return enums[type].includes(value);
  const number = /^-?(0|[1-9]\d*)(?:\.(\d+))?$/.exec(value);
  return !!number && number[1].length <= Number(spec[1]) - Number(spec[2]) && (number[2]?.length ?? 0) <= Number(spec[2]);
}

export function row<const T extends Shape>(value: unknown, shape: T): Row<T> {
  record(value);
  check(Object.keys(value).length === Object.keys(shape).length);
  for (const k in shape) check(Object.hasOwn(value, k) && scalar(value[k], shape[k]));
  return value as Row<T>;
}

export function manifest(data: unknown): Manifest {
  keys(data, entities);
  let total = 0;
  const counts = {} as Manifest;
  for (const name of entities) {
    const records = data[name];
    check(Array.isArray(records));
    counts[name] = records.length;
    total += records.length;
  }
  if (total > limits.rows) throw new BackupLimit();
  return counts;
}

export function readSnapshot(input: unknown) {
  keys(input, ['exportedAt', 'manifest', 'data']);
  check(scalar(input.exportedAt, 't'));
  const counts = manifest(input.data);
  keys(input.manifest, entities);
  const data = input.data as BackupData;
  for (const name of entities) {
    check(input.manifest[name] === counts[name]);
    let previous: Record<string, unknown> | undefined;
    for (const item of data[name]) {
      const current: Record<string, unknown> = row(item, fields[name]);
      if (previous) {
        const key = order[name].find(k => previous![k] !== current[k]);
        check(key);
        const a = previous[key] as string | number;
        const b = current[key] as string | number;
        check(key === 'sequence' ? BigInt(a) < BigInt(b) : a < b);
      }
      previous = current;
    }
  }
  return { exportedAt: input.exportedAt as string, manifest: counts, data };
}
