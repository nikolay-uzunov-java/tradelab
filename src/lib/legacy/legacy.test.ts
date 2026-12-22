import { describe,expect,it } from 'vitest';
import { legacyFixture } from '../../../tests/support/legacy';
import { BackupLimit } from '../backup/schema';
import { parseDocument, UnsupportedFormat } from '../restore/parse';
import { mapLegacy,reconcileLegacy } from './convert';
import { parseLegacy } from './source';
import { localTimes } from './time';

function convert(input:unknown,other='backtesting',zone='') {
  const result=mapLegacy(parseLegacy(JSON.stringify(input)),other,zone);
  return {...result,...reconcileLegacy(result)};
}

describe('TradeLab v1.6',()=>{
  it('reconciles all four source types, recorded risk, fees and historical identities',()=>{
    const {summary,data,balanced}=convert(legacyFixture());
    expect(balanced).toBe(true);
    expect(summary.accounts[0]).toMatchObject({original:'1309.50',posted:'309.50',journal:'309.50',destination:'1309.50',adjustment:'0.00'});
    expect(summary.accounts.map(a=>a.type)).toEqual(['personal','demo','prop_firm','backtesting']);
    expect(data.account_ledger.filter(m=>m.trade_id).map(m=>m.amount)).toEqual(['150.00','-50.00','150.00','59.50']);
    expect(data.trade_settlements).toHaveLength(4);
    expect(data.trades.every(t=>t.fixed_risk_amount===null && t.risk_amount==='50.0000000000000000')).toBe(true);
    expect(data.trades.find(t=>t.fees==='3.00')).toMatchObject({net_pnl:'59.50',net_r:'1.190000000000'});
    expect(data.trade_exits.filter(e=>e.outcome==='custom')).toHaveLength(3);
    expect(data.trade_exits.find(e=>e.position===2)?.outcome).toBe('be');
    expect(data.trades.every(t=>t.strategy_version===1)).toBe(true);
    expect(data.strategy_versions.map(v=>v.name)).toEqual(['Original breakout','Revised breakout','Revised breakout']);
    expect(data.trade_templates[0].strategy_version).toBe(2);
    expect(data.strategy_version_rules.filter(r=>r.position===1).every(r=>r.rule_id===data.trade_selected_rules[0].rule_id)).toBe(true);
    expect(data.trade_template_targets).toHaveLength(2);
    expect(summary.unmeasured).toBe(1);
    expect(data.trades[0].notes).toContain('<script>');
  });

  it('keeps zero results settled without inventing a financial movement or TP',()=>{
    const f=legacyFixture();
    f.trades=[{...f.trades[0],actualR:0}];
    const {data}=convert(f);
    expect(data.trade_settlements).toHaveLength(1);
    expect(data.account_ledger.filter(m=>m.trade_id)).toHaveLength(0);
    expect(data.trade_exits[0].outcome).toBe('custom');
  });

  it('blocks discrepancies between aggregate and position rounding',()=>{
    const f=legacyFixture();
    f.trades=f.trades.slice(0,2).map(t=>({...t,balance:1092.5,riskMoney:54.625,actualR:1,fees:3}));
    const {balanced,summary,data}=convert(f);
    expect(balanced).toBe(false);
    expect(summary.accounts[0]).toMatchObject({original:'1103.25',destination:'1103.26',discrepancy:'0.01'});
    expect(data.trades[0].net_pnl).toBe('51.63');
  });

  it('rejects unsupported version, malformed input, nested duplicate keys and unsafe properties',()=>{
    expect(()=>parseLegacy('{"version":2}')).toThrow(UnsupportedFormat);
    for(const text of ['<script>', '{"version":1,"vers\\u0069on":1}', '{"constructor":{}}',
      '{"a":{"__proto__":{}}}', '{"version":"1"}','{"version":1e9999}','[0,]']) expect(()=>parseLegacy(text)).toThrow();
    expect(()=>parseLegacy('['.repeat(15)+']'.repeat(15))).toThrow(BackupLimit);
    expect(()=>parseDocument('{"decimal":1.5}')).toThrow();
  });

  it('requires an explicit Other mapping and unambiguous original wall clock times',()=>{
    const f=legacyFixture();
    expect(()=>convert(f,'')).toThrow(/destination type/);
    f.trades[1].opened='2025-03-02T10:00';
    f.trades[1].closed='2025-03-02T10:30';
    expect(()=>convert(f)).toThrow(/time zone/);
    const {data}=convert(f,'demo','Europe/Sofia');
    expect(data.trades.find(t=>t.entry_at)?.entry_at).toBe('2025-03-02T08:00:00+00:00');
    for (const date of ['2025-03-30T03:30','2025-10-26T03:30']) expect(()=>localTimes('Europe/Sofia')(date)).toThrow();
  });

  it('preserves source decimal tokens and bounds numbers, strings and collections',()=>{
    const raw=JSON.stringify(legacyFixture());
    const source=parseLegacy(raw.replace('"riskMoney":50','"riskMoney":50.00000000000000001'));
    expect(source.trades[0].riskMoney.toFixed()).toBe('50.00000000000000001');
    expect(()=>parseLegacy(' '.repeat(16*1024*1024+1))).toThrow(BackupLimit);
    expect(()=>parseLegacy(raw.replace('Reference','x'.repeat(17000)))).toThrow();
    expect(()=>parseLegacy(JSON.stringify({...legacyFixture(),trades:Array(10001).fill(null)}))).toThrow(BackupLimit);
  });

  it.each([
    ['missing evidence',{balance:undefined}],['foreign account',{account:'foreign'}],
    ['unknown strategy',{strategy:'missing'}],['owner claim',{user_id:'foreign'}],
    ['wrong rule',{selected:['c']}],['duplicate selection',{selected:['a','a']}],
    ['invalid date',{date:'2025-02-29'}],['invalid risk',{riskMoney:49.99}],['negative fee',{fees:-1}],
    ['fractional cents',{fees:0.001}],['invalid RR',{rr:0}],['fixed mode',{fixedRisk:50}],
    ['invalid duration',{durationMin:0.5}],['string money',{riskMoney:'50'}],
    ['oversized number',{balance:1e25}],['duplicate ID',{id:'trade-1'}],
  ])('rejects %s',(_,patch)=>{
    const f=legacyFixture();
    Object.assign(f.trades[0],patch);
    expect(()=>convert(f)).toThrow();
  });

  it('rejects altered target shares, outcomes or inconsistent weighted results',()=>{
    for(const patch of [{share:49},{outcome:'win'},{rr:3},{customR:2}]) {
      const f=legacyFixture();
      Object.assign(f.trades[3].targets![0],patch);
      expect(()=>convert(f)).toThrow();
    }
  });
});
