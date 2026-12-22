import { describe, expect, it } from 'vitest';
import { csv, numeric } from './format';
import { exportQuery } from './query';
import { renderReport, utcTimestamp } from './reports';

const id = '00000000-0000-4000-8000-000000000910';
const options = { accounts:[{id,name:'A',account_type:'demo' as const,current_balance:'1'}], strategies:[] };
const query = (s:string) => exportQuery(new URLSearchParams(s),options);

describe('CSV file contract', () => {
  it('converts offset timestamps to UTC without losing sub-second precision',()=>{
    expect(utcTimestamp('2026-01-01T01:00:00.123456+02:00')).toBe('2025-12-31T23:00:00.123456Z');
    expect(utcTimestamp('2026-12-10T09:00:00Z')).toBe('2026-12-10T09:00:00Z');
    expect(utcTimestamp(null)).toBeNull();
    expect(()=>utcTimestamp('2026-12-10T09:00:00')).toThrow();
  });
  it('writes BOM, quoted Unicode, embedded newlines, quotes, delimiters and CRLF records',()=>{
    expect(csv(['a','b'],[['€; б, "quote"\r\nrow',null]],';')).toBe('\uFEFF"a";"b"\r\n"€; б, ""quote""\r\nrow";\r\n');
  });
  it('keeps negative numbers numeric and distinguishes exact zero from missing data',()=>{
    expect(csv(['risk','net','R','sequence'],[[numeric('54.6250000000000000'),numeric('-51.63'),numeric('0'),numeric('9223372036854775807')]]))
      .toContain('\r\n54.6250000000000000,-51.63,0,9223372036854775807\r\n');
    expect(()=>numeric('-1+1')).toThrow();
    expect(()=>csv(['a'],[[{decimal:'=1+1'}]])).toThrow();
    expect(()=>csv(['a'],[[{decimal:'1,=1'}]])).toThrow();
    expect(()=>csv(['a'],[[Number.NaN]])).toThrow();
    expect(()=>csv(['a'],[[]])).toThrow();
  });
  it('neutralizes spreadsheet operators even after whitespace and invisible prefixes',()=>{
    for (const text of ['=1+1','+1','-2','@A1','\tvalue','\n=1','\rtext','\u200B  ＝1',' \uFEFF@A1']) {
      expect(csv(['user'],[[text]])).toContain("\"'" + text + '"');
    }
  });
  it('validates account and period without widening the scope',()=>{
    expect(query('report=calendar&account=types&types=demo&period=custom&from=2024-02-28&to=2024-02-29').args)
      .toMatchObject({p_types:['demo'],p_filters:{date_to:'2024-02-29'}});
    expect(query('report=journal&mode=history&state=deleted&q=desk&sort=pnl').args)
      .toMatchObject({p_kind:'history',p_filters:{state:'deleted',q:'desk',sort:'pnl'}});
    for (const bad of ['report=calendar&account='+id,'report=journal','report=ledger&account='+id+'&page=1',
      'report=strategy&account=types','report=journal&account='+id+'&types=demo','report=journal&account='+id+'&version=2',
      'report=journal&account='+id+'&user_id='+id,'report=backtesting&account='+id+'&account='+id,
      'report=constructor','report=ledger&account='+id+'&separator=%0A','report=ledger&account='+id+'&report=journal']) {
      expect(()=>query(bad)).toThrow();
    }
  });
  it('exports every calendar date, leaving undefined ratios empty and no-loss explicit',()=>{
    const report = query('report=calendar&account='+id+'&period=custom&from=2024-02-27&to=2024-02-29');
    const trade = (day:string,pnl:string)=>[id,'demo',id,1,day,day,null,'ETH','long','London','1h','1m',30,pnl,null,'0','2',null,'0','0',true,[],[[1,'be','100','2','0']]];
    const file = renderReport(report,{scope:'A',journal:{trades:[trade('2024-02-27','0'),trade('2024-02-29','150')]}});
    expect(file).toContain('"2024-02-27","trading",1,0,0,1,0,0.00');
    expect(file).toContain('"2024-02-28","no_trades",0,0,0,0,,0.00');
    expect(file).toContain('"2024-02-29","trading",1,1,0,0,100,150.00,150.00,0.00,,"unbounded",150.00,,0');
  });
  it('fails closed outside the supported calendar window',()=>{
    expect(()=>renderReport(query('report=calendar&account='+id+'&period=custom&from=2001-01-01&to=2026-01-01'),
      {scope:'A',journal:{trades:[]}})).toThrow();
  });
});
