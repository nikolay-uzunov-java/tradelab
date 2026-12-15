import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, signIn, test } from '../support/browser';
import { seedAdvancedReference } from '../support/advanced-analytics';
import { portion, tradeInput } from '../support/journal';
import { createAccount, createStrategy, identity, provision } from '../support/local';
import { recordLabTrade } from '../support/strategy-lab';

const path = '/dashboard/advanced-analytics';

async function view(page: Page, name: string) {
  const link = page.getByRole('navigation', { name: 'Advanced Analytics views' })
    .getByRole('link', { name, exact: true });
  await link.click();
  await expect(link).toHaveAttribute('aria-current', 'page');
}

test('Advanced Analytics financial reference, all views and responsive timeframe heatmap', async ({ page, owner }) => {
  const fixture = await seedAdvancedReference(owner.client);
  await signIn(page, owner.credentials);
  await page.goto(path + '?strategy=' + fixture.strategy);
  const baseline = page.getByRole('region', { name: 'Reference population' });
  await expect(baseline.getByText('+$295.00', { exact: true })).toBeVisible();
  await expect(baseline.getByText(/6 positions · 3 wins · 2 losses · 1 zero/)).toBeVisible();
  await expect(baseline.getByText('6.36', { exact: true })).toBeVisible();
  await expect(baseline.getByText('+$49.17', { exact: true })).toBeVisible();
  await expect(page.getByText('Market Structure revised (archived) · All versions')).toBeVisible();
  const timeline = page.getByRole('slider');
  await timeline.focus();
  await timeline.press('Home');
  await expect(timeline).toHaveAttribute('aria-valuetext', /Opening baseline/);

  await view(page, 'Timeframes');
  const heat = page.getByRole('region', { name: 'Timeframe heatmap', exact: true });
  await page.getByRole('combobox', { name: 'Heatmap metric' }).selectOption('pnl');
  await page.getByRole('button', { name: 'Apply analysis settings' }).click();
  const gain = heat.getByRole('link', { name: /4h and 5m, Net P&L \+\$95.00, 3 positions/ });
  await expect(gain).toBeVisible();
  await expect(heat.getByRole('link', { name: /1h and 5m, Net P&L \$0.00, 1 positions/ })).toBeVisible();
  await expect(heat.getByText('No positions', { exact: true })).toHaveCount(1);
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(heat).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (!process.env.CI) {
      const screenshotDir = join('test-results', 'advanced-analytics');
      await mkdir(screenshotDir, { recursive: true });
      await page.screenshot({ path: join(screenshotDir, 'advanced-analytics-' + width + '.png'),
        fullPage: true, animations: 'disabled', timeout: 10000 });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await gain.focus();
  await gain.press('Enter');
  const membership = page.getByRole('region', { name: '4h + 5m', exact: true });
  await expect(membership.getByText(/3 matching positions/)).toBeVisible();
  await expect(membership.getByRole('row')).toHaveCount(4);
  await membership.getByRole('link', { name: 'BTCUSDT' }).first().click();
  await expect(page).toHaveURL(new RegExp(fixture.trades[4] + '$'));
  await page.goBack();

  const groups = page.getByRole('region', { name: 'Observed groups', exact: true });
  await view(page, 'Risk/Reward');
  await expect(groups.getByRole('row').filter({ hasText: '3 to <4' })).toContainText('+$295.00');
  await page.getByRole('combobox', { name: 'Group by' }).selectOption('net_band');
  await page.getByRole('button', { name: 'Apply analysis settings' }).click();
  await expect(groups.getByRole('link', { name: '2 R and above' })).toBeVisible();

  await view(page, 'Take Profit');
  const tp = page.getByRole('region', { name: 'Recorded target outcomes', exact: true });
  await expect(tp.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'TP2', exact: true }) }))
    .toContainText(/TP2\s*2\s*1\s*0\s*1\s*0\s*50.00%.*4.00 RR.*2.00 R.*50.00%.*1.00 R/);
  await expect(tp.getByText(/Conditional TP2 hit rate with recorded TP1 hit/)).toContainText('50.00%');
  await page.getByRole('combobox', { name: 'Group by' }).selectOption('outcomes');
  await page.getByRole('button', { name: 'Apply analysis settings' }).click();
  await expect(groups.getByRole('link', { name: 'TP1 TP / TP2 BE' })).toBeVisible();

  await view(page, 'Duration');
  const durations = page.getByRole('region', { name: 'Recorded durations and approximate candles' });
  await expect(durations.getByText('Average positive duration').locator('..')).toContainText('46m');
  await expect(durations.getByText('Average approximate LTF candles').locator('..')).toContainText('38.00 · n=5');
  for (const [tab, row, expected] of [['Sessions', 'London', '+$95.00'], ['Instruments', 'ETHUSDT', '+$200.00'],
    ['Direction', 'Short', '+$195.00']]) {
    await view(page, tab);
    await expect(groups.getByRole('row').filter({ has: page.getByRole('rowheader', { name: new RegExp(row) }) })).toContainText(expected);
  }

  await view(page, 'Combined Analysis');
  await page.getByRole('combobox', { name: 'Dimension 1' }).selectOption('rule_combination');
  await page.getByRole('combobox', { name: 'Dimension 2' }).selectOption('htf');
  await page.getByRole('combobox', { name: 'Dimension 3' }).selectOption('ltf');
  await page.getByText('Filter by selected strategy rules', { exact: true }).click();
  await page.getByRole('combobox', { name: 'Rule match' }).selectOption('contains');
  await page.getByRole('checkbox', { name: /Volume confirmation/ }).check();
  await page.getByRole('button', { name: 'Apply analysis settings' }).click();
  await expect(page.getByText(/3 matches among 6 eligible positions/)).toBeVisible();
  await expect(groups.getByText(/3 observed groups/)).toBeVisible();
  await expect(page).toHaveURL(/dim=rule_combination.*dim=htf.*dim=ltf/);
  await page.getByRole('link', { name: 'Compare rules in Strategy Lab' }).click();
  await expect(page.getByRole('heading', { name: 'Strategy Lab' })).toBeVisible();
  await page.getByRole('link', { name: 'Analyze trading conditions' }).click();
  await expect(baseline).toBeVisible();

  const edited = await owner.client.rpc('edit_trade', { p_id: fixture.trades[0], p_expected: 1, p_request_id: crypto.randomUUID(),
    p_input: { ...fixture.inputs[0], exits: [portion('100', '3', 'tp', '4')] } });
  expect(edited.data).toBe(2);
  await page.reload();
  await expect(baseline.getByText('+$345.00', { exact: true })).toBeVisible();
  for (const [revision, deleted, pnl] of [[2, true, '+$145.00'], [3, false, '+$345.00']] as const) {
    expect((await owner.client.rpc('set_trade_deleted', { p_id: fixture.trades[0], p_expected: revision,
      p_deleted: deleted, p_request_id: crypto.randomUUID() })).error).toBeNull();
    await page.reload();
    await expect(baseline.getByText(pnl, { exact: true })).toBeVisible();
  }
});

