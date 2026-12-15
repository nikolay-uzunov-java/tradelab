import { expect, test } from '@playwright/test';
import { composeStrategyLab } from '../../src/lib/analytics/lab-analysis';
import { readLabQuery } from '../../src/lib/analytics/lab-query';
import type { JournalSnapshot } from '../../src/lib/analytics/types';
import { localClient, provision } from '../support/local';
import { labTrade, seedLabReference } from '../support/strategy-lab';

test('Strategy Lab data remains owner-scoped across metadata, historical positions and refreshed trade state', async () => {
  const owner = await provision('api-lab-owner');
  const other = await provision('api-lab-other');
  const fixture = await seedLabReference(owner.client);
  const scope = { p_account: fixture.account, p_filters: { strategy_id: fixture.strategy } };
  const read = async (filters = scope.p_filters) => {
    const response = await owner.client.rpc('analytics_journal_snapshot', { ...scope, p_filters: filters });
    expect(response.error).toBeNull();
    return response.data as JournalSnapshot;
  };

  const source = await read();
  const result = composeStrategyLab(source, fixture.strategy, readLabQuery({ tab: 'rules' }));
  expect(result).toMatchObject({ kind: 'rules', eligible: 6, rules: { totalGroups: 3 } });
  if (result.kind !== 'rules') throw Error('Expected comparisons.');
  expect(result.rules.groups.find((row) => row.ruleId === fixture.rules.B)).toMatchObject({
    eligible: 4, excludedMissingRule: 2, selected: { metrics: { netPnl: '150.00' } },
  });
  expect(await read({ ...scope.p_filters, strategy_version: 2 } as typeof scope.p_filters)).toMatchObject({
    trades: [{ net_pnl: '150.00' }, { net_pnl: '-100.00' }],
  });

  expect((await other.client.rpc('analytics_journal_snapshot', scope)).data).toMatchObject({ trades: [], versions: [] });
  expect((await other.client.rpc('analytics_journal_snapshot', {
    p_account_types: ['backtesting'], p_filters: { strategy_id: fixture.strategy },
  })).data).toMatchObject({ trades: [], versions: [] });
  expect((await other.client.from('strategy_version_rules').select('name,version').eq('strategy_id', fixture.strategy)).data).toEqual([]);
  expect((await localClient().rpc('analytics_journal_snapshot', scope)).error).toBeTruthy();

  const edit = await owner.client.rpc('edit_trade', { p_id: fixture.trades[0], p_expected: 1, p_request_id: crypto.randomUUID(),
    p_input: labTrade(fixture.account, fixture.strategy, 200, 1, [fixture.rules.B, fixture.rules.A]) });
  expect(edit.data).toBe(2);
  expect((await read()).trades[0].net_pnl).toBe('200.00');
  for (const [revision, deleted, count] of [[2, true, 5], [3, false, 6]] as const) {
    const changed = await owner.client.rpc('set_trade_deleted', { p_id: fixture.trades[0], p_expected: revision,
      p_deleted: deleted, p_request_id: crypto.randomUUID() });
    expect(changed.error).toBeNull();
    expect((await read()).trades).toHaveLength(count);
  }
  expect((await read()).trades[0].net_pnl).toBe('200.00');
});