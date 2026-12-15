import { expect } from '@playwright/test';
import { portion, tradeInput } from './journal';
import { createAccount, createStrategy, publishStrategy, type LocalClient } from './local';
import { recordLabTrade } from './strategy-lab';

export async function seedAdvancedReference(client: LocalClient) {
  const account = await createAccount(client, 'Advanced Research USD');
  const strategy = await createStrategy(client, 'Market Structure');
  const [a, b] = strategy.rules;
  expect((await publishStrategy(client, strategy.id, 1, 'Market Structure revised', [
    { ...a, name: 'Volume confirmation' }, { name: 'Retest' },
  ])).error).toBeNull();
  const version = await client.rpc('strategy_detail', { p_id: strategy.id, p_version: 2, p_offset: 0 });
  expect(version.error).toBeNull();
  const c = version.data.rules[1].id as string;
  const tp1 = portion('50', '2');
  const pairs = {
    btc: { instrument: 'BTCUSDT', session_name: 'London', higher_timeframe: '4h', lower_timeframe: '5m' },
    eth: { instrument: 'ETHUSDT', session_name: 'New York', higher_timeframe: '1h', lower_timeframe: '1m' },
    sol: { instrument: 'SOLUSDT', session_name: 'Asia', higher_timeframe: '1h', lower_timeframe: '5m' },
  };
  const fields = [
    { ...pairs.btc, duration_minutes: 30, rule_ids: [a.id, b.id] },
    { ...pairs.btc, duration_minutes: 15, exits: [portion('100', '3', 'sl')], rule_ids: [a.id] },
    { ...pairs.eth, direction: 'short', duration_hours: 1, duration_minutes: 0, rule_ids: [b.id],
      exits: [tp1, portion('50', '4')] },
    { ...pairs.eth, direction: 'short', duration_hours: 2, duration_minutes: 0, strategy_version: 2, rule_ids: [a.id, c],
      exits: [tp1, portion('50', '4', 'be')] },
    { ...pairs.btc, direction: 'short', duration_minutes: 5, strategy_version: 2, rule_ids: [c], fees: '5',
      exits: [portion('100', '3', 'be')] },
    { ...pairs.sol, duration_minutes: 0, strategy_version: 2, exits: [portion('100', '2', 'be')] },
  ];
  const inputs = fields.map((row, i) => tradeInput(account, strategy.id, {
    ...row, trade_date: '2025-01-0' + (i + 1), entry_at: null, exit_at: null,
  }));
  const trades = [];
  for (const input of inputs) trades.push(await recordLabTrade(client, input));
  expect((await client.rpc('set_strategy_archived', { p_id: strategy.id, p_archived: true })).error).toBeNull();
  return { account, strategy: strategy.id, a: a.id, b: b.id, c, trades, inputs };
}