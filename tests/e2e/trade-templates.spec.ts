import type { Page } from '@playwright/test';
import { confirmResult, expect, signIn, test } from '../support/browser';
import { createAccount, createStrategy, provision, publishStrategy } from '../support/local';
import { loadTemplate, mutateTemplate, templateInput } from '../support/templates';

test.use({ actionTimeout: 12000 });
const root = '/dashboard/templates';
const select = (page: Page, name: string) => page.getByRole('combobox', { name, exact: true });
const save = (page: Page) => page.getByRole('button', { name: 'Save template', exact: true });
const result = (page: Page, target: number) => page.getByRole('group', { name: 'TP' + target, exact: true })
  .getByRole('combobox', { name: 'Exit result' });

test('creates a two-target template, matches version rules, duplicates, filters and deletes', async ({ page, owner }) => {
  const account = await createAccount(owner.client);
  const strategy = await createStrategy(owner.client);
  await signIn(page, owner.credentials);
  await page.getByRole('link', { name: 'Templates', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'No templates yet' })).toBeVisible();
  await page.getByRole('link', { name: 'New template' }).click();
  await page.getByLabel('Template name').fill('Reversal plan');
  await page.getByLabel('Template description').fill('Two target test');
  await select(page, 'Trading account').selectOption(account);
  await page.getByLabel('Instrument').fill('CUSTOM/USD');
  await select(page, 'Direction').selectOption('short');
  await page.getByLabel('Trading session').fill('London');
  await page.getByLabel('Risk percentage').fill('3.25');
  await page.getByLabel('Higher timeframe').fill('1D');
  await page.getByLabel('Lower timeframe').fill('7m');
  await select(page, 'Strategy').selectOption(strategy.id);
  await expect(select(page, 'Strategy version')).toHaveValue('1');
  for (const name of ['Volume', 'Trend']) await page.getByRole('checkbox', { name: new RegExp(name) }).check();
  await select(page, 'Active targets').selectOption('2');
  await page.getByRole('group', { name: 'TP1', exact: true }).getByLabel('Allocation (%)').fill('60');
  await page.getByRole('group', { name: 'TP2', exact: true }).getByLabel('Allocation (%)').fill('40');
  await save(page).click();
  await expect(page.getByRole('heading', { name: 'Reversal plan' })).toBeVisible();
  await expect(page.getByText('60% at 2 RR')).toBeVisible();
  const original = new URL(page.url()).pathname;

  await page.getByRole('link', { name: 'Use template' }).click();
  await expect(select(page, 'Active targets')).toHaveValue('2');
  await expect(result(page, 1)).toHaveValue('');
  await expect(result(page, 2)).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Record trade' })).toBeDisabled();

  expect((await publishStrategy(owner.client, strategy.id, 1, 'Latest breakout', [
    { ...strategy.rules[0], name: 'Renamed volume' }, { name: 'New filter' },
  ])).error?.code).toBeUndefined();
  expect((await owner.client.rpc('set_strategy_archived', { p_id: strategy.id, p_archived: true })).error?.code).toBeUndefined();
  await page.goto(original);
  await expect(page.getByText('Uses Version 1. Latest version is Version 2. Edit to switch.')).toBeVisible();
  await expect(page.getByText('This strategy is archived.', { exact: false })).toBeVisible();
  await page.getByRole('link', { name: 'Edit', exact: true }).click();
  await expect(select(page, 'Strategy version')).toHaveValue('1');
  await select(page, 'Strategy version').selectOption('2');
  await expect(page.getByRole('checkbox', { name: /Renamed volume/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'New filter' })).not.toBeChecked();
  await expect(page.getByText('Removed rules: Trend')).toBeVisible();
  await expect(page.getByText('Changed rules: Renamed volume')).toBeVisible();
  await save(page).click();
  await expect(page.getByText('Latest breakout · Version 2', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Duplicate', exact: true }).click();
  await expect(page.getByLabel('Template name')).toHaveValue('Copy of Reversal plan');
  await page.getByLabel('Template name').fill('Independent setup');
  await page.getByLabel('Instrument').fill('OTHER/USD');
  await save(page).click();
  await expect(page.getByRole('heading', { name: 'Independent setup' })).toBeVisible();
  const copy = new URL(page.url()).pathname;
  expect(copy).not.toBe(original);
  await page.goto(root);
  await page.getByLabel('Search name, instrument or strategy').fill('CUSTOM/USD');
  await select(page, 'Account').selectOption(account);
  await select(page, 'Strategy').selectOption(strategy.id);
  await select(page, 'Sort by').selectOption('name');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('link', { name: 'Reversal plan', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Independent setup', exact: true })).toHaveCount(0);
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }

  await page.goto(copy);
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Template deleted.', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reversal plan', exact: true })).toBeVisible();
  expect((await owner.client.from('account_ledger').select('id')).data).toHaveLength(1);
});

