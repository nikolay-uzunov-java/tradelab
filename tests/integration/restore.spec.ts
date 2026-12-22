import { expect, test } from '@playwright/test';
import { serializeBackup, validatedBody, verifyBackup } from '../../src/lib/backup/archive';
import { manifest, type BackupData } from '../../src/lib/backup/schema';
import { databaseRequest } from '../../src/lib/restore/authorize';
import { remap } from '../../src/lib/restore/remap';
import { inspectDocument, parseDocument } from '../../src/lib/restore/parse';
import { createAccount, localClient, provision, type LocalClient } from '../support/local';
import { compareArchives, restoreSource } from '../support/restore';
import { tradeInput } from '../support/journal';

async function backup(client:LocalClient) {
  const {data,error} = await client.rpc('export_backup_v1');
  expect(error).toBeNull();
  return inspectDocument(parseDocument(serializeBackup(validatedBody(data))));
}

test('two empty destinations restore all fifteen collections and continue journal settlement', async () => {
  const source = await restoreSource('restore-api');
  const original = await backup(source.client);
  const dest = await provision('restore-destination');
  const second = await provision('restore-another');
  // Re-sign each corruption with the real v1 checksum. Neither knowledge of
  // the file format nor self-consistent manifest counts authorize an import.
  const snapshot = validatedBody({exportedAt:original.exportedAt,data:original.data,manifest:original.manifest});
  for (const damage of [
    (d:BackupData) => {
      const trade = d.trades.find(t => t.id===source.reference)!;
      trade.net_pnl = '51.64';
      d.trade_revisions.find(r => r.trade_id===trade.id)!.snapshot.net_pnl = trade.net_pnl;
    },
    (d:BackupData) => { d.trade_settlements = d.trade_settlements.filter(s => s.trade_id!==source.reference); },
    (d:BackupData) => { d.trade_revisions.find(r => r.trade_id===source.ids[3])!.snapshot.account_id = crypto.randomUUID(); },
    (d:BackupData) => { d.trade_template_rules[0].strategy_version = 2; },
    (d:BackupData) => { d.account_ledger.find(m => m.trade_id===source.reference)!.trade_revision = 99; },
    (d:BackupData) => { d.trade_revisions.find(r => r.trade_id===source.reference)!.snapshot.settlement_enabled = false; },
  ]) {
    const changed = structuredClone(snapshot);
    damage(changed.data);
    changed.manifest = manifest(changed.data);
    const file = serializeBackup(changed);
    expect(() => inspectDocument(parseDocument(file))).toThrow();
  }
  const payload = JSON.stringify(remap(original.data));
  const req = crypto.randomUUID();
  const args = databaseRequest(dest.id,req,original.digest,payload);
  const rpc = 'restore_backup_v1';
  for (const stranger of [localClient(),second.client]) expect((await stranger.rpc(rpc,args)).error).toBeTruthy();
  expect((await dest.client.rpc(rpc,{...args,p_proof:'0'.repeat(64)})).error?.code).toBe('42501');
  expect((await dest.client.rpc(rpc,{...args,p_payload:payload+' '})).error?.code).toBe('42501');
  const damaged = JSON.parse(payload);
  damaged.account_ledger.at(-1).balance_after = '0.01';
  expect((await dest.client.rpc(rpc,databaseRequest(dest.id,req,original.digest,JSON.stringify(damaged)))).error?.code).toBe('TL017');
  expect((await backup(dest.client)).rows).toBe(0);
  // The trade leaves the account and returns at the same P&L. Swapping the
  // two credits keeps every amount, running balance and posting tuple valid.
  const reordered = structuredClone(snapshot);
  const credits = reordered.data.account_ledger.filter(m => m.trade_id===source.ids[3] &&
    m.account_id===source.inputs[3].account_id && m.amount==='20.00');
  expect(credits.map(m=>m.trade_revision)).toEqual([1,3]);
  const [first,last] = credits;
  [first.movement_type,last.movement_type] = [last.movement_type,first.movement_type];
  [first.trade_revision,last.trade_revision] = [last.trade_revision,first.trade_revision];
  const invalidFile = serializeBackup(reordered);
  expect(() => inspectDocument(parseDocument(invalidFile))).toThrow();
  const invalidRequest = databaseRequest(dest.id,req,JSON.parse(invalidFile).integrity.digest,
    JSON.stringify(remap(reordered.data)));
  expect((await dest.client.rpc(rpc,invalidRequest)).error?.code).toBe('TL017');
  expect((await backup(dest.client)).rows).toBe(0);
  const result = await dest.client.rpc(rpc,args);
  expect(result.error).toBeNull();
  expect(result.data).toEqual({reconciled:true,manifest:original.manifest,records:original.rows});
  expect((await dest.client.rpc(rpc,args)).data).toEqual(result.data);
  expect((await dest.client.rpc(rpc,databaseRequest(dest.id,crypto.randomUUID(),original.digest,payload))).error?.code).toBe('TL016');
  expect((await second.client.rpc(rpc,databaseRequest(second.id,req,original.digest,JSON.stringify(remap(original.data))))).error).toBeNull();
  const left = (await backup(dest.client)).data, right = (await backup(second.client)).data;
  compareArchives(original.data,left);
  compareArchives(original.data,right);
  compareArchives(left,right);
  expect((await backup(source.client)).data).toEqual(original.data);
  const fixed = left.backtesting_projects.find(p => p.state==='archived')!;
  expect(left.trades.filter(t=>t.account_id===fixed.id).map(t=>t.risk_amount)).toEqual(['50.0000000000000000','50.0000000000000000']);
  const active = left.backtesting_projects.find(p=>p.name==='Precision')!;
  const account = left.trading_accounts.find(a=>a.id===active.id)!;
  expect(account.current_balance).toBe('1144.13');
  expect(left.trades.find(t=>t.account_id===active.id && t.net_pnl==='51.63')?.risk_amount).toBe('54.6250000000000000');
  const draft = tradeInput(active.id,active.strategy_id,{balance_before:'1144.13',trade_date:'2025-01-01',entry_at:null,exit_at:null});
  const trade = crypto.randomUUID();
  expect((await dest.client.rpc('record_backtesting_trade',{p_account:fixed.id,p_expected:3,p_id:trade,
    p_input:{...draft,account_id:fixed.id,balance_before:'1100',fixed_risk_amount:'50'}})).error?.code).toBe('TL011');
  expect((await dest.client.rpc('record_backtesting_trade',{p_account:active.id,p_id:trade,p_expected:1,p_input:draft})).data).toBe(trade);
  expect((await dest.client.rpc('edit_trade',{p_id:trade,p_expected:1,p_request_id:crypto.randomUUID(),p_input:{...draft,fees:'1'}})).data).toBe(2);
  for (const rev of [2,3]) expect((await dest.client.rpc('set_trade_deleted',{p_id:trade,p_expected:rev,p_deleted:rev===2,
    p_request_id:crypto.randomUUID()})).error).toBeNull();
  expect((await dest.client.rpc('record_account_movement',{p_account:active.id,p_request:crypto.randomUUID(),p_type:'deposit',p_amount:'5'})).error).toBeNull();
  const after = await backup(dest.client);
  expect(after.data.account_ledger.filter(m=>m.account_id===active.id).at(-1)).toMatchObject({sequence:'9',balance_after:'1319.75'});
  expect(verifyBackup(serializeBackup(validatedBody((await source.client.rpc('export_backup_v1')).data))).data).toEqual(original.data);
});

