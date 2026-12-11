import type { Page, Route } from '@playwright/test';
import { confirmResult, expect, signOut, test } from '../support/browser';
import { emailLink, identity, localClient } from '../support/local';

const choice = (page: Page, name: string) => page.getByRole('combobox', { name, exact: true });
const balance = (page: Page, label = 'Current balance') => page.getByText(label, { exact: true }).locator('..').locator('dd');

test('new user carries a versioned plan through settlement, transfer, reversal and financial history', async ({ page }) => {
  test.setTimeout(110_000);
  const credentials = identity('browser-core-lifecycle');
  await page.goto('/register');
  await page.getByLabel('Email').fill(credentials.email);
  await page.getByLabel('Password', { exact: true }).fill(credentials.password);
  await page.getByLabel('Confirm password', { exact: true }).fill(credentials.password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('If registration can proceed', { exact: false })).toBeVisible();
  await page.goto((await emailLink(credentials.email, 'email')).href);
  await page.getByRole('button', { name: 'Confirm email' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole('link', { name: 'Skip to content' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();

  await page.getByRole('link', { name: 'Accounts', exact: true }).click();
  const create = page.locator('section').filter({ has: page.getByRole('heading', { name: 'New account', exact: true }) });
  for (const [name, opening] of [['Primary core', '1000'], ['Reserve core', '500']]) {
    await create.getByLabel('Account name').fill(name);
    await create.getByLabel('Initial balance (USD)').fill(opening);
    await create.getByLabel('Default risk (%)').fill('4');
    await create.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  const card = (name: string) => page.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) });
  await card('Primary core').getByRole('link', { name: 'Deposit', exact: true }).click();
  await page.getByLabel('Amount (USD)').fill('250');
  await page.getByRole('button', { name: 'Record movement' }).click();
  await expect(balance(page)).toHaveText('$1,250.00');
  await expect(page).toHaveURL(/\/dashboard\/accounts\/[a-f0-9-]+\?saved=1$/);
  const primaryHistory = new URL(page.url()).pathname;

  await page.getByRole('link', { name: 'Strategy Builder', exact: true }).click();
  await page.getByRole('link', { name: 'New strategy' }).click();
  await page.getByLabel('Strategy name').fill('Core reversal');
  await page.getByRole('button', { name: 'Add rule' }).click();
  await page.getByRole('group', { name: 'Rule 1', exact: true }).getByLabel('Name', { exact: true }).fill('Stable signal');
  await page.getByRole('button', { name: 'Create strategy' }).click();
  await expect(page.getByText('Strategy saved.')).toBeVisible();
  await page.getByRole('link', { name: 'Edit strategy' }).click();
  await page.getByRole('group', { name: 'Rule 1', exact: true }).getByLabel('Name', { exact: true }).fill('Revised signal');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { name: 'Version 2', exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Templates', exact: true }).click();
  await page.getByRole('link', { name: 'New template' }).click();
  const inertName = '<b data-phase="core">Literal name</b>';
  await page.getByLabel('Template name').fill(inertName);
  await choice(page, 'Trading account').selectOption({ label: 'Primary core' });
  await page.getByLabel('Instrument').fill('CORE/USD');
  await page.getByLabel('Trading session').fill('London');
  await page.getByLabel('Risk percentage').fill('4');
  await page.getByLabel('Higher timeframe').fill('4h');
  await page.getByLabel('Lower timeframe').fill('5m');
  await choice(page, 'Strategy').selectOption({ label: 'Core reversal' });
  await expect(choice(page, 'Strategy version')).toHaveValue('2');
  await choice(page, 'Strategy version').selectOption('1');
  await page.getByRole('checkbox', { name: 'Stable signal' }).check();
  await choice(page, 'Active targets').selectOption('2');
  const target = (n: number) => page.getByRole('group', { name: 'TP' + n, exact: true });
  await target(1).getByLabel('Allocation (%)').fill('60');
  await target(1).getByLabel('Planned RR').fill('2.5');
  await target(2).getByLabel('Allocation (%)').fill('40');
  await target(2).getByLabel('Planned RR').fill('5');
  await page.getByRole('button', { name: 'Save template' }).click();
  await expect(page.getByRole('heading', { name: inertName })).toBeVisible();
  await expect(page.locator('[data-phase="core"]')).toHaveCount(0);

  await page.getByRole('link', { name: 'Use template' }).click();
  await expect(page.getByLabel('Balance before trade (USD)')).toHaveValue('1250.00');
  await expect(page.getByRole('checkbox', { name: 'Stable signal' })).toBeChecked();
  await expect(page.getByText('$50.00', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record trade' })).toBeDisabled();
  await target(1).getByRole('combobox', { name: 'Exit result' }).selectOption('tp');
  await target(2).getByRole('combobox', { name: 'Exit result' }).selectOption('sl');
  await page.getByLabel('Outcome label').fill('Win');
  await page.getByLabel('Fees (USD)').fill('1.25');
  await page.getByLabel('Commissions (USD)').fill('0.75');
  await confirmResult(page, '+$53.00', true);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const forward = async (route: Route) => {
    if (route.request().method() === 'POST') await gate;
    await route.continue();
  };
  const path = '**/dashboard/journal/new**';
  await page.route(path, forward);
  try {
    await page.getByRole('button', { name: 'Record trade' }).click();
    await expect(page.getByRole('button', { name: 'Recording…' })).toBeDisabled();
  } finally {
    release();
  }
  await expect(page.getByText('Trade recorded.')).toBeVisible();
  await page.unroute(path, forward);
  await expect(balance(page, 'Actual current account balance')).toHaveText('$1,303.00');
  const trade = new URL(page.url()).pathname;

  await page.getByRole('link', { name: 'Edit trade' }).click();
  await choice(page, 'Trading account').selectOption({ label: 'Reserve core' });
  await expect(page.getByLabel('Balance before trade (USD)')).toHaveValue('1250.00');
  await page.getByLabel('Fees (USD)').fill('2.25');
  await confirmResult(page, '+$52.00', true);
  await page.getByRole('button', { name: 'Save trade changes' }).click();
  await expect(balance(page, 'Actual current account balance')).toHaveText('$552.00');
  for (const [action, expected] of [['Delete trade', '$500.00'], ['Restore trade', '$552.00']]) {
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: action }).click();
    await expect(balance(page, 'Actual current account balance')).toHaveText(expected);
  }

  await page.getByRole('link', { name: 'Financial history' }).click();
  await expect(page.getByRole('heading', { name: 'Trade transfer settlement' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Trade restoration' })).toBeVisible();
  await choice(page, 'Movement').selectOption('withdrawal');
  await page.getByLabel('Amount (USD)').fill('100');
  await page.getByRole('button', { name: 'Record movement' }).click();
  await expect(balance(page)).toHaveText('$452.00');
  await page.goto(primaryHistory);
  await expect(balance(page)).toHaveText('$1,250.00');
  await expect(page.getByRole('heading', { name: 'Trade transfer reversal' })).toBeVisible();
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }

  await page.getByRole('link', { name: 'Trade Journal', exact: true }).click();
  await page.getByLabel('Search instrument, strategy name or notes').fill('CORE/USD');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await page.getByRole('link', { name: 'CORE/USD', exact: true }).click();
  await page.getByRole('link', { name: 'Revision 1', exact: true }).click();
  await confirmResult(page, '+$53.00');
  await expect(page.getByText('Stable signal', { exact: true })).toBeVisible();
  const client = localClient();
  expect((await client.auth.signInWithPassword(credentials)).error?.code).toBeUndefined();
  const summary = await client.rpc('account_ledger_summary');
  expect(summary.data).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: 'Primary core', current_balance: '1250.00', deposits: '250.00', trading: '0.00', reconciled: true }),
    expect.objectContaining({ name: 'Reserve core', current_balance: '452.00', withdrawals: '100.00', trading: '52.00', reconciled: true }),
  ]));
  await signOut(page);
  await page.goto(trade);
  await expect(page).toHaveURL(/\/login$/);
});