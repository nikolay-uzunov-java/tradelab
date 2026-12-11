import { expect, test } from '@playwright/test';
import { compareRules } from '../../src/lib/analytics/groups';
import { journalAnalytics } from '../../src/lib/analytics/journal';
import { realizedAccount } from '../../src/lib/analytics/series';
import type { AccountSnapshot, JournalSnapshot } from '../../src/lib/analytics/types';
import { portion, tradeInput } from '../support/journal';
import { createAccount, createStrategy, localClient, provision, publishStrategy, type LocalClient } from '../support/local';

async function journal(client: LocalClient, args: Record<string, unknown>) {
  const result = await client.rpc('analytics_journal_snapshot', args);
  expect(result.error?.code).toBeUndefined();
  return result.data as JournalSnapshot;
}

async function balance(client: LocalClient, account: string) {
  const result = await client.rpc('analytics_account_snapshot', { p_account: account });
  expect(result.error?.code).toBeUndefined();
  const report = realizedAccount(result.data as AccountSnapshot);
  if (report.state !== 'value') throw Error(report.reason);
  return report;
}

async function record(client: LocalClient, input: ReturnType<typeof tradeInput>) {
  const id = crypto.randomUUID();
  const result = await client.rpc('record_trade', { p_id: id, p_input: input });
  expect(result.error?.code).toBeUndefined();
  expect(result.data).toBe(id);
  return id;
}

test('consistent historical strategies, exact decimals and scope through ordinary PostgREST access', async () => {
  const { client } = await provision('api-analytics-history');
  const account = await createAccount(client);
  const strategy = await createStrategy(client);
  const volume = strategy.rules[0].id;
  expect((await publishStrategy(client, strategy.id, 1, 'Revised', [
    { ...strategy.rules[0], name: 'Volume confirmation' }, { name: 'Retest' },
  ])).error).toBeNull();
  const second = await client.rpc('strategy_detail', { p_id: strategy.id, p_version: 2, p_offset: 0 });
  expect(second.error?.code).toBeUndefined();
  const retest = second.data.rules[1].id;
  const late = await record(client, tradeInput(account, strategy.id, {
    rule_ids: [volume], entry_at: '2026-12-10T12:00:00Z', exit_at: '2026-12-10T12:05:00Z',
  }));
  const early = await record(client, tradeInput(account, strategy.id, {
    strategy_version: 2, rule_ids: [retest], entry_at: '2026-12-10T10:00:00Z', exit_at: '2026-12-10T10:05:00Z',
    exits: [portion('50', '2.5'), portion('50', '5.5', 'custom', '1.5')], fees: '3.25',
  }));
  expect((await client.rpc('set_strategy_archived', { p_id: strategy.id, p_archived: true })).error?.code).toBeUndefined();
  const args = { p_account_types: ['backtesting'], p_filters: {
    instrument: ' eth/usdt ', direction: 'long', session: 'LONDON', htf: '4h', ltf: '3m',
    date_from: '2026-12-10', date_to: '2026-12-10', strategy_id: strategy.id,
  } };
  const snapshot = await journal(client, args);
  expect(snapshot.account_types).toEqual(['backtesting']);
  expect(snapshot.use_exit_time).toBe(true);
  expect(snapshot.trades.map((t) => t.id)).toEqual([early, late]);
  expect(snapshot.trades[0]).toMatchObject({ net_pnl: '96.75', net_r: '1.935000000000',
    planned_rr: '4.00000000000000000000000000', settled: true });
  const result = journalAnalytics(snapshot);
  expect(result.metrics.netPnl).toBe('246.75');
  expect(result.metrics.takeProfitRates[1]).toMatchObject({ hits: 0, hitRatePct: { eligible: 1, value: '0' } });
  expect(compareRules(snapshot, strategy.id).groups).toEqual(expect.arrayContaining([
    expect.objectContaining({ ruleId: volume, definitionChanged: true, excludedMissingRule: 0 }),
    expect.objectContaining({ ruleId: retest, eligible: 1, excludedMissingRule: 1 }),
  ]));
  expect((await journal(client, { ...args, p_filters: { ...args.p_filters, ltf: '3M' } })).trades).toEqual([]);
  const historical = await journal(client, { ...args, p_filters: { ...args.p_filters, strategy_version: 1 } });
  expect(historical.trades.map((t) => t.id)).toEqual([late]);

  const undated = await record(client, tradeInput(account, strategy.id, { entry_at: null, exit_at: null }));
  const fallback = await journal(client, args);
  expect(fallback.use_exit_time).toBe(false);
  expect(fallback.trades.map((t) => t.id)).toEqual([late, early, undated]);

  const personal = crypto.randomUUID();
  expect((await client.rpc('create_ledger_account', {
    p_id: personal, p_name: 'Personal', p_type: 'personal', p_opening: '1000', p_risk: '5',
  })).error?.code).toBeUndefined();
  // Archived strategies can still be referenced by already saved positions; use a new strategy for this one.
  const secondStrategy = await createStrategy(client, 'Personal strategy');
  const personalTrade = await record(client, tradeInput(personal, secondStrategy.id, { exits: [portion('100', '3', 'be')] }));
  expect((await journal(client, { p_account_types: ['personal'] })).trades.map((t) => t.id)).toEqual([personalTrade]);
  const combined = await journal(client, { p_account_types: ['personal', 'backtesting'] });
  expect(combined.account_types).toEqual(['backtesting', 'personal']);
  expect(journalAnalytics(combined).metrics.trades).toBe(4);
  expect((await client.rpc('analytics_journal_snapshot', {
    p_account: personal, p_account_types: ['backtesting'],
  })).error?.code).toBe('22023');
});

