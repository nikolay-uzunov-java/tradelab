import { expect, test } from '@playwright/test';
import { portion, tradeInput } from '../support/journal';
import { createAccount, createStrategy, localClient, provision, type LocalClient } from '../support/local';

const move = (client: LocalClient, account: string, type: string, amount: string, id = crypto.randomUUID()) =>
  client.rpc('record_account_movement', { p_account: account, p_request: id, p_type: type, p_amount: amount });
const record = (client: LocalClient, id: string, input: ReturnType<typeof tradeInput>) =>
  client.rpc('record_trade', { p_id: id, p_input: input });
const edit = (client: LocalClient, id: string, revision: number, input: ReturnType<typeof tradeInput>) =>
  client.rpc('edit_trade', { p_id: id, p_expected: revision, p_input: input, p_request_id: crypto.randomUUID() });
const history = (client: LocalClient, account: string, offset = 0) =>
  client.rpc('account_ledger_history', { p_account: account, p_type: null, p_from: null, p_to: null, p_offset: offset });

async function expectBalance(client: LocalClient, account: string, expected: string) {
  const result = await client.rpc('account_ledger_summary', { p_account: account });
  expect(result.error?.code).toBeUndefined();
  expect(result.data).toEqual([expect.objectContaining({
    current_balance: expected, ledger_balance: expected, reconciled: true,
  })]);
}

test('financial movements serialize across authenticated connections and duplicate requests post once', { tag: '@race' }, async () => {
  const owner = await provision('api-ledger-concurrent');
  const second = localClient();
  expect((await second.auth.signInWithPassword(owner.credentials)).error?.code).toBeUndefined();
  const account = await createAccount(owner.client);
  const strategy = await createStrategy(owner.client);
  const deposit = crypto.randomUUID();
  const deposits = await Promise.all([
    move(owner.client, account, 'deposit', '500', deposit),
    move(second, account, 'deposit', '500.00', deposit),
    move(second, account, 'deposit', '25'),
  ]);
  expect(deposits.map((result) => result.error?.code)).toEqual([undefined, undefined, undefined]);
  expect(deposits[0].data).toBe(deposits[1].data);
  await expectBalance(owner.client, account, '1525.00');

  const trades = [crypto.randomUUID(), crypto.randomUUID()];
  const input = tradeInput(account, strategy.id);
  const settlements = await Promise.all([
    record(owner.client, trades[0], input),
    record(second, trades[0], input),
    record(second, trades[1], { ...input, exits: [portion('100', '3', 'sl')] }),
  ]);
  expect(settlements.map((result) => result.data)).toEqual([trades[0], trades[0], trades[1]]);
  await expectBalance(owner.client, account, '1625.00');

  const withdrawals = await Promise.all([
    move(owner.client, account, 'withdrawal', '1000'),
    move(second, account, 'withdrawal', '1000'),
  ]);
  expect(withdrawals.filter((result) => result.error === null)).toHaveLength(1);
  expect(withdrawals.filter((result) => result.error).map((result) => result.error?.code)).toEqual(['TL007']);
  await expectBalance(owner.client, account, '625.00');
  const ledger = await history(owner.client, account);
  expect(ledger.data.map((entry: { sequence: string }) => entry.sequence)).toEqual(['6', '5', '4', '3', '2', '1']);
});

test('racing journal retries preserve ownership keys and settle each trade once', { tag: '@race' }, async () => {
  const owner = await provision('api-ledger-replay-race');
  const second = localClient();
  expect((await second.auth.signInWithPassword(owner.credentials)).error?.code).toBeUndefined();
  const account = await createAccount(owner.client);
  const strategy = await createStrategy(owner.client);
  const input = tradeInput(account, strategy.id);
  for (let batch = 0; batch < 32; batch++) {
    const win = crypto.randomUUID();
    const loss = crypto.randomUUID();
    const responses = await Promise.all([
      record(owner.client, win, input),
      record(second, win, input),
      record(second, loss, { ...input, exits: [portion('100', '3', 'sl')] }),
    ]);
    expect(responses.map(({ error }) => error?.code)).toEqual([undefined, undefined, undefined]);
    expect(responses.map(({ data }) => data)).toEqual([win, win, loss]);
  }
  expect((await owner.client.from('trades').select('id')).data).toHaveLength(64);
  expect((await owner.client.from('account_ledger').select('id')).data).toHaveLength(65);
  await expectBalance(owner.client, account, '4200.00');
});

