import { createAccount, createStrategy, provision, publishStrategy } from '../support/local';
import { financialCases, portion } from '../support/journal';
import { confirmResult, expect, fillTrade, selectTrade, signIn, signOut, test } from '../support/browser';

test('accounts persist exact values and stay isolated by user', async ({ page, browser, owner }) => {
  await signIn(page, owner.credentials);
  await page.getByRole('link', { name: 'Accounts', exact: true }).click();
  const panel = (name: string) => page.locator('section').filter({
    has: page.getByRole('heading', { name, exact: true }),
  });
  const create = panel('New account');
  for (const [name, balance] of [['Personal USD', '100199.94995'], ['Demo USD', '650.25']]) {
    await create.getByLabel('Account name').fill(name);
    await create.getByLabel('Initial balance (USD)').fill(balance);
    await create.getByLabel('Default risk (%)').fill('2.500000000000');
    await create.getByRole('button', { name: 'Create account' }).click();
    await expect(panel(name)).toBeVisible();
  }
  const personal = panel('Personal USD');
  await expect(personal.getByText('$100,199.95', { exact: true })).toHaveCount(2);
  await personal.getByText('Edit account settings').click();
  await expect(personal.getByLabel('Default risk (%)')).toHaveValue('2.5');
  await personal.getByLabel('Default risk (%)').fill('2.25');
  await personal.getByRole('button', { name: 'Save changes' }).click();
  await expect(personal.getByText('Changes saved.')).toBeVisible();
  await signOut(page);
  await signIn(page, owner.credentials);
  await page.goto('/dashboard/accounts');
  await personal.getByText('Edit account settings').click();
  await expect(personal.getByLabel('Default risk (%)')).toHaveValue('2.25');
  await expect(personal.getByText('$100,199.95', { exact: true })).toHaveCount(2);
  await expect(panel('Demo USD')).toBeVisible();

  const other = await provision('browser-accounts-other');
  const context = await browser.newContext();
  try {
    const stranger = await context.newPage();
    await signIn(stranger, other.credentials);
    await stranger.goto('/dashboard/accounts');
    await expect(stranger.getByRole('heading', { name: 'New account' })).toBeVisible();
    await expect(stranger.getByRole('heading', { name: 'Personal USD' })).toHaveCount(0);
  } finally { await context.close(); }
});

