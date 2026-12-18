import { mkdir, readFile } from 'node:fs/promises';
import { type Download } from '@playwright/test';
import { verifyBackup } from '../../src/lib/backup/archive';
import { backupFixture } from '../support/backup';
import { expect, signIn, test } from '../support/browser';

const endpoint = '/dashboard/settings/backup';

async function inspect(download: Download) {
  try {
    expect(download.suggestedFilename()).toMatch(/^tradelab-backup-\d{4}-\d\d-\d\dT\d{6}Z\.json$/);
    return verifyBackup(await readFile(await download.path(), 'utf8'));
  } finally { await download.delete(); }
}

test('Settings previews counts and downloads complete financial history at three widths', async ({page}) => {
  const { credentials, reference, id } = await backupFixture('backup-browser');
  await signIn(page, credentials);
  await page.getByRole('link',{name:'Settings',exact:true}).click();
  const panel = page.getByRole('region',{name:'Data and Backup'});
  await panel.getByRole('button',{name:'Preview record counts'}).click();
  await expect(panel.getByText('Trade revisions').locator('..').locator('dd')).toHaveText('11');
  for (const width of [1440,768,375]) {
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (!process.env.CI) {
      await mkdir('test-results/backup',{recursive:true});
      await page.screenshot({path:'test-results/backup/settings-'+width+'.png',fullPage:true,animations:'disabled'});
    }
  }
  const button = panel.getByRole('button',{name:'Download full backup'});
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(endpoint, async route => { await gate; await route.continue(); }, {times:1});
  const response = page.waitForResponse(r => r.url().endsWith(endpoint));
  const downloading = page.waitForEvent('download');
  await button.click();
  try {
    await expect(panel.getByRole('button',{name:'Preparing backup…'})).toBeDisabled();
    await expect(panel.getByRole('button',{name:'Preview record counts'})).toBeDisabled();
  } finally { release(); }
  const headers = (await response).headers();
  expect(headers['cache-control']).toContain('no-store');
  expect(headers['content-type']).toContain('application/json');
  expect(headers['x-content-type-options']).toBe('nosniff');
  const body = await inspect(await downloading);
  expect(body.manifest).toMatchObject({ trades:10, trade_revisions:11, trading_accounts:7 });
  expect(body.data.trades.find(t => t.id === reference)).toMatchObject({risk_amount:'54.6250000000000000',net_pnl:'51.63'});
  expect(body.data.trading_accounts.find(a => a.id === id)?.current_balance).toBe('1144.13');
  await expect(panel.getByRole('status')).toContainText('sent to your browser');
});

test('empty export, foreign origins, ownership overrides and expired cookies fail safely', async ({page,owner}) => {
  await signIn(page,owner.credentials);
  await page.goto('/dashboard/settings');
  const origin = new URL(page.url()).origin;
  const headers = {origin,'x-tradelab-backup':'download'};
  expect((await page.request.post(endpoint,{headers:{...headers,origin:'https://example.test'}})).status()).toBe(403);
  expect((await page.request.post(endpoint+'?owner='+crypto.randomUUID(),{headers})).status()).toBe(400);
  const downloading = page.waitForEvent('download');
  const button = page.getByRole('button',{name:'Download full backup'});
  await button.click();
  const archive = await inspect(await downloading);
  expect(Object.values(archive.manifest).every(n => n === 0)).toBe(true);
  await page.context().clearCookies();
  expect((await page.request.post(endpoint,{headers})).status()).toBe(401);
  await button.click();
  await expect(page.getByRole('alert').filter({hasText:'Sign in again'})).toBeVisible();
  await expect(button).toBeEnabled();
});
