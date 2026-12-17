import { expect, test } from '@playwright/test';
import { calendarActivity, calendarPeriod, calendarReport, type CalendarSnapshot } from '../../src/lib/analytics/calendar';
import { calendarFixture, monthFilters } from '../support/calendar';
import { createAccount, createStrategy, localClient, provision, publishStrategy } from '../support/local';
import { tradeInput } from '../support/journal';

test('calendar RPC reconciles a full month, exact risks, edits, deleted positions and real posting dates', async () => {
  const { client } = await provision('calendar-december');
  const earliest = new Date().toISOString().slice(0, 10);
  const { account, strategy, ids, inputs } = await calendarFixture(client);
  const scope = { p_account: account, p_account_types: null, p_filters: monthFilters, p_day: '2026-12-01' };
  const read = async () => {
    const { data, error } = await client.rpc('calendar_journal_snapshot', scope);
    expect(error).toBeNull();
    return data as CalendarSnapshot;
  };
  const data = await read();
  expect(data.trades.map(t => t.net_pnl)).toEqual(['150.00','-50.00','150.00','59.50','-50.00','-50.00','0.00','200.00','-50.00','100.00']);
  expect(Object.keys(data.details)).toHaveLength(4);
  expect(data.details[ids[0]]).toMatchObject({ fixed: true, risk: '50.0000000000000000', account: 'December research' });
  expect(data.details[ids[3]].fixed).toBe(false);
  const report = calendarReport(data, calendarPeriod({ month: '2026-12', day: scope.p_day }));
  expect(report.monthly.metrics).toMatchObject({ wins: 5, losses: 4, zero: 1, totalCosts: '3.00', netPnl: '459.50',
    profitFactor: { value: '3.2975' }, usdExpectancy: { value: '45.95' } });
  expect(report.monthly.weeks.map(w => w.netPnl)).toEqual(['409.50','50.00','0.00','0.00','0.00']);
  expect(report.daily?.metrics).toMatchObject({ trades: 4, netPnl: '309.50' });
  const ledger = async () => (await client.rpc('analytics_account_snapshot', { p_account: account })).data;
  expect((await ledger()).current_balance).toBe('1459.50');
  expect((await publishStrategy(client, strategy.id, 1, 'Renamed setup', [])).error).toBeNull();
  expect((await client.rpc('set_strategy_archived', { p_id: strategy.id, p_archived: true })).error).toBeNull();
  expect((await read()).versions[0].name).toBe('Winter setup');
  const moved = { ...inputs[0], trade_date: '2027-01-01' };
  expect((await client.rpc('edit_trade', { p_id: ids[0], p_expected: 1, p_input: moved, p_request_id: crypto.randomUUID() })).data).toBe(2);
  expect((await read()).trades).toHaveLength(9);
  const january = await client.rpc('calendar_journal_snapshot', { ...scope, p_day: '2027-01-01',
    p_filters: { date_from: '2027-01-01', date_to: '2027-01-31' } });
  expect(january.data.trades).toMatchObject([{ id: ids[0], net_pnl: '150.00' }]);
  for (const [revision, deleted, count] of [[1,true,8],[2,false,9]] as const) {
    expect((await client.rpc('set_trade_deleted', { p_id: ids[1], p_expected: revision, p_deleted: deleted,
      p_request_id: crypto.randomUUID() })).error).toBeNull();
    expect((await read()).trades).toHaveLength(count);
  }
  for (const [kind, value] of [['deposit','100'],['withdrawal','30'],['adjustment','-5']]) {
    expect((await client.rpc('record_account_movement', { p_account: account, p_type: kind, p_amount: value,
      p_request: crypto.randomUUID(), ...(kind === 'adjustment' ? { p_reason: 'Calendar adjustment', p_confirmed: true } : {}) })).error).toBeNull();
  }
  const posted = await ledger();
  expect(calendarActivity(posted)).toMatchObject({ pnl: '459.50', ending: '1524.50', deposits: '100.00',
    withdrawals: '30.00', manualAdjustments: '-5.00' });
  const postedDate = posted.movements[1].recorded_at.slice(0, 10);
  expect(earliest <= postedDate && postedDate <= new Date().toISOString().slice(0, 10)).toBe(true);
});