test('opposing transfers avoid deadlocks and an overflowing destination rolls back both accounts', { tag: '@race' }, async () => {
  const owner = await provision('api-ledger-transfer');
  const second = localClient();
  expect((await second.auth.signInWithPassword(owner.credentials)).error?.code).toBeUndefined();
  const left = await createAccount(owner.client, 'Left');
  const right = await createAccount(owner.client, 'Right');
  const limit = await createAccount(owner.client, 'Limit', '9999999999999999.99');
  const strategy = await createStrategy(owner.client);
  const [winning, losing, overflow] = Array.from({ length: 3 }, () => crypto.randomUUID());
  const win = tradeInput(left, strategy.id);
  const loss = tradeInput(right, strategy.id, { exits: [portion('100', '3', 'sl')] });
  expect((await record(owner.client, winning, win)).data).toBe(winning);
  expect((await record(second, losing, loss)).data).toBe(losing);
  const transfers = await Promise.all([
    edit(owner.client, winning, 1, { ...win, account_id: right }),
    edit(second, losing, 1, { ...loss, account_id: left }),
  ]);
  expect(transfers.map((result) => result.data)).toEqual([2, 2]);
  await expectBalance(owner.client, left, '950.00');
  await expectBalance(owner.client, right, '1150.00');
  expect((await history(owner.client, right)).data.map((row: { movement_type: string }) => row.movement_type).sort())
    .toEqual(['opening', 'trade_move_in', 'trade_move_out', 'trade_settlement']);

  expect((await edit(second, winning, 2, { ...win, account_id: limit })).error?.code).toBe('22003');
  expect((await record(second, overflow, { ...win, account_id: limit })).error?.code).toBe('22003');
  expect((await owner.client.rpc('trade_detail', { p_id: winning })).data).toMatchObject({
    account_id: right, revision: 2, net_pnl: '150.00',
  });
  expect((await owner.client.from('trade_revisions').select('revision').eq('trade_id', winning)).data).toHaveLength(2);
  expect((await owner.client.from('trades').select('id').eq('id', overflow)).data).toEqual([]);
  expect((await owner.client.from('trade_settlements').select('trade_id').eq('trade_id', overflow)).data).toEqual([]);
  await expectBalance(owner.client, right, '1150.00');
  await expectBalance(owner.client, limit, '9999999999999999.99');
});

test('owner isolation, negative balances and immutable history are enforced through PostgREST', async () => {
  const owner = await provision('api-ledger-security');
  const stranger = await provision('api-ledger-security-other');
  const account = await createAccount(owner.client, 'Small account', '10.00');
  const strategy = await createStrategy(owner.client);
  const trade = crypto.randomUUID();
  expect((await record(owner.client, trade, tradeInput(account, strategy.id, {
    exits: [portion('100', '3', 'sl')],
  }))).data).toBe(trade);
  await expectBalance(owner.client, account, '-40.00');
  expect((await move(owner.client, account, 'withdrawal', '0.01')).error?.code).toBe('TL007');
  expect((await move(owner.client, account, 'deposit', '1.001')).error).toBeTruthy();
  expect((await move(stranger.client, account, 'deposit', '1')).error?.code).toBe('42501');
  expect((await history(stranger.client, account)).data).toEqual([]);
  expect((await stranger.client.from('account_ledger').select('id').eq('account_id', account)).data).toEqual([]);
  expect((await stranger.client.from('trade_settlements').select('trade_id').eq('trade_id', trade)).data).toEqual([]);
  expect((await owner.client.from('trading_accounts').update({ current_balance: 1 }).eq('id', account)).error?.code).toBe('42501');
  expect((await owner.client.from('trading_accounts').update({ initial_balance: 1 }).eq('id', account)).error?.code).toBe('42501');
  expect((await owner.client.from('trading_accounts').insert({ name: 'Direct', account_type: 'demo' })).error?.code).toBe('42501');
  expect((await owner.client.from('account_ledger').insert({ account_id: account })).error?.code).toBe('42501');
  expect((await owner.client.from('account_ledger').update({ amount: 1 }).eq('account_id', account)).error?.code).toBe('42501');
  expect((await owner.client.from('account_ledger').delete().eq('account_id', account)).error?.code).toBe('42501');
  expect((await move(localClient(), account, 'deposit', '1')).error).toBeTruthy();
  expect((await history(owner.client, account)).data).toHaveLength(2);
  await expectBalance(owner.client, account, '-40.00');
});

test('ledger history paginates deterministic posting order with a reconciled total', async () => {
  const owner = await provision('api-ledger-pagination');
  const account = await createAccount(owner.client);
  for (let index = 0; index < 31; index++) {
    expect((await move(owner.client, account, 'deposit', '0.01')).error?.code).toBeUndefined();
  }
  const first = await history(owner.client, account);
  const next = await history(owner.client, account, 30);
  expect(first.data).toHaveLength(31);
  expect(first.data[0].sequence).toBe('32');
  expect(next.data.map((entry: { sequence: string }) => entry.sequence)).toEqual(['2', '1']);
  expect(new Set([...first.data.slice(0, 30), ...next.data].map((entry) => entry.id)).size).toBe(32);
  await expectBalance(owner.client, account, '1000.31');
});
