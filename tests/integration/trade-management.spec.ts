import { expect, test } from '@playwright/test';
import { createAccount, createStrategy, localClient, provision, publishStrategy } from '../support/local';
import { portion, tradeInput } from '../support/journal';

test('atomic edits preserve complete snapshots and concurrent edit and delete allow one winner', { tag: '@race' }, async () => {
  const owner = await provision('api-trade-management');
  const other = await provision('api-trade-management-other');
  const firstAccount = await createAccount(owner.client);
  const movedAccount = await createAccount(owner.client, 'Moved account');
  const otherAccount = await createAccount(other.client);
  const oldStrategy = await createStrategy(owner.client);
  const newStrategy = await createStrategy(owner.client, 'Short reversal');
  expect((await publishStrategy(owner.client, newStrategy.id, 1, 'Revised reversal', [newStrategy.rules[1]])).error?.code).toBeUndefined();
  const externalStrategy = await createStrategy(other.client, 'Other strategy');

  const trade = crypto.randomUUID();
  const initial = tradeInput(firstAccount, oldStrategy.id, { rule_ids: [oldStrategy.rules[0].id] });
  expect((await owner.client.rpc('record_trade', { p_id: trade, p_input: initial })).data).toBe(trade);

  const changed = tradeInput(movedAccount, newStrategy.id, {
    strategy_version: 2, direction: 'short', trade_date: '2026-12-31', instrument: 'CUSTOM',
    session_name: 'Asia', higher_timeframe: '1D', lower_timeframe: '7m', duration_days: 1,
    duration_hours: 1, duration_minutes: 20, entry_at: '2026-12-30T06:00:00Z', exit_at: '2026-12-31T07:20:00Z',
    entry_price: '0.000000000003', stop_price: '0.000000000004', notes: 'Metadata edited',
    outcome_label: 'Loss', risk_pct: '4', balance_before: '1250', fees: '2', commissions: '1.25',
    rule_ids: [newStrategy.rules[1].id],
    exits: [
      { ...portion('50', '2.5'), take_profit_price: '0.000000000006' },
      { ...portion('50', '6', 'custom', '5.5'), take_profit_price: '0.000000000007' },
    ],
  });
  const edit = (payload: unknown, client = owner.client, requestId = crypto.randomUUID(), expected = 1) =>
    client.rpc('edit_trade', { p_id: trade, p_expected: expected, p_input: payload, p_request_id: requestId });
  expect((await edit({ ...changed, account_id: otherAccount })).error?.code).toBe('42501');
  expect((await edit({ ...changed, strategy_id: externalStrategy.id, strategy_version: 1 })).error?.code).toBe('42501');
  expect((await edit({ ...changed, rule_ids: [newStrategy.rules[0].id] })).error?.code).toBe('23503');
  expect((await edit(changed, other.client)).error?.code).toBe('42501');
  expect((await owner.client.rpc('trade_detail', { p_id: trade })).data.revision).toBe(1);

  const request = crypto.randomUUID();
  expect((await edit(changed, owner.client, request)).data).toBe(2);
  expect((await edit(changed, owner.client, request)).data).toBe(2);
  const read = await owner.client.rpc('trade_detail', { p_id: trade });
  expect(read.data).toMatchObject({
    ...Object.fromEntries(Object.entries(changed).filter(([key]) =>
      !['exits', 'rule_ids', 'entry_at', 'exit_at', 'balance_before', 'risk_pct', 'fees'].includes(key))),
    net_pnl: '196.75', balance_before: '1250.00', risk_pct: '4.000000000000', fees: '2.00', commissions: '1.25',
    rules: [{ id: newStrategy.rules[1].id, name: 'Trend' }],
    exits: [{ outcome: 'tp', take_profit_price: '0.000000000006' },
      { outcome: 'custom', realized_r: '5.500000000000', take_profit_price: '0.000000000007' }],
  });
  expect(new Date(read.data.entry_at).toISOString()).toBe('2026-12-30T06:00:00.000Z');
  expect(new Date(read.data.exit_at).toISOString()).toBe('2026-12-31T07:20:00.000Z');

  const second = localClient();
  expect((await second.auth.signInWithPassword(owner.credentials)).error?.code).toBeUndefined();
  const outcomes = await Promise.all([
    edit({ ...changed, notes: 'Concurrent edit' }, owner.client, crypto.randomUUID(), 2),
    second.rpc('set_trade_deleted', { p_id: trade, p_expected: 2, p_deleted: true, p_request_id: crypto.randomUUID() }),
  ]);
  expect(outcomes.filter((result) => result.data === 3)).toHaveLength(1);
  expect(outcomes.find((result) => result.error)?.error?.code).toBe('TL004');

  const afterRace = await owner.client.rpc('trade_detail', { p_id: trade });
  let expectedRevision = 3;
  if (afterRace.data.deleted_at) {
    const restored = await owner.client.rpc('set_trade_deleted', {
      p_id: trade, p_expected: 3, p_deleted: false, p_request_id: crypto.randomUUID(),
    });
    expect(restored.data).toBe(4);
    expectedRevision = 4;
  }
  const simultaneousEdits = await Promise.all([
    edit({ ...changed, notes: 'First session' }, owner.client, crypto.randomUUID(), expectedRevision),
    edit({ ...changed, notes: 'Second session' }, second, crypto.randomUUID(), expectedRevision),
  ]);
  expect(simultaneousEdits.filter((result) => result.data === expectedRevision + 1)).toHaveLength(1);
  expect(simultaneousEdits.find((result) => result.error)?.error?.code).toBe('TL004');

  const journal = await owner.client.from('trade_revisions').select('revision,operation,snapshot')
    .eq('trade_id', trade).order('revision');
  expect(journal.data).toHaveLength(expectedRevision + 1);
  expect(journal.data?.map((row) => row.snapshot.net_pnl)).toEqual(['150.00', ...Array(expectedRevision).fill('196.75')]);
  expect(journal.data?.[0].snapshot.rules[0].name).toBe('Volume');
  expect((await other.client.from('trade_revisions').select('revision').eq('trade_id', trade)).data).toEqual([]);
  expect((await owner.client.from('trade_revisions').update({ snapshot: {} }).eq('trade_id', trade)).error?.code).toBe('42501');
  expect((await owner.client.from('trading_account_details').select('current_balance').eq('id', movedAccount).single()).data?.current_balance)
    .toBe('1196.75');
});

