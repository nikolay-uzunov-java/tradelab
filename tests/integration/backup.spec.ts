import { expect, test } from '@playwright/test';
import { serializeBackup, validatedBody, verifyBackup } from '../../src/lib/backup/archive';
import { exportQuery } from '../../src/lib/csv/query';
import { renderReport } from '../../src/lib/csv/reports';
import { backupFixture } from '../support/backup';
import { localClient, provision, publishStrategy } from '../support/local';
import { readWorkspace } from '../support/backtesting';

test('full backup preserves private financial history and complete revisions through concurrent edits', async () => {
  const { client, credentials, owner, id, standalone, reference, ids, inputs } = await backupFixture('backup-api');
  const preview = await client.rpc('export_backup_v1', { p_preview: true });
  const result = await client.rpc('export_backup_v1');
  expect(result.error).toBeNull();
  const file = serializeBackup(validatedBody(result.data));
  expect(file.includes(owner)).toBe(false);
  expect(/"(user_id|request_id|request_digest|creation_digest|password|access_token|refresh_token|email)":/.test(file)).toBe(false);
  const { manifest, data } = verifyBackup(file);
  expect(manifest).toEqual(preview.data);
  expect(manifest).toMatchObject({ trading_accounts:7, strategies:2, strategy_versions:3, trades:10, trade_revisions:11,
    trade_settlements:9, trade_templates:1, trade_template_targets:2, trade_template_rules:1, backtesting_projects:2 });
  expect(data.strategies.some(s => s.archived && s.current_version === 2)).toBe(true);
  expect(data.backtesting_projects.some(p => p.account_id === standalone)).toBe(false);
  const original = (await client.rpc('trade_detail',{p_id:reference})).data;
  expect(original).toMatchObject({risk_amount:'54.6250000000000000', net_pnl:'51.63', net_r:'0.945171624714'});
  expect(data.trades.find(t => t.id === reference)).toMatchObject({ risk_amount:original.risk_amount, net_pnl:original.net_pnl,
    net_r:original.net_r, fees:'2.00', commissions:'1.00', fixed_risk_amount:null });
  expect(data.trades.find(t => t.id === ids[0])).toMatchObject({ fixed_risk_amount:'50.00', risk_amount:'50.0000000000000000' });
  expect(data.trade_revisions.filter(r => r.trade_id === ids[1]).map(r => r.operation)).toEqual(['created','deleted']);
  expect(data.trades.find(t => t.id === ids[1])?.deleted_at).toBeTruthy();
  const legacy = data.trades.find(t => t.instrument === 'Legacy position');
  expect(legacy?.net_pnl).toBe('150.00');
  expect(data.trade_settlements.some(s => s.trade_id === legacy?.id)).toBe(false);
  // Compare reports with the independent backup and pre-ledger fixture before concurrent edits.
  const options = (await client.rpc('analytics_options')).data;
  async function csvReport(scope:string) {
    const query = exportQuery(new URLSearchParams(scope),options);
    const result = await client.rpc('csv_report_v1',query.args);
    expect(result.error).toBeNull();
    return renderReport(query,result.data);
  }
  const active = await csvReport('report=journal&mode=history');
  expect(active.includes(ids[1])).toBe(false);
  expect(active.includes(reference)).toBe(true);
  expect(active).toContain('"percentage",54.6250000000000000,');
  expect(active).toContain(',2.00,1.00,51.63,');
  expect(active).toContain('"legacy_unsettled"');
  expect(active).toContain('"Legacy position"');
  const unposted = await csvReport('report=journal&account='+legacy!.account_id+'&settlement=legacy_unsettled');
  expect(unposted).toContain(legacy!.id);
  expect(await csvReport('report=ledger&account='+legacy!.account_id)).not.toContain(legacy!.id);
  const comparison = await csvReport('report=backtesting&account='+id+'&account='+standalone);
  expect(comparison).toContain(',1000.00,1144.13,144.13,');
  expect(comparison).toContain('"Separate <study> ""USD"""');
  expect(comparison.split('\r\n').slice(1,-1)).toHaveLength(2);
  const current = (await readWorkspace(client,id)).current_balance;
  expect(current).toBe('1144.13');
  expect(data.trading_accounts.find(a => a.id === id)?.current_balance).toBe(current);
  expect(data.account_ledger.filter(m => m.account_id === id).map(m => m.balance_after)).toEqual(['1000.00','1150.00','1092.50','1144.13']);
  expect((await client.rpc('export_backup_v1')).data.data).toEqual(data);

  const writer = localClient();
  expect((await writer.auth.signInWithPassword(credentials)).error).toBeNull();
  for (let i=1; i<=3; i++) {
    const [backup, edit] = await Promise.all([client.rpc('export_backup_v1'), writer.rpc('edit_trade', {
      p_id:ids[3], p_expected:i, p_input:{...inputs[3], fees:String(i)}, p_request_id:crypto.randomUUID(),
    })]);
    expect(edit.data).toBe(i+1);
    expect(backup.error).toBeNull();
    const snapshot = validatedBody(backup.data);
    const trade = snapshot.data.trades.find(t => t.id === ids[3])!;
    expect([i,i+1]).toContain(trade.revision);
    expect(trade.net_pnl).toBe(['20.00','19.00','18.00','17.00'][trade.revision-1]);
  }
  const after = validatedBody((await client.rpc('export_backup_v1')).data);
  expect(after.manifest.trade_revisions).toBe(14);
  expect(after.data.account_ledger.filter(m => m.trade_id === ids[3])).toHaveLength(4);
  const [during, activation, publication] = await Promise.all([
    client.rpc('export_backup_v1'),
    writer.rpc('settle_legacy_trade', { p_id:legacy!.id, p_expected:1, p_request:crypto.randomUUID(), p_confirmed:true }),
    publishStrategy(client,legacy!.strategy_id,1,'Next version',[{ name:'New selection' }]),
  ]);
  expect(activation.error).toBeNull();
  expect(publication.error).toBeNull();
  const concurrent = validatedBody(during.data);
  expect([9,10]).toContain(concurrent.manifest.trade_settlements);
  expect([3,4]).toContain(concurrent.manifest.strategy_versions);
  const completed = validatedBody((await client.rpc('export_backup_v1')).data);
  expect(completed.manifest).toMatchObject({trade_settlements:10,strategy_versions:4});
  expect(completed.data.account_ledger.find(m => m.movement_type === 'legacy_settlement')?.amount).toBe('150.00');

  const broken = structuredClone(after);
  broken.data.account_ledger.pop();
  broken.manifest.account_ledger--;
  expect(() => validatedBody({ ...result.data, manifest:broken.manifest, data:broken.data })).toThrow();
  for (const corrupt of [
    () => { data.trade_settlements[0].activated_revision = 99; },
    () => { data.trade_selected_rules[0].rule_id = crypto.randomUUID(); },
    () => { data.trade_revisions[0].snapshot.net_pnl = '0.01'; },
    () => { data.trade_template_rules[0].strategy_version = 99; },
    () => { data.trade_exits[0].planned_rr = '1.234567890111'; },
    () => { data.account_ledger.find(m => m.trade_id)!.trade_revision = 99; },
    () => { data.backtesting_projects[0].defaults = { ...data.backtesting_projects[0].defaults, request_id:crypto.randomUUID() }; },
  ]) {
    Object.assign(data, structuredClone(result.data.data));
    corrupt();
    expect(() => validatedBody({ exportedAt:result.data.exportedAt, manifest, data })).toThrow();
  }
});

test('export RPC denies anonymous callers and cannot accept a foreign owner', async () => {
  expect((await localClient().rpc('export_backup_v1')).error).toBeTruthy();
  const other = await provision('backup-no-records');
  const empty = validatedBody((await other.client.rpc('export_backup_v1')).data);
  expect(Object.values(empty.manifest).every(n => n === 0)).toBe(true);
  expect((await other.client.rpc('export_backup_v1',{p_user_id:crypto.randomUUID()})).error).toBeTruthy();
});
