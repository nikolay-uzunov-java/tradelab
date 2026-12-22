import { mkdir, readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { serializeBackup, validatedBody, verifyBackup } from '../../src/lib/backup/archive';
import { expect, signIn, signOut, test } from '../support/browser';
import { compareArchives, restoreSource } from '../support/restore';

async function downloadFile(page:Page) {
  await page.goto('/dashboard/settings');
  const event = page.waitForEvent('download');
  await page.getByRole('button',{name:'Download full backup'}).click();
  const download = await event;
  try { return await readFile(await download.path()); }
  finally { await download.delete(); }
}
async function inspectScreens(page: Page, data: ReturnType<typeof verifyBackup>['data']) {
  const account = data.backtesting_projects.find(p => p.name==='Precision')!;
  const scope = '?account=' + account.id;
  const baseline = scope + '&strategy=' + account.strategy_id;
  const metric = (name:string) => page.getByText(name,{exact:true}).locator('..').locator('dd').first();
  await page.goto('/dashboard'+scope);
  const pnl = metric('Journal net P&L');
  await expect(pnl.locator('span[data-tone]')).toHaveText('+$144.13');
  await expect(pnl.locator('small')).toHaveText('Current eligible positions');
  await page.goto('/dashboard/backtesting/'+account.id);
  await expect(metric('Journal net P&L')).toHaveText('+$144.13');
  await page.goto('/dashboard/calendar'+scope+'&month=2025-01');
  await expect(metric('Net journal P&L')).toHaveText('+$144.13');
  await page.goto('/dashboard/calendar'+scope+'&view=activity');
  await expect(metric('Posted trading P&L')).toHaveText('+$144.13');
  for (const name of ['strategy-lab','advanced-analytics']) {
    await page.goto('/dashboard/'+name+baseline);
    await expect(page.getByRole('region',{name:/Reference (baseline|population)/}).getByText('+$144.13',{exact:true})).toBeVisible();
  }
  await page.goto('/dashboard/journal'+scope+'&overview=1&period=custom&from=2025-01-01&to=2025-01-31');
  await expect(page.getByRole('row')).toHaveCount(4);
  const moved = data.trades.find(t => t.revision === 3)!;
  await page.goto('/dashboard/journal/'+moved.id);
  const initial = page.getByRole('link',{name:'Revision 1',exact:true});
  await initial.click();
  await expect(initial).toHaveAttribute('aria-current','page');
  await expect(page.getByText('+$20.00',{exact:true}).first()).toBeVisible();
  await page.goto('/dashboard/accounts');
  await expect(page.getByText('$1,144.13',{exact:true}).first()).toBeVisible();
  await page.goto('/dashboard/accounts/'+account.id);
  await expect(page.getByText('$1,144.13',{exact:true}).first()).toBeVisible();
  await page.goto('/dashboard/strategies?status=archived');
  await expect(page.getByRole('link',{name:'Research V2'})).toBeVisible();
  await page.goto('/dashboard/templates');
  await expect(page.getByText('London breakout',{exact:true}).first()).toBeVisible();
}

test('complete browser round trip preserves all collections and financial screens',async ({page,owner}) => {
  const source = await restoreSource('restore-browser');
  await signIn(page,source.credentials);
  const buffer = await downloadFile(page);
  const original = verifyBackup(buffer.toString('utf8'));
  await inspectScreens(page,original.data);
  await signOut(page);
  await signIn(page,owner.credentials);
  await page.goto('/dashboard/settings');
  const panel = page.getByRole('region',{name:'Restore from Backup'});
  await panel.getByLabel('JSON backup file').setInputFiles({name:'source.json',mimeType:'application/json',buffer});
  const preview = page.waitForResponse(response => response.url().endsWith('/api/restore'));
  await panel.getByRole('button',{name:'Validate backup'}).click();
  await expect(panel.getByText('SHA-256 and financial checks passed')).toBeVisible();
  const response = await preview;
  expect(response.headers()['cache-control']).toContain('no-store');
  const headers = {origin:new URL(page.url()).origin,'x-tradelab-restore':'confirm',
    'x-restore-preview':(await response.json()).token,'content-type':'application/json'};
  expect((await page.request.post('/api/restore',{headers,data:buffer})).status()).toBe(409);
  expect((await page.request.post('/api/restore',{headers:{...headers,'x-restore-consent':'restore-all'},
    data:Buffer.concat([buffer, Buffer.from('\n')])})).status()).toBe(409);
  await expect(panel.getByText('Current $1,144.13')).toBeVisible();
  expect((await owner.client.rpc('restore_eligible_v1')).data).toBe(true);
  for (const width of [1440,768,375]) {
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const consent = await panel.getByRole('checkbox').boundingBox();
    expect(consent?.width).toBe(20);
    await mkdir('test-results/restore',{recursive:true});
    await page.screenshot({path:'test-results/restore/settings-'+width+'.png',fullPage:true,animations:'disabled',
      mask:[page.locator('input[type=password],input[type=text]')]});
  }
  const restore = panel.getByRole('button',{name:'Restore all records'});
  await expect(restore).toBeDisabled();
  await panel.getByRole('checkbox').check();
  await restore.click();
  await expect(panel.getByRole('status')).toContainText('Restore complete. Verified '+Object.values(original.manifest).reduce((a,b)=>a+b,0)+' records');
  await expect(restore).toHaveCount(0);
  // Replay the original confirmed HTTP request after the first commit. This
  // generates a new remapping, but must return the original durable receipt.
  const replay = await page.request.post('/api/restore',{
    headers:{...headers,'x-restore-consent':'restore-all'},data:buffer,
  });
  expect(replay.status()).toBe(200);
  expect(await replay.json()).toMatchObject({reconciled:true,manifest:original.manifest});
  await page.setViewportSize({width:1440,height:900});
  const destination = verifyBackup((await downloadFile(page)).toString('utf8'));
  compareArchives(original.data,destination.data);
  await inspectScreens(page,destination.data);
  await page.goto('/dashboard/journal/'+destination.data.trades.find(t=>t.notes?.includes('<script>'))!.id);
  await expect(page.getByText(/<script>window.pwned=1/)).toBeVisible();
  expect(await page.evaluate(()=>Reflect.has(window,'pwned'))).toBe(false);
  await page.goto('/dashboard/settings');
  await panel.getByLabel('JSON backup file').setInputFiles({name:'again.json',mimeType:'application/json',buffer});
  await panel.getByRole('button',{name:'Validate backup'}).click();
  await expect(panel.getByRole('alert')).toContainText('already contains data');
  await expect(restore).toHaveCount(0);
});

test('restore rejects invalid bytes, origin and anonymous requests and previews empty files without writing',async ({page,owner}) => {
  const endpoint = '/api/restore';
  await page.goto('/login');
  const headers = {origin:new URL(page.url()).origin,'x-tradelab-restore':'preview','content-type':'application/json'};
  expect((await page.request.post(endpoint,{headers,data:'{}'})).status()).toBe(401);
  await signIn(page,owner.credentials);
  expect((await page.request.post(endpoint,{headers:{...headers,origin:'https://example.test'},data:'{}'})).status()).toBe(403);
  const buffer = await downloadFile(page);
  const panel = page.getByRole('region',{name:'Restore from Backup'});
  for (const bytes of [Buffer.from([255]),Buffer.from('{"a":1,"a":2}'),buffer]) {
    await panel.getByLabel('JSON backup file').setInputFiles({name:'input.json',mimeType:'application/json',buffer:bytes});
    await panel.getByRole('button',{name:'Validate backup'}).click();
    if (bytes===buffer) await expect(panel.getByText(/Empty backup/)).toBeVisible();
    else await expect(panel.getByRole('alert')).toContainText('Validation failed');
    await expect(panel.getByRole('checkbox')).toHaveCount(0);
  }
  const valid = validatedBody((await owner.client.rpc('export_backup_v1')).data);
  expect((await page.request.post(endpoint,{headers:{...headers,'x-tradelab-restore':'confirm'},data:serializeBackup(valid)})).status()).toBe(409);
  expect((await owner.client.rpc('restore_eligible_v1')).data).toBe(true);
});
