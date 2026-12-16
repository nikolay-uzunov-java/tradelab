import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, signIn, test } from '../support/browser';
import { makeProject, readWorkspace } from '../support/backtesting';
import { createAccount, createStrategy, provision, publishStrategy } from '../support/local';

const path = '/dashboard/backtesting';

test('managed project workflow protects repeat entry, testing day, historical rules and responsive reports', async ({ page, owner }) => {
  const strategy = await createStrategy(owner.client, 'Historical Breakout');
  await signIn(page, owner.credentials);
  await page.goto(path);
  await page.getByRole('link', { name: 'Create project' }).click();
  await page.getByLabel('Project name').fill('Browser breakout');
  await page.getByLabel('Initial virtual balance (USD)').fill('1000');
  await page.getByLabel('Default risk mode').selectOption('fixed');
  await page.getByLabel('Default risk value').fill('50');
  await page.getByLabel('Default instrument').fill('TEST/USD');
  await page.getByLabel('Default direction').selectOption('long');
  await page.getByLabel('Default trading session').fill('London');
  await page.getByLabel('Default higher timeframe').fill('4h');
  await page.getByLabel('Default lower timeframe').fill('5m');
  await page.getByLabel('Research start').fill('2025-01-02');
  await page.getByLabel('Target number of trades').fill('10');
  await page.getByRole('combobox', { name: 'Strategy', exact: true }).selectOption(strategy.id);
  await expect(page.getByRole('combobox', { name: 'Strategy version' })).toHaveValue('1');
  await page.getByRole('checkbox', { name: /Volume/ }).check();
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('heading', { name: 'Browser breakout' })).toBeVisible();
  const id = new URL(page.url()).pathname.split('/').at(-1)!;
  await page.getByRole('link', { name: 'Quick Trade Entry' }).click();
  await expect(page.getByLabel('Testing date', { exact: true })).toHaveValue('2025-01-02');
  await expect(page.getByRole('button', { name: 'Record trade' })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: /Volume/ })).not.toBeChecked();
  await page.getByRole('button', { name: 'Apply project rule selections' }).click();
  await expect(page.getByRole('checkbox', { name: /Volume/ })).toBeChecked();
  await page.getByText('Prices, outcome label and notes', { exact: true }).click();
  await page.getByLabel('Notes', { exact: true }).fill('Historical note for the first trade');
  await page.getByText('Fees and commissions', { exact: true }).click();
  await page.getByLabel('Fees (USD)', { exact: true }).fill('0.00');
  await page.getByLabel('Exit result').selectOption('tp');
  await expect(page.getByRole('region', { name: 'Result preview' }).getByText('+$100.00', { exact: true }).first()).toBeVisible();
  const transport = '**/dashboard/backtesting/**';
  await page.route(transport, (route) => route.request().headers()['next-action'] ? route.abort('failed') : route.continue());
  await page.getByRole('button', { name: 'Record trade' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('The connection was interrupted');
  await expect(page.getByLabel('Notes', { exact: true })).toHaveValue('Historical note for the first trade');
  await expect(page.getByLabel('Exit result')).toHaveValue('tp');
  await page.unroute(transport);
  await page.getByRole('button', { name: 'Record trade' }).dblclick();
  await expect(page.getByRole('link', { name: 'View saved trade' })).toBeVisible();
  await expect(page.getByLabel('Trade date', { exact: true })).toHaveValue('2025-01-02');
  await expect(page.getByLabel('Balance before trade (USD)')).toHaveValue('1100.00');
  await expect(page.getByLabel('Fixed USD risk')).toHaveValue('50');
  await expect(page.getByLabel('Exit result')).toHaveValue('');
  await expect(page.getByLabel('Notes', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Fees (USD)', { exact: true })).toHaveValue('0');
  await expect(page.getByRole('combobox', { name: 'Direction', exact: true })).toBeFocused();
  await expect(page.getByRole('checkbox', { name: /Volume/ })).not.toBeChecked();
  await page.getByRole('link', { name: 'Next date' }).click();
  await expect(page.getByLabel('Trade date', { exact: true })).toHaveValue('2025-01-03');
  await page.getByLabel('Exit result').selectOption('sl');
  await page.getByRole('button', { name: 'Record trade' }).click();
  await expect(page.getByRole('link', { name: 'View saved trade' })).toBeVisible();
  await expect(page.getByLabel('Balance before trade (USD)')).toHaveValue('1050.00');
  expect((await readWorkspace(owner.client, id)).current_balance).toBe('1050.00');

  await page.getByRole('link', { name: 'Testing days', exact: true }).click();
  const days = page.getByRole('region', { name: 'Testing day summaries', exact: true });
  await expect(days.getByRole('row').filter({ hasText: '2025-01-02' })).toContainText('+$100.00');
  await expect(days.getByRole('row').filter({ hasText: '2025-01-03' })).toContainText('-$50.00');
  await page.getByRole('link', { name: 'Trade history', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Project trades table' }).getByText('$50.00 · Fixed USD')).toHaveCount(2);
  const links = page.getByRole('navigation', { name: 'Account integrations' });
  for (const name of ['Dashboard', 'Trade Journal', 'Strategy Lab', 'Advanced Analytics', 'Balance Ledger']) {
    await expect(links.getByRole('link', { name, exact: true })).toHaveAttribute('href', new RegExp(id));
  }

  expect((await publishStrategy(owner.client, strategy.id, 1, 'Historical v2', [
    { ...strategy.rules[0], name: 'Volume confirmation' }, { name: 'New rule' },
  ])).error).toBeNull();
  await page.getByRole('link', { name: 'Project settings' }).click();
  await expect(page.getByText('Version 2 is available.', { exact: false })).toBeVisible();
  await page.getByRole('combobox', { name: 'Strategy version' }).selectOption('2');
  await expect(page.getByRole('checkbox', { name: /Volume confirmation/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'New rule' })).not.toBeChecked();
  await page.getByRole('button', { name: 'Save project settings' }).click();
  await expect(page.getByRole('region', { name: 'Project performance' })).toBeVisible();
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (!process.env.CI) {
      const directory = join('test-results', 'backtesting');
      await mkdir(directory, { recursive: true });
      await page.screenshot({ path: join(directory, 'backtesting-' + width + '.png'), fullPage: true, animations: 'disabled' });
    }
  }
  await page.getByRole('link', { name: 'Project settings' }).click();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Archive project' }).click();
  await expect(page.getByRole('button', { name: 'Restore project' })).toBeVisible();
  await page.getByRole('link', { name: 'Quick Trade Entry' }).click();
  await expect(page.getByText(/Reopen or restore this project/)).toBeVisible();
  await page.getByRole('navigation', { name: 'Workspace views' }).getByRole('link', { name: 'Project settings' }).click();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Restore project' }).click();
  await expect(page.getByRole('button', { name: 'Archive project' })).toBeVisible();
});

test('percentage targets and comparison include owned standalone workspaces only', async ({ page, owner, browser }) => {
  const strategy = await createStrategy(owner.client, 'Multi-target');
  const project = await makeProject(owner.client, strategy.id, 'Percentage project', 'percentage', '5');
  const standalone = await createAccount(owner.client, 'Existing virtual research');
  await signIn(page, owner.credentials);
  await page.goto(path);
  await expect(page.getByText('Standalone Backtesting account', { exact: true })).toBeVisible();
  await page.goto(path + '/' + project.id + '?view=quick&day=2025-01-10');
  await page.getByLabel('Active targets').selectOption('2');
  const first = page.getByRole('group', { name: 'TP1', exact: true });
  const second = page.getByRole('group', { name: 'TP2', exact: true });
  await first.getByLabel('Exit result').selectOption('tp');
  await expect(page.getByRole('button', { name: 'Record trade' })).toBeDisabled();
  await second.getByLabel('Exit result').selectOption('be');
  await page.getByRole('button', { name: 'Record trade' }).press('Enter');
  await expect(page.getByRole('link', { name: 'View saved trade' })).toBeVisible();
  await expect(page.getByLabel('Balance before trade (USD)')).toHaveValue('1075.00');
  await expect(page.getByLabel('Risk percentage')).toHaveValue('5');
  await page.goto(path + '/compare?account=' + project.id + '&account=' + standalone);
  await expect(page.getByRole('heading', { name: 'Percentage project', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Existing virtual research', exact: true })).toBeVisible();
  await expect(page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Percentage project' }) }).getByText('+$75.00').first()).toBeVisible();

  const other = await provision('browser-backtest-other');
  const context = await browser.newContext();
  try {
    const stranger = await context.newPage();
    await signIn(stranger, other.credentials);
    expect((await stranger.goto(path + '/' + project.id))?.status()).toBe(404);
    await stranger.goto(path + '/compare?account=' + project.id);
    await expect(stranger.getByRole('main').getByRole('alert')).toContainText('A selected Backtesting workspace is unavailable.');
  } finally { await context.close(); }
});