test('journal and actual ledger respond independently to trade corrections, transfers, reversals and deposits', async () => {
  const { client } = await provision('api-analytics-settlement');
  const original = await createAccount(client);
  const destination = await createAccount(client, 'Destination');
  const strategy = await createStrategy(client);
  const trade = await record(client, tradeInput(original, strategy.id));
  const deposit = await client.rpc('record_account_movement', { p_account: original,
    p_request: crypto.randomUUID(), p_type: 'deposit', p_amount: '900', p_date: '2020-01-01' });
  expect(deposit.error?.code).toBeUndefined();
  expect(await balance(client, original)).toMatchObject({
    actualBalance: { ending: '2050.00' }, tradingPerformance: { pnl: '150.00', adjusted: { returnPct: '15' } },
  });

  expect((await client.rpc('edit_trade', {
    p_id: trade, p_expected: 1, p_request_id: crypto.randomUUID(),
    p_input: tradeInput(destination, strategy.id, {
      exits: [portion('50', '2.5'), portion('50', '5.5')], fees: '3.25',
    }),
  })).data).toBe(2);

  const setDeleted = async (deleted: boolean, version: number) => {
    const response = await client.rpc('set_trade_deleted', { p_id: trade, p_expected: version,
      p_deleted: deleted, p_request_id: crypto.randomUUID() });
    expect(response.error?.code).toBeUndefined();
  };
  await setDeleted(true, 2);
  expect((await journal(client, { p_account: destination })).trades).toEqual([]);
  expect(await balance(client, destination)).toMatchObject({
    actualBalance: { ending: '1000.00' }, tradingPerformance: { pnl: '0.00', eligible: 2 },
  });
  await setDeleted(false, 3);

  expect((await journal(client, { p_account: original })).trades).toEqual([]);
  expect(await balance(client, original)).toMatchObject({
    actualBalance: { ending: '1900.00' }, tradingPerformance: { pnl: '0.00' }, capitalChanges: { deposits: '900.00' },
  });
  const current = await journal(client, { p_account: destination, p_filters: { settlement: 'settled' } });
  expect(journalAnalytics(current).metrics.netPnl).toBe('196.75');
  expect(await balance(client, destination)).toMatchObject({
    actualBalance: { ending: '1196.75' }, tradingPerformance: { pnl: '196.75', eligible: 3 },
  });
  const revisions = await client.from('trade_revisions').select('snapshot').eq('trade_id', trade).eq('revision', 1).single();
  expect(revisions.data?.snapshot.net_pnl).toBe('150.00');
});

test('no account or strategy aggregates leak across owners or to anonymous clients', async () => {
  const owner = await provision('api-analytics-owner');
  const other = await provision('api-analytics-other');
  const account = await createAccount(owner.client);
  const strategy = await createStrategy(owner.client);
  await record(owner.client, tradeInput(account, strategy.id));
  const otherAccount = await createAccount(other.client);
  const otherStrategy = await createStrategy(other.client);
  await record(other.client, tradeInput(otherAccount, otherStrategy.id, { exits: [portion('100', '3', 'sl')] }));

  const missing = await journal(other.client, { p_account: account });
  expect(missing).toEqual({ trades: [], versions: [], account_types: [], use_exit_time: false });
  expect(await journal(other.client, {
    p_account_types: ['backtesting'], p_filters: { strategy_id: strategy.id, strategy_version: 1 },
  })).toEqual(missing);
  const own = await journal(other.client, { p_account_types: ['backtesting'] });
  expect(journalAnalytics(own).metrics.netPnl).toBe('-50.00');
  const ledger = await other.client.rpc('analytics_account_snapshot', { p_account: account });
  expect(ledger.data).toBeNull();
  expect(ledger.error?.code).toBeUndefined();
  const guest = localClient();
  for (const rpc of ['analytics_account_snapshot', 'analytics_journal_snapshot']) {
    const result = await guest.rpc(rpc, { p_account: account });
    expect(result.data).toBeNull();
    expect(result.error).toBeTruthy();
  }
  expect((await owner.client.rpc('analytics_journal_snapshot', { p_filters: {} })).error?.code).toBe('22023');
  expect((await owner.client.rpc('analytics_journal_snapshot', { p_account: account,
    p_filters: { instrument: "' OR 1=1 --" } })).data.trades).toEqual([]);
});