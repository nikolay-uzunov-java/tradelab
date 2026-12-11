import { expect, test } from '@playwright/test';
import { composeDashboardJournal } from '../../src/lib/analytics/dashboard';
import { readDashboardQuery, type DashboardOptions } from '../../src/lib/analytics/dashboard-query';
import { realizedAccount } from '../../src/lib/analytics/series';
import type { AccountSnapshot, JournalSnapshot } from '../../src/lib/analytics/types';
import { tradeInput } from '../support/journal';
import { createAccount, createStrategy, localClient, provision } from '../support/local';

test('ordinary clients isolate all Overview option lookups and report projections', async () => {
  const owner = await provision('api-overview-owner');
  const other = await provision('api-overview-other');
  const account = await createAccount(owner.client, 'Owned account', '9007199254740993.01');
  const strategy = await createStrategy(owner.client, 'Owned strategy');
  const trade = crypto.randomUUID();
  expect((await owner.client.rpc('record_trade', {
    p_id: trade, p_input: tradeInput(account, strategy.id),
  })).data).toBe(trade);

  const lookup = (client: typeof owner.client) => client.from('trading_account_details')
    .select('id,name,account_type,current_balance').order('id').range(0, 499);
  const [accounts, choices, hiddenAccounts, hiddenChoices] = await Promise.all([
    lookup(owner.client), owner.client.rpc('journal_options'), lookup(other.client), other.client.rpc('journal_options'),
  ]);
  expect(accounts.data).toEqual([{ id: account, name: 'Owned account', account_type: 'backtesting',
    current_balance: '9007199254741143.01' }]);
  expect(hiddenAccounts.data).toEqual([]);
  expect(hiddenChoices.data).toEqual({ accounts: [], strategies: [] });
  expect((await lookup(localClient())).error).toBeTruthy();

  const owned = { accounts: accounts.data, strategies: choices.data.strategies } as DashboardOptions;
  const query = readDashboardQuery({ account, strategy: strategy.id, version: '1' }, owned);
  const [journal, ledger] = await Promise.all([
    owner.client.rpc('analytics_journal_snapshot', { p_account: account, p_filters: query.filters }),
    owner.client.rpc('analytics_account_snapshot', { p_account: account }),
  ]);
  expect(journal.error).toBeNull();
  expect(ledger.error).toBeNull();
  expect(composeDashboardJournal(journal.data as JournalSnapshot)).toMatchObject({
    metrics: { trades: 1, netPnl: '150.00' },
    recent: { trades: [{ id: trade, strategy: 'Owned strategy' }] },
  });
  expect(realizedAccount(ledger.data as AccountSnapshot)).toMatchObject({
    state: 'value', actualBalance: { ending: '9007199254741143.01' },
  });
  expect(() => readDashboardQuery({ account }, { accounts: [], strategies: [] })).toThrow('This account is unavailable');
  expect(() => readDashboardQuery({ strategy: strategy.id, version: '1' }, { accounts: [], strategies: [] }))
    .toThrow('This strategy or version is unavailable');
});