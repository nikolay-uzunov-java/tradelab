import { BackupLimit, check, keys, record, scalar } from '../backup/schema';
import { FinancialDecimal as D } from '../finance';
import { scanDocument, UnsupportedFormat } from '../restore/parse';
import { legacyLimits } from './limits';

export class LegacyProblem extends Error {}
export function requireLegacy(value:unknown, message:string): asserts value {
  if (!value) throw new LegacyProblem(message);
}

type Item = Record<string,unknown>;

function list(value:unknown, max:number) {
  check(Array.isArray(value));
  if (value.length > max) throw new BackupLimit();
  return value as unknown[];
}

function text(value:unknown, max:number, optional=false) {
  check(typeof value === 'string' && (optional || value.trim()) && scalar(value,'s'+max));
  return value;
}

function id(value:unknown) {
  const key = text(value,64);
  check(/^[A-Za-z0-9_-]+$/.test(key));
  return key;
}

function unique<T extends {id:string}>(values:T[]) {
  requireLegacy(new Set(values.map(v=>v.id)).size === values.length,'Duplicate identifiers in a collection.');
  return values;
}

function number(value:unknown) {
  check(value instanceof D && value.isFinite() && value.abs().lt('1e16') && value.decimalPlaces() <= 32);
  return value;
}

function positive(value:unknown) {
  const n = number(value);
  check(n.gt(0));
  return n;
}

function choice(value:unknown, allowed:string[]) {
  check(typeof value === 'string' && allowed.includes(value));
  return value;
}

function rules(value:unknown) {
  const entries = unique(list(value,100).map(r=>{
    keys(r,['id','name']);
    return {id:id(r.id),name:text(r.name,120)};
  }));
  check(entries.length && new Set(entries.map(r=>r.name.trim().toLowerCase())).size===entries.length);
  return entries;
}

function timeframe(value:unknown) {
  const label = text(value,40);
  check(label !== '__unspecified__');
  return label;
}

function common(v:Item) {
  const definitions = rules(v.rules);
  const selected = list(v.selected,100).map(id);
  requireLegacy(new Set(selected).size===selected.length && selected.every(s=>definitions.some(r=>r.id===s)),
    'A selected rule is duplicated or absent from its historical definition.');
  return {
    id:id(v.id), account:id(v.account), strategy:id(v.strategy), rules:definitions, selected,
    instrument:text(v.instrument,80), direction:choice(v.direction,['Long','Short']).toLowerCase(),
    session:choice(v.session,['Asia','London','New York','Other']),
    htf:timeframe(v.structureTF),ltf:timeframe(v.entryTF),risk:positive(v.risk),
  };
}
const shared = ['id','account','strategy','rules','selected','instrument','direction','session','structureTF','entryTF','risk','rr'];
function pair(value:unknown) {
  const targets = list(value,2);
  check(targets.length===2);
  return targets;
}
function template(v:unknown) {
  keys(v,[...shared,'name','targets']);
  const targets = v.targets === null ? [{share:new D(100),rr:positive(v.rr)}] :
    pair(v.targets).map(t=>{
      check(v.rr===null);
      keys(t,['share','rr']);
      return {share:positive(t.share),rr:positive(t.rr)};
    });
  return {...common(v),name:text(v.name,100),targets};
}

function trade(v:unknown) {
  record(v);
  const multi = Object.hasOwn(v,'targets');
  keys(v,[...shared,'created','date','strategyName','opened','closed','durationMin','notes','balance',
    'riskMoney','fees','actualR',...(multi?['targets']:[])]);
  const created = number(v.created);
  check(created.isInteger() && created.gte(0) && created.lte(253402300799999));
  const date = text(v.date,10);
  check(scalar(date,'date') && date >= '1000-01-01');
  const duration = v.durationMin === null ? null : number(v.durationMin);
  requireLegacy(!duration || (duration.isInteger() && duration.gte(0) && duration.lt(1440000000)),
    'Duration must be a nonnegative whole number of supported minutes.');
  const rr = positive(v.rr), actualR = number(v.actualR);
  const targets = !multi ? [{share:new D(100),rr,outcome:'custom',actual:actualR}] :
    pair(v.targets).map(t=>{
      keys(t,['share','rr','outcome','customR']);
      const outcome = choice(t.outcome,['tp','sl','be','custom']);
      const planned = positive(t.rr), custom = number(t.customR);
      check(outcome==='custom' || custom.isZero());
      return {share:positive(t.share),rr:planned,outcome,
        actual:outcome==='tp'?planned:outcome==='sl'?new D(-1):outcome==='be'?new D(0):custom};
    });
  return {...common(v),created:created.toNumber(),date,strategyName:text(v.strategyName,120),
    opened:text(v.opened,19,true),closed:text(v.closed,19,true),duration:duration?.toNumber()??null,
    notes:text(v.notes,8000,true),balance:positive(v.balance),riskMoney:positive(v.riskMoney),
    fees:number(v.fees),rr,actualR,targets};
}

export function atRecord<T>(kind:string,index:number,read:()=>T) {
  try { return read(); } catch (e) {
    if (e instanceof BackupLimit) throw e;
    throw new LegacyProblem(kind+' '+(index+1)+'. '+(e instanceof LegacyProblem ? e.message :
      'Check required fields, references, precision, limits and unsupported properties.'));
  }
}

export function parseLegacy(raw:string) {
  if (Buffer.byteLength(raw)>legacyLimits.bytes) throw new BackupLimit();
  scanDocument(raw,true);
  // Node 22 supplies the original numeric lexeme. Never use the rounded Number value.
  const source:unknown = JSON.parse(raw,(_key:string,value:unknown,context?:{source?:string})=>{
    if (typeof value !== 'number') return value;
    check(context?.source);
    return new D(context.source);
  });
  record(source);
  if (!(source.version instanceof D) || !source.version.eq(1)) throw new UnsupportedFormat();
  keys(source,['version','accounts','strategies','trades','templates']);
  const accounts = unique(list(source.accounts,100).map((a,i)=>atRecord('Account',i,()=>{
    keys(a,['id','name','initial','type']);
    return {id:id(a.id),name:text(a.name,80),initial:positive(a.initial),
      type:choice(a.type,['Personal','Prop Firm','Demo','Other'])};
  })));
  const strategies = unique(list(source.strategies,500).map((s,i)=>atRecord('Strategy',i,()=>{
    keys(s,['id','name','description','rules']);
    return {id:id(s.id),name:text(s.name,120),description:text(s.description,4000,true),rules:rules(s.rules)};
  })));
  const trades = unique(list(source.trades,legacyLimits.trades).map((t,i)=>atRecord('Trade',i,()=>trade(t))));
  const templates = unique(list(source.templates,1000).map((t,i)=>atRecord('Template',i,()=>template(t))));
  check(new Set(templates.map(t=>t.name.toLowerCase())).size===templates.length);
  return {accounts,strategies,trades,templates};
}

export type Source = ReturnType<typeof parseLegacy>;
