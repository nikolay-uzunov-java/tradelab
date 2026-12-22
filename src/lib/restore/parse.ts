import { isDeepStrictEqual } from 'node:util';
import { BackupLimit, check, entities, keys, type BackupData } from '../backup/schema';
import { verifyBackup } from '../backup/archive';
import { restoreLimits as limit } from './limits';

export class UnsupportedFormat extends Error {}

export function decodeUpload(bytes: Uint8Array) {
  if (bytes.length > limit.bytes) throw new BackupLimit();
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}

// Scan the grammar before materializing the tree. JSON.parse alone collapses
// repeated keys and converts unsafe numeric literals to rounded JS numbers.
export function scanDocument(text: string, legacyDecimals = false) {
  if (Buffer.byteLength(text) > limit.bytes) throw new BackupLimit();
  let i = 0, values = 0;
  function space() {
    while (text[i] === ' ' || text[i] === '\n' || text[i] === '\t' || text[i] === '\r') i++;
  }
  function string() {
    const start = i;
    check(text[i++] === '"');
    let escaped = false;
    while (i < text.length && text[i] !== '"') {
      if (text[i] === '\\') { escaped = true; i++; }
      if (++i - start > limit.stringUnits * 6 + 1) throw new BackupLimit();
    }
    check(text[i++] === '"');
    const decoded: string = escaped ? JSON.parse(text.slice(start,i)) : text.slice(start+1,i-1);
    check(decoded.length <= limit.stringUnits && !/[\u0000\uD800-\uDFFF]/u.test(decoded));
    return decoded;
  }
  function value(depth: number) {
    if (depth > limit.depth || ++values > limit.values) throw new BackupLimit();
    space();
    const c = text[i];
    if (c === '"') { string(); return; }
    if (c === '[' || c === '{') {
      const close = c === '[' ? ']' : '}';
      const names = new Set<string>();
      i++; space();
      let n = 0;
      if (text[i] !== close) {
        for (;;) {
          if (++n > (c === '[' ? limit.rows : limit.members)) throw new BackupLimit();
          if (c === '{') {
            space();
            const name = string();
            check(!names.has(name) && !['__proto__','prototype','constructor'].includes(name));
            names.add(name);
            space();
            check(text[i++] === ':');
          }
          value(depth + 1);
          space();
          if (text[i] !== ',') break;
          i++;
        }
      }
      check(text[i++] === close);
      return;
    }
    if (text.startsWith('true',i) || text.startsWith('null',i)) { i += 4; return; }
    if (text.startsWith('false',i)) { i += 5; return; }
    if (legacyDecimals) {
      const literal = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d{1,2})?/y;
      literal.lastIndex = i;
      const match = literal.exec(text);
      check(match && match[0].length <= 40);
      i = literal.lastIndex;
      return;
    }
    const start = i;
    while (text.charCodeAt(i) >= 48 && text.charCodeAt(i) <= 57) i++;
    check(i > start && i - start <= 10 && Number(text.slice(start,i)) <= 2147483647);
  }
  value(1);
  space();
  check(i === text.length);
}

export function parseDocument(text: string): unknown {
  scanDocument(text);
  return JSON.parse(text);
}

export function inspectDocument(input: unknown) {
  keys(input, ['product','formatVersion','sourceSchema','exportedAt','currency','manifest','data','integrity']);
  if (input.product !== 'TradeLab' || input.formatVersion !== 1 || input.sourceSchema !== '202612180001' ||
    input.currency !== 'USD') throw new UnsupportedFormat();
  keys(input.data,entities);
  let rows = 0;
  for (const entity of entities) {
    const collection = input.data[entity];
    check(Array.isArray(collection));
    rows += collection.length;
    if (rows > limit.rows) throw new BackupLimit();
  }
  const body = verifyBackup(input);
  const digest = (input.integrity as {digest:string}).digest;
  validateHistory(body.data);
  return { ...body, digest, rows };
}

export function validateHistory(data: BackupData) {
  // Matching the posting multiset and running balances alone cannot detect
  // two equal-value postings exchanged across revisions of the same trade.
  const lastRevision = new Map<string,number>();
  for (const movement of data.account_ledger) {
    check(movement.effective_date === null || movement.effective_date >= '1000-01-01');
    if (movement.trade_id === null) continue;
    const key = movement.account_id + ':' + movement.trade_id;
    const revision = movement.trade_revision;
    check(revision !== null && revision > (lastRevision.get(key) ?? 0));
    lastRevision.set(key, revision);
  }
  function required(record:Record<string,unknown>, names:string[]) {
    for (const name of names) check(typeof record[name] === 'string' && record[name].trim());
  }
  for (const version of data.strategy_versions) required(version,['name']);
  const settings = ['instrument','higher_timeframe','lower_timeframe'];
  for (const template of data.trade_templates) required(template,['name','session_name',...settings]);
  for (const project of data.backtesting_projects) {
    required(project,['name']);
    required(project.defaults,settings);
    for (const key of ['date_from','date_to']) {
      const date = project.defaults[key];
      check(date === null || String(date) >= '1000-01-01');
    }
  }
  const ranks = new Map<string, number>();
  const used = new Set<string>();
  for (const r of data.strategy_version_rules) {
    required(r,['name']);
    const k = r.strategy_id + ':' + r.version;
    check(r.position === (ranks.get(k) ?? 0) + 1);
    ranks.set(k,r.position);
    used.add(r.strategy_id + ':' + r.rule_id);
  }
  check(used.size === data.strategy_rules.length);
  let prior: Record<string,unknown> | undefined;
  const lifecycle = new Set(['revision','updated_at','deleted_at','settlement_enabled','account_current_balance','account']);
  const settlements = new Map(data.trade_settlements.map(row => [row.trade_id,row]));
  for (const {snapshot:s,operation,trade_id,revision} of data.trade_revisions) {
    required(s,['account','strategy','session_name','outcome_label',...settings]);
    // The immutable activation revision of a legacy trade precedes its explicit posting.
    if (s.settlement_enabled !== undefined) {
      const settlement = settlements.get(trade_id);
      check(s.settlement_enabled === (!!settlement &&
        (settlement.mode === 'automatic' || revision > settlement.activated_revision)));
    }
    check((s.duration_days as number) <= 999999 && (s.trade_date as string) >= '1000-01-01');
    for (const name of ['entry_at','exit_at']) {
      if (s[name] !== null) check(String(s[name]) >= '1000-01-01' && /:00(?:Z|\+00:00)$/.test(String(s[name])));
    }
    if (s.entry_at && s.exit_at) {
      const minutes = (s.duration_days as number)*1440 + (s.duration_hours as number)*60 + (s.duration_minutes as number);
      check(Date.parse(String(s.exit_at)) - Date.parse(String(s.entry_at)) === minutes*60000);
    }
    for (const field of ['entry_price','stop_price']) {
      const price = s[field];
      if (typeof price === 'string') check(!price.startsWith('-') && /[1-9]/.test(price));
    }
    if (operation !== 'created') {
      check(prior && prior.created_at === s.created_at);
      if (operation !== 'edited') {
        for (const k of Object.keys(s)) {
          if (lifecycle.has(k)) continue;
          check(isDeepStrictEqual(prior[k] ?? null, s[k]));
        }
      }
    }
    prior = s;
  }
}
