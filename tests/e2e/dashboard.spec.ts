import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { referenceA, referenceB, referenceOpening } from '../../src/lib/analytics/reference-fixtures';
import { expect, signIn, test } from '../support/browser';
import { createAccount, createStrategy, identity, provision, publishStrategy, type LocalClient } from '../support/local';
import { portion, tradeInput } from '../support/journal';

function position(account: string, strategy: string, pnl: number, overrides: Record<string, unknown> = {}) {
  return tradeInput(account, strategy, {
    instrument: 'ES Futures', trade_date: '2025-01-01', entry_at: null, exit_at: null,
    exits: [portion('100', '3', 'custom', String(pnl / 50))], ...overrides,
  });
}

async function record(client: LocalClient, input: ReturnType<typeof tradeInput>) {
  const id = crypto.randomUUID();
  expect((await client.rpc('record_trade', { p_id: id, p_input: input })).data).toBe(id);
  return id;
}

async function movement(client: LocalClient, account: string, kind: string, value: string) {
  const result = await client.rpc('record_account_movement', {
    p_account: account, p_type: kind, p_amount: value, p_request: crypto.randomUUID(),
    ...(kind === 'adjustment' ? { p_reason: 'Fixture capital change', p_confirmed: true } : {}),
  });
  expect(result.error?.code).toBeUndefined();
}

function stat(page: Page, name: string) {
  return page.getByText(name, { exact: true }).locator('..').locator('dd').first();
}

function drawdown(page: Page, label: string) {
  return page.getByRole('heading', { name: label, exact: true }).locator('..');
}

async function apply(page: Page) {
  await page.getByRole('button', { name: 'Apply filters' }).click();
}

