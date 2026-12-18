import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { backupName, serializeBackup, validatedBody, verifyBackup } from './archive';
import { BackupLimit, entities, limits, manifest, scalar, type BackupData } from './schema';

const now = '2026-12-18T12:00:00.123456+00:00';
const id = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const empty = () => Object.fromEntries(entities.map(k => [k, []])) as unknown as BackupData;
const snapshot = (data: BackupData) => ({ data, manifest: manifest(data), exportedAt: now });
function example() {
  const data = empty();
  data.trading_accounts.push({ id, name:'Сметка <script> "USD"', account_type:'personal', currency:'USD',
    initial_balance:'9999999999999999.99', current_balance:'9999999999999999.99', default_risk_pct:'0.000000000001', created_at:now });
  data.account_ledger.push({ id:other, account_id:id, sequence:'1', movement_type:'opening', amount:'9999999999999999.99',
    balance_before:'0.00', balance_after:'9999999999999999.99', recorded_at:now, effective_date:null,
    reason:null, trade_id:null, trade_revision:null });
  return data;
}

describe('TradeLab JSON v1', () => {
  it('writes all empty sections and an independently reproducible SHA-256', () => {
    const file = serializeBackup(validatedBody(snapshot(empty())));
    const archive = verifyBackup(file);
    expect(Object.keys(archive.manifest)).toHaveLength(15);
    const { integrity, ...body } = JSON.parse(file);
    const sorted = [...entities].sort();
    const counts = Object.fromEntries(sorted.map(key => [key,0]));
    expect(body.manifest).toEqual(counts);
    const bytes = JSON.stringify({ currency:'USD', data:Object.fromEntries(sorted.map(key => [key,[]])),
      exportedAt:now, formatVersion:1, manifest:counts, product:'TradeLab', sourceSchema:'202612180001' });
    expect(integrity).toEqual({algorithm:'SHA-256',digest:createHash('sha256').update(bytes).digest('hex')});
    expect(backupName(now)).toBe('tradelab-backup-2026-12-18T120000Z.json');
  });

  it('preserves cents above safe integer precision, nulls and arbitrary UTF-8 data', () => {
    const data = example();
    const file = serializeBackup(validatedBody(snapshot(data)));
    expect(verifyBackup(file).data).toEqual(data);
    data.trading_accounts[0] = Object.fromEntries(Object.entries(data.trading_accounts[0]).reverse()) as typeof data.trading_accounts[number];
    expect(serializeBackup(validatedBody(snapshot(data)))).toBe(file);
    expect(() => verifyBackup(file.replace('Сметка','Change'))).toThrow();
    expect(() => verifyBackup(file.replace('SHA-256','SHA-1'))).toThrow();
    expect(() => verifyBackup(file.replace('"formatVersion":1','"formatVersion":2'))).toThrow();
  });

  it('rejects broken counts, missing collections, secrets, malformed timestamps and extra fields', () => {
    const valid = snapshot(example());
    expect(() => validatedBody({...valid,manifest:{...valid.manifest,trades:1}})).toThrow();
    expect(() => validatedBody({...valid,exportedAt:'2026-02-29T00:00:00Z'})).toThrow();
    expect(() => validatedBody({...valid,data:{...valid.data,trades:null}})).toThrow();
    expect(() => validatedBody({...valid,user_id:id})).toThrow();
    Object.assign(valid.data.trading_accounts[0],{request_id:id});
    expect(() => validatedBody(valid)).toThrow();
  });

  it('rejects duplicate or reordered identifiers and disconnected ledger rows', () => {
    const data = example();
    data.trading_accounts.push({...data.trading_accounts[0],id:other});
    data.account_ledger.push({...data.account_ledger[0],id,account_id:other});
    expect(validatedBody(snapshot(data)).manifest.trading_accounts).toBe(2);
    data.trading_accounts.reverse();
    expect(() => validatedBody(snapshot(data))).toThrow();
    data.trading_accounts[0].id = id;
    expect(() => validatedBody(snapshot(data))).toThrow();
    data.trading_accounts.pop();
    expect(() => validatedBody(snapshot(data))).toThrow();
  });

  it('requires continuous sequences, openings and reconciled final balances', () => {
    for (const change of [{sequence:'2'}, {balance_after:'0.00'}, {amount:'1.00'}, {movement_type:'deposit'}, {trade_id:id}]) {
      const data = example();
      Object.assign(data.account_ledger[0],change);
      expect(() => validatedBody(snapshot(data))).toThrow();
    }
    const data = example();
    data.trading_accounts[0].current_balance = '0.00';
    expect(() => validatedBody(snapshot(data))).toThrow();
  });

  it('rejects dangling versions, rule membership, template and project links', () => {
    const data = example();
    data.strategies.push({id,archived:true,current_version:1,created_at:now,updated_at:now});
    expect(() => validatedBody(snapshot(data))).toThrow();
    data.strategy_versions.push({strategy_id:id,version:1,name:'One',description:null,created_at:now});
    data.strategy_version_rules.push({strategy_id:id,version:1,rule_id:other,name:'First',description:null,position:1});
    expect(() => validatedBody(snapshot(data))).toThrow();
    data.strategy_rules.push({strategy_id:id,id:other});
    expect(validatedBody(snapshot(data)).manifest.strategy_rules).toBe(1);
    data.trade_template_targets.push({template_id:id,position:1,allocation_pct:'100',planned_rr:'2'});
    expect(() => validatedBody(snapshot(data))).toThrow();
    data.trade_template_targets.pop();
    data.backtesting_projects.push({id,account_id:id,account_type:'backtesting',name:'Wrong type',description:null,
      strategy_id:id,strategy_version:1,defaults:{},state:'active',revision:1,created_at:now,updated_at:now});
    expect(() => validatedBody(snapshot(data))).toThrow();
  });

  it('keeps financial numbers and bigints strictly textual and bounded', () => {
    for (const value of ['1e2',1,NaN,null,undefined,'1.001','+1','-','00.00','10000000000000000']) expect(scalar(value,'d18_2')).toBe(false);
    expect(scalar('54.6250000000000000','d32_16')).toBe(true);
    expect(scalar('0.00','?d18_2')).toBe(true);
    expect(scalar(null,'?d18_2')).toBe(true);
    expect(scalar('9223372036854775807','sequence')).toBe(true);
    expect(scalar('9223372036854775808','sequence')).toBe(false);
  });

  it('rejects large input before processing and never drops rows to fit', () => {
    const data = empty();
    data.trades.length = limits.rows;
    expect(manifest(data).trades).toBe(limits.rows);
    data.trades.length++;
    expect(() => manifest(data)).toThrow(BackupLimit);
    const body = validatedBody(snapshot(example()));
    const bytes = limits.bytes;
    try {
      limits.bytes = Buffer.byteLength(serializeBackup(body)) - 1;
      expect(() => serializeBackup(body)).toThrow(BackupLimit);
      expect(() => verifyBackup(' '.repeat(limits.bytes+1))).toThrow(BackupLimit);
    } finally { limits.bytes = bytes; }
  });
});
