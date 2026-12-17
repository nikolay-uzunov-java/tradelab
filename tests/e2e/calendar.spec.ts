import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator } from '@playwright/test';
import { expect, test, signIn } from '../support/browser';
import { calendarFixture } from '../support/calendar';
import { createStrategy, identity, provision } from '../support/local';
import { makeProject } from '../support/backtesting';

const path = '/dashboard/calendar?';
function field(region: Locator, label: string) {
  return region.getByText(label, { exact: true }).locator('..').locator('dd');
}

test('calendar reconciles monthly, clipped weekly and daily results at three widths', async ({ page, owner }) => {
  const { account, ids } = await calendarFixture(owner.client);
  await signIn(page, owner.credentials);
  await page.goto(path + 'month=2026-12&account=' + account);
  const month = page.getByRole('region', { name: 'Monthly performance' });
  const stats = page.getByRole('region', { name: 'Monthly statistics' });
  const grid = page.getByRole('region', { name: 'Daily and weekly performance' });
  for (const [label, expected] of [['Net journal P&L','+$459.50'], ['Positions','10'], ['Wins / losses / zero','5 / 4 / 1'],
    ['Trade win rate','50.00%'], ['Trading days','5'], ['Profit factor','3.30']]) {
    await expect(field(month, label)).toContainText(expected);
  }
  await expect(month.getByTitle('Exact value 3.2975')).toBeVisible();
  for (const [label, expected] of [['Profitable days','3'], ['Losing days','1'], ['Zero-result days','1'],
    ['Profitable-day rate','60.00%'], ['Average per trading day','$91.90'], ['Best day','2026-12-01 · +$309.50'],
    ['Worst day','2026-12-02 · -$100.00'], ['Positive P&L','$659.50'], ['Absolute losses','$200.00'],
    ['Total costs','$3.00'], ['USD expectancy','$45.95'], ['TP2 hit rate','n=1']]) {
    await expect(field(stats, label)).toContainText(expected);
  }
  await expect(grid.getByRole('group', { name: '2026-12-01 to 2026-12-06' })).toContainText('+$409.50');
  await expect(grid.getByRole('group', { name: '2026-12-07 to 2026-12-13' })).toContainText('+$50.00');
  for (const [date, text] of [['01','+$309.50 · 4 positions'],['02','-$100.00 · 2 positions'],['03','$0.00 · 1 position'],
    ['05','+$200.00 · 1 position'], ['06','No trades'], ['07','+$50.00 · 2 positions']]) {
    await expect(grid.getByRole('link', { name: '2026-12-' + date + ' · ' + text, exact: true })).toBeVisible();
  }
  const first = grid.getByRole('link', { name: /^2026-12-01 ·/ });
  await first.focus();
  await first.press('Enter');
  const day = page.getByRole('region', { name: 'Selected trading day' });
  await expect(first).toHaveAttribute('aria-current','date');
  await expect(day.getByRole('listitem')).toHaveCount(4);
  await expect(day.getByText('Fixed USD risk')).toHaveCount(2);
  await expect(day.getByText('Percentage risk')).toHaveCount(2);
  await expect(day.locator('a[href="/dashboard/journal/' + ids[3] + '"]')).toBeVisible();
  await expect(field(day, 'Best trade')).toHaveText('+$150.00');
  await expect(field(day, 'Worst trade')).toHaveText('-$50.00');
  for (const width of [1440,768,375]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (!process.env.CI) {
      await mkdir('test-results/calendar', { recursive: true });
      await page.screenshot({ path: join('test-results','calendar','calendar-' + width + '.png'), fullPage: true, animations: 'disabled' });
    }
  }
  await day.getByRole('link', { name: 'Open filtered journal' }).click();
  await expect(page.getByRole('row')).toHaveCount(5);
  await page.goBack();
  await grid.getByRole('link', { name: /^2026-12-06 ·/ }).click();
  await expect(day).toContainText('No trades on this date.');
  await page.getByRole('link', { name: 'Next month' }).click();
  await expect(page.getByRole('heading', { name: 'January 2027' })).toBeVisible();
  await expect(month).toContainText('No eligible trades this month');
  await page.getByRole('link', { name: 'Previous month' }).click();
  await expect(field(month, 'Positions')).toHaveText('10');
});

test('legacy calendar filter survives refresh and cannot alter the UTC ledger', async ({ page }) => {
  await signIn(page, identity('dashboard-legacy'));
  await page.goto(path + 'month=2025-01&day=2025-01-03');
  const month = page.getByRole('region', { name: 'Monthly performance' });
  await expect(field(month, 'Net journal P&L')).toHaveText('+$200.00');
  await page.getByText('Trade filters', { exact: true }).click();
  await page.getByLabel('Settlement').selectOption('legacy_unsettled');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(field(month, 'Net journal P&L')).toHaveText('+$150.00');
  await page.reload();
  await expect(page.getByRole('region', { name: 'Selected trading day' })).toContainText('Legacy unsettled');
  const activity = page.getByRole('link', { name: 'Account activity', exact: true });
  await activity.click();
  // Both views have a Current month link. Wait for the ledger's navigation to replace the journal's.
  await expect(activity).toHaveAttribute('aria-current', 'page');
  const ledger = page.getByRole('region', { name: 'Account activity by posting date' });
  await expect(field(ledger, 'Posted trading P&L')).toHaveText('$0.00');
  await page.getByRole('link', { name: 'Current month' }).click();
  await expect(page).toHaveURL(url => url.searchParams.get('view') === 'activity' &&
    url.searchParams.get('settlement') === 'legacy_unsettled' && !url.searchParams.has('day'));
  await expect(field(ledger, 'Posted trading P&L')).toHaveText('+$50.00');
  await expect(ledger).toContainText('UTC posting date');
});

test('historical project links respect lifecycle and foreign ownership', async ({ page, owner }) => {
  const strategy = await createStrategy(owner.client);
  const { id } = await makeProject(owner.client, strategy.id, 'Historical study');
  const url = path + 'month=2025-01&day=2025-01-09&account=' + id;
  await signIn(page, owner.credentials);
  await page.goto(url);
  const quick = page.getByRole('link', { name: 'Quick Trade Entry' });
  await expect(quick).toHaveAttribute('href', '/dashboard/backtesting/' + id + '?view=quick&day=2025-01-09');
  await quick.click();
  await expect(page).toHaveURL(/view=quick&day=2025-01-09/);
  for (const [expected, state] of [[1,'completed'], [2,'active'], [3,'archived']] as const) {
    expect((await owner.client.rpc('set_backtesting_state', { p_id: id, p_expected: expected, p_state: state })).error).toBeNull();
    await page.goto(url);
    await expect(page.getByRole('region', { name: 'Selected trading day' })).toContainText('Historical study');
    await expect(quick).toHaveCount(state === 'active' ? 1 : 0);
  }
  const stranger = await provision('calendar-visitor');
  const other = await createStrategy(stranger.client);
  const foreign = await makeProject(stranger.client, other.id, 'Private research');
  for (const link of [url.replace(id, foreign.id), url + '&strategy=' + other.id]) {
    await page.goto(link);
    await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
    await expect(page.getByText(/Private research/)).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Monthly performance' })).toHaveCount(0);
  }
});
