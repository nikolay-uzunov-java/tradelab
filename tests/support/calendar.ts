import { expect } from '@playwright/test';
import { portion, tradeInput } from './journal';
import { createAccount, createStrategy, type LocalClient } from './local';

export const monthFilters = { date_from: '2026-12-01', date_to: '2026-12-31' };

export async function calendarFixture(client: LocalClient) {
  const account = await createAccount(client, 'December research');
  const strategy = await createStrategy(client, 'Winter setup');
  const ids = [];
  const inputs = [];
  const loss = [portion('100', '3', 'sl')];
  const win = [portion('100', '3')];
  for (const [index, [day, exits]] of ([
    ['01', win], ['01', loss], ['01', win], ['01', [portion('50','2.5'), portion('50','4','be')]],
    ['02', loss], ['02', loss], ['03', [portion('100','2','be')]], ['05', [portion('100','4')]],
    ['07', loss], ['07', [portion('100','2')]],
  ] as const).entries()) {
    const id = crypto.randomUUID();
    const input = tradeInput(account, strategy.id, { trade_date: '2026-12-' + day, entry_at: null, exit_at: null,
      ...(index % 2 === 0 ? { fixed_risk_amount: '50' } : {}), exits, fees: index === 3 ? '2' : '0',
      commissions: index === 3 ? '1' : '0', higher_timeframe: index === 0 ? '1M' : '1m' });
    expect((await client.rpc('record_trade', { p_id: id, p_input: input })).data).toBe(id);
    ids.push(id);
    inputs.push(input);
  }
  return { account, strategy, ids, inputs };
}
