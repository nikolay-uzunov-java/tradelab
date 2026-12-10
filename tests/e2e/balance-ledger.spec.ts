import { confirmResult, expect, fillTrade, selectTrade, signIn, test } from '../support/browser';
import { portion } from '../support/journal';
import { createAccount, createStrategy, provision } from '../support/local';

test.use({ actionTimeout: 10000 });

test('ledger shows cash and settlement history and preserves historical trade inputs', async ({ page, browser, owner }) => {
  const account = await createAccount(owner.client);
  const strategy = await createStrategy(owner.client);
  const path = '/dashboard/accounts/' + account;
  const balance = (label: string) => page.getByText(label, { exact: true }).locator('..').locator('dd');
  await signIn(page, owner.credentials);
  await page.goto(path);
  await expect(balance('Current balance')).toHaveText('$1,000.00');
  await page.getByLabel('Amount (USD)').fill('500');
  await page.getByLabel('Effective date').fill('2026-12-01');
  await page.getByRole('button', { name: 'Record movement' }).click();
  await expect(page.getByRole('status')).toHaveText('Movement recorded.');
  await expect(balance('Current balance')).toHaveText('$1,500.00');

  await selectTrade(page, strategy.id);
  await expect(page.getByLabel('Balance before trade (USD)')).toHaveValue('1500.00');
  await fillTrade(page, { exits: [portion('100', '3')], balance: '1000.00' });
  await confirmResult(page, '+$150.00', true);
  await page.getByRole('button', { name: 'Record trade' }).click();
  await expect(page.getByText('Trade recorded.', { exact: true })).toBeVisible();
  await expect(balance('Settlement state')).toHaveText('Settled');
  await expect(balance('Actual current account balance')).toHaveText('$1,650.00');
  await page.getByRole('link', { name: 'Edit trade' }).click();
  await expect(page.getByLabel('Balance before trade (USD)')).toHaveValue('1000.00');
  await fillTrade(page, { exits: [portion('50', '2.5'), portion('50', '5.5')], fees: '2', commissions: '1.25' });
  await confirmResult(page, '+$196.75', true);
  await page.getByRole('button', { name: 'Save trade changes' }).click();
  await expect(balance('Actual current account balance')).toHaveText('$1,696.75');

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Delete trade' }).click();
  await expect(balance('Settlement state')).toHaveText('Settlement reversed');
  await expect(balance('Actual current account balance')).toHaveText('$1,500.00');
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Restore trade' }).click();
  await expect(balance('Actual current account balance')).toHaveText('$1,696.75');
  await confirmResult(page, '+$196.75');

  await page.getByRole('link', { name: 'Financial history' }).click();
  await expect(page.getByRole('heading', { name: 'Trade correction' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Trade restoration' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Movement', exact: true }).selectOption('withdrawal');
  await page.getByLabel('Amount (USD)').fill('150');
  await page.getByRole('button', { name: 'Record movement' }).click();
  await expect(balance('Current balance')).toHaveText('$1,546.75');
  // Another successful submission from the same history URL needs a fresh request identity.
  await page.getByRole('combobox', { name: 'Movement', exact: true }).selectOption('adjustment');
  await page.getByLabel('Amount (USD)').fill('-0.01');
  await page.getByLabel('Reason').fill('Statement correction');
  await page.getByLabel('I confirm this change to the recorded account balance.').check();
  await page.getByRole('button', { name: 'Record movement' }).click();
  await expect(balance('Current balance')).toHaveText('$1,546.74');
  await expect(balance('Total withdrawals')).toHaveText('$150.00');
  await expect(balance('Net settled trading P&L')).toHaveText('+$196.75');

  await page.getByLabel('Movement type').selectOption('deposit');
  await page.getByLabel('From date').fill('2026-12-01');
  await page.getByLabel('To date').fill('2026-12-01');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('heading', { name: 'Deposit', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Trade correction' })).toHaveCount(0);
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }

  const other = await provision('browser-ledger-other');
  const context = await browser.newContext();
  try {
    const stranger = await context.newPage();
    await signIn(stranger, other.credentials);
    expect((await stranger.goto(path))?.status()).toBe(404);
    await expect(stranger.getByRole('heading', { name: 'Journal USD account' })).toHaveCount(0);
  } finally { await context.close(); }
});
