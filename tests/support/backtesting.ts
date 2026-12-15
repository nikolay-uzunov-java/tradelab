import { expect } from '@playwright/test';
import type { AccountSnapshot, JournalSnapshot } from '../../src/lib/analytics/types';
import type { BacktestingWorkspace } from '../../src/lib/backtesting';
import { portion, tradeInput } from './journal';
import type { LocalClient } from './local';

export function projectInput(strategy: string, name: string, mode = 'fixed', risk = '50') {
  return { strategy_id: strategy, strategy_version: 1, name, description: 'Historical research', instrument: 'TEST/USD',
    initial_balance: '1000', risk_mode: mode, risk_value: risk, session_name: 'London', direction: 'long',
    higher_timeframe: '4h', lower_timeframe: '5m', rule_ids: [], targets: [{ allocation_pct: '100', planned_rr: '3' }],
    date_from: '2025-01-01', date_to: '2025-01-31', trade_target: 10 };
}

export async function makeProject(client: LocalClient, strategy: string, name: string, mode?: string, risk?: string) {
  const id = crypto.randomUUID();
  const settings = projectInput(strategy, name, mode, risk);
  expect((await client.rpc('save_backtesting_project', { p_id: id, p_expected: 0, p_input: settings })).data).toBe(id);
  return { id, settings };
}

export async function readWorkspace(client: LocalClient, id: string) {
  const response = await client.rpc('backtesting_workspaces', { p_ids: [id] });
  expect(response.error).toBeNull();
  expect(response.data).toHaveLength(1);
  return response.data[0] as BacktestingWorkspace;
}

export const fixedReference = [
  ['1000.00', '150.00', '2025-01-01', portion('100', '3')],
  ['1150.00', '-50.00', '2025-01-01', portion('100', '3', 'sl')],
  ['1100.00', '-50.00', '2025-01-02', portion('100', '3', 'sl')],
  ['1050.00', '200.00', '2025-01-02', portion('100', '4')],
  ['1250.00', '100.00', '2025-01-02', portion('100', '2')],
  ['1350.00', '-50.00', '2025-01-03', portion('100', '3', 'sl')],
  ['1300.00', '0.00', '2025-01-03', portion('100', '3', 'be')],
  ['1300.00', '-50.00', '2025-01-04', portion('100', '3', 'sl')],
  ['1250.00', '250.00', '2025-01-04', portion('100', '5')],
  ['1500.00', '-50.00', '2025-01-04', portion('100', '3', 'sl')],
] as const;

export async function appendFixturePosition(client: LocalClient, account: string, strategy: string,
  row: typeof fixedReference[number], index: number) {
  const id = crypto.randomUUID();
  const [balance_before, expectedPnl, trade_date, exit] = row;
  const entry_at = trade_date + 'T09:' + String(index).padStart(2, '0') + ':00Z';
  const exit_at = trade_date + 'T09:' + String(index + 5).padStart(2, '0') + ':00Z';
  const input = tradeInput(account, strategy, { trade_date, entry_at, exit_at, balance_before, fixed_risk_amount: '50', exits: [exit] });
  expect((await client.rpc('record_backtesting_trade', { p_account: account, p_id: id, p_expected: 1, p_input: input })).data).toBe(id);
  const detail = await client.rpc('trade_detail', { p_id: id });
  expect(detail.data).toMatchObject({ net_pnl: expectedPnl, balance_before, fixed_risk_amount: '50.00', risk_amount: '50.0000000000000000' });
  return { id, input };
}

export async function readReports(client: LocalClient, account: string) {
  const [journal, ledger] = await Promise.all([
    client.rpc('analytics_journal_snapshot', { p_account: account }),
    client.rpc('analytics_account_snapshot', { p_account: account }),
  ]);
  expect(journal.error).toBeNull();
  expect(ledger.error).toBeNull();
  return { journal: journal.data as JournalSnapshot, ledger: ledger.data as AccountSnapshot };
}