test('server search filters before pagination and sorts exact values with stable ties', async () => {
  const owner = await provision('api-trade-search');
  const account = await createAccount(owner.client);
  const strategy = await createStrategy(owner.client, 'Momentum');
  const ids = await Promise.all(Array.from({ length: 33 }, async (_, index) => {
    const id = crypto.randomUUID();
    const p_input = tradeInput(account, strategy.id, {
      instrument: 'PAIR-' + index, notes: index === 0 ? 'Special needle' : 'Routine entry',
      trade_date: index === 0 ? '2026-12-01' : '2026-12-10', direction: index % 2 ? 'short' : 'long',
      outcome_label: 'Loss', balance_before: index === 0 ? '0' : '1000',
      exits: [portion('100', index === 0 ? '1' : String(index))],
    });
    const recorded = await owner.client.rpc('record_trade', { p_id: id, p_input });
    expect(recorded.error?.code).toBeUndefined();
    return id;
  }));

  const search = async (filters: Record<string, string> = {}, sort = 'date', desc = true, offset = 0) => {
    const result = await owner.client.rpc('search_trades', { p_filters: filters, p_sort: sort, p_desc: desc, p_offset: offset });
    expect(result.error?.code).toBeUndefined();
    return result.data as { id: string; net_pnl: string }[];
  };

  const first = (await search()).slice(0, 30);
  const second = await search({}, 'date', true, 30);
  expect(new Set([...first, ...second].map((row) => row.id)).size).toBe(33);
  expect(first.map((row) => row.id)).toEqual((await search()).slice(0, 30).map((row) => row.id));
  expect((await search({ q: 'needle', from: '2026-12-01', to: '2026-12-01', result: 'even' })).map((row) => row.id))
    .toEqual([ids[0]]);
  expect(await search({ q: 'needle', from: '2026-12-02' })).toEqual([]);
  expect((await search({ q: 'momentum', direction: 'short', result: 'win', pnlMin: '150', pnlMax: '250' }, 'pnl', false))
    .map((row) => row.net_pnl)).toEqual(['150.00', '250.00']);
  expect((await search({}, 'pnl', false))[0].id).toBe(ids[0]);
  expect((await search({}, 'rr'))[0].id).toBe(ids[32]);
  expect((await search({}, 'return', true, 30)).at(-1)?.id).toBe(ids[0]);
  for (const sort of ['created', 'r', 'duration']) expect(await search({}, sort, false)).toHaveLength(31);
});
