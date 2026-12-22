import { expect } from '@playwright/test';
import { makeProject } from './backtesting';
import { portion, tradeInput } from './journal';
import { identity, localClient } from './local';
import { researchFixture } from './research';
import { mutateTemplate, templateInput } from './templates';

export async function backupFixture(label: 'backup-api' | 'backup-browser' | 'restore-api' | 'restore-browser') {
  const client = localClient();
  const credentials = identity(label);
  const login = await client.auth.signInWithPassword(credentials);
  expect(login.error).toBeNull();
  const { strategy, ids, project, inputs } = await researchFixture(client);
  const standalone = crypto.randomUUID();
  expect((await client.rpc('create_ledger_account', { p_id: standalone, p_type: 'backtesting',
    p_name: 'Separate <study> "USD"', p_opening: '200', p_risk: '1' })).data).toBe(standalone);
  const { id } = await makeProject(client, strategy.id, 'Precision', 'percentage', '5');
  const reference = crypto.randomUUID();
  for (const [balance, exits] of [
    ['1000', [portion('100','3')]],
    ['1150', [portion('100','3','sl')]],
    ['1092.50', [portion('50','2'),portion('50','4','be')]],
  ] as const) {
    const final = balance === '1092.50';
    const trade = final ? reference : crypto.randomUUID();
    const input = tradeInput(id, strategy.id, { balance_before: balance, exits, fees: final ? '2' : '0',
      commissions: final ? '1' : '0', entry_at: null, exit_at: null, trade_date: '2025-01-01' });
    expect((await client.rpc('record_backtesting_trade', {
      p_account: id, p_id: trade, p_expected: 1, p_input: input,
    })).data).toBe(trade);
  }
  expect((await mutateTemplate(client, crypto.randomUUID(), 0, templateInput(project.id, strategy.id, {
    rule_ids: [strategy.rules[0].id], targets: [{allocation_pct:'35',planned_rr:'2'}, {allocation_pct:'65',planned_rr:'5'}],
  }))).error).toBeNull();
  expect((await client.rpc('set_trade_deleted', { p_id: ids[1], p_expected: 1, p_deleted: true,
    p_request_id: crypto.randomUUID() })).error).toBeNull();
  expect((await client.rpc('set_strategy_archived',{p_id:strategy.id,p_archived:true})).error).toBeNull();
  return { client, credentials, owner:login.data.user!.id, id, standalone, reference, ids, inputs };
}
