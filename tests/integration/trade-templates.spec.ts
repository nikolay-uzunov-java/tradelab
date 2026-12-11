import { expect, test } from '@playwright/test';
import { portion, tradeInput } from '../support/journal';
import { createAccount, createStrategy, localClient, provision, publishStrategy } from '../support/local';
import { loadTemplate, mutateTemplate, templateInput } from '../support/templates';

test('loading reads live balance and an exact archived strategy before ordinary trade settlement', async () => {
  const { client } = await provision('api-template-financial');
  const account = await createAccount(client);
  const strategy = await createStrategy(client);
  const id = crypto.randomUUID();
  const inputs = templateInput(account, strategy.id, { rule_ids: strategy.rules.map((rule) => rule.id) });
  expect((await mutateTemplate(client, id, 0, inputs)).data).toBe(1);
  expect((await loadTemplate(client, id)).data.account).toMatchObject({ current_balance: '1000.00' });
  expect((await client.from('trading_accounts').update({ default_risk_pct: '2' }).eq('id', account)).error?.code).toBeUndefined();
  expect((await client.rpc('record_account_movement', {
    p_account: account, p_request: crypto.randomUUID(), p_type: 'deposit', p_amount: '500',
  })).error?.code).toBeUndefined();
  expect((await publishStrategy(client, strategy.id, 1, 'Latest setup', [strategy.rules[0], { name: 'Added rule' }])).error?.code)
    .toBeUndefined();
  expect((await client.rpc('set_strategy_archived', { p_id: strategy.id, p_archived: true })).error?.code).toBeUndefined();

  const loaded = await loadTemplate(client, id);
  expect(loaded.error?.code).toBeUndefined();
  expect(loaded.data).toMatchObject({
    account: { current_balance: '1500.00', default_risk_pct: '2.000000000000' },
    template: { strategy_version: 1, current_version: 2, archived: true, risk_pct: '5.000000000000',
      targets: [{ allocation_pct: '100.000000000000', planned_rr: '3.000000000000' }] },
    strategy: { version: 1, rules: strategy.rules },
  });
  const plan = loaded.data.template;
  expect(plan.rule_ids).toEqual(strategy.rules.map((rule) => rule.id).sort());
  expect(plan).not.toHaveProperty('balance_before');
  expect(plan.targets[0]).not.toHaveProperty('outcome');
  expect((await client.from('account_ledger').select('id').eq('account_id', account)).data).toHaveLength(2);
  expect((await client.from('trades').select('id')).data).toHaveLength(0);

  const trade = crypto.randomUUID();
  const payload = tradeInput(account, strategy.id, {
    strategy_version: plan.strategy_version, rule_ids: plan.rule_ids, balance_before: loaded.data.account.current_balance,
    risk_pct: plan.risk_pct, exits: [portion(plan.targets[0].allocation_pct, plan.targets[0].planned_rr)],
  });
  expect((await client.rpc('record_trade', { p_id: trade, p_input: payload })).data).toBe(trade);
  expect((await client.rpc('trade_detail', { p_id: trade })).data).toMatchObject({
    balance_before: '1500.00', net_pnl: '225.00', account_current_balance: '1725.00', strategy_version: 1,
  });
  expect((await client.from('account_ledger').select('amount,movement_type').eq('trade_id', trade)).data)
    .toEqual([{ amount: 225, movement_type: 'trade_settlement' }]);
  expect((await loadTemplate(client, id)).data.template).toEqual(plan);
  expect((await mutateTemplate(client, id, 1, null)).data).toBe(2);
  expect((await client.rpc('trade_detail', { p_id: trade })).data).toMatchObject({ net_pnl: '225.00', revision: 1 });
  expect((await client.from('trading_account_details').select('current_balance').eq('id', account).single()).data)
    .toEqual({ current_balance: '1725.00' });
});

