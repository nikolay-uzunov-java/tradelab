import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import { entities, manifest, type BackupData, BackupLimit } from '../backup/schema';
import { serializeBackup, validatedBody } from '../backup/archive';
import { restoreLimits } from './limits';
import { decodeUpload, inspectDocument, parseDocument, UnsupportedFormat } from './parse';
import { confirmPreview, issuePreview } from './authorize';
import { remap } from './remap';

const date = '2026-12-18T00:00:00+00:00';
const empty = () => Object.fromEntries(entities.map(k=>[k,[]])) as unknown as BackupData;
const body = (data:BackupData) => validatedBody({manifest:manifest(data),exportedAt:date,data});

function fixture() {
  const d = empty();
  const id = randomUUID();
  const sid = randomUUID();
  const rid = randomUUID();
  d.trading_accounts.push({id,name:'<b>test</b> '+id,account_type:'backtesting',currency:'USD',initial_balance:'1000.00',
    current_balance:'1000.00',default_risk_pct:'5.000000000000',created_at:date});
  d.account_ledger.push({id:randomUUID(),account_id:id,sequence:'1',movement_type:'opening',balance_before:'0.00',
    balance_after:'1000.00',amount:'1000.00',recorded_at:date,trade_id:null,trade_revision:null,effective_date:null,reason:null});
  d.strategies.push({id:sid,current_version:2,archived:true,created_at:date,updated_at:date});
  d.strategy_rules.push({id:rid,strategy_id:sid});
  for (const version of [1,2]) {
    d.strategy_versions.push({strategy_id:sid,version,name:'Version '+version,description:null,created_at:date});
    d.strategy_version_rules.push({strategy_id:sid,version,rule_id:rid,position:1,name:'Rule '+version,description:rid});
  }
  d.backtesting_projects.push({id,account_id:id,account_type:'backtesting',strategy_id:sid,strategy_version:1,
    name:'Archived',description:null,state:'archived',created_at:date,updated_at:date,revision:1,defaults:{
      risk_mode:'fixed',risk_value:'50',rule_ids:[rid],targets:[{planned_rr:'3',allocation_pct:'100'}],
      instrument:'EUR/USD',higher_timeframe:'1h',lower_timeframe:'1m',date_from:null,date_to:null,
      session_name:null,direction:null,trade_target:null,
    }});
  return d;
}

