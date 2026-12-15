import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, signIn, test } from '../support/browser';
import { createAccount, createStrategy, identity, provision, publishStrategy } from '../support/local';
import { labTrade, recordLabTrade, seedLabReference } from '../support/strategy-lab';

const path = '/dashboard/strategy-lab';

async function tab(page: Page, name: string) {
  const view = page.getByRole('navigation', { name: 'Strategy Lab views' }).getByRole('link', { name, exact: true });
  await view.click();
  await expect(view).toHaveAttribute('aria-current', 'page');
}

function comparison(page: Page, name: string) {
  return page.locator('article').filter({ has: page.getByRole('heading', { name, exact: true }) });
}

test('Strategy Lab reference comparisons and responsive exploration', async ({ page, owner }) => {
  const fixture = await seedLabReference(owner.client);
  await signIn(page, owner.credentials);
  await page.goto(path);
  await expect(page.getByRole('heading', { name: 'Choose a strategy and account scope' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Strategy', exact: true }).selectOption(fixture.strategy);
  await page.getByRole('button', { name: 'Apply filters' }).click();
  const baseline = page.getByRole('region', { name: 'Reference baseline' });
  await expect(baseline.getByText('+$150.00', { exact: true })).toBeVisible();
  await expect(baseline.getByText('3 wins · 2 losses · 1 zero')).toBeVisible();
  await expect(baseline.getByText('Contributing versions 1, 2')).toBeVisible();
  await expect(page.getByText('Breakout revised · Archived')).toBeVisible();
  const slider = page.getByRole('slider');
  await slider.focus();
  await slider.press('Home');
  await expect(slider).toHaveAttribute('aria-valuetext', /Opening baseline/);

  await tab(page, 'Individual Rules');
  const a = comparison(page, 'Volume confirmation');
  const b = comparison(page, 'Trend');
  const c = comparison(page, 'Retest');
  await expect(a.getByText('33.33 percentage points higher', { exact: false })).toBeVisible();
  await expect(a.getByText(/definition changed across contributing versions/)).toBeVisible();
  await expect(b.getByText(/2 missing-rule exclusions/)).toBeVisible();
  await expect(c.getByText(/4 missing-rule exclusions/)).toBeVisible();
  await expect(c.getByText(/Win rate comparison is undefined/)).toBeVisible();
  await a.getByText('Historical definitions (2)').click();
  await expect(a.getByText('Volume', { exact: false }).first()).toBeVisible();

  await b.getByRole('link', { name: 'View unselected trades' }).click();
  const unselected = page.getByRole('region', { name: 'Trend · unselected' });
  await expect(unselected.getByText('2 matching positions', { exact: false })).toBeVisible();
  await expect(unselected.getByRole('row')).toHaveCount(3);
  await unselected.getByRole('link', { name: 'Back to analysis' }).click();
  await expect(b).toBeVisible();

  await tab(page, 'Rule Combinations');
  await expect(page.getByText('6 of 6 groups', { exact: false })).toBeVisible();
  const explorer = page.getByRole('region', { name: 'Combination Explorer' });
  await explorer.getByRole('checkbox', { name: /Volume confirmation/ }).check();
  await explorer.getByRole('button', { name: 'Explore selection' }).click();
  await expect(explorer.getByText('1 matching positions', { exact: false })).toBeVisible();
  await expect(explorer.getByRole('region', { name: 'Matching subset' }).getByText('-$50.00', { exact: true }).first()).toBeVisible();
  await explorer.getByRole('radio', { name: 'Contains', exact: true }).check();
  await explorer.getByRole('button', { name: 'Explore selection' }).click();
  await expect(explorer.getByText('3 matching positions', { exact: false })).toBeVisible();
  await expect(explorer.getByRole('region', { name: 'Matching subset' }).getByText('+$200.00', { exact: true })).toBeVisible();
  await explorer.getByRole('link', { name: 'View matching trades' }).click();
  const drill = page.getByRole('region', { name: 'Explorer · contains matches' });
  await expect(drill.getByRole('row')).toHaveCount(4);
  await expect(drill.getByText(/3 matching positions/)).toBeVisible();
  await drill.getByRole('link', { name: 'ETH/USD' }).first().click();
  await expect(page).toHaveURL(new RegExp(fixture.trades[4] + '$'));
  await page.goBack();

  await tab(page, 'Rule Count');
  const counts = page.getByRole('region', { name: 'Selected rule counts' });
  await expect(counts.getByText('-$100.00', { exact: true })).toBeVisible();
  await expect(counts.getByText('+$250.00', { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Chart metric' }).selectOption('win');
  await page.getByRole('button', { name: 'Apply ranking' }).click();
  await expect(counts.getByText(/Win rate by selected rule count/)).toBeVisible();

  await tab(page, 'Version Comparison');
  await expect(page.getByRole('heading', { name: 'Compare historical definitions' })).toBeVisible();
  await expect(page.getByText(/Renamed · Volume to Volume confirmation/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Added (1)' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Removed (1)' })).toBeVisible();
  const v1 = page.getByRole('link', { name: 'Version 1 · Breakout original' });
  await expect(v1).toHaveAttribute('href', '/dashboard/strategies/' + fixture.strategy + '?version=1');
  await page.getByRole('spinbutton', { name: 'Exact strategy version' }).fill('2');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('link', { name: 'Version 2 · Breakout revised' })).toBeVisible();
  await expect(v1).toHaveCount(0);

  await page.goto(path + '?strategy=' + fixture.strategy + '&tab=rules');
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(a).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (!process.env.CI) {
      const screenshotDir = join('test-results', 'strategy-lab');
      await mkdir(screenshotDir, { recursive: true });
      await page.screenshot({ path: join(screenshotDir, 'strategy-lab-' + width + '.png'), fullPage: true,
        animations: 'disabled', timeout: 10000 });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await tab(page, 'Overview');
  const edit = await owner.client.rpc('edit_trade', {
    p_id: fixture.trades[0], p_expected: 1, p_request_id: crypto.randomUUID(),
    p_input: labTrade(fixture.account, fixture.strategy, 200, 1, [fixture.rules.B, fixture.rules.A]),
  });
  expect(edit.data).toBe(2);
  await page.reload();
  await expect(baseline.getByText('+$250.00', { exact: true })).toBeVisible();
  for (const [revision, deleted, pnl] of [[2, true, '+$50.00'], [3, false, '+$250.00']] as const) {
    expect((await owner.client.rpc('set_trade_deleted', { p_id: fixture.trades[0], p_expected: revision,
      p_deleted: deleted, p_request_id: crypto.randomUUID() })).error).toBeNull();
    await page.reload();
    await expect(baseline.getByText(pnl, { exact: true })).toBeVisible();
  }
});

test('Strategy Lab ranks before pagination and reconciles refresh and trade pages', async ({ page, owner, browser }) => {
  const account = await createAccount(owner.client, 'Pagination USD');
  const strategy = await createStrategy(owner.client, 'Pagination strategy');
  expect((await publishStrategy(owner.client, strategy.id, 1, 'Pagination strategy V2', [
    ...strategy.rules, { name: 'Structure' }, { name: 'Range' },
  ])).error).toBeNull();
  const detail = await owner.client.rpc('strategy_detail', { p_id: strategy.id, p_version: 2, p_offset: 0 });
  const ids = (detail.data.rules as { id: string }[]).map((rule) => rule.id);
  for (let i = 0; i < 13; i++) {
    await recordLabTrade(owner.client, labTrade(account, strategy.id, (i + 1) * 10, 2, ids.filter((_, bit) => (i & (1 << bit)) !== 0)));
  }
  for (let i = 0; i < 32; i++) await recordLabTrade(owner.client, labTrade(account, strategy.id, 0, 2, []));
  await signIn(page, owner.credentials);
  const scope = path + '?strategy=' + strategy.id + '&account=' + account + '&tab=combinations';
  await page.goto(scope);
  const results = page.getByRole('region', { name: 'Observed exact combinations' });
  await expect(results.getByText('13 of 13 groups', { exact: false })).toBeVisible();
  await page.getByRole('combobox', { name: 'Rank by' }).selectOption('pnl');
  await page.getByRole('button', { name: 'Apply ranking' }).click();
  await expect(results.getByRole('row').nth(1)).toContainText('+$130.00');
  await page.getByRole('navigation', { name: 'Group pages' }).getByRole('link', { name: 'Next page' }).click();
  await expect(page.getByText('Page 2 of 2', { exact: true })).toBeVisible();
  await expect(results.getByRole('row')).toHaveCount(4);
  await page.getByRole('spinbutton', { name: 'Minimum trades per group' }).fill('2');
  await page.getByRole('button', { name: 'Apply ranking' }).click();
  await expect(results.getByText(/12 excluded by minimum sample/)).toBeVisible();
  await results.getByRole('link', { name: /View trades for No rules selected/ }).click();
  const drill = page.getByRole('region', { name: 'No rules selected' });
  await expect(drill.getByText(/33 matching positions/)).toBeVisible();
  await expect(drill.getByRole('row')).toHaveCount(31);
  await page.getByRole('navigation', { name: 'Trade pages' }).getByRole('link', { name: 'Next page' }).click();
  await expect(drill.getByRole('row')).toHaveCount(4);

  const other = await provision('browser-lab-other');
  await createAccount(other.client, 'Separate USD');
  const context = await browser.newContext();
  try {
    const stranger = await context.newPage();
    await signIn(stranger, other.credentials);
    await stranger.goto(scope);
    await expect(stranger.getByRole('main').getByRole('alert')).toContainText('This account is unavailable');
    await stranger.goto(path + '?strategy=' + strategy.id);
    await expect(stranger.getByRole('main').getByRole('alert')).toContainText('This strategy or version is unavailable');
    await expect(stranger.getByText('Pagination strategy V2', { exact: true })).toHaveCount(0);
  } finally { await context.close(); }
  await page.goto(scope + '&group=' + 'f'.repeat(64));
  await expect(page.getByRole('main').getByRole('alert')).toContainText('This trade group is unavailable');
  await page.goto(scope + '&match=contains&rule=' + crypto.randomUUID());
  await expect(page.getByRole('main').getByRole('alert')).toContainText('A selected rule is unavailable');
});

test('Strategy Lab settlement scope includes legacy positions until filtered', async ({ page }) => {
  await signIn(page, identity('dashboard-legacy'));
  await page.goto(path + '?strategy=00000000-0000-4000-8000-000000000251');
  const baseline = page.getByRole('region', { name: 'Reference baseline' });
  await expect(baseline.getByText('+$200.00', { exact: true })).toBeVisible();
  await expect(baseline.getByText('1 settled · 1 legacy unsettled')).toBeVisible();
  const settlement = page.getByRole('combobox', { name: 'Settlement' });
  if (!await settlement.isVisible()) await page.getByText('Trade filters', { exact: true }).click();
  await settlement.selectOption('legacy_unsettled');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(baseline.getByText('+$150.00', { exact: true })).toBeVisible();
  await expect(baseline.getByText('0 settled · 1 legacy unsettled')).toBeVisible();
  await page.getByRole('combobox', { name: 'Account scope' }).selectOption('types');
  await page.getByRole('checkbox', { name: 'Demo', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Backtesting', exact: true }).check();
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByText('Contributing account types Demo', { exact: true })).toBeVisible();
  await expect(baseline.getByText('+$150.00', { exact: true })).toBeVisible();
});