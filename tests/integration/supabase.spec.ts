import { expect, test } from '@playwright/test';
import { createAccount, createStrategy, emailLink, identity, localClient, provision, publishStrategy, testPassword } from '../support/local';
import { financialCases, tradeInput } from '../support/journal';

test('registration, confirmation, ordinary sessions and recovery revocation', async () => {
  const account = identity('api-lifecycle');
  const first = localClient();
  const second = localClient();
  const signup = await first.auth.signUp(account);
  expect(signup.error?.code).toBeUndefined();
  expect(signup.data.session).toBeNull();
  const confirmation = await emailLink(account.email, 'email');
  expect((await second.auth.signInWithPassword(account)).error?.code).toBe('email_not_confirmed');
  const token_hash = confirmation.searchParams.get('token_hash')!;
  expect((await first.auth.verifyOtp({ type: 'email', token_hash })).error?.code).toBeUndefined();
  expect(Boolean((await second.auth.verifyOtp({ type: 'email', token_hash })).error)).toBe(true);
  expect((await second.auth.signInWithPassword(account)).error?.code).toBeUndefined();

  const recovery = localClient();
  expect((await recovery.auth.resetPasswordForEmail(account.email)).error?.code).toBeUndefined();
  const reset = await emailLink(account.email, 'recovery');
  expect((await recovery.auth.verifyOtp({ type: 'recovery', token_hash: reset.searchParams.get('token_hash')! })).error?.code)
    .toBeUndefined();
  const newPassword = testPassword('api-recovery');
  expect((await recovery.auth.updateUser({ password: newPassword })).error?.code).toBeUndefined();
  expect((await recovery.auth.signOut({ scope: 'global' })).error?.code).toBeUndefined();
  expect(Boolean((await second.auth.refreshSession()).error)).toBe(true);
  expect(Boolean((await first.auth.signInWithPassword(account)).error)).toBe(true);
  expect((await first.auth.signInWithPassword({ ...account, password: newPassword })).error?.code).toBeUndefined();
  expect((await first.auth.signOut({ scope: 'local' })).error?.code).toBeUndefined();
  expect((await first.auth.getSession()).data.session).toBeNull();
});

test('ordinary clients isolate accounts, strategies, trades and mutation RPCs', async () => {
  const owner = await provision('api-owner');
  const stranger = await provision('api-stranger');
  expect(owner.id).not.toBe(stranger.id);
  const account = await createAccount(owner.client);
  const strategy = await createStrategy(owner.client);
  const otherAccount = await createAccount(stranger.client, 'Unrelated account');
  const otherStrategy = await createStrategy(stranger.client, 'Unrelated strategy');

  const edit = await owner.client.from('trading_accounts').update({ default_risk_pct: '2.5' }).eq('id', account).select('id');
  expect(edit.data).toHaveLength(1);
  expect((await stranger.client.from('trading_account_details').select('id').eq('id', account)).data).toEqual([]);
  expect((await stranger.client.from('trading_accounts').update({ name: 'Forbidden' }).eq('id', account).select('id')).data).toEqual([]);
  expect((await stranger.client.from('trading_accounts').update({ user_id: stranger.id }).eq('id', account)).error?.code).toBe('42501');
  expect((await stranger.client.rpc('strategy_detail', { p_id: strategy.id, p_version: null, p_offset: 0 })).data).toBeNull();
  expect((await publishStrategy(stranger.client, strategy.id, 1, 'Forbidden', [])).error?.code).toBe('42501');

  const input = tradeInput(account, strategy.id, { rule_ids: strategy.rules.map((rule) => rule.id) });
  const trade = crypto.randomUUID();
  expect((await owner.client.rpc('record_trade', { p_id: trade, p_input: input })).data).toBe(trade);
  expect((await owner.client.rpc('record_trade', {
    p_id: trade, p_input: { ...input, rule_ids: [...strategy.rules].reverse().map((rule) => rule.id) },
  })).data).toBe(trade);
  expect((await owner.client.rpc('record_trade', { p_id: trade, p_input: { ...input, instrument: 'Different' } })).error?.code).toBe('TL003');
  expect((await stranger.client.rpc('trade_detail', { p_id: trade })).data).toBeNull();
  expect((await stranger.client.from('trades').select('id').eq('id', trade)).data).toEqual([]);
  expect((await stranger.client.from('trade_selected_rules').select('rule_id').eq('trade_id', trade)).data).toEqual([]);
  expect((await stranger.client.from('trade_exits').select('position').eq('trade_id', trade)).data).toEqual([]);
  for (const data of [
    { ...input, account_id: otherAccount }, { ...input, strategy_id: otherStrategy.id },
  ]) {
    expect((await owner.client.rpc('record_trade', { p_id: crypto.randomUUID(), p_input: data })).error?.code).toBe('42501');
  }
  expect((await localClient().rpc('record_trade', { p_id: crypto.randomUUID(), p_input: input })).error?.code).toBe('42501');
  expect((await owner.client.from('trades').insert({ id: crypto.randomUUID() })).error?.code).toBe('42501');
  expect((await owner.client.from('trades').update({ instrument: 'Forbidden' }).eq('id', trade)).error?.code).toBe('42501');
  expect((await owner.client.from('trades').delete().eq('id', trade)).error?.code).toBe('42501');

  const rejected = crypto.randomUUID();
  expect((await owner.client.rpc('record_trade', {
    p_id: rejected, p_input: { ...input, rule_ids: [otherStrategy.rules[0].id] },
  })).error?.code).toBe('23503');
  expect((await owner.client.rpc('trade_detail', { p_id: rejected })).data).toBeNull();
  expect((await owner.client.from('trade_exits').select('position').eq('trade_id', rejected)).data).toEqual([]);
  expect((await owner.client.from('trading_account_details').select('current_balance').eq('id', account).single()).data?.current_balance)
    .toBe('1150.00');
});

