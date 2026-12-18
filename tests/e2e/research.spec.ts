import type { Page } from '@playwright/test';
import { expect, signIn, test } from '../support/browser';
import { portion } from '../support/journal';
import { identity, localClient } from '../support/local';
import { researchFixture } from '../support/research';

function metric(page: Page, name: string) {
  return page.getByText(name, { exact: true }).locator('..').locator('dd').first();
}

test('research reports follow journal revisions, transfers, reversals and project changes', async ({ owner, page }) => {
  const { client } = owner;
  const { accounts, project, ids, inputs, strategy } = await researchFixture(client);
  const scope = '?account=' + project.id;
  const study = scope + '&strategy=' + strategy.id;
  const workspace = '/dashboard/backtesting/' + project.id;
  const calendar = '/dashboard/calendar' + scope + '&month=2025-';
  async function journalPnl(path: string, value: string) {
    const response = await page.goto(path);
    expect(response?.headers()['cache-control']).toContain('no-store');
    await expect(metric(page, 'Journal net P&L')).toContainText(value);
  }
  async function baseline(lab: boolean, value: string) {
    await page.goto('/dashboard/' + (lab ? 'strategy-lab' : 'advanced-analytics') + study);
    const section = page.getByRole('region', { name: lab ? 'Reference baseline' : 'Reference population' });
    await expect(section.getByText(value, { exact: true })).toBeVisible();
  }
  await signIn(page, owner.credentials);
  await journalPnl('/dashboard' + scope, '+$167.00');
  await page.goto('/dashboard/journal' + scope + '&overview=1&period=custom&from=2025-01-01&to=2025-01-31');
  await expect(page.getByRole('row')).toHaveCount(6);
  await baseline(true, '+$167.00');
  await baseline(false, '+$167.00');
  await journalPnl(workspace, '+$167.00');
  await expect(metric(page, 'Current virtual balance')).toHaveText('$1,232.00');
  const edited = { ...inputs[0], strategy_version: 2, rule_ids: [strategy.rules[0].id],
    trade_date: '2025-02-04', exits: [portion('100', '2')] };
  const id = ids[0];
  expect((await client.rpc('edit_trade', { p_id: id, p_expected: 1, p_input: edited,
    p_request_id: crypto.randomUUID() })).error).toBeNull();
  await baseline(true, '+$117.00');
  await baseline(false, '+$117.00');
  for (const [month, amount] of [['01', '+$17.00'], ['02', '+$100.00']]) {
    await page.goto(calendar + month);
    await expect(metric(page, 'Net journal P&L')).toHaveText(amount);
  }
  expect((await client.rpc('edit_trade', { p_id: id, p_expected: 2,
    p_input: { ...edited, account_id: accounts.demo }, p_request_id: crypto.randomUUID() })).error).toBeNull();
  await journalPnl(workspace, '+$17.00');
  await expect(metric(page, 'Current virtual balance')).toHaveText('$1,082.00');
  await journalPnl('/dashboard?account=' + accounts.demo, '+$100.00');
  for (const [revision, deleted, amount] of [[1,true,'+$67.00'], [2,false,'+$17.00']] as const) {
    expect((await client.rpc('set_trade_deleted', { p_id: ids[1], p_expected: revision,
      p_deleted: deleted, p_request_id: crypto.randomUUID() })).error).toBeNull();
    await journalPnl('/dashboard' + scope, amount);
    await page.goto(calendar + '01');
    await expect(metric(page, 'Net journal P&L')).toHaveText(amount);
  }
  expect((await client.rpc('duplicate_strategy', { p_source: strategy.id, p_version: 2,
    p_target: crypto.randomUUID() })).error).toBeNull();
  expect((await client.rpc('set_strategy_archived', { p_id: strategy.id, p_archived: true })).error).toBeNull();
  await baseline(true, '+$17.00');
  expect((await client.rpc('save_backtesting_project', { p_id: project.id, p_expected: 1,
    p_input: { ...project.settings, name: 'Archived research' } })).error).toBeNull();
  expect((await client.rpc('set_backtesting_state', { p_id: project.id, p_expected: 2, p_state: 'archived' })).data).toBe(3);
  await page.goto(calendar + '01&day=2025-01-03');
  await expect(page.getByRole('region', { name: 'Selected trading day' })).toContainText('Archived research');
  await expect(page.getByRole('link', { name: 'Quick Trade Entry' })).toHaveCount(0);
  await journalPnl(workspace, '+$17.00');
});

test('legacy settlement changes only posted performance and eligibility', async ({ page }) => {
  const credentials = identity('research-legacy');
  const client = localClient();
  expect((await client.auth.signInWithPassword(credentials)).error).toBeNull();
  await signIn(page, credentials);
  await expect(metric(page, 'Journal net P&L')).toContainText('+$200.00');
  await expect(metric(page, 'Posted trading P&L')).toContainText('+$50.00');
  expect((await client.rpc('settle_legacy_trade', { p_id: '00000000-0000-4000-8000-000000000352',
    p_expected: 1, p_request: crypto.randomUUID(), p_confirmed: true })).error).toBeNull();
  await page.reload();
  await expect(metric(page, 'Journal net P&L')).toContainText('+$200.00');
  await expect(metric(page, 'Posted trading P&L')).toContainText('+$200.00');
  await page.goto('/dashboard/calendar?month=2025-01&settlement=legacy_unsettled');
  await expect(page.getByRole('region', { name: 'Monthly performance' })).toContainText('No eligible trades this month');
  await page.goto('/dashboard/calendar?month=2025-01&settlement=settled');
  await expect(metric(page, 'Net journal P&L')).toHaveText('+$200.00');
});

test('research table keyboard navigation keeps filters through history and reload', async ({ owner, page }) => {
  const { project, strategy } = await researchFixture(owner.client);
  await signIn(page, owner.credentials);
  const url = '/dashboard/advanced-analytics?view=direction&account=' + project.id + '&strategy=' + strategy.id;
  await page.goto(url + '&gpage=2000');
  await expect(page.getByText('No results on this page.')).toBeVisible();
  await page.getByRole('link', {name:'Go to page 1',exact:true}).click();
  await expect(page).toHaveURL(current => current.searchParams.get('gpage') === '1' &&
    current.searchParams.get('view') === 'direction' && current.searchParams.get('account') === project.id);
  const table = page.getByRole('region', { name: 'Observed group table' });
  for (const width of [1440,768,375]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(table).toContainText('+$197.00');
    await table.focus();
    await expect(table).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  const link = table.getByRole('link').first();
  await link.focus();
  await link.press('Enter');
  const detail = (current: URL) => current.searchParams.has('group') &&
    current.searchParams.get('strategy') === strategy.id && current.searchParams.get('account') === project.id;
  await expect(page).toHaveURL(detail);
  await page.goBack();
  await expect(table).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(detail);
  await page.reload();
  await expect(page).toHaveURL(detail);
  await expect(page.locator('a[href^="/dashboard/journal/"]').first()).toBeVisible();
});
