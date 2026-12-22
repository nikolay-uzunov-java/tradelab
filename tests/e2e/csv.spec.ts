import { execFileSync } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { journalAnalytics } from '../../src/lib/analytics/journal';
import { realizedAccount } from '../../src/lib/analytics/series';
import { makeProject, readReports } from '../support/backtesting';
import { createStrategy } from '../support/local';
import { portion, tradeInput } from '../support/journal';
import type { Page } from '@playwright/test';
import { test, expect, signIn } from '../support/browser';
import { researchFixture } from '../support/research';

async function downloadBytes(page: Page) {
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
    return bytes;
  } finally { await file.delete(); }
}

async function download(page: Page) {
  return (await downloadBytes(page)).toString('utf8');
}

// Feed the actual download bytes to a standard library independent of TradeLab's writer.
// No shell, intermediate CSV copy or spreadsheet type inference.
function parseCsv(bytes:Buffer,delimiter:','|';'): Record<string,string>[] {
  const python=process.platform==='win32'?'python':'python3';
  const output=execFileSync(python,['-I','tests/support/read_csv.py',delimiter],{
    input:bytes,encoding:'utf8',windowsHide:true,
  });
  return JSON.parse(output);
}

test('CSV acceptance reconciles four trades across five downloaded reports without writes', async ({page,owner})=>{
  const {client,credentials}=owner;
  const name='Пробив, "Европа"; 東京 €';
  const strategy=await createStrategy(client,name);
  const {id}=await makeProject(client,strategy.id,'CSV audit');
  const date='2026-12-01';
  const notes=['=1+1, "цена"; €\r\nВтори ред 🌍','+SUM(1,2)','-2+3','@SUM(1;2)'];
  const pnl=['150.00','-50.00','150.00','59.50'];
  const ids:string[]=[];
  for (const [i,exits] of [
    [portion('100','3')], [portion('100','3','sl')], [portion('100','3')],
    [portion('50','2.5'),portion('50','4','be')],
  ].entries()) {
    const trade=crypto.randomUUID();
    const input=tradeInput(id,strategy.id,{
      trade_date:date, entry_at:date+'T0'+(i+1)+':00:00Z', exit_at:date+'T0'+(i+1)+':05:00Z',
      ...(i%2===0 ? {fixed_risk_amount:'50'} : {}), exits, notes:notes[i],
      fees:i===3?'2':'0', commissions:i===3?'1':'0', rule_ids:[strategy.rules[0].id],
    });
    const recorded=await client.rpc('record_trade',{p_id:trade,p_input:input});
    expect(recorded.error).toBeNull();
    expect(recorded.data).toBe(trade);
    ids.push(trade);
  }
  await signIn(page,credentials);
  async function businessData() {
    const {data,error}=await client.rpc('export_backup_v1');
    expect(error).toBeNull();
    expect(Object.keys(data.data)).toHaveLength(15);
    return data.data;
  }
  const before=await businessData();
  const {journal,ledger}=await readReports(client,id);
  const metrics=journalAnalytics(journal).metrics;
  const posted=realizedAccount(ledger);
  if (posted.state!=='value') throw Error(posted.reason);
  expect(metrics).toMatchObject({
    trades:4,wins:3,losses:1,zero:0,netPnl:'309.50',totalCosts:'3.00',
    winRatePct:{value:'75'},profitFactor:{value:'7.19'},usdExpectancy:{value:'77.38'},
  });
  expect(posted.actualBalance.ending).toBe('1309.50');
  expect(posted.tradingPerformance).toMatchObject({pnl:'309.50',drawdownUsd:{maximum:{amount:'50.00'}}});
  expect(ledger.movements.map(m=>m.balance_after)).toEqual(['1000.00','1150.00','1100.00','1250.00','1309.50']);
  expect(journal.trades.map(t=>t.net_pnl)).toEqual(pnl);

  async function report(path:string) {
    await page.goto('/dashboard'+path);
    const separator=page.getByLabel('CSV separator');
    const read=async(delimiter:','|';')=>{
      await separator.selectOption(delimiter);
      const rows=parseCsv(await downloadBytes(page),delimiter);
      // Compare all portable data after each download. Ignore only the export envelope.
      expect(await businessData()).toEqual(before);
      return rows;
    };
    const comma=await read(',');
    expect(await read(';')).toEqual(comma);
    return comma;
  }

  const trades=await report('/journal?account='+id);
  expect(trades).toHaveLength(4);
  for (const [i,trade] of ids.entries()) {
    const row=trades.find(t=>t.trade_id===trade);
    const original=journal.trades.find(t=>t.id===trade)!;
    expect(row).toMatchObject({
      strategy:name,strategy_id:strategy.id,strategy_version:'1',account_id:id,trade_date:date,
      notes:"'"+notes[i],entry_price:'0.000000000001',risk_usd:'50.0000000000000000',
      risk_mode:i%2===0?'fixed':'percentage',risk_pct:i%2===0?'':'5.000000000000',
      net_pnl_usd:pnl[i],fees_usd:original.fees,commissions_usd:original.commissions,net_r:original.net_r,
      tp2_outcome:i===3?'be':'',tp2_allocation_pct:i===3?'50.000000000000':'',
    });
    expect(JSON.parse(row!.selected_rules_json)).toEqual([{id:strategy.rules[0].id,name:strategy.rules[0].name}]);
  }
  const movements=await report('/accounts/'+id);
  expect(movements).toHaveLength(5);
  for (const [i,m] of ledger.movements.entries()) {
    expect(movements[i]).toMatchObject({
      movement_id:m.id,sequence:String(i+1),movement_type:m.movement_type,amount_usd:m.amount,
      balance_before_usd:m.balance_before,balance_after_usd:m.balance_after,current_balance_usd:'1309.50',
      trade_id:i?ids[i-1]:'',trading_pnl_usd:i?pnl[i-1]:'',opening_usd:i?'':'1000.00',
    });
  }
  const strategies=await report('?account='+id);
  const projects=await report('/backtesting/'+id);
  const calendar=await report('/calendar?account='+id+'&month=2026-12');
  expect(strategies).toHaveLength(1);
  expect(strategies[0]).toMatchObject({strategy:name,strategy_id:strategy.id,version:'1'});
  expect(projects).toHaveLength(1);
  expect(projects[0]).toMatchObject({
    project_id:id,initial_balance_usd:'1000.00',current_balance_usd:posted.actualBalance.ending,
    posted_pnl_usd:posted.tradingPerformance.pnl,maximum_trading_drawdown_usd:posted.tradingPerformance.drawdownUsd.maximum.amount,
  });
  expect(calendar).toHaveLength(31);
  expect(calendar[0]).toMatchObject({trade_date:date,day_state:'trading'});
  expect(calendar.slice(1).every(d=>d.day_state==='no_trades' && d.positions==='0')).toBe(true);
  for(const row of [strategies[0],projects[0],calendar[0]]) {
    expect(row).toMatchObject({
      positions:'4',wins:'3',losses:'1',zero_results:'0',journal_net_pnl_usd:metrics.netPnl,
      positive_net_pnl_usd:'359.50',absolute_losing_pnl_usd:'50.00',costs_usd:metrics.totalCosts,
      win_rate_pct:'75',profit_factor:'7.19',profit_factor_state:'value',expectancy_usd:'77.38',
      tp1_sample:'4',tp1_hit_rate_pct:'75',tp2_sample:'1',tp2_hit_rate_pct:'0',
    });
  }
});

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
