import { relative } from 'node:path';
import { expect, test } from '@playwright/test';
import { isolation } from '../support/isolation';
import { portion, tradeInput } from '../support/journal';
import { createAccount, createStrategy, localClient, provision, publishStrategy } from '../support/local';
import { mutateTemplate, templateInput } from '../support/templates';

test('ordinary clients and anonymous requests cannot read core children or invoke restricted mutations', async () => {
  expect(relative(isolation().workspace, test.info().outputDir)).toMatch(/^playwright-output[\\/]/);
  const owner = await provision('api-core-boundary-owner');
  const other = await provision('api-core-boundary-other');
  const anonymous = localClient();
  const account = await createAccount(owner.client);
  const strategy = await createStrategy(owner.client);
  expect((await publishStrategy(owner.client, strategy.id, 1, 'Second version', [strategy.rules[0]])).error?.code).toBeUndefined();
  const trade = crypto.randomUUID();
  const payload = tradeInput(account, strategy.id, { rule_ids: [strategy.rules[0].id],
    exits: [portion('60', '2.5'), portion('40', '4', 'sl')] });
  expect((await owner.client.rpc('record_trade', { p_id: trade, p_input: payload })).data).toBe(trade);
  const template = crypto.randomUUID();
  expect((await mutateTemplate(owner.client, template, 0,
    templateInput(account, strategy.id, { rule_ids: [strategy.rules[0].id] }))).data).toBe(1);

  const references = [
    ['profiles', 'id', owner.id], ['trading_accounts', 'id', account], ['trading_account_details', 'id', account],
    ['account_ledger', 'account_id', account], ['trade_settlements', 'trade_id', trade],
    ['strategies', 'id', strategy.id], ['strategy_versions', 'strategy_id', strategy.id],
    ['strategy_rules', 'strategy_id', strategy.id], ['strategy_version_rules', 'strategy_id', strategy.id],
    ['trades', 'id', trade], ['trade_revisions', 'trade_id', trade], ['trade_selected_rules', 'trade_id', trade],
    ['trade_exits', 'trade_id', trade], ['trade_templates', 'id', template], ['trade_template_details', 'id', template],
    ['trade_template_rules', 'template_id', template], ['trade_template_targets', 'template_id', template],
  ];
  for (const [table, column, id] of references) {
    const [own, denied, guest] = await Promise.all([
      owner.client.from(table).select(column).eq(column, id),
      other.client.from(table).select(column).eq(column, id),
      anonymous.from(table).select(column).eq(column, id),
    ]);
    expect(own.error?.code).toBeUndefined();
    expect(own.data?.length).toBeGreaterThan(0);
    expect(denied.error?.code).toBeUndefined();
    expect(denied.data).toEqual([]);
    expect(guest.data).toBeNull();
    expect(guest.error).toBeTruthy();
  }

  const [detail, strategyRead, accountRead, historyRead, templateRead] = await Promise.all([
    other.client.rpc('trade_detail', { p_id: trade }),
    other.client.rpc('journal_strategy', { p_id: strategy.id, p_version: 1 }),
    other.client.rpc('account_ledger_summary', { p_account: account }),
    other.client.rpc('account_ledger_history', { p_account: account, p_type: null, p_from: null, p_to: null, p_offset: 0 }),
    other.client.rpc('load_trade_template', { p_id: template }),
  ]);
  expect([detail.data, strategyRead.data, accountRead.data, historyRead.data, templateRead.data])
    .toEqual([null, null, [], [], null]);
  for (const result of [detail, strategyRead, accountRead, historyRead, templateRead]) expect(result.error?.code).toBeUndefined();

  expect((await other.client.rpc('record_trade', { p_id: crypto.randomUUID(), p_input: payload })).error?.code).toBe('42501');
  expect((await anonymous.rpc('record_trade', { p_id: crypto.randomUUID(), p_input: payload })).error).toBeTruthy();
  expect((await other.client.rpc('edit_trade', {
    p_id: trade, p_expected: 1, p_input: payload, p_request_id: crypto.randomUUID(),
  })).error?.code).toBe('42501');
  expect((await other.client.rpc('set_trade_deleted', {
    p_id: trade, p_expected: 1, p_deleted: true, p_request_id: crypto.randomUUID(),
  })).error?.code).toBe('42501');
  expect((await other.client.rpc('duplicate_strategy', {
    p_source: strategy.id, p_version: 1, p_target: crypto.randomUUID(),
  })).error?.code).toBe('42501');
  expect((await anonymous.rpc('mutate_trade_template', {
    p_id: template, p_expected: 1, p_request: crypto.randomUUID(), p_input: null,
  })).error).toBeTruthy();
  expect((await owner.client.from('trade_exits').update({ realized_r: 999 }).eq('trade_id', trade)).error?.code).toBe('42501');
  expect((await owner.client.from('trade_revisions').delete().eq('trade_id', trade)).error?.code).toBe('42501');
  expect((await owner.client.from('trade_template_targets').insert({ template_id: template })).error?.code).toBe('42501');
  expect((await owner.client.from('trading_accounts').update({ current_balance: 0 }).eq('id', account)).error?.code).toBe('42501');
  expect((await owner.client.rpc('trade_detail', { p_id: trade })).data).toMatchObject({
    revision: 1, net_pnl: '55.00', account_current_balance: '1055.00',
  });
});

test('indexed newest pages match filtered fallback for active and deleted states and isolate literal search', async () => {
  const { client } = await provision('api-core-page-parity');
  const account = await createAccount(client);
  const strategy = await createStrategy(client);
  const ids = await Promise.all(Array.from({ length: 64 }, async (_, index) => {
    const id = crypto.randomUUID();
    const recorded = await client.rpc('record_trade', {
      p_id: id, p_input: tradeInput(account, strategy.id, {
        instrument: index === 0 ? "BTC '%_" : 'ETH/USD', exits: [portion('100', '2', 'be')],
      }),
    });
    expect(recorded.data).toBe(id);
    return id;
  }));
  for (const id of ids.slice(32)) {
    expect((await client.rpc('set_trade_deleted', {
      p_id: id, p_expected: 1, p_deleted: true, p_request_id: crypto.randomUUID(),
    })).data).toBe(2);
  }

  async function search(filters: Record<string, string | null>, offset = 0) {
    const result = await client.rpc('search_trades', { p_filters: filters, p_sort: 'date', p_desc: true, p_offset: offset });
    expect(result.error?.code).toBeUndefined();
    return result.data as { id: string; instrument: string }[];
  }
  for (const state of ['active', 'deleted']) {
    const first = await search({ state });
    const next = await search({ state }, 30);
    expect(first).toHaveLength(31);
    expect(next).toHaveLength(2);
    expect(first).toEqual(await search({ state, q: null }));
    expect(next).toEqual(await search({ state, q: null }, 30));
    expect(new Set([...first.slice(0, 30), ...next].map(({ id }) => id))).toEqual(new Set(
      state === 'active' ? ids.slice(0, 32) : ids.slice(32),
    ));
  }
  expect(await search({ q: "'%_" })).toEqual([expect.objectContaining({ id: ids[0] })]);
  expect(await search({ q: "' OR 1=1 --" })).toEqual([]);
});