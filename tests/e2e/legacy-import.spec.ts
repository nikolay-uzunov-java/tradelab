import { mkdir,readFile } from 'node:fs/promises';
import { verifyBackup } from '../../src/lib/backup/archive';
import { test,expect,signIn,signOut } from '../support/browser';
import { provision } from '../support/local';
import { compareArchives } from '../support/restore';
import { legacyFixture } from '../support/legacy';

const endpoint='/api/legacy-import';
const file={name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(legacyFixture()))};

test('legacy preview, consent, single posting, analytics, backup and second workspace restore',async({page,owner})=>{
  await signIn(page,owner.credentials);
  await page.goto('/dashboard/settings');
  const panel=page.getByRole('region',{name:'Import from TradeLab v1.6'});
  await panel.getByLabel('Legacy JSON file').setInputFiles(file);
  await panel.getByRole('combobox').selectOption('backtesting');
  const response=page.waitForResponse(r=>r.url().endsWith(endpoint));
  await panel.getByRole('button',{name:'Preview legacy import'}).click();
  await expect(panel.getByText('Read-only reconciliation')).toBeVisible();
  expect((await owner.client.rpc('restore_eligible_v1')).data).toBe(true);
  const review=await response;
  expect(review.headers()['cache-control']).toContain('no-store');
  const headers={origin:new URL(page.url()).origin,'content-type':'application/json','x-tradelab-legacy':'confirm',
    'x-legacy-other':'backtesting','x-legacy-preview':(await review.json()).token};
  expect((await page.request.post(endpoint,{headers,data:file.buffer})).status()).toBe(409);
  const consent={...headers,'x-legacy-consent':'import-all'};
  expect((await page.request.post(endpoint,{headers:consent,data:Buffer.concat([file.buffer,Buffer.from(' ')])})).status()).toBe(409);
  expect((await page.request.post(endpoint,{headers:{...consent,'x-legacy-other':'personal'},data:file.buffer})).status()).toBe(409);
  await expect(panel.getByText('$1,309.50',{exact:true})).toHaveCount(2);
  const submit=panel.getByRole('button',{name:'Import all legacy records'});
  await expect(submit).toBeDisabled();
  await mkdir('test-results/legacy',{recursive:true});
  for (const width of [1440,768,375]) {
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await panel.screenshot({path:'test-results/legacy/import-'+width+'.png',animations:'disabled'});
  }
  await panel.getByRole('checkbox').check();
  await submit.click();
  await expect(panel.getByRole('status')).toContainText('Import complete.');
  await expect(submit).toHaveCount(0);
  expect((await page.request.post(endpoint,{headers:consent,data:file.buffer})).status()).toBe(200);
  await page.setViewportSize({width:1440,height:900});
  const download=async()=>{
    await page.goto('/dashboard/settings');
    const pending=page.waitForEvent('download');
    await page.getByRole('button',{name:'Download full backup'}).click();
    const d=await pending;
    try {return await readFile(await d.path());} finally {await d.delete();}
  };
  const buffer=await download();
  const original=verifyBackup(buffer.toString('utf8')).data;
  const account=original.trading_accounts.find(a=>a.name==='Reference')!;
  expect(account.current_balance).toBe('1309.50');
  expect(original.trades).toHaveLength(4);
  const scope='?account='+account.id;
  const metric=(name:string)=>page.getByText(name,{exact:true}).locator('..').locator('dd').first();
  await page.goto('/dashboard'+scope);
  await expect(metric('Journal net P&L').locator('span[data-tone]')).toHaveText('+$309.50');
  await page.goto('/dashboard/calendar'+scope+'&month=2025-03');
  await expect(metric('Net journal P&L')).toHaveText('+$309.50');
  for(const name of ['strategy-lab','advanced-analytics']) {
    await page.goto('/dashboard/'+name+scope+'&strategy='+original.strategies[0].id);
    await expect(page.getByRole('region',{name:/Reference (baseline|population)/}).getByText('+$309.50',{exact:true})).toBeVisible();
  }
  await page.goto('/dashboard/journal'+scope+'&overview=1&period=custom&from=2025-03-01&to=2025-03-31');
  await expect(page.getByRole('row')).toHaveCount(5);
  await page.goto('/dashboard/journal/'+original.trades[0].id);
  await expect(page.getByText(/<script>window.pwned=1/)).toBeVisible();
  expect(await page.evaluate(()=>Reflect.has(window,'pwned'))).toBe(false);
  for(const path of ['accounts','accounts/'+account.id]) {
    await page.goto('/dashboard/'+path);
    await expect(page.getByText('$1,309.50',{exact:true}).first()).toBeVisible();
  }
  await page.goto('/dashboard/strategies');
  await expect(page.getByRole('link',{name:'Revised breakout'})).toBeVisible();
  await page.goto('/dashboard/backtesting');
  await expect(page.getByRole('link',{name:'Historical research'})).toBeVisible();
  await page.goto('/dashboard/templates');
  await expect(page.getByText('Legacy plan',{exact:true}).first()).toBeVisible();
  const csv=await page.request.post('/api/csv',{headers:{origin:headers.origin,'x-tradelab-csv':'download'},
    form:{report:'journal',mode:'history',account:account.id}});
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toContain('59.50');
  await signOut(page);
  const second=await provision('legacy-second');
  await signIn(page,second.credentials);
  expect((await page.request.post(endpoint,{headers:consent,data:file.buffer})).status()).toBe(409);
  await page.goto('/dashboard/settings');
  const restore=page.getByRole('region',{name:'Restore from Backup'});
  await restore.getByLabel('JSON backup file').setInputFiles({...file,buffer});
  await restore.getByRole('button',{name:'Validate backup'}).click();
  await restore.getByRole('checkbox').check();
  await restore.getByRole('button',{name:'Restore all records'}).click();
  await expect(restore.getByRole('status')).toContainText('Restore complete.');
  compareArchives(original,verifyBackup((await download()).toString('utf8')).data);
});

test('legacy upload denies anonymous and foreign origin access and resets confirmation on file change',async({page,owner})=>{
  await page.goto('/login');
  const headers={origin:new URL(page.url()).origin,'content-type':'application/json','x-tradelab-legacy':'preview'};
  expect((await page.request.post(endpoint,{headers,data:file.buffer})).status()).toBe(401);
  await signIn(page,owner.credentials);
  expect((await page.request.post(endpoint,{headers:{...headers,origin:'https://example.test'},data:file.buffer})).status()).toBe(403);
  await page.goto('/dashboard/settings');
  const panel=page.getByRole('region',{name:'Import from TradeLab v1.6'});
  const input=panel.getByLabel('Legacy JSON file');
  const button=panel.getByRole('button',{name:'Preview legacy import'});
  await input.setInputFiles(file);
  await panel.getByRole('combobox').selectOption('demo');
  await button.click();
  await panel.getByRole('checkbox').check();
  await input.setInputFiles({...file,buffer:Buffer.from('{"version":2}')});
  await expect(panel.getByRole('checkbox')).toHaveCount(0);
  await button.click();
  await expect(panel.getByRole('alert')).toContainText('Unsupported format');
  expect((await owner.client.rpc('restore_eligible_v1')).data).toBe(true);
});