test('strategy versions survive concurrent publication, duplication and archival', { tag: '@race' }, async () => {
  const owner = await provision('api-versions');
  const strategy = await createStrategy(owner.client);
  const second = localClient();
  expect((await second.auth.signInWithPassword(owner.credentials)).error?.code).toBeUndefined();
  const results = await Promise.all([
    publishStrategy(owner.client, strategy.id, 1, 'First edit', [strategy.rules[1]]),
    publishStrategy(second, strategy.id, 1, 'Second edit', [strategy.rules[0]]),
  ]);
  expect(results.filter((result) => !result.error)).toHaveLength(1);
  expect(results.find((result) => result.error)?.error?.code).toBe('TL001');
  const older = await owner.client.rpc('strategy_detail', { p_id: strategy.id, p_version: 1, p_offset: 0 });
  expect(older.data.rules).toEqual(strategy.rules);
  expect(older.data.current_version).toBe(2);

  const copy = crypto.randomUUID();
  expect((await owner.client.rpc('duplicate_strategy', { p_source: strategy.id, p_version: 1, p_target: copy })).data).toBe(copy);
  const copied = await owner.client.rpc('strategy_detail', { p_id: copy, p_version: 1, p_offset: 0 });
  expect(copied.data.rules.map((rule: { name: string }) => rule.name)).toEqual(['Volume', 'Trend']);
  expect(copied.data.rules[0].id).not.toBe(strategy.rules[0].id);
  for (const archived of [true, false]) {
    expect((await owner.client.rpc('set_strategy_archived', { p_id: strategy.id, p_archived: archived })).data).toBe(strategy.id);
    expect((await owner.client.rpc('strategy_detail', { p_id: strategy.id, p_version: 1, p_offset: 0 })).data.archived).toBe(archived);
  }
});

test('PostgREST saves finance reference cases and exposes exact decimal strings', async () => {
  const owner = await provision('api-finance');
  const account = await createAccount(owner.client);
  const strategy = await createStrategy(owner.client);
  for (const sample of financialCases) {
    await test.step(sample.title, async () => {
      const id = crypto.randomUUID();
      const p_input = tradeInput(account, strategy.id, {
        balance_before: sample.balance ?? '1000', risk_pct: sample.risk ?? '5',
        fees: sample.fees ?? '0', commissions: sample.commissions ?? '0', exits: sample.exits,
      });
      const recorded = await owner.client.rpc('record_trade', { p_id: id, p_input });
      expect(recorded.error?.code).toBeUndefined();
      expect(recorded.data).toBe(id);
      const read = await owner.client.rpc('trade_detail', { p_id: id });
      expect(read.data.net_pnl).toBe(sample.expected);
      expect(read.data.entry_price).toBe('0.000000000001');
      if (sample.balance === '0') expect([read.data.net_r, read.data.return_pct]).toEqual([null, null]);
      if (sample.balance === '1250.75') expect(read.data.risk_amount).toBe('62.5375000000000000');
    });
  }
  for (const balance of ['NaN', 'Infinity', '10000000000000000']) {
    const { error } = await owner.client.rpc('record_trade', {
      p_id: crypto.randomUUID(), p_input: tradeInput(account, strategy.id, { balance_before: balance }),
    });
    expect(['22023', '22003']).toContain(error?.code);
  }
});
