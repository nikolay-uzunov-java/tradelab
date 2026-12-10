import { createAccount, createStrategy, publishStrategy } from '../support/local';
import { portion, tradeInput } from '../support/journal';
import { confirmResult, expect, fillTrade, signIn, test } from '../support/browser';

test('journal editing preserves historical inputs and snapshots across deletion and restoration', async ({ page, owner }) => {
  const account = await createAccount(owner.client);
  const targetAccount = await createAccount(owner.client, 'Secondary account');
  expect((await owner.client.from('trading_accounts').update({ current_balance: '5000.00', default_risk_pct: '2' })
    .eq('id', targetAccount)).error?.code).toBeUndefined();
  const strategy = await createStrategy(owner.client);
  const targetStrategy = await createStrategy(owner.client, 'Reversal');
  expect((await publishStrategy(owner.client, strategy.id, 1, 'Latest breakout', [])).error?.code).toBeUndefined();
  expect((await owner.client.rpc('set_strategy_archived', { p_id: strategy.id, p_archived: true })).error?.code).toBeUndefined();
  expect((await publishStrategy(owner.client, targetStrategy.id, 1, 'Latest reversal', [targetStrategy.rules[1]])).error?.code)
    .toBeUndefined();

  const id = crypto.randomUUID();
  expect((await owner.client.rpc('record_trade', {
    p_id: id, p_input: tradeInput(account, strategy.id, { rule_ids: [strategy.rules[0].id] }),
  })).data).toBe(id);
  const path = '/dashboard/journal/' + id;
  await signIn(page, owner.credentials);
  await page.goto(path);
  await confirmResult(page, '+$150.00');
  await page.getByRole('link', { name: 'Edit trade' }).click();
  await expect(page.getByRole('heading', { name: 'Edit trade' })).toBeVisible();
  await expect(page.getByLabel(/^Strategy version/)).toHaveValue('1');
  await expect(page.getByRole('checkbox', { name: /Volume/ })).toBeChecked();
  await expect(page.getByLabel('Balance before trade (USD)')).toHaveValue('1000.00');
  await expect(page.getByLabel('Risk percentage')).toHaveValue('5');
  const stale = await page.context().newPage();
  await stale.goto(path + '/edit');

  await page.getByLabel(/^Trading account/).selectOption(targetAccount);
  await expect(page.getByLabel('Balance before trade (USD)')).toHaveValue('1000.00');
  await expect(page.getByLabel('Risk percentage')).toHaveValue('5');
  await page.getByRole('button', { name: 'Load account defaults' }).click();
  await expect(page.getByLabel('Balance before trade (USD)')).toHaveValue('5000.00');
  await expect(page.getByLabel('Risk percentage')).toHaveValue('2');

  await page.getByLabel(/^Strategy(?! version)/).selectOption(targetStrategy.id);
  await expect(page.getByLabel(/^Strategy version/)).toHaveValue('2');
  await page.getByLabel(/^Strategy version/).selectOption('1');
  await expect(page.getByRole('checkbox', { name: /Volume/ })).not.toBeChecked();
  await page.getByRole('checkbox', { name: /Trend/ }).check();
  await fillTrade(page, { exits: [portion('50', '2.5'), portion('50', '5.5')], fees: '2', commissions: '1.25',
    direction: 'short', instrument: 'CUSTOM-BTC' });
  await page.getByLabel('Notes').fill('Management browser filter');
  await confirmResult(page, '+$196.75', true);
  await page.getByRole('button', { name: 'Save trade changes' }).evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  await expect(page.getByText('Trade changes saved.', { exact: true })).toBeVisible();
  await confirmResult(page, '+$196.75');
  await expect(page.getByText('Active · Revision 2', { exact: true })).toBeVisible();

  await stale.getByLabel('Notes').fill('Stale edit');
  await stale.getByRole('button', { name: 'Save trade changes' }).click();
  await expect(stale.getByRole('alert').filter({ hasText: /changed in another tab/ })).toBeVisible();
  await stale.close();

  await page.getByRole('link', { name: 'Revision 1', exact: true }).click();
  await confirmResult(page, '+$150.00');
  await expect(page.getByText('Original volume rule')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete trade' })).toHaveCount(0);
  await page.getByRole('link', { name: 'View current trade' }).click();
  await page.getByRole('link', { name: 'Edit trade' }).click();
  await page.getByRole('button', { name: 'Save trade changes' }).click();
  await expect(page.getByText('Active · Revision 2', { exact: true })).toBeVisible();

  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('button', { name: 'Delete trade' }).click();
  await expect(page.getByText('Active · Revision 2', { exact: true })).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Delete trade' }).click();
  await expect(page.getByText('Trade deleted.', { exact: true })).toBeVisible();

  await page.goto('/dashboard/journal');
  await expect(page.getByRole('heading', { name: 'No trades recorded' })).toBeVisible();
  await page.getByRole('link', { name: 'Deleted trades', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Deleted trades', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'CUSTOM-BTC', exact: true }).click();
  await confirmResult(page, '+$196.75');
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Restore trade' }).click();
  await expect(page.getByText('Trade restored.', { exact: true })).toBeVisible();

  await page.goto('/dashboard/journal');
  await page.getByLabel('Search instrument, strategy name or notes').fill('browser filter');
  await page.getByText('Filters and sorting', { exact: true }).click();
  await page.getByLabel(/^Direction/).selectOption('short');
  await page.getByLabel(/^Computed result/).selectOption('win');
  await page.getByLabel('From trade date').fill('2026-12-10');
  await page.getByLabel('To trade date').fill('2026-12-10');
  await page.getByLabel(/^Sort by/).selectOption('pnl');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/q=browser\+filter/);
  await expect(page.getByRole('link', { name: 'CUSTOM-BTC', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Search instrument, strategy name or notes')).toHaveValue('browser filter');
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await page.getByRole('link', { name: 'Reset filters', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/journal$/);
  expect((await owner.client.from('trading_account_details').select('current_balance')
    .eq('id', targetAccount).single()).data?.current_balance).toBe('5000.00');
});
