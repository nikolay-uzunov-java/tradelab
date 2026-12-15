import { expect, test } from '@playwright/test';
import { composeAdvancedAnalytics } from '../../src/lib/analytics/advanced-analysis';
import { readAdvancedQuery } from '../../src/lib/analytics/advanced-query';
import type { JournalSnapshot } from '../../src/lib/analytics/types';
import { seedAdvancedReference } from '../support/advanced-analytics';
import { portion } from '../support/journal';
import { localClient, provision } from '../support/local';

test('Advanced Analytics snapshots expose exact scoped target decimals and refresh atomically', async () => {
  const owner = await provision('api-advanced-owner');
  const other = await provision('api-advanced-other');
  const fixture = await seedAdvancedReference(owner.client);
  const scope = { p_account: fixture.account, p_filters: { strategy_id: fixture.strategy } };
  const read = async () => {
    const response = await owner.client.rpc('analytics_journal_snapshot', scope);
    expect(response.error).toBeNull();
    return response.data as JournalSnapshot;
  };

  const source = await read();
  expect(source.trades.map((row) => row.net_pnl)).toEqual(['150.00', '-50.00', '150.00', '50.00', '-5.00', '0.00']);
  expect(source.trades[2].targets).toEqual([
    { position: 1, outcome: 'tp', allocation_pct: '50.000000000000', planned_rr: '2.000000000000', realized_r: '2.000000000000' },
    { position: 2, outcome: 'tp', allocation_pct: '50.000000000000', planned_rr: '4.000000000000', realized_r: '4.000000000000' },
  ]);
  const report = composeAdvancedAnalytics(source, readAdvancedQuery({ view: 'targets', mode: 'outcomes' }));
  expect(report).toMatchObject({ kind: 'groups', eligible: 6, targets: {
    conditionalHits: 1, conditionalRate: { value: '50', eligible: 2 },
    targets: [{ eligible: 6, counts: { tp: 3 } }, { eligible: 2, weighted: { value: '1' } }],
  } });
  expect((await other.client.rpc('analytics_journal_snapshot', scope)).data).toEqual({ trades: [], versions: [], account_types: [], use_exit_time: false });
  expect((await other.client.rpc('analytics_journal_snapshot', {
    p_account_types: ['backtesting'], p_filters: scope.p_filters,
  })).data).toMatchObject({ trades: [], versions: [] });
  expect((await localClient().rpc('analytics_journal_snapshot', scope)).error).toBeTruthy();

  const edit = await owner.client.rpc('edit_trade', {
    p_id: fixture.trades[2], p_expected: 1, p_request_id: crypto.randomUUID(),
    p_input: { ...fixture.inputs[2], exits: [portion('33.333333333333', '2', 'custom', '1.234567890123'), portion('66.666666666667', '4', 'be')] },
  });
  expect(edit.data).toBe(2);
  const modified = (await read()).trades[2];
  expect(modified).toMatchObject({ net_pnl: '20.58', targets: [
    { allocation_pct: '33.333333333333', realized_r: '1.234567890123', planned_rr: '2.000000000000', outcome: 'custom' },
    { allocation_pct: '66.666666666667', realized_r: '0.000000000000', planned_rr: '4.000000000000', outcome: 'be' },
  ] });
  for (const [revision, deleted, count] of [[2, true, 5], [3, false, 6]] as const) {
    expect((await owner.client.rpc('set_trade_deleted', { p_id: fixture.trades[2], p_expected: revision,
      p_deleted: deleted, p_request_id: crypto.randomUUID() })).error).toBeNull();
    expect((await read()).trades).toHaveLength(count);
  }
  expect((await read()).trades[2].targets).toEqual(modified.targets);
});
