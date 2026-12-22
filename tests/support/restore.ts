import { expect } from '@playwright/test';
import { type BackupData, entities } from '../../src/lib/backup/schema';
import { backupFixture } from './backup';
import { tradeInput, portion } from './journal';
import { makeProject } from './backtesting';

export async function restoreSource(label:'restore-api'|'restore-browser') {
  const fixture = await backupFixture(label);
  const {client,ids,inputs,standalone} = fixture;
  const strategy = inputs[0].strategy_id;
  const project = await makeProject(client,strategy,'Fixed history');
  for (const [balance, outcome] of [['1000','tp'],['1150','sl']] as const) {
    const input = tradeInput(project.id,strategy,{balance_before:balance,fixed_risk_amount:'50',rule_ids:[fixture.inputs[0].rule_ids[0]],
      trade_date:'2025-01-03',entry_at:null,exit_at:null,exits:[portion('100','3',outcome)],
      notes:'<script>window.pwned=1</script> ' + strategy});
    expect((await client.rpc('record_backtesting_trade',{p_account:project.id,p_expected:1,p_id:crypto.randomUUID(),p_input:input})).error).toBeNull();
  }
  expect((await client.rpc('save_backtesting_project',{p_id:project.id,p_expected:1,
    p_input:{...project.settings,rule_ids:[fixture.inputs[0].rule_ids[0]]}})).error).toBeNull();
  expect((await client.rpc('set_backtesting_state',{p_id:project.id,p_expected:2,p_state:'archived'})).error).toBeNull();
  for (const [rev, account] of [[1,standalone],[2,inputs[3].account_id]] as const) {
    expect((await client.rpc('edit_trade',{p_id:ids[3],p_expected:rev,p_request_id:crypto.randomUUID(),
      p_input:{...inputs[3],account_id:account}})).error).toBeNull();
  }
  return fixture;
}

// Both exports are in v1 key order. Compare *every* field, translating only known
// structured references. Free text (including a literal source UUID) must survive.
export function compareArchives(source:BackupData, dest:BackupData) {
  const ids = new Map<string,string>();
  for (const k of ['trading_accounts','strategies','strategy_rules','trades','trade_templates','account_ledger'] as const) {
    expect(dest[k].length).toBe(source[k].length);
    dest[k].forEach((r,i) => {
      expect(r.id).not.toBe(source[k][i].id);
      ids.set(r.id,source[k][i].id);
    });
  }
  function normalize(value:unknown, key = ''):unknown {
    if (Array.isArray(value)) return value.map(x => normalize(x,key));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,normalize(v,k)]));
    if (typeof value === 'string' && ['id','strategy_id','rule_id','trade_id','account_id','template_id','rule_ids'].includes(key)) return ids.get(value);
    return value;
  }
  for(const name of entities) expect(normalize(dest[name])).toEqual(source[name]);
}
