import { test as base, expect, type Page } from '@playwright/test';
import { isolation } from './isolation';
import { provision } from './local';
import type { Portion } from './journal';

const local = isolation();
export const test = base.extend<{ owner: Awaited<ReturnType<typeof provision>> }>({
  owner: async ({}, provide, info) => {
    const label = info.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 40);
    await provide(await provision('browser-' + label));
  },
});

test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus || page.isClosed() || !page.url().startsWith(local.app + '/')) return;
  const path = info.outputPath('masked-page.png');
  try {
    await page.screenshot({ path, mask: [page.locator('input, textarea, [contenteditable]')], timeout: 5000 });
    await info.attach('masked-page', { path, contentType: 'image/png' });
  } catch {
    // A navigated-away or closed page has no safe screenshot.
  }
});

export { expect };

export async function signIn(page: Page, credentials: { email: string; password: string }) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(credentials.email);
  await page.getByLabel('Password', { exact: true }).fill(credentials.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

export async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
}

export async function selectTrade(page: Page, strategy: string, version = 1) {
  await page.goto('/dashboard/journal/new');
  await page.getByLabel(/^Trading account/).selectOption({ label: 'Journal USD account' });
  await page.getByLabel(/^Strategy(?! version)/).selectOption(strategy);
  await expect(page.getByLabel(/^Strategy version/)).toBeEnabled();
  await page.getByLabel(/^Strategy version/).selectOption(String(version));
  await expect(page.getByLabel(/^Strategy version/)).toHaveValue(String(version));
  await expect(page.getByRole('button', { name: 'Record trade' })).toBeEnabled();
}

export async function fillTrade(page: Page, options: {
  exits: Portion[]; balance?: string; risk?: string; fees?: string; commissions?: string;
  direction?: 'long' | 'short'; instrument?: string;
}) {
  await page.getByLabel('Instrument').fill(options.instrument ?? 'ETH/USDT');
  await page.getByLabel('Trade date').fill('2026-12-10');
  await page.getByLabel(/^Direction/).selectOption(options.direction ?? 'long');
  await page.getByLabel('Trading session').fill('London');
  await page.getByLabel('Outcome label').fill('Custom label');
  await page.getByLabel('Higher timeframe').fill('4h');
  await page.getByLabel('Lower timeframe').fill('3m-custom');
  await page.getByLabel('Entry price', { exact: true }).fill('0.000000000001');
  await page.getByLabel('Stop-loss price').fill('0.000000000002');
  await page.getByLabel('Notes').fill('Completed setup');
  await page.getByLabel('Entry timestamp (UTC)').fill('2026-12-10T09:00');
  await page.getByLabel('Exit timestamp (UTC)').fill('2026-12-10T09:05');
  await page.getByLabel('Duration minutes').fill('5');
  await page.getByLabel('Balance before trade (USD)').fill(options.balance ?? '1000.00');
  await page.getByLabel('Risk percentage').fill(options.risk ?? '5');
  await page.getByLabel('Fees (USD)').fill(options.fees ?? '0');
  await page.getByLabel('Commissions (USD)').fill(options.commissions ?? '0');
  await page.getByLabel(/^Active targets/).selectOption(String(options.exits.length));
  for (const [index, portion] of options.exits.entries()) {
    const target = page.getByRole('group', { name: 'TP' + (index + 1), exact: true });
    if (options.exits.length > 1) await target.getByLabel('Allocation (%)').fill(portion.allocation_pct);
    await target.getByLabel('Planned RR').fill(portion.planned_rr);
    await target.getByLabel(/^Exit result/).selectOption(portion.outcome);
    if (portion.actual_r) await target.getByLabel('Actual realized R').fill(portion.actual_r);
  }
  await page.getByRole('group', { name: 'TP1', exact: true }).getByLabel('Target price').fill('0.000000003');
}

export async function confirmResult(page: Page, expected: string, preview = false) {
  const section = page.getByRole('heading', { name: preview ? 'Result preview' : 'Risk and result', exact: true })
    .locator('..');
  await expect(section.getByText('Net P&L', { exact: true }).locator('..').locator('dd')).toHaveText(expected);
}