test('rejects stale changes and cross-owner associations and rolls back failed template edits', { tag: '@race' }, async () => {
  const owner = await provision('api-template-owner');
  const other = await provision('api-template-stranger');
  const second = localClient();
  expect((await second.auth.signInWithPassword(owner.credentials)).error?.code).toBeUndefined();
  const account = await createAccount(owner.client);
  const strategy = await createStrategy(owner.client);
  const externalAccount = await createAccount(other.client);
  const externalStrategy = await createStrategy(other.client);
  const id = crypto.randomUUID();
  const request = crypto.randomUUID();
  const payload = templateInput(account, strategy.id, { rule_ids: [strategy.rules[0].id] });
  const initial = await Promise.all([
    mutateTemplate(owner.client, id, 0, payload, request), mutateTemplate(second, id, 0, payload, request),
  ]);
  expect(initial.map((result) => result.data)).toEqual([1, 1]);
  expect((await mutateTemplate(owner.client, id, 0, { ...payload, name: 'Different' }, request)).error?.code).toBe('TL005');
  expect((await mutateTemplate(owner.client, id, 1, { ...payload, account_id: externalAccount })).error?.code).toBe('42501');
  expect((await mutateTemplate(owner.client, id, 1, { ...payload, strategy_id: externalStrategy.id })).error?.code).toBe('42501');
  expect((await mutateTemplate(owner.client, id, 1, { ...payload, rule_ids: [externalStrategy.rules[0].id] })).error?.code).toBe('23503');
  expect((await loadTemplate(owner.client, id)).data.template).toMatchObject({ revision: 1, rule_ids: [strategy.rules[0].id] });
  expect((await loadTemplate(other.client, id)).data).toBeNull();
  expect((await other.client.from('trade_template_targets').select('position').eq('template_id', id)).data).toEqual([]);
  expect((await owner.client.from('trade_templates').update({ name: 'Unauthorized' }).eq('id', id)).error?.code).toBe('42501');
  expect((await mutateTemplate(other.client, id, 1, null)).error?.code).toBe('42501');
  expect((await mutateTemplate(localClient(), id, 1, null)).error).toBeTruthy();

  const updates = await Promise.all([
    mutateTemplate(owner.client, id, 1, { ...payload, name: 'First edit', rule_ids: [] }),
    mutateTemplate(second, id, 1, { ...payload, name: 'Second edit', rule_ids: [] }),
  ]);
  expect(updates.filter((result) => result.data === 2)).toHaveLength(1);
  expect(updates.find((result) => result.error)?.error?.code).toBe('TL004');
  const copy = crypto.randomUUID();
  const edited = (await loadTemplate(owner.client, id)).data.template;
  expect(edited.rule_ids).toEqual([]);
  expect((await mutateTemplate(owner.client, copy, 0, { ...payload, name: 'Independent copy' })).data).toBe(1);
  const remove = crypto.randomUUID();
  expect((await mutateTemplate(owner.client, id, 2, null, remove)).data).toBe(3);
  expect((await mutateTemplate(second, id, 2, null, remove)).data).toBe(3);
  expect((await mutateTemplate(second, id, 0, payload, request)).data).toBe(1);
  expect((await loadTemplate(owner.client, id)).data).toBeNull();
  expect((await loadTemplate(owner.client, copy)).data.template.name).toBe('Independent copy');
  expect((await owner.client.from('account_ledger').select('id')).data).toHaveLength(1);
});

test('search combines account and strategy filters across stable pages', async () => {
  const { client } = await provision('api-template-pagination');
  const first = await createAccount(client);
  const second = await createAccount(client, 'Second account');
  const strategy = await createStrategy(client, 'Range breakout');
  const other = await createStrategy(client, 'Reversal');
  for (let index = 0; index < 32; index++) {
    expect((await mutateTemplate(client, crypto.randomUUID(), 0, templateInput(first, strategy.id, {
      name: 'Setup ' + String(index).padStart(2, '0'),
      instrument: index === 31 ? 'LATE/USDT' : 'ETH/USDT',
    }))).data).toBe(1);
  }
  expect((await mutateTemplate(client, crypto.randomUUID(), 0, templateInput(second, strategy.id))).data).toBe(1);
  expect((await mutateTemplate(client, crypto.randomUUID(), 0, templateInput(first, other.id))).data).toBe(1);

  const filters = { p_query: 'breakout', p_account: first, p_strategy: strategy.id, p_sort: 'name' };
  const pageOne = await client.rpc('search_trade_templates', filters);
  const pageTwo = await client.rpc('search_trade_templates', { ...filters, p_offset: 30 });
  expect(pageOne.data).toHaveLength(31);
  expect(pageOne.data[0].name).toBe('Setup 00');
  expect(pageTwo.data.map((row: { name: string }) => row.name)).toEqual(['Setup 30', 'Setup 31']);
  expect((await client.rpc('search_trade_templates', { ...filters, p_query: 'LATE/USDT' })).data)
    .toEqual([expect.objectContaining({ name: 'Setup 31' })]);
  expect((await client.rpc('search_trade_templates', { ...filters, p_query: 'Setup 02' })).data)
    .toEqual([expect.objectContaining({ name: 'Setup 02' })]);
});