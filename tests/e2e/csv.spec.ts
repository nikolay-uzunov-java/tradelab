import { mkdir, readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { test, expect, signIn } from '../support/browser';
import { researchFixture } from '../support/research';

async function download(page: Page) {
  const request = page.waitForResponse(r=>r.url().endsWith('/api/csv'));
  const ready = page.waitForEvent('download');
  await page.getByRole('button',{name:'Download CSV',exact:true}).click();
  const response = await request;
  expect(response.status()).toBe(200);
  expect(response.headers()['cache-control']).toContain('no-store');
  expect(response.headers()['content-type']).toContain('text/csv');
  expect(response.headers()['x-content-type-options']).toBe('nosniff');
  const file = await ready;
  try {
    expect(file.suggestedFilename()).toMatch(/^tradelab-[a-z]+-\d{4}-\d\d-\d\dT\d{6}Z\.csv$/);
    const bytes=await readFile(await file.path());
    expect(bytes.subarray(0,3).toString('hex')).toBe('efbbbf');
    return bytes.toString('utf8');
  } finally { await file.delete(); }
}

test('CSV settings and applied report scopes download complete private files at three widths',async({page,owner})=>{
  const {project,ids} = await researchFixture(owner.client);
  await signIn(page,owner.credentials);
  await page.goto('/dashboard/settings');
  await page.getByText('CSV export',{exact:true}).click();
  await page.getByLabel('Report account').selectOption(project.id);
  for (const width of [1440,768,375]) {
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await mkdir('test-results/csv',{recursive:true});
    await page.screenshot({path:'test-results/csv/settings-'+width+'.png',fullPage:true,animations:'disabled',
      mask:[page.locator('input[type=password]')]});
  }
  await page.getByLabel('CSV separator').selectOption(';');
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/csv',async route=>{
    await gate;
    await route.continue();
  },{times:1});
  const first = download(page);
  try {
    await expect(page.getByRole('button',{name:'Download CSV'})).toBeDisabled();
    await expect(page.getByText('Preparing CSV…',{exact:true})).toBeVisible();
  } finally { release(); }
  const journal=await first;
  expect(journal.startsWith('\uFEFF"trade_id";"revision"')).toBe(true);
  for (const id of ids) expect(journal.includes(id)).toBe(true);
  await page.goto('/dashboard/journal?direction=short&account='+project.id);
  const filtered=await download(page);
  expect(filtered.split('\r\n').slice(1,-1)).toHaveLength(2);
  expect(filtered.includes(ids[1])).toBe(true);
  expect(filtered.includes(ids[3])).toBe(true);
  await page.goto('/dashboard/calendar?month=2025-01&account='+project.id);
  const month=await download(page);
  expect(month.split('\r\n').slice(1,-1)).toHaveLength(31);
  expect(month).toContain('"2025-01-03","trading",5,3,1,1,60,167.00');
  await page.goto('/dashboard/accounts/'+project.id);
  expect(await download(page)).toContain(',-5.00,1237.00,1232.00,');
  await page.goto('/dashboard/backtesting/'+project.id);
  expect(await download(page)).toContain(',1000.00,1232.00,167.00,');
  await page.goto('/dashboard?account='+project.id);
  expect(await download(page)).toContain('"Research V1",1,2,1,1,0,50,100.00');
});

test('CSV endpoint refuses cross-origin, ownership overrides, forged scopes and signed-out requests',async({page,owner})=>{
  await signIn(page,owner.credentials);
  const origin=new URL(page.url()).origin;
  const headers={origin,'x-tradelab-csv':'download'};
  const form={report:'journal',mode:'history'};
  const url='/api/csv';
  expect((await page.request.post(url,{headers:{...headers,origin:'https://example.test'},form})).status()).toBe(403);
  expect((await page.request.post(url,{headers,form:{...form,user_id:owner.id}})).status()).toBe(400);
  expect((await page.request.post(url,{headers,form:{report:'ledger',account:crypto.randomUUID()}})).status()).toBe(403);
  await page.goto('/dashboard/journal');
  await page.context().clearCookies();
  expect((await page.request.post(url,{headers,form})).status()).toBe(401);
  const controls=page.getByRole('group',{name:'CSV download',exact:true});
  const downloadButton=controls.getByRole('button',{name:'Download CSV'});
  const request = page.waitForResponse(r=>r.url()===origin+url && r.request().method()==='POST');
  await downloadButton.click();
  expect((await request).status()).toBe(401);
  const alert=controls.getByRole('alert');
  await expect(alert).toBeVisible();
  await expect(alert).toHaveText('Sign in again to export this report.');
  await expect(downloadButton).toBeEnabled();
});