describe('untrusted v1 file boundary',()=>{
  it.each(['{','null true','[1,]','{"a":1,"a":2}','{"a":1,"\\u0061":2}','{"nested":[{"a":{},"a":{}}]}',
    '{"__proto__":{}}','{"constructor":0}','{"prototype":0}','{"x":"\\u0000"}','"\\ud800"','1e1','1.00','-1','9007199254740993',
    '['.repeat(15)+'0'+']'.repeat(15),JSON.stringify('a'.repeat(16001)),
  ])('rejects malformed or ambiguous input %#',input=>expect(()=>parseDocument(input)).toThrow());

  it('fails on invalid UTF-8, array lengths and raw byte limits',()=>{
    expect(()=>decodeUpload(Uint8Array.from([0xc3,0x28]))).toThrow();
    expect(()=>decodeUpload(new Uint8Array(restoreLimits.bytes+1))).toThrow(BackupLimit);
    expect(()=>parseDocument('['+'0,'.repeat(restoreLimits.rows)+'1]')).toThrow(BackupLimit);
  });

  it('handles valid escaped strings and empty backups without generating records',()=>{
    const parsed = inspectDocument(parseDocument(serializeBackup(body(empty()))));
    expect(parsed.rows).toBe(0);
    expect(remap(parsed.data)).toEqual(empty());
    expect(parseDocument(JSON.stringify(['😀','"\\', 'line\nnext']))).toEqual(['😀','"\\','line\nnext']);
  });

  it('preserves ordered relationships, rule identities and literal UUID text',()=>{
    const original = fixture();
    const mapped = remap(inspectDocument(parseDocument(serializeBackup(body(original)))).data);
    expect(body(mapped).manifest).toEqual(manifest(original));
    const key = mapped.strategy_rules[0].id;
    expect(key).not.toBe(original.strategy_rules[0].id);
    expect(mapped.strategy_version_rules.map(r=>r.rule_id)).toEqual([key,key]);
    expect(mapped.backtesting_projects[0].defaults.rule_ids).toEqual([key]);
    expect(mapped.trading_accounts[0].name).toBe(original.trading_accounts[0].name);
    expect(mapped.strategy_version_rules[0].description).toBe(original.strategy_rules[0].id);
    expect(mapped.trading_accounts[0].id).not.toBe(remap(original).trading_accounts[0].id);
  });

  it('checks the database effective-date boundary before authorizing a restore',()=>{
    const current = body(fixture());
    current.data.account_ledger[0].effective_date = '0999-12-31';
    expect(()=>inspectDocument(parseDocument(serializeBackup(current)))).toThrow();
    current.data.account_ledger[0].effective_date = '1000-01-01';
    expect(inspectDocument(parseDocument(serializeBackup(current))).manifest.account_ledger).toBe(1);
  });

  it('distinguishes unsupported schemas and checksum corruption',()=>{
    const text = serializeBackup(body(fixture()));
    expect(()=>inspectDocument(parseDocument(text.replace('202612180001','202612180002')))).toThrow(UnsupportedFormat);
    expect(()=>inspectDocument(parseDocument(text.replace('Archived','Changed')))).toThrow();
  });

  it('rejects a newly checksummed file with invalid structure, amounts or references',()=>{
    for (const mutate of [
      (d:BackupData)=>{ d.account_ledger[0].sequence='2'; },
      (d:BackupData)=>{ d.account_ledger[0].effective_date='0000-01-01'; },
      (d:BackupData)=>{ d.backtesting_projects[0].defaults.date_from='0001-01-01'; },
      (d:BackupData)=>{ d.backtesting_projects[0].defaults.instrument='   '; },
      (d:BackupData)=>{ d.strategy_versions[0].name=' '; },
      (d:BackupData)=>{ d.trading_accounts[0].current_balance='9999.99'; },
      (d:BackupData)=>{ d.trading_accounts[0].current_balance='1e3'; },
      (d:BackupData)=>{ d.trading_accounts[0].created_at='2026-02-29T00:00:00Z'; },
      (d:BackupData)=>{ d.backtesting_projects[0].defaults.rule_ids=[randomUUID()]; },
      (d:BackupData)=>{ d.backtesting_projects[0].account_id=randomUUID(); },
      (d:BackupData)=>{ d.strategy_versions.pop(); },
      (d:BackupData)=>{ d.strategy_versions.push(d.strategy_versions[0]); },
      (d:BackupData)=>{ d.strategy_version_rules[0].strategy_id=randomUUID(); },
      (d:BackupData)=>{ Object.assign(d.trading_accounts[0],{user_id:randomUUID()}); },
    ]) {
      const current = body(fixture());
      mutate(current.data);
      current.manifest=manifest(current.data);
      expect(()=>inspectDocument(parseDocument(serializeBackup(current)))).toThrow();
    }
  });
});

describe('confirmation scope',()=>{
  afterEach(()=>{ vi.unstubAllEnvs(); vi.useRealTimers(); });
  it('binds confirmation to the original bytes, destination and validity period',()=>{
    vi.stubEnv('TRADELAB_RESTORE_SECRET',randomBytes(32).toString('hex'));
    vi.useFakeTimers();
    const owner = randomUUID();
    const preview = issuePreview(owner,'{}');
    expect(confirmPreview(owner,'{}',preview)).toBe(preview.split('.')[0]);
    expect(confirmPreview(owner,'{} ',preview)).toBeNull();
    expect(confirmPreview(randomUUID(),'{}',preview)).toBeNull();
    vi.advanceTimersByTime(901000);
    expect(confirmPreview(owner,'{}',preview)).toBeNull();
  });
});