test('strategies preserve snapshots and reject a stale edit from another tab', async ({ page, browser, owner }) => {
  await signIn(page, owner.credentials);
  await page.getByRole('link', { name: 'Strategy Builder' }).click();
  await expect(page.getByRole('heading', { name: 'No active strategies' })).toBeVisible();
  await page.getByRole('link', { name: 'New strategy' }).click();
  await page.getByLabel('Strategy name').fill('Browser strategy');
  for (const [index, rule] of ['Volume', 'Trend', 'Liquidity'].entries()) {
    await page.getByRole('button', { name: 'Add rule' }).click();
    await page.getByRole('group', { name: 'Rule ' + (index + 1), exact: true }).getByLabel('Name', { exact: true }).fill(rule);
  }
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('link', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(/\/new$/);
  await page.getByRole('button', { name: 'Create strategy' }).click();
  await expect(page.getByText('Strategy saved.')).toBeVisible();

  const path = new URL(page.url()).pathname;
  const stale = await page.context().newPage();
  await stale.goto(path + '/edit');
  await page.getByRole('link', { name: 'Edit strategy' }).click();
  await page.getByRole('button', { name: 'Move rule 2 up' }).click();
  await page.getByRole('group', { name: 'Rule 1', exact: true }).getByLabel('Name', { exact: true }).fill('Trend revised');
  await page.getByRole('button', { name: 'Remove rule 3' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { name: 'Version 2', exact: true })).toBeVisible();
  await stale.getByLabel('Strategy name').fill('Conflicting change');
  await stale.getByRole('button', { name: 'Save changes' }).click();
  await expect(stale.getByText('This strategy changed in another tab.', { exact: false })).toBeVisible();
  await stale.close();

  await page.getByRole('link', { name: /Version 1.*Browser strategy/ }).click();
  await expect(page.getByText('Liquidity', { exact: true })).toBeVisible();
  await expect(page.getByText('Trend revised', { exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'View current version' }).click();
  await page.getByRole('link', { name: 'Edit strategy' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { name: 'Version 2', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: /Version 3/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Duplicate strategy' }).click();
  await expect(page.getByRole('heading', { name: 'Browser strategy (copy)' })).toBeVisible();
  await page.goto(path);
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Archive strategy' }).click();
  await expect(page.getByText('Strategy archived.')).toBeVisible();
  await page.getByRole('link', { name: 'All strategies' }).click();
  await page.getByRole('link', { name: 'Browser strategy', exact: true }).click();
  await page.getByRole('button', { name: 'Restore strategy' }).click();
  await expect(page.getByText('Strategy restored.')).toBeVisible();

  const other = await provision('browser-strategy-other');
  const context = await browser.newContext();
  try {
    const stranger = await context.newPage();
    await signIn(stranger, other.credentials);
    await stranger.goto(path);
    await expect(stranger.getByRole('heading', { name: '404', exact: true })).toBeVisible();
  } finally { await context.close(); }
});

test('journal finance matrix agrees in preview, saved details and PostgREST', async ({ page, owner }) => {
  test.setTimeout(180000);
  const account = await createAccount(owner.client);
  const strategy = await createStrategy(owner.client);
  await signIn(page, owner.credentials);
  await page.goto('/dashboard/journal');
  await expect(page.getByRole('heading', { name: 'No trades recorded' })).toBeVisible();
  for (const [index, sample] of financialCases.entries()) {
    await test.step(sample.title, async () => {
      await selectTrade(page, strategy.id);
      if (index === 0) {
        await expect(page.getByLabel('Balance before trade (USD)')).toHaveValue('1000.00');
        await expect(page.getByLabel('Risk percentage')).toHaveValue('5');
      }
      const instrument = 'SYNTH/' + (index + 1);
      await fillTrade(page, { ...sample, instrument, direction: index % 2 ? 'short' : 'long' });
      await confirmResult(page, sample.display, true);
      if (sample.expected === '196.75') {
        await expect(page.getByText('3.94 R', { exact: true })).toHaveAttribute('title', 'Exact value: 3.935 R');
        await expect(page.getByText('19.68%', { exact: true })).toHaveAttribute('title', 'Exact value: 19.675%');
      }
      if (sample.balance === '1250.75') {
        await expect(page.getByText('$62.54', { exact: true })).toHaveAttribute('title', 'Exact USD value: 62.5375');
        await expect(page.getByText('$1,438.36', { exact: true })).toBeVisible();
      }
      await page.getByRole('button', { name: 'Record trade' }).click();
      await expect(page.getByText('Trade recorded.')).toBeVisible();
      await confirmResult(page, sample.display);
      const id = new URL(page.url()).pathname.split('/').at(-1);
      const detail = await owner.client.rpc('trade_detail', { p_id: id });
      expect(detail.data.net_pnl).toBe(sample.expected);
      expect(detail.data.exits).toHaveLength(sample.exits.length);
      expect(detail.data.rules).toEqual([]);
      expect(detail.data.lower_timeframe).toBe('3m-custom');
      expect(detail.data.direction).toBe(index % 2 ? 'short' : 'long');
      expect(detail.data.entry_price).toBe('0.000000000001');
      if (sample.balance === '0') expect([detail.data.net_r, detail.data.return_pct]).toEqual([null, null]);
    });
  }
  await page.reload();
  await confirmResult(page, financialCases.at(-1)!.display);
  const persisted = await owner.client.from('trading_account_details').select('current_balance').eq('id', account).single();
  expect(persisted.data?.current_balance).toBe('2110.02');
  const rows = await owner.client.from('trades').select('id');
  expect(rows.data).toHaveLength(financialCases.length);
});

test('journal keeps fulfilled rules after validation and rejects cross-user trade access', async ({ page, browser, owner }) => {
  await createAccount(owner.client);
  const strategy = await createStrategy(owner.client);
  expect((await publishStrategy(owner.client, strategy.id, 1, 'Latest setup', [strategy.rules[0]])).error?.code).toBeUndefined();
  await signIn(page, owner.credentials);
  await selectTrade(page, strategy.id, 2);
  await expect(page.getByRole('checkbox', { name: /Trend/ })).toHaveCount(0);
  await page.getByLabel(/^Strategy version/).selectOption('1');
  for (const rule of ['Volume', 'Trend']) await page.getByRole('checkbox', { name: new RegExp(rule) }).check();
  await fillTrade(page, { exits: [portion('50', '2.5'), portion('40', '5.5')] });
  await expect(page.getByText('Active allocations must add up to exactly 100%.')).toBeVisible();
  await page.getByRole('button', { name: 'Record trade' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Active allocations must add up to exactly 100%.' })).toBeVisible();
  await page.getByRole('group', { name: 'TP2', exact: true }).getByLabel('Allocation (%)').fill('50');
  await page.getByLabel('Duration minutes').fill('4');
  await page.getByRole('button', { name: 'Record trade' }).click();
  await expect(page.getByRole('alert').filter({ hasText: /timestamps must match/ })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Volume/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /Trend/ })).toBeChecked();
  await page.getByLabel('Duration minutes').fill('5');
  await page.getByRole('button', { name: 'Record trade' }).evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  await expect(page.getByText('Trade recorded.')).toBeVisible();
  const path = new URL(page.url()).pathname;
  expect((await owner.client.from('trades').select('id')).data).toHaveLength(1);
  expect((await owner.client.from('trade_selected_rules').select('rule_id')).data).toHaveLength(2);
  expect((await publishStrategy(owner.client, strategy.id, 2, 'Changed after trade', [])).error?.code).toBeUndefined();
  await page.reload();
  await expect(page.getByText('Original volume rule')).toBeVisible();
  await expect(page.getByText('Trend', { exact: true })).toBeVisible();

  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of ['/dashboard/journal', path, '/dashboard/journal/new']) {
      await page.goto(route);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  }

  const other = await provision('browser-journal-other');
  const context = await browser.newContext();
  try {
    const stranger = await context.newPage();
    await signIn(stranger, other.credentials);
    await stranger.goto(path);
    await expect(stranger.getByRole('heading', { name: '404', exact: true })).toBeVisible();
  } finally { await context.close(); }
});
