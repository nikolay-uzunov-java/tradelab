import { test, expect } from '@playwright/test';
import { provision, localClient } from '../support/local';
import { researchFixture } from '../support/research';
import { exportQuery } from '../../src/lib/csv/query';
import { renderReport } from '../../src/lib/csv/reports';

test('CSV reporting reconciles current historical versions, selected rules, partial exits and actual postings',async()=>{
  const {client,id:owner}=await provision('csv-source');
  const {accounts,project,ids,inputs}=await researchFixture(client);
  const options = (await client.rpc('analytics_options')).data;
  async function report(kind:string, extra='') {
    const query=exportQuery(new URLSearchParams('report='+kind+'&account='+project.id+extra), options);
    const {data,error}=await client.rpc('csv_report_v1',query.args);
    expect(error).toBeNull();
    const file = renderReport(query,data);
    expect(file.includes(owner)).toBe(false);
    expect(file).not.toMatch(/request_digest|request_id|user_id|creation_digest/);
    return file.split('\r\n').slice(1,-1);
  }
  const trades=await report('journal');
  expect(trades).toHaveLength(5);
  for(const id of ids) expect(trades.filter(row=>row.includes(id))).toHaveLength(1);
  expect(trades.find(row=>row.includes(ids[0]))).toContain('"fixed",50.0000000000000000,,');
  expect(trades.find(row=>row.includes(ids[2]))).toContain('""Renamed""');
  const strategies=await report('strategy');
  expect(strategies).toHaveLength(2);
  expect(strategies[0]).toContain('"Research V1",1,2,1,1,0,50,100.00');
  expect(strategies[1]).toContain('"Research V2",2,3,2,0,1,');
  expect(strategies[1]).toContain(',67.00,67.00,0.00,,"unbounded"');
  const calendar=await report('calendar','&period=custom&from=2025-01-02&to=2025-01-03');
  expect(calendar[0]).toContain('"no_trades",0,0,0,0,');
  expect(calendar[1]).toContain('"trading",5,3,1,1,60,167.00');
  const ledger=await report('ledger');
  expect(ledger).toHaveLength(8);
  expect(ledger[7]).toContain(',-5.00,1237.00,1232.00,');
  expect((await report('backtesting'))[0]).toContain(',1000.00,1232.00,167.00,');
  expect((await client.rpc('csv_report_v1',{p_kind:'backtesting',p_accounts:[project.id,accounts.personal],p_types:null,p_filters:{}})).error).toBeTruthy();
  expect((await client.rpc('set_trade_deleted',{p_id:ids[1],p_expected:1,p_deleted:true,p_request_id:crypto.randomUUID()})).error).toBeNull();
  expect(await report('journal')).toHaveLength(4);
  const deleted=await report('journal','&mode=history&state=deleted');
  expect(deleted).toHaveLength(1);
  expect(deleted[0]).toContain(ids[1]);
  // One more than the journal page size. Distinct notes also exercise multiline text and formula escaping.
  for (let i=0;i<31;i++) {
    const input={...inputs[0],account_id:accounts.demo,notes:'=1+1, "юро"\nrow '+i};
    expect((await client.rpc('record_trade',{p_id:crypto.randomUUID(),p_input:input})).error).toBeNull();
  }
  const history=exportQuery(new URLSearchParams('report=journal&mode=history&account='+accounts.demo+'&q=юро'),options);
  const page=await client.rpc('csv_report_v1',history.args);
  expect(page.error).toBeNull();
  expect(page.data).toHaveLength(31);
  expect(new Set(page.data.map((r:{position:{id:string}})=>r.position.id)).size).toBe(31);
  expect(renderReport(history,page.data).match(/"'=1\+1, ""юро""\nrow /g)).toHaveLength(31);
});

test('CSV reads journal, ledger and account from one snapshot during a trade correction @race',async()=>{
  const {client,credentials}=await provision('csv-race');
  const {project,ids,inputs}=await researchFixture(client);
  const writer=localClient();
  expect((await writer.auth.signInWithPassword(credentials)).error).toBeNull();
  const query=exportQuery(new URLSearchParams('report=backtesting&account='+project.id),{accounts:[],strategies:[]});
  async function snapshot() {
    const {data,error}=await client.rpc('csv_report_v1',query.args);
    expect(error).toBeNull();
    // This fixture's labels contain no delimiters.
    const [header,line]=renderReport(query,data).split('\r\n').map(row=>row.split(','));
    return ['current_balance_usd','posted_pnl_usd','journal_net_pnl_usd','wins','losses'].map(
      key=>line[header.indexOf('"'+key+'"')]).join('/');
  }
  const before='1232.00/167.00/167.00/3/1', after='1032.00/-33.00/-33.00/2/2';
  expect(await snapshot()).toBe(before);
  const [first,edit,second]=await Promise.all([
    snapshot(),
    writer.rpc('edit_trade',{p_id:ids[0],p_expected:1,p_request_id:crypto.randomUUID(),
      p_input:{...inputs[0],exits:inputs[1].exits}}),
    snapshot(),
  ]);
  expect(edit.error).toBeNull();
  expect([before,after]).toContain(first);
  expect([before,after]).toContain(second);
  expect(await snapshot()).toBe(after);
});

test('CSV denies anonymous access and rejects foreign accounts and strategies',async()=>{
  const {client}=await provision('csv-isolation');
  const other=await provision('csv-other');
  const {project,strategy}=await researchFixture(client);
  for(const kind of ['journal','ledger','history','strategy','backtesting','calendar']) {
    const args={p_kind:kind,p_accounts:[project.id],p_types:null,p_filters:{}};
    for(const caller of [localClient(),other.client]) {
      const result=await caller.rpc('csv_report_v1',args);
      expect(result.error).toBeTruthy();
      expect(result.data).toBeNull();
    }
  }
  const args={p_kind:'journal',p_accounts:null,p_types:['backtesting'],p_filters:{}};
  expect((await other.client.rpc('csv_report_v1',args)).data).toEqual([]);
  expect((await other.client.rpc('csv_report_v1',{...args,p_filters:{strategy_id:strategy.id}})).error).toBeTruthy();
});
