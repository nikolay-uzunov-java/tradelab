import { expect } from '@playwright/test';
import { labReference } from '../../src/lib/analytics/lab-fixture';
import { portion, tradeInput } from './journal';
import { createAccount, createStrategy, publishStrategy, type LocalClient } from './local';

export function labTrade(account: string, strategy: string, pnl: number, version: number, rules: readonly string[], day = 1) {
  return tradeInput(account, strategy, {
    instrument: 'ETH/USD', trade_date: '2025-01-' + String(day).padStart(2, '0'),
    entry_at: null, exit_at: null, strategy_version: version, rule_ids: rules,
    exits: [portion('100', '3', 'custom', String(pnl / 50))],
  });
}

export async function recordLabTrade(client: LocalClient, input: ReturnType<typeof tradeInput>) {
  const id = crypto.randomUUID();
  expect((await client.rpc('record_trade', { p_id: id, p_input: input })).data).toBe(id);
  return id;
}

export async function seedLabReference(client: LocalClient) {
  const account = await createAccount(client, 'Research USD');
  const strategy = await createStrategy(client, 'Breakout original');
  const a = strategy.rules[0], b = strategy.rules[1];
  expect((await publishStrategy(client, strategy.id, 1, 'Breakout revised', [
    { ...a, name: 'Volume confirmation' }, { name: 'Retest' },
  ])).error).toBeNull();
  const version = await client.rpc('strategy_detail', { p_id: strategy.id, p_version: 2, p_offset: 0 });
  expect(version.error).toBeNull();
  const rules = { A: a.id, B: b.id, C: version.data.rules[1].id as string };
  const trades = [];
  for (const [index, fixture] of labReference.entries()) {
    trades.push(await recordLabTrade(client, labTrade(account, strategy.id, fixture.pnl, fixture.version,
      fixture.selections.map((rule) => rules[rule]), index + 1)));
  }
  expect((await client.rpc('set_strategy_archived', { p_id: strategy.id, p_archived: true })).error).toBeNull();
  return { account, strategy: strategy.id, rules, trades };
}