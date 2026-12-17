import { expect } from '@playwright/test';
import { makeProject } from './backtesting';
import { createStrategy, publishStrategy, type LocalClient } from './local';
import { portion, tradeInput } from './journal';

// Independent positions: +150, -50, +47 after $3 costs, +20 custom, $0.
export async function researchFixture(client: LocalClient) {
  const strategy = await createStrategy(client, 'Research V1');
  const project = await makeProject(client, strategy.id, 'Research account');
  const accounts = { backtesting: project.id, demo: crypto.randomUUID(), personal: crypto.randomUUID(), prop_firm: crypto.randomUUID() };
  for (const type of ['demo','personal','prop_firm'] as const) {
    expect((await client.rpc('create_ledger_account', { p_id: accounts[type], p_type: type,
      p_name: type, p_opening: '1000', p_risk: '5' })).data).toBe(accounts[type]);
  }
  const [a,b] = strategy.rules;
  expect((await publishStrategy(client,strategy.id,1,'Research V2',[{id:a.id,name:'Renamed'},{name:'New rule'}])).error).toBeNull();
  const inputs = [
    { fixed_risk_amount:'50', rule_ids:[a.id,b.id] },
    { direction:'short', rule_ids:[a.id], exits:[portion('100','3','sl')] },
    { strategy_version:2, rule_ids:[a.id], fees:'2', commissions:'1',
      exits:[portion('50','2'),portion('50','4','be')] },
    { strategy_version:2, direction:'short', exits:[portion('100','2','custom','0.4')] },
    { strategy_version:2, exits:[portion('100','2','be')] },
  ].map((values,index) => tradeInput(project.id,strategy.id, { trade_date:'2025-01-03', entry_at:null,
    exit_at:null, duration_minutes: (index+1)*5, ...values }));
  const ids = [];
  for (const input of inputs) {
    const id = crypto.randomUUID();
    expect((await client.rpc('record_trade',{p_id:id,p_input:input})).data).toBe(id);
    ids.push(id);
  }
  for(const [kind,amount] of [['deposit','100'],['withdrawal','30'],['adjustment','-5']]) {
    expect((await client.rpc('record_account_movement',{p_account:project.id,p_request:crypto.randomUUID(),
      p_type:kind,p_amount:amount,...(kind==='adjustment'?{p_reason:'Research correction',p_confirmed:true}:{})})).error).toBeNull();
  }
  return { accounts, project, strategy, inputs, ids };
}