test('Advanced Analytics ranks all groups before paging and protects scoped drill-down', async ({ page, owner, browser }) => {
  const account = await createAccount(owner.client, 'Pagination USD');
  const strategy = await createStrategy(owner.client, 'Private research');
  for (let i = 0; i < 12; i++) await recordLabTrade(owner.client, tradeInput(account, strategy.id, {
    instrument: 'Custom ' + i, exits: [portion('100', '3', 'custom', String(i))],
  }));
  for (let i = 0; i < 31; i++) await recordLabTrade(owner.client, tradeInput(account, strategy.id, {
    instrument: 'Multiple', exits: [portion('100', '3', 'be')],
  }));
  await signIn(page, owner.credentials);
  const scoped = path + '?strategy=' + strategy.id + '&account=' + account;
  await page.goto(scoped + '&view=instruments&rank=pnl');
  const groups = page.getByRole('region', { name: 'Observed groups' });
  await expect(groups.getByRole('row').nth(1)).toContainText('+$550.00');
  await page.getByRole('navigation', { name: 'Group pages' }).getByRole('link', { name: 'Next page' }).click();
  await expect(groups.getByRole('row')).toHaveCount(4);
  await page.getByRole('spinbutton', { name: 'Minimum group sample' }).fill('2');
  await page.getByRole('button', { name: 'Apply analysis settings' }).click();
  await expect(groups.getByText(/12 excluded by minimum sample/)).toBeVisible();
  await groups.getByRole('link', { name: 'Multiple', exact: true }).click();
  const drill = page.getByRole('region', { name: 'Multiple', exact: true });
  await expect(drill.getByText(/31 matching positions/)).toBeVisible();
  await expect(drill.getByRole('row')).toHaveCount(31);
  await page.getByRole('navigation', { name: 'Position pages' }).getByRole('link', { name: 'Next page' }).click();
  await expect(drill.getByRole('row')).toHaveCount(2);
  await page.goto(scoped + '&view=instruments&group=' + 'f'.repeat(64));
  await expect(page.getByRole('main').getByRole('alert')).toContainText('This position group is unavailable');
  await page.goto(scoped + '&view=combined&match=contains&rule=' + crypto.randomUUID());
  await expect(page.getByRole('main').getByRole('alert')).toContainText('A selected rule is unavailable');
  await page.goto(scoped + '&version=99');
  await expect(page.getByRole('main').getByRole('alert')).toContainText('This strategy or version is unavailable');

  const other = await provision('browser-advanced-other');
  await createAccount(other.client, 'Independent scope');
  const context = await browser.newContext();
  try {
    const stranger = await context.newPage();
    await signIn(stranger, other.credentials);
    await stranger.goto(scoped);
    await expect(stranger.getByRole('main').getByRole('alert')).toContainText('This account is unavailable');
    await stranger.goto(path + '?strategy=' + strategy.id);
    await expect(stranger.getByRole('main').getByRole('alert')).toContainText('This strategy or version is unavailable');
    await stranger.goto(path);
    await expect(stranger.getByRole('heading', { name: 'No eligible positions' })).toBeVisible();
    await expect(stranger.getByText('Undefined', { exact: true }).first()).toBeVisible();
    await expect(stranger.getByText('Private research')).toHaveCount(0);
  } finally { await context.close(); }
});

test('Advanced Analytics reuses inclusive UTC and legacy settlement filters', async ({ page }) => {
  await signIn(page, identity('dashboard-legacy'));
  await page.goto(path + '?strategy=00000000-0000-4000-8000-000000000251');
  const baseline = page.getByRole('region', { name: 'Reference population' });
  const pnl = baseline.getByText('Net P&L', { exact: true }).locator('..');
  await expect(pnl.getByText('+$200.00', { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Settlement' }).selectOption('legacy_unsettled');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(pnl.getByText('+$150.00', { exact: true })).toBeVisible();
  await expect(baseline.getByText('0 settled · 1 legacy unsettled')).toBeVisible();
  await page.getByRole('combobox', { name: 'Period (UTC)' }).selectOption('custom');
  await page.getByLabel('From date').fill('2020-01-01');
  await page.getByLabel('To date').fill('2020-01-01');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('heading', { name: 'No eligible positions' })).toBeVisible();
});