test('restore serializes competing requests and root creation @race',async () => {
  const source = await provision('restore-race-source');
  await createAccount(source.client,'Origin');
  const archive = await backup(source.client);
  for (const kind of ['retry','account','strategy']) {
    const dest = await provision('restore-race-'+kind);
    const writer = localClient();
    expect((await writer.auth.signInWithPassword(dest.credentials)).error).toBeNull();
    const args = databaseRequest(dest.id,crypto.randomUUID(),archive.digest,JSON.stringify(remap(archive.data)));
    const [restore, other] = await Promise.all([
      dest.client.rpc('restore_backup_v1',args),
      kind === 'retry' ? writer.rpc('restore_backup_v1',args) : kind === 'account' ?
        writer.rpc('create_ledger_account',{p_id:crypto.randomUUID(),p_name:'Other',p_type:'demo',p_opening:'1',p_risk:'2'}) :
        writer.rpc('save_strategy',{p_id:crypto.randomUUID(),p_expected:0,p_name:'New',p_description:null,p_rules:[]}),
    ]);
    const result = await backup(dest.client);
    if (kind==='retry') {
      expect(restore.error).toBeNull();
      expect(other.data).toEqual(restore.data);
      expect(result.manifest.account_ledger).toBe(1);
    } else {
      if (restore.error) expect(restore.error.code).toBe('TL016');
      if (other.error) expect(other.error.code).toBe('TL015');
      expect(!other.error || !restore.error).toBe(true);
      expect(result.data.trading_accounts.filter(a=>a.name==='Origin')).toHaveLength(restore.error?0:1);
      expect(result.manifest.strategies).toBe(kind==='strategy' && !other.error ? 1:0);
      expect(result.manifest.account_ledger).toBe(Number(!restore.error)+Number(!other.error && kind==='account'));
    }
  }
});
