import { randomUUID } from 'node:crypto';
import { validatedBody } from '../backup/archive';
import { BackupLimit, check, entities, fields, manifest, order, type BackupData } from '../backup/schema';
import { FinancialDecimal as D, roundUsd } from '../finance';
import { restoreLimits } from '../restore/limits';
import { validateHistory } from '../restore/parse';
import { calculateTrade, readRiskPercentage, validateTargetPlan } from '../trades';
import { atRecord, requireLegacy, type Source } from './source';
import { localTimes, utc } from './time';

type Trade = BackupData['trades'][number];
type Account = BackupData['trading_accounts'][number];
type Item = Source['trades'][number] | Source['templates'][number];

function definitions(data:BackupData, source:Source, stamp:string) {
  const catalogs = new Map(source.strategies.map(s=>[s.id,{current:s,id:randomUUID(),
    ids:new Map<string,string>(),versions:new Map<string,number>(), snapshots:new Map<string,{name:string;rules:Item['rules']}>()}]));
  function lookup(item:Item) {
    const s = catalogs.get(item.strategy);
    requireLegacy(s,'Missing strategy reference.');
    const name = 'strategyName' in item ? item.strategyName : s.current.name;
    return {s,name,key:JSON.stringify([name,item.rules])};
  }
  for (const item of [...source.trades,...source.templates]) {
    const {s,name,key} = lookup(item);
    s.snapshots.set(key,{name,rules:item.rules});
  }
  for (const s of catalogs.values()) {
    const {name,rules,description} = s.current;
    const currentKey = JSON.stringify([name,rules]);
    s.snapshots.delete(currentKey);
    s.snapshots.set(currentKey,{name,rules});
    const strategy_id=s.id;
    data.strategies.push({id:s.id,archived:false,current_version:s.snapshots.size,created_at:stamp,updated_at:stamp});
    for (const [key,def] of s.snapshots) {
      const version=s.versions.size+1;
      s.versions.set(key,version);
      data.strategy_versions.push({strategy_id,version,name:def.name,description:key===currentKey?description:null,created_at:stamp});
      def.rules.forEach((r,i)=>{
        if (!s.ids.has(r.id)) {
          const id=randomUUID();
          s.ids.set(r.id,id);
          data.strategy_rules.push({strategy_id,id});
        }
        data.strategy_version_rules.push({strategy_id,version,rule_id:s.ids.get(r.id)!,position:i+1,name:r.name,description:null});
      });
    }
  }
  return (item:Item) => {
    const {s,name,key}=lookup(item);
    const selected = new Set(item.selected);
    return {name,ref:{strategy_id:s.id,strategy_version:s.versions.get(key)!},
      rules:item.rules.filter(r=>selected.has(r.id)).map(r=>({id:s.ids.get(r.id)!,name:r.name,description:null}))};
  };
}

function movement(data:BackupData, account:Account, sequence:number, amount:string, stamp:string, trade?:Trade) {
  const before=account.current_balance;
  account.current_balance=roundUsd(new D(before).plus(amount));
  data.account_ledger.push({id:randomUUID(),account_id:account.id,sequence:String(sequence),
    movement_type:trade?'legacy_settlement':'opening',amount,balance_before:before,balance_after:account.current_balance,
    recorded_at:stamp,effective_date:trade?.trade_date??null,reason:'TradeLab v1.6 import',
    trade_id:trade?.id??null,trade_revision:trade?1:null});
}

// Exact strings and timestamps must survive the SQL numeric typmods and UTC
// output unchanged, including in the immutable JSON revision snapshot.
function normalizeTrade(t:Trade) {
  for (const [key,type] of Object.entries(fields.trades)) {
    const scale=/^\??d\d+_(\d+)$/.exec(type);
    const record:Record<string,unknown>=t;
    const value=record[key];
    if (scale && typeof value==='string') {
      const n=new D(value);
      check(n.decimalPlaces()<=Number(scale[1]));
      record[key]=n.toFixed(Number(scale[1]));
    }
  }
  return t;
}