test('loads a fresh balance, saves a draft and creates a template from a settled trade', async ({ page, owner }) => {
  const account = await createAccount(owner.client);
  const strategy = await createStrategy(owner.client);
  const id = crypto.randomUUID();
  expect((await mutateTemplate(owner.client, id, 0, templateInput(account, strategy.id, {
    rule_ids: [strategy.rules[0].id],
  }))).data).toBe(1);

  await signIn(page, owner.credentials);
  await page.goto('/dashboard/journal/new');
  await page.getByLabel('Instrument').fill('UNSAVED/USD');
  await page.getByLabel('Notes').fill('Draft notes');
  await page.getByLabel('Fees (USD)').fill('7');
  expect((await owner.client.rpc('record_account_movement', {
    p_account: account, p_request: crypto.randomUUID(), p_type: 'deposit', p_amount: '500',
  })).error?.code).toBeUndefined();
  expect((await owner.client.from('trading_accounts').update({ default_risk_pct: '2' }).eq('id', account)).error?.code).toBeUndefined();
  await select(page, 'Trade template').selectOption(id);
  const load = page.getByRole('button', { name: 'Load template', exact: true });
  const declined = page.waitForEvent('dialog');
  const firstClick = load.click();
  const decline = await declined;
  expect(decline.message()).toContain('Replace the unsaved trade fields');
  await decline.dismiss();
  await firstClick;
  await expect(page.getByLabel('Instrument')).toHaveValue('UNSAVED/USD');

  page.once('dialog', (dialog) => dialog.accept());
  await load.click();
  await expect(page.getByText('Loaded template: London breakout')).toBeVisible();
  await expect(page.getByLabel('Instrument')).toHaveValue('ETH/USDT');
  await expect(page.getByLabel('Balance before trade (USD)')).toHaveValue('1500.00');
  await expect(page.getByLabel('Risk percentage')).toHaveValue('5');
  await expect(page.getByText('$75.00', { exact: true })).toBeVisible();
  for (const field of ['Outcome label', 'Notes', 'Entry price', 'Stop-loss price', 'Entry timestamp (UTC)', 'Exit timestamp (UTC)']) {
    await expect(page.getByLabel(field, { exact: true })).toHaveValue('');
  }
  for (const field of ['Fees (USD)', 'Commissions (USD)', 'Duration days', 'Duration hours', 'Duration minutes']) {
    await expect(page.getByLabel(field, { exact: true })).toHaveValue('0');
  }
  await expect(page.getByRole('checkbox', { name: /Volume/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Trend' })).not.toBeChecked();
  await expect(result(page, 1)).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Record trade' })).toBeDisabled();

  await page.getByRole('button', { name: 'Load current account default risk' }).click();
  await expect(page.getByLabel('Risk percentage')).toHaveValue('2');
  await expect(page.getByText('$30.00', { exact: true })).toBeVisible();
  await page.getByLabel('Risk percentage').fill('5');
  await page.getByText('Save as template', { exact: true }).click();
  await page.getByLabel('Template name').fill('Draft copy');
  await page.getByLabel('Template description').fill('Independent description');
  await save(page).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(page.getByText('Template saved.', { exact: true })).toBeVisible();
  await expect(save(page)).toBeDisabled();
  await expect(page.getByLabel('Template name')).toHaveValue('');
  await expect(page.getByLabel('Balance before trade (USD)')).toHaveValue('1500.00');
  expect((await owner.client.from('trade_templates').select('name').eq('name', 'Draft copy')).data).toHaveLength(1);
  expect((await owner.client.from('account_ledger').select('id')).data).toHaveLength(2);
  expect((await owner.client.from('trades').select('id')).data).toHaveLength(0);

  await result(page, 1).selectOption('tp');
  await page.getByLabel('Outcome label').fill('Win');
  await page.getByLabel('Notes').fill('Existing trade notes');
  await confirmResult(page, '+$225.00', true);
  await page.getByRole('button', { name: 'Record trade' }).click();
  await expect(page.getByText('Trade recorded.', { exact: true })).toBeVisible();
  await confirmResult(page, '+$225.00');
  await expect(page.getByText('Actual current account balance').locator('..').locator('dd')).toHaveText('$1,725.00');
  await page.getByRole('link', { name: 'Save as template' }).click();
  await expect(page.getByLabel('Template name')).toHaveValue('');
  await expect(page.getByLabel('Template description')).toHaveValue('');
  await expect(page.getByLabel('Risk percentage')).toHaveValue('5');
  await expect(page.getByRole('checkbox', { name: /Volume/ })).toBeChecked();
  await expect(page.getByLabel('Notes', { exact: true })).toHaveCount(0);
  await page.getByLabel('Template name').fill('From existing trade');
  await save(page).click();
  await expect(page.getByRole('heading', { name: 'From existing trade' })).toBeVisible();
  expect((await loadTemplate(owner.client, id)).data.template).toMatchObject({ name: 'London breakout', revision: 1 });
  expect((await owner.client.from('account_ledger').select('id')).data).toHaveLength(3);
  await page.getByRole('link', { name: 'Use template' }).click();
  await expect(page.getByLabel('Balance before trade (USD)')).toHaveValue('1725.00');
  await expect(page.getByLabel('Notes')).toHaveValue('');
  await expect(result(page, 1)).toHaveValue('');
});

test('rejects a stale template editor and hides another user’s template and copy form', async ({ page, context, browser, owner }) => {
  const account = await createAccount(owner.client);
  const strategy = await createStrategy(owner.client);
  const id = crypto.randomUUID();
  expect((await mutateTemplate(owner.client, id, 0, templateInput(account, strategy.id))).data).toBe(1);
  await signIn(page, owner.credentials);
  const tab = await context.newPage();
  const edit = root + '/' + id + '/edit';
  await Promise.all([page.goto(edit), tab.goto(edit)]);
  await page.getByLabel('Template name').fill('First revision');
  await tab.getByLabel('Template name').fill('Stale revision');
  await save(page).click();
  await expect(page.getByRole('heading', { name: 'First revision' })).toBeVisible();
  await save(tab).click();
  await expect(tab.getByRole('alert').filter({ hasText: 'This template changed in another tab.' })).toBeVisible();
  expect((await loadTemplate(owner.client, id)).data.template).toMatchObject({ name: 'First revision', revision: 2 });
  await tab.close();

  const other = await provision('browser-template-other');
  const strangerContext = await browser.newContext();
  try {
    const stranger = await strangerContext.newPage();
    await signIn(stranger, other.credentials);
    for (const path of [root + '/' + id, root + '/new?copy=' + id, '/dashboard/journal/new?template=' + id]) {
      await stranger.goto(path);
      await expect(stranger.getByRole('heading', { name: '404', exact: true })).toBeVisible();
    }
  } finally { await strangerContext.close(); }
});