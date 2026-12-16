import { expect, test } from '@playwright/test';
import { dailyBacktesting } from '../../src/lib/backtesting';
import { journalAnalytics } from '../../src/lib/analytics/journal';
import { realizedAccount } from '../../src/lib/analytics/series';
import { appendFixturePosition, fixedReference, makeProject, projectInput, readReports, readWorkspace } from '../support/backtesting';
import { portion, tradeInput } from '../support/journal';
import { createAccount, createStrategy, localClient, provision } from '../support/local';

test('fixed USD reference preserves exact risk, daily metrics, historical edits and ledger transfers', async () => {
  const owner = await provision('api-backtesting-fixed');
  const strategy = await createStrategy(owner.client);
  const { id } = await makeProject(owner.client, strategy.id, 'Fixed reference');
  const unrelated = await createAccount(owner.client, 'Standalone virtual account');
  const personal = crypto.randomUUID();
  expect((await owner.client.rpc('create_ledger_account', {
    p_id: personal, p_name: 'Separate personal', p_type: 'personal', p_opening: '200', p_risk: '5',
  })).data).toBe(personal);
  const first = await appendFixturePosition(owner.client, id, strategy.id, fixedReference[0], 0);
  for (let index = 1; index < fixedReference.length; index++) {
    await appendFixturePosition(owner.client, id, strategy.id, fixedReference[index], index);
  }
  expect((await readWorkspace(owner.client, id)).current_balance).toBe('1450.00');
  const reports = await readReports(owner.client, id);
  const metrics = journalAnalytics(reports.journal).metrics;
  expect(metrics).toMatchObject({ trades: 10, wins: 4, losses: 5, zero: 1, winRatePct: { value: '40' },
    positiveNetPnl: '700.00', absoluteNegativeNetPnl: '250.00', netPnl: '450.00', profitFactor: { value: '2.8' },
    usdExpectancy: { value: '45.00' }, netRExpectancy: { value: '0.9' },
    streaks: { longestWin: 2, longestLoss: 2 } });
  expect(realizedAccount(reports.ledger)).toMatchObject({ state: 'value', actualBalance: { ending: '1450.00' },
    tradingPerformance: { pnl: '450.00', drawdownUsd: { maximum: { amount: '100.00' } }, recovery: { value: '4.5' },
      adjusted: { returnPct: '45', drawdownPct: { maximum: { amount: expect.stringMatching(/^8\.695652/) } } },
    } });
  expect(dailyBacktesting(reports.journal, 0).rows.map(({ date, metrics }) => [date, metrics.trades, metrics.netPnl]))
    .toEqual([['2025-01-04', 3, '150.00'], ['2025-01-03', 2, '-50.00'], ['2025-01-02', 3, '250.00'], ['2025-01-01', 2, '100.00']]);
  expect((await readWorkspace(owner.client, unrelated)).current_balance).toBe('1000.00');
  expect((await owner.client.rpc('analytics_account_snapshot', { p_account: personal })).data.current_balance).toBe('200.00');
  expect((await owner.client.rpc('backtesting_workspaces', { p_ids: [personal] })).data).toEqual([]);

  const edit = await owner.client.rpc('edit_trade', { p_id: first.id, p_expected: 1, p_request_id: crypto.randomUUID(),
    p_input: { ...first.input, account_id: unrelated, exits: [portion('100', '3.7')] } });
  expect(edit.data).toBe(2);
  expect((await readWorkspace(owner.client, id)).current_balance).toBe('1300.00');
  expect((await readWorkspace(owner.client, unrelated)).current_balance).toBe('1185.00');
  const original = await owner.client.from('trade_revisions').select('snapshot').eq('trade_id', first.id).eq('revision', 1).single();
  expect(original.data?.snapshot).toMatchObject({ fixed_risk_amount: '50.00', net_pnl: '150.00' });
  for (const [revision, deleted, balance] of [[2, true, '1000.00'], [3, false, '1185.00']] as const) {
    expect((await owner.client.rpc('set_trade_deleted', { p_id: first.id, p_expected: revision, p_deleted: deleted,
      p_request_id: crypto.randomUUID() })).error).toBeNull();
    expect((await readWorkspace(owner.client, unrelated)).current_balance).toBe(balance);
  }
  expect(realizedAccount((await readReports(owner.client, unrelated)).ledger)).toMatchObject({ state: 'value' });
});

