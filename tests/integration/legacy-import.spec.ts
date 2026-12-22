import { createHash, randomUUID } from 'node:crypto';
import { expect,test } from '@playwright/test';
import { serializeBackup,validatedBody } from '../../src/lib/backup/archive';
import { mapLegacy,reconcileLegacy } from '../../src/lib/legacy/convert';
import { parseLegacy } from '../../src/lib/legacy/source';
import { databaseRequest } from '../../src/lib/restore/authorize';
import { inspectDocument,parseDocument } from '../../src/lib/restore/parse';
import { localClient,provision,type LocalClient } from '../support/local';
import { legacyFixture } from '../support/legacy';
import { tradeInput } from '../support/journal';

const rpc='restore_backup_v1';
async function backup(client:LocalClient) {
  const snapshot=await client.rpc('export_backup_v1');
  expect(snapshot.error).toBeNull();
  return inspectDocument(parseDocument(serializeBackup(validatedBody(snapshot.data))));
}
function prepare(owner:string) {
  const raw=JSON.stringify(legacyFixture());
  const digest=createHash('sha256').update(raw).digest('hex');
  const mapped=mapLegacy(parseLegacy(raw),'backtesting','');
  const {payload,balanced}=reconcileLegacy(mapped);
  expect(balanced).toBe(true);
  return databaseRequest(owner,randomUUID(),digest,payload);
}

test('legacy import checks the owner, rolls back a late failure and continues normal posting',async()=>{
  const user=await provision('legacy-import-api');
  const stranger=await provision('legacy-import-other');
  const args=prepare(user.id);
  for(const client of [localClient(),stranger.client]) expect((await client.rpc(rpc,args)).error).toBeTruthy();
  const bad=JSON.parse(args.p_payload);
  bad.trade_template_targets[0].allocation_pct='49';
  const corrupt=databaseRequest(user.id,args.p_request,args.p_digest,JSON.stringify(bad));
  expect((await user.client.rpc(rpc,corrupt)).error?.code).toBe('TL017');
  expect((await backup(user.client)).rows).toBe(0);
  expect((await user.client.rpc(rpc,args)).error).toBeNull();
  const {data}=await backup(user.client);
  const a=data.trading_accounts.find(a=>a.name==='Reference')!;
  expect(a.current_balance).toBe('1309.50');
  expect(data.trade_settlements).toHaveLength(4);
  expect(data.trades.map(t=>t.net_pnl).sort()).toEqual(['-50.00','150.00','150.00','59.50']);
  expect(data.account_ledger.filter(m=>m.account_id===a.id).map(m=>m.balance_after)).toEqual(
    ['1000.00','1150.00','1100.00','1250.00','1309.50']);
  expect((await backup(stranger.client)).rows).toBe(0);
  expect((await user.client.rpc(rpc,prepare(user.id))).error?.code).toBe('TL016');
  const input=tradeInput(a.id,data.strategies[0].id);
  expect((await user.client.rpc('record_trade',{p_id:randomUUID(),p_input:input})).error).toBeNull();
  expect((await user.client.rpc('record_account_movement',{p_account:a.id,p_request:randomUUID(),p_type:'deposit',p_amount:'5'})).error).toBeNull();
  const result=await backup(user.client);
  expect(result.data.account_ledger.filter(m=>m.account_id===a.id).at(-1)).toMatchObject({sequence:'7',balance_after:'1464.50'});
});

test('legacy import excludes concurrent imports and serializes ordinary root writes @race',async()=>{
  for (const kind of ['retry','distinct','strategy','account']) {
    const user=await provision('legacy-race-'+kind);
    const second=localClient();
    expect((await second.auth.signInWithPassword(user.credentials)).error).toBeNull();
    const args=prepare(user.id);
    const [one,two]=await Promise.all([
      user.client.rpc(rpc,args),
      kind==='account'?second.rpc('create_ledger_account',{p_id:randomUUID(),p_name:'Other',p_type:'personal',p_opening:'1',p_risk:'1'}):
      kind==='strategy'?second.rpc('save_strategy',{p_id:randomUUID(),p_expected:0,p_name:'New',p_description:null,p_rules:[]}):
      second.rpc(rpc,kind==='retry'?args:prepare(user.id)),
    ]);
    if(kind==='retry') {
      expect(one.error).toBeNull();
      expect(two.error).toBeNull();
      expect(two.data).toEqual(one.data);
    } else if (kind==='distinct') {
      expect([one,two].filter(r=>r.error===null)).toHaveLength(1);
      expect((one.error??two.error)?.code).toBe('TL016');
    } else {
      if(one.error) expect(one.error.code).toBe('TL016');
      if(two.error) expect(two.error.code).toBe('TL015');
      expect(!one.error || !two.error).toBe(true);
    }
    const imported=kind==='distinct'||!one.error;
    const {manifest}=await backup(user.client);
    expect(manifest.trades).toBe(imported?4:0);
    expect(manifest.account_ledger).toBe(Number(imported)*8+Number(kind==='account'&&!two.error));
    expect(manifest.strategies).toBe(Number(imported)+Number(kind==='strategy'&&!two.error));
  }
});