function exactDerived(source:InstanceType<typeof D>,expected:string) {
  const delta=source.minus(expected).abs();
  requireLegacy(delta.lte(new D(expected).abs().mul('1e-15')),
    'Recorded risk, weighted RR or actual R disagrees with the source inputs.');
  return !delta.isZero();
}

export function mapLegacy(source:Source, other:string, zone:string) {
  const stamp=utc(Date.now());
  const local=localTimes(zone);
  const data=Object.fromEntries(entities.map(k=>[k,[]])) as unknown as BackupData;
  const accounts=new Map(source.accounts.map((a,i)=>atRecord('Account',i,()=>{
    if (a.type==='Other') requireLegacy(['personal','demo','prop_firm','backtesting'].includes(other),
      'Choose a destination type for Other accounts before preview.');
    const account_type=a.type==='Other'?other:a.type.toLowerCase().replace(' ','_');
    check(a.initial.decimalPlaces()<=2);
    const row:Account={id:randomUUID(),name:a.name,account_type,currency:'USD',initial_balance:a.initial.toFixed(2),
      current_balance:'0.00',default_risk_pct:'1',created_at:stamp};
    data.trading_accounts.push(row);
    movement(data,row,1,row.initial_balance,stamp);
    const account={row,sourceType:a.type,raw:new D(0),posted:new D(0),sequence:1};
    return [a.id,account] as const;
  })));
  const definition=definitions(data,source,stamp);
  function common(item:Item) {
    const a=accounts.get(item.account);
    requireLegacy(a,'Missing trading account.');
    const {name,ref,rules}=definition(item);
    return {a,name,ref,rules,base:{id:randomUUID(),...ref,account_id:a.row.id,instrument:item.instrument,
      direction:item.direction,session_name:item.session,higher_timeframe:item.htf,lower_timeframe:item.ltf,
      risk_pct:readRiskPercentage(item.risk.toFixed()).toFixed(),revision:1,updated_at:stamp}};
  }
  source.templates.forEach((t,i)=>atRecord('Template',i,()=>{
    const {base,ref,rules}=common(t);
    const plan=t.targets.map(l=>({allocation_pct:l.share.toFixed(),planned_rr:l.rr.toFixed()}));
    validateTargetPlan(plan);
    data.trade_templates.push({...base,name:t.name,description:null});
    for (const rule of rules) data.trade_template_rules.push({...ref,template_id:base.id,rule_id:rule.id});
    plan.forEach((leg,j)=>data.trade_template_targets.push({...leg,template_id:base.id,position:j+1}));
  }));

  let single=0,unmeasured=0,rounded=0,derived=0,timed=0;
  source.trades.forEach((t,i)=>atRecord('Trade',i,()=>{
    const {a,name,ref,rules,base}=common(t);
    const entry_at=local(t.opened),exit_at=local(t.closed);
    requireLegacy((!entry_at && !exit_at) || (entry_at && exit_at && t.duration!==null &&
      Date.parse(exit_at)-Date.parse(entry_at)===t.duration*60000),'Local timestamps and recorded duration disagree.');
    const minutes=t.duration??0;
    const exits=t.targets.map((l,j)=>({
      position:j+1,allocation_pct:l.share.toFixed(),planned_rr:l.rr.toFixed(),take_profit_price:null,
      outcome:l.outcome,realized_r:l.actual.toFixed(),
    }));
    const {metrics}=calculateTrade({balance_before:t.balance.toFixed(),risk_pct:base.risk_pct,
      fees:t.fees.toFixed(),commissions:'0',exits:exits.map(e=>({...e,take_profit_price:'',actual_r:e.realized_r}))});
    if ([exactDerived(t.riskMoney,metrics.risk_amount),exactDerived(t.actualR,metrics.gross_r),
      exactDerived(t.rr,metrics.planned_rr)].some(Boolean)) derived++;
    const raw=t.riskMoney.mul(t.actualR).minus(t.fees);
    requireLegacy(roundUsd(raw)===metrics.net_pnl && (raw.abs().lte('0.0000001')===new D(metrics.net_pnl).isZero()),
      'Source P&L or win/loss classification would change after cent rounding.');
    if (!raw.eq(metrics.net_pnl)) rounded++;
    if (exits.length===1) single++;
    if (t.duration===null) unmeasured++;
    if (entry_at) timed++;
    for (const exit of exits) {
      exit.allocation_pct=new D(exit.allocation_pct).toFixed(12);
      exit.planned_rr=new D(exit.planned_rr).toFixed(12);
      exit.realized_r=new D(exit.realized_r).toFixed(12);
    }
    const trade=normalizeTrade({...base,...metrics,trade_date:t.date,entry_price:null,stop_price:null,notes:t.notes,
      outcome_label:exits.length===1?'Legacy: actual R only':'Legacy: recorded targets',
      duration_days:Math.floor(minutes/1440),duration_hours:Math.floor(minutes/60)%24,duration_minutes:minutes%60,
      entry_at,exit_at,balance_before:t.balance.toFixed(),fixed_risk_amount:null,fees:t.fees.toFixed(),commissions:'0',
      created_at:utc(t.created),deleted_at:null});
    const trade_id=base.id;
    data.trades.push(trade);
    for (const rule of rules) data.trade_selected_rules.push({...ref,trade_id,rule_id:rule.id});
    for (const exit of exits) data.trade_exits.push({...exit,trade_id});
    data.trade_revisions.push({trade_id,revision:1,operation:'created',recorded_at:stamp,
      snapshot:{...trade,account:a.row.name,strategy:name,rules,exits,settlement_enabled:false}});
    data.trade_settlements.push({trade_id,mode:'legacy',activated_revision:1,activated_at:stamp});
    a.raw=a.raw.plus(raw);
    a.posted=a.posted.plus(trade.net_pnl);
    if (!new D(trade.net_pnl).isZero()) movement(data,a.row,++a.sequence,trade.net_pnl,stamp,trade);
  }));
  const balances=[...accounts.values()].map(({row,sourceType,raw,posted})=>{
    const original=roundUsd(raw.plus(row.initial_balance));
    return {name:row.name,sourceType,type:row.account_type,opening:row.initial_balance,original,
      journal:posted.toFixed(2),posted:roundUsd(new D(row.current_balance).minus(row.initial_balance)),
      adjustment:'0.00',destination:row.current_balance,discrepancy:roundUsd(new D(row.current_balance).minus(original))};
  });
  const summary={accounts:balances,trades:source.trades.length,templates:source.templates.length,
    strategies:source.strategies.length,versions:data.strategy_versions.length,single,unmeasured,rounded,derived,timed};
  return {data,summary,stamp};
}

export function reconcileLegacy({data,summary,stamp}:ReturnType<typeof mapLegacy>) {
  for (const name of entities) {
    const collection:Record<string,unknown>[]=data[name];
    collection.sort((a,b)=>{
      for (const key of order[name]) {
        const x=a[key] as string|number,y=b[key] as string|number;
        if (x!==y) return key==='sequence'?Number(x)-Number(y):x<y?-1:1;
      }
      return 0;
    });
  }
  const counts=manifest(data);
  const rows=Object.values(counts).reduce((a,b)=>a+b,0);
  if (rows>restoreLimits.rows) throw new BackupLimit();
  validatedBody({exportedAt:stamp,data,manifest:counts});
  validateHistory(data);
  const payload=JSON.stringify(data);
  if (Buffer.byteLength(payload)>restoreLimits.bytes) throw new BackupLimit();
  const balanced=summary.accounts.every(a=>a.discrepancy==='0.00' && a.journal===a.posted);
  return {summary,balanced,payload,rows};
}
