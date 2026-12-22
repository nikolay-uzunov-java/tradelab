import { randomUUID } from 'node:crypto';
import type { BackupData } from '../backup/schema';
import { check } from '../backup/schema';

// Assign independent UUIDs in source key order. Preserve the v1 order of
// child collections and project rule lists without touching arbitrary text.
function identities(ids: string[]) {
  const values = ids.map(() => randomUUID()).sort();
  const map = new Map(ids.map((id,i) => [id, values[i]]));
  return (key: string) => {
    const id = map.get(key);
    check(id);
    return id;
  };
}

export function remap(data: BackupData): BackupData {
  const account = identities(data.trading_accounts.map(t => t.id));
  const strategy = identities(data.strategies.map(t => t.id));
  const rule = identities(data.strategy_rules.map(r => r.strategy_id + ':' + r.id));
  const trade = identities(data.trades.map(t => t.id));
  const template = identities(data.trade_templates.map(t => t.id));
  function selection<T extends { strategy_id: string; rule_id: string }>(s: T) {
    return { ...s, strategy_id:strategy(s.strategy_id), rule_id:rule(s.strategy_id + ':' + s.rule_id) };
  }
  return {
    trading_accounts: data.trading_accounts.map(a => ({...a,id:account(a.id)})),
    strategies: data.strategies.map(s => ({...s,id:strategy(s.id)})),
    strategy_versions: data.strategy_versions.map(v => ({...v,strategy_id:strategy(v.strategy_id)})),
    strategy_rules: data.strategy_rules.map(r => ({strategy_id:strategy(r.strategy_id),id:rule(r.strategy_id + ':' + r.id)})),
    strategy_version_rules: data.strategy_version_rules.map(selection),
    trades: data.trades.map(t => ({...t,id:trade(t.id),account_id:account(t.account_id),strategy_id:strategy(t.strategy_id)})),
    trade_selected_rules: data.trade_selected_rules.map(r => ({...selection(r),trade_id:trade(r.trade_id)})),
    trade_exits: data.trade_exits.map(e => ({...e,trade_id:trade(e.trade_id)})),
    trade_revisions: data.trade_revisions.map(r => {
      const s = r.snapshot;
      return {...r,trade_id:trade(r.trade_id),snapshot:{
        ...s,id:trade(s.id as string),account_id:account(s.account_id as string),strategy_id:strategy(s.strategy_id as string),
        rules:(s.rules as {id:string}[]).map(x => ({...x,id:rule(s.strategy_id + ':' + x.id)})),
      }};
    }),
    trade_settlements: data.trade_settlements.map(s => ({...s,trade_id:trade(s.trade_id)})),
    account_ledger: data.account_ledger.map(m => ({...m,id:randomUUID(),account_id:account(m.account_id),
      trade_id:m.trade_id === null ? null : trade(m.trade_id)})),
    trade_templates: data.trade_templates.map(t => ({...t,id:template(t.id),account_id:account(t.account_id),strategy_id:strategy(t.strategy_id)})),
    trade_template_rules: data.trade_template_rules.map(r => ({...selection(r),template_id:template(r.template_id)})),
    trade_template_targets: data.trade_template_targets.map(r => ({...r,template_id:template(r.template_id)})),
    backtesting_projects: data.backtesting_projects.map(p => ({...p,id:account(p.id),account_id:account(p.account_id),
      strategy_id:strategy(p.strategy_id),defaults:{...p.defaults,
        rule_ids:(p.defaults.rule_ids as string[]).map(id => rule(p.strategy_id + ':' + id))}})),
  };
}