test('percentage reference uses latest virtual capital and settles once after one USD rounding', async () => {
  const owner = await provision('api-backtesting-percentage');
  const strategy = await createStrategy(owner.client);
  const { id } = await makeProject(owner.client, strategy.id, 'Percentage reference', 'percentage', '5');
  const samples = [
    { before: '1000', risk: '50.0000000000000000', pnl: '150.00', current: '1150.00', exits: [portion('100', '3')] },
    { before: '1150', risk: '57.5000000000000000', pnl: '-57.50', current: '1092.50', exits: [portion('100', '3', 'sl')] },
    { before: '1092.50', risk: '54.6250000000000000', pnl: '51.63', current: '1144.13',
      exits: [portion('50', '2'), portion('50', '4', 'be')], fees: '2', commissions: '1' },
  ];
  for (const row of samples) {
    const trade = crypto.randomUUID();
    const input = tradeInput(id, strategy.id, { balance_before: row.before, exits: row.exits,
      fees: row.fees ?? '0', commissions: row.commissions ?? '0', trade_date: '2025-01-01', entry_at: null, exit_at: null });
    const create = { p_account: id, p_id: trade, p_expected: 1, p_input: input };
    expect((await owner.client.rpc('record_backtesting_trade', create)).data).toBe(trade);
    expect((await owner.client.rpc('record_backtesting_trade', create)).data).toBe(trade);
    const detail = await owner.client.rpc('trade_detail', { p_id: trade });
    expect(detail.data).toMatchObject({ risk_amount: row.risk, net_pnl: row.pnl, fixed_risk_amount: null });
    if (row.fees) expect(detail.data).toMatchObject({ gross_r: '1.00000000000000000000000000', fees: '2.00', commissions: '1.00',
      net_r: '0.945171624714', return_pct: '4.725858123570' });
    expect((await readWorkspace(owner.client, id)).current_balance).toBe(row.current);
  }
  const { ledger } = await readReports(owner.client, id);
  expect(ledger.movements).toHaveLength(4);
  expect(realizedAccount(ledger)).toMatchObject({ state: 'value', actualBalance: { ending: '1144.13' } });
});

test('project creation, settings, and simultaneous quick entries serialize across sessions @race', async () => {
  const owner = await provision('api-backtesting-race');
  const other = await provision('api-backtesting-other');
  const parallel = localClient();
  expect((await parallel.auth.signInWithPassword(owner.credentials)).error).toBeNull();
  const strategy = await createStrategy(owner.client);
  const project = crypto.randomUUID();
  const settings = projectInput(strategy.id, 'Concurrent project');
  const create = { p_id: project, p_expected: 0, p_input: settings };
  const duplicate = await Promise.all([owner.client.rpc('save_backtesting_project', create), parallel.rpc('save_backtesting_project', create)]);
  expect(duplicate.map((response) => response.data)).toEqual([project, project]);
  expect((await readReports(owner.client, project)).ledger.movements).toHaveLength(1);
  expect((await owner.client.from('trading_accounts').update({ account_type: 'demo' }).eq('id', project)).error?.code).toBe('23503');
  expect((await owner.client.from('backtesting_projects').update({ name: 'Bypass' }).eq('id', project)).error?.code).toBe('42501');
  expect((await other.client.rpc('backtesting_workspaces', { p_ids: [project] })).data).toEqual([]);
  expect((await localClient().rpc('backtesting_workspaces')).error).toBeTruthy();
  const ownStrategy = await createStrategy(other.client);
  expect((await other.client.rpc('save_backtesting_project', { p_id: crypto.randomUUID(), p_expected: 0,
    p_input: projectInput(strategy.id, 'Cross-owner') })).error?.code).toBe('42501');
  expect((await owner.client.rpc('save_backtesting_project', { p_id: crypto.randomUUID(), p_expected: 0,
    p_input: projectInput(ownStrategy.id, 'Cross-owner') })).error?.code).toBe('42501');

  const staleSettings = { p_id: project, p_expected: 1, p_input: { ...settings, name: 'Revised project' } };
  expect((await owner.client.rpc('save_backtesting_project', staleSettings)).data).toBe(project);
  expect((await parallel.rpc('save_backtesting_project', staleSettings)).error?.code).toBe('TL009');
  const input = tradeInput(project, strategy.id, { fixed_risk_amount: '50', trade_date: '2025-01-01', entry_at: null, exit_at: null });
  const first = { p_account: project, p_expected: 2, p_id: crypto.randomUUID(), p_input: input };
  const second = { ...first, p_id: crypto.randomUUID() };
  expect((await owner.client.rpc('record_backtesting_trade', { ...first, p_expected: 1 })).error?.code).toBe('TL009');
  expect((await other.client.rpc('record_backtesting_trade', first)).error?.code).toBe('42501');
  const races = await Promise.all([owner.client.rpc('record_backtesting_trade', first), parallel.rpc('record_backtesting_trade', second)]);
  expect(races.filter((response) => response.error?.code === 'TL010')).toHaveLength(1);
  const won = races[0].data ? first : second;
  expect(races.find((response) => !response.error)?.data).toBe(won.p_id);
  expect((await parallel.rpc('record_backtesting_trade', won)).data).toBe(won.p_id);
  expect((await owner.client.rpc('set_backtesting_state', { p_id: project, p_expected: 2, p_state: 'archived' })).data).toBe(3);
  expect((await owner.client.rpc('record_backtesting_trade', { ...second, p_id: crypto.randomUUID(), p_expected: 3,
    p_input: { ...input, balance_before: '1150' } })).error?.code).toBe('TL011');
  expect((await owner.client.rpc('record_backtesting_trade', won)).data).toBe(won.p_id);
  const { journal, ledger } = await readReports(owner.client, project);
  expect(journal.trades).toHaveLength(1);
  expect(ledger.movements).toHaveLength(2);
  expect(realizedAccount(ledger)).toMatchObject({ state: 'value', actualBalance: { ending: '1150.00' } });
});