test('calendar restricts authenticated scopes, exact filters and bounded daily details', async () => {
  const owner = await provision('calendar-owner');
  const foreign = await provision('calendar-stranger');
  const account = await createAccount(owner.client);
  const strategy = await createStrategy(owner.client);
  const query = { p_account: account, p_account_types: null, p_day: '2026-12-10', p_filters: monthFilters };
  const rpc = 'calendar_journal_snapshot';
  expect((await localClient().rpc(rpc, query)).error).toBeTruthy();
  expect((await foreign.client.rpc(rpc, query)).error?.code).toBe('42501');
  expect((await foreign.client.rpc(rpc, { ...query, p_account: null, p_account_types: ['backtesting'],
    p_filters: { ...monthFilters, strategy_id: strategy.id } })).error?.code).toBe('42501');
  expect((await owner.client.rpc(rpc, { ...query, p_offset: 1 })).error?.code).toBe('22023');
  expect((await owner.client.rpc(rpc, { ...query, p_account_types: ['personal'] })).error).toBeTruthy();
  for (let i = 0; i < 32; i++) {
    const input = tradeInput(account, strategy.id, { higher_timeframe: i === 0 ? '1M' : '1m' });
    expect((await owner.client.rpc('record_trade', { p_id: crypto.randomUUID(), p_input: input })).error).toBeNull();
  }
  const first = await owner.client.rpc(rpc, query);
  const last = await owner.client.rpc(rpc, { ...query, p_offset: 30 });
  expect(Object.keys(first.data.details)).toHaveLength(30);
  expect(Object.keys(last.data.details)).toHaveLength(2);
  expect(new Set([...Object.keys(first.data.details), ...Object.keys(last.data.details)]).size).toBe(32);
  const demo = crypto.randomUUID();
  expect((await owner.client.rpc('create_ledger_account', { p_id: demo, p_name: 'Demo', p_type: 'demo', p_opening: '1000', p_risk: '5' })).data).toBe(demo);
  expect((await owner.client.rpc('record_trade', { p_id: crypto.randomUUID(), p_input: tradeInput(demo, strategy.id) })).error).toBeNull();
  const combined = { ...query, p_account: null, p_account_types: ['demo','backtesting'] };
  expect((await owner.client.rpc(rpc, combined)).data.trades).toHaveLength(33);
  for (const type of ['personal', 'prop_firm']) {
    const id = crypto.randomUUID();
    expect((await owner.client.rpc('create_ledger_account', { p_id: id, p_name: type, p_type: type, p_opening: '1000', p_risk: '5' })).data).toBe(id);
    expect((await owner.client.rpc('record_trade', { p_id: crypto.randomUUID(), p_input: tradeInput(id, strategy.id) })).data).toBeTruthy();
    expect((await owner.client.rpc(rpc, { ...query, p_account: id })).data.trades).toHaveLength(1);
    expect((await owner.client.rpc(rpc, { ...combined, p_account_types: [type] })).data.trades).toHaveLength(1);
  }
  expect((await owner.client.rpc(rpc, combined)).data.trades).toHaveLength(33);
  expect((await owner.client.rpc(rpc, { ...combined, p_filters: { ...monthFilters, htf: '1M', instrument: 'eth/usdt',
    ltf: '3m', direction: 'long', session: 'london', strategy_id: strategy.id, strategy_version: 1, settlement: 'settled' } })).data.trades).toHaveLength(1);
  expect((await foreign.client.rpc(rpc, combined)).data).toMatchObject({ trades: [], details: {}, versions: [] });
});