test('Overview reference A and responsive charts', async ({ page, owner }) => {
  const account = await createAccount(owner.client, 'Reference A · USD', referenceOpening);
  const strategy = await createStrategy(owner.client, 'Breakout session');
  for (const [index, pnl] of referenceA.entries()) {
    await record(owner.client, position(account, strategy.id, pnl, {
      trade_date: '2025-01-' + String(index + 1).padStart(2, '0'),
      instrument: index === 9 ? 'NQ Futures' : 'ES Futures',
    }));
  }
  await signIn(page, owner.credentials);
  await expect(stat(page, 'Total trades')).toHaveText('10');
  await expect(stat(page, 'Current balance')).toContainText('$1,450.00');
  await expect(stat(page, 'Journal net P&L')).toContainText('+$450.00');
  await expect(stat(page, 'Profit factor')).toContainText('2.80');
  await expect(stat(page, 'Average winning trade')).toContainText('+$175.00');
  await expect(stat(page, 'Average losing trade')).toContainText('-$50.00');
  await expect(stat(page, 'Payoff ratio')).toContainText('3.50');
  await expect(stat(page, 'Expectancy per trade')).toContainText('+$45.00');
  await expect(stat(page, 'Adjusted realized return')).toContainText('+45.00%');
  await expect(stat(page, 'Max. adjusted drawdown')).toContainText('8.70%');
  await expect(drawdown(page, 'Cash-flow-neutral trading P&L')).toContainText('$100.00');
  await expect(drawdown(page, 'Cash-flow-neutral trading P&L')).toContainText('4.50');
  const distribution = page.getByRole('region', { name: 'Trade distribution' });
  await expect(distribution.getByText('40.00%')).toBeVisible();
  await expect(distribution.getByText('50.00%')).toBeVisible();
  await expect(distribution.getByText('10.00%')).toBeVisible();
  await expect(distribution.getByText('4', { exact: true })).toBeVisible();
  await expect(distribution.getByText('5', { exact: true })).toBeVisible();
  await expect(distribution.getByText('1', { exact: true })).toBeVisible();
  await expect(page.getByText(/Small sample · 10 eligible/)).toBeVisible();

  const chart = page.getByRole('region', { name: 'Performance', exact: true });
  const slider = chart.getByRole('slider');
  await slider.focus();
  await slider.press('Home');
  await expect(slider).toHaveAttribute('aria-valuetext', /Opening baseline/);
  await slider.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuetext', /2025-01-01.*150[.]00/);
  await slider.press('End');
  await expect(slider).toHaveAttribute('aria-valuetext', /2025-01-10.*450[.]00/);

  await chart.getByRole('button', { name: 'Adjusted return' }).click();
  await expect(chart.getByText('1.45×', { exact: true })).toBeVisible();
  await chart.getByRole('button', { name: 'Actual balance' }).click();
  await expect(chart.getByText('$1,450.00', { exact: true })).toBeVisible();
  await chart.getByRole('button', { name: 'Trading P&L' }).click();
  await expect(chart.getByText('$450.00', { exact: true })).toBeVisible();
  await chart.getByRole('button', { name: 'Journal P&L', exact: true }).click();

  const target = join('test-results', 'dashboard');
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(chart.locator('canvas')).toBeVisible();
    const tradeRows = page.getByRole('region', { name: 'Eligible trades table', exact: true });
    expect(await tradeRows.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    if (!process.env.CI) {
      await mkdir(target, { recursive: true });
      await page.screenshot({ path: join(target, 'overview-' + width + '.png'), fullPage: true,
        animations: 'disabled', timeout: 10000 });
    }
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  const recent = page.getByRole('region', { name: 'Recent trades' });
  await expect(recent.getByRole('row')).toHaveCount(9);
  await recent.getByRole('link', { name: 'NQ Futures' }).click();
  await expect(page.getByRole('heading', { name: 'NQ Futures' })).toBeVisible();
});

test('Overview reference B scope and capital', async ({ page, owner }) => {
  await signIn(page, owner.credentials);
  await expect(page.getByRole('heading', { name: 'No trading accounts' })).toBeVisible();
  const account = await createAccount(owner.client, 'Reference B', referenceOpening);
  const second = crypto.randomUUID();
  expect((await owner.client.rpc('create_ledger_account', {
    p_id: second, p_name: 'Zero crossing', p_type: 'demo', p_opening: '100', p_risk: '5',
  })).data).toBe(second);
  const strategy = await createStrategy(owner.client);
  await record(owner.client, position(account, strategy.id, referenceB.profit));
  await movement(owner.client, account, 'deposit', referenceB.deposit);
  await record(owner.client, position(account, strategy.id, referenceB.loss, { trade_date: '2025-01-02' }));
  await movement(owner.client, account, 'withdrawal', referenceB.withdrawal);
  await record(owner.client, position(second, strategy.id, 50));
  await movement(owner.client, second, 'adjustment', '-151');

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Choose an account scope' })).toBeVisible();
  await page.getByLabel('Account scope').selectOption(account);
  await apply(page);
  await expect(stat(page, 'Current balance')).toContainText('$1,300.00');
  await expect(stat(page, 'Posted trading P&L')).toContainText('-$100.00');
  await expect(stat(page, 'Adjusted realized return')).toContainText('-1.00%');
  await expect(stat(page, 'Max. adjusted drawdown')).toContainText('10.00%');
  await expect(drawdown(page, 'Actual balance · includes cash flows')).toContainText('$700.00');
  await expect(drawdown(page, 'Cash-flow-neutral trading P&L')).toContainText('$200.00');

  await page.getByLabel('Period (UTC)').selectOption('custom');
  await page.getByLabel('From date').fill('2025-01-02');
  await page.getByLabel('To date').fill('2025-01-02');
  await apply(page);
  await expect(stat(page, 'Journal net P&L')).toContainText('-$200.00');
  await expect(stat(page, 'Current balance')).toContainText('$1,300.00');
  await expect(stat(page, 'Period-ending balance')).toContainText('$0.00');
  await page.getByLabel('Period (UTC)').selectOption('all');
  await page.getByLabel('Account scope').selectOption(second);
  await apply(page);
  await expect(stat(page, 'Profit factor')).toContainText('No losses');
  await expect(stat(page, 'Adjusted realized return')).toContainText('Undefined');
  await page.getByRole('button', { name: 'Adjusted return' }).click();
  await expect(page.getByText(/Adjusted return is undefined across zero/)).toBeVisible();
  await page.getByLabel('Account scope').selectOption('types');
  await page.getByRole('checkbox', { name: 'Backtesting', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Demo', exact: true }).check();
  await apply(page);
  await expect(stat(page, 'Total trades')).toHaveText('3');
  await expect(stat(page, 'Journal net P&L')).toContainText('-$50.00');
  await expect(page.getByText('Contributing types Backtesting, Demo')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Adjusted return' })).toHaveCount(0);
  await page.getByLabel('Period (UTC)').selectOption('today');
  await apply(page);
  await expect(page.getByRole('heading', { name: 'No trades match the filters' })).toBeVisible();
});

test('Overview versions and isolation on refresh', async ({ page, owner, browser }) => {
  const account = await createAccount(owner.client, 'Overview private account');
  const strategy = await createStrategy(owner.client, 'Overview historical setup');
  const original = position(account, strategy.id, 150);
  const trade = await record(owner.client, original);
  expect((await publishStrategy(owner.client, strategy.id, 1, 'Overview revised setup', strategy.rules)).error?.code).toBeUndefined();
  await record(owner.client, position(account, strategy.id, -50, { strategy_version: 2 }));
  expect((await owner.client.rpc('set_strategy_archived', { p_id: strategy.id, p_archived: true })).error?.code).toBeUndefined();
  await signIn(page, owner.credentials);
  await page.getByText('Trade filters', { exact: true }).click();
  await page.getByRole('combobox', { name: 'Strategy', exact: true }).selectOption(strategy.id, { timeout: 8000 });
  await page.getByRole('spinbutton', { name: 'Exact strategy version', exact: true }).fill('1', { timeout: 8000 });
  await apply(page);
  await expect(stat(page, 'Journal net P&L')).toContainText('+$150.00');
  await expect(stat(page, 'Posted trading P&L')).toContainText('+$100.00');
  await expect(page.getByText(/only · excludes trade filters/)).toBeVisible();

  const table = page.getByRole('region', { name: 'Strategy performance table' });
  await expect(table.getByText('Archived')).toBeVisible();
  await table.getByRole('link', { name: 'Overview historical setup', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Version 1' })).toBeVisible();
  await page.goBack();
  await table.getByRole('link', { name: /View trades/ }).click();
  await expect(page.getByText('Filtered from Overview')).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(2);
  await page.getByRole('link', { name: 'Edit Overview filters' }).click();
  await expect(page).toHaveURL((url) => url.pathname === '/dashboard' && url.searchParams.get('version') === '1');
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();

  expect((await owner.client.rpc('edit_trade', { p_id: trade, p_expected: 1, p_request_id: crypto.randomUUID(),
    p_input: position(account, strategy.id, 200) })).data).toBe(2);
  await page.reload();
  await expect(stat(page, 'Journal net P&L')).toContainText('+$200.00');
  expect((await owner.client.rpc('set_trade_deleted', { p_id: trade, p_expected: 2, p_deleted: true,
    p_request_id: crypto.randomUUID() })).error?.code).toBeUndefined();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'No trades match the filters' })).toBeVisible();
  expect((await owner.client.rpc('set_trade_deleted', { p_id: trade, p_expected: 3, p_deleted: false,
    p_request_id: crypto.randomUUID() })).error?.code).toBeUndefined();
  await page.reload();
  await expect(stat(page, 'Journal net P&L')).toContainText('+$200.00');

  const other = await provision('overview-second-owner');
  await createAccount(other.client, 'Other scope');
  const context = await browser.newContext();
  try {
    const stranger = await context.newPage();
    await signIn(stranger, other.credentials);
    const response = await stranger.goto('/dashboard?account=' + account);
    expect(await response?.headerValue('cache-control')).toContain('no-store');
    await expect(stranger.getByRole('main').getByRole('alert')).toContainText('This account is unavailable');
    await expect(stranger.getByText('Overview private account')).toHaveCount(0);
    await stranger.goto('/dashboard?strategy=' + strategy.id + '&version=1');
    await expect(stranger.getByRole('main').getByRole('alert')).toContainText('This strategy or version is unavailable');
    await expect(stranger.getByText('Overview historical setup')).toHaveCount(0);
    await stranger.goto('/dashboard/journal?overview=1&account=' + account);
    await expect(stranger.getByRole('main').getByRole('alert')).toContainText('This account is unavailable');
  } finally { await context.close(); }
});

test('Overview compares legacy and posted results', async ({ page }) => {
  await signIn(page, identity('dashboard-legacy'));
  await expect(stat(page, 'Journal net P&L')).toContainText('+$200.00');
  await expect(stat(page, 'Posted trading P&L')).toContainText('+$50.00');
  await page.getByText('Trade filters', { exact: true }).click();
  await page.getByLabel('Settlement').selectOption('legacy_unsettled');
  await apply(page);
  await expect(stat(page, 'Journal net P&L')).toContainText('+$150.00');
  await expect(stat(page, 'Posted trading P&L')).toContainText('+$50.00');
  await expect(page.getByText(/contains only legacy unsettled trades/)).toBeVisible();
  await page.getByRole('link', { name: 'Open filtered journal' }).click();
  await expect(page.getByRole('row')).toHaveCount(2);
  await expect(page.getByRole('link', { name: 'Legacy position' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Posted position' })).toHaveCount(0);
});