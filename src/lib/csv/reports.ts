import { decodeAccount, decodeJournal, type AccountWire, type JournalWire } from '../analytics/compact';
import { partitionJournal, sampleInfo } from '../analytics/groups';
import { tradingMetrics } from '../analytics/metrics';
import { isTradingMovement, realizedAccount, retrospectiveJournal } from '../analytics/series';
import type { AnalyticsTrade, Metric } from '../analytics/types';
import type { BackupData } from '../backup/schema';
import type { LedgerMovement } from '../ledger';
import { csv, CsvLimit, numeric as n, type Cell } from './format';
import type { CsvQuery } from './query';

type Position = BackupData['trades'][number] & {
  strategy: string;
  exits: BackupData['trade_exits'];
  rules: { id:string; name:string }[];
};
type TradeRow = { position:Position; account:string; account_type:string; project:string|null; settled:boolean };
type LedgerRow = LedgerMovement & {
  account_id:string; account:string; account_type:string; project:string|null; initial_balance:string; current_balance:string;
};
type Research = { journal:JournalWire; scope:string };
type Workspace = {
  id:string; name:string; project:string|null; state:string|null; strategy_id:string|null; strategy:string|null;
  strategy_version:number|null; initial_balance:string; current_balance:string; risk_mode:string|null; risk_value:string|null;
  journal:JournalWire; ledger:AccountWire;
};

const columns = (names:string) => names.trim().split(/\s+/);
const targetHeaders = [1,2].flatMap(i=>columns('allocation_pct price planned_rr outcome realized_r').map(k=>'tp'+i+'_'+k));
const journalHeader = [...columns(`trade_id revision state account_id account account_type project trade_date instrument direction session
  strategy_id strategy strategy_version htf ltf entry_price stop_loss_price risk_mode risk_usd risk_pct
  balance_before_usd planned_rr`),...targetHeaders,...columns(`gross_r net_r gross_pnl_usd fees_usd commissions_usd net_pnl_usd
  return_pct balance_after_usd duration_minutes entry_at_utc exit_at_utc settlement outcome_label selected_rules_json notes`)];

// An older revision may have been serialized in a non-UTC database session.
// Offset conversion changes the date/time only. Keep the original fractional precision.
export function utcTimestamp(value: string | null) {
  if (value == null) return null;
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(\.\d{1,6})?(Z|[+-]\d\d:\d\d)$/.exec(value);
  if (!match) throw Error('Invalid timestamp');
  return new Date(match[1]+match[3]).toISOString().slice(0,19)+(match[2]??'')+'Z';
}

function* positions(rows:TradeRow[]) {
  for (const {position:t,account,account_type,project,settled} of rows) {
    const fixed = t.fixed_risk_amount != null;
    const targets = [0,1].flatMap(i=>{
      const e = t.exits[i];
      return [n(e?.allocation_pct),n(e?.take_profit_price),n(e?.planned_rr),e?.outcome,n(e?.realized_r)];
    });
    yield [t.id,t.revision,t.deleted_at?'deleted':'active',t.account_id,account,account_type,project,t.trade_date,
      t.instrument,t.direction,t.session_name,t.strategy_id,t.strategy,t.strategy_version,t.higher_timeframe,
      t.lower_timeframe,n(t.entry_price),n(t.stop_price),fixed?'fixed':'percentage',n(t.risk_amount),
      fixed?null:n(t.risk_pct),n(t.balance_before),n(t.planned_rr),...targets,n(t.gross_r),n(t.net_r),n(t.gross_pnl),
      n(t.fees),n(t.commissions),n(t.net_pnl),n(t.return_pct),n(t.balance_after),
      (t.duration_days*24+t.duration_hours)*60+t.duration_minutes,utcTimestamp(t.entry_at),utcTimestamp(t.exit_at),
      settled?'settled':'legacy_unsettled',t.outcome_label,JSON.stringify(t.rules.map(({id,name})=>({id,name}))),t.notes];
  }
}

const ledgerHeader = columns(`account_id account account_type project initial_balance_usd current_balance_usd sequence movement_id
  posted_at_utc effective_date movement_type opening_usd deposit_usd withdrawal_usd trading_pnl_usd adjustment_usd
  migration_adjustment_usd amount_usd balance_before_usd balance_after_usd trade_id trade_revision reason`);
function* movements(rows:LedgerRow[]) {
  for (const m of rows) {
    const amount = n(m.amount);
    const bucket = (type:LedgerMovement['movement_type']) => m.movement_type===type?amount:null;
    yield [m.account_id,m.account,m.account_type,m.project,n(m.initial_balance),n(m.current_balance),n(m.sequence),
      m.id,m.recorded_at,m.effective_date,m.movement_type,bucket('opening'),bucket('deposit'),bucket('withdrawal'),
      isTradingMovement(m.movement_type)?amount:null,bucket('adjustment'),bucket('migration_adjustment'),
      amount,n(m.balance_before),n(m.balance_after),m.trade_id,m.trade_revision,m.reason];
  }
}

const metricHeader = columns(`positions wins losses zero_results win_rate_pct journal_net_pnl_usd positive_net_pnl_usd
  absolute_losing_pnl_usd profit_factor profit_factor_state expectancy_usd expectancy_net_r net_r_sample average_planned_rr
  costs_usd tp1_hit_rate_pct tp1_sample tp2_hit_rate_pct tp2_sample average_duration_minutes low_sample`);
const value = (metric:Metric) => metric.state==='value'?n(metric.value):null;
function metrics(trades:readonly AnalyticsTrade[]):Cell[] {
  const m = tradingMetrics(trades);
  return [m.trades,m.wins,m.losses,m.zero,value(m.winRatePct),n(m.netPnl),n(m.positiveNetPnl),n(m.absoluteNegativeNetPnl),
    value(m.profitFactor),m.profitFactor.state,value(m.usdExpectancy),value(m.netRExpectancy),m.netRExpectancy.eligible,
    value(m.averagePlannedRr),n(m.totalCosts),...m.takeProfitRates.flatMap(t=>[value(t.hitRatePct),t.hitRatePct.eligible]),
    value(m.averageDurationMinutes),sampleInfo(m.trades).lowSample?'yes':'no'];
}

function* strategies({scope,journal}:Research) {
  const snapshot = decodeJournal(journal);
  const groups = partitionJournal(snapshot,'strategy_version');
  for (const v of snapshot.versions) {
    const group = groups.get(JSON.stringify([v.strategy_id,v.version]));
    if (!group) throw Error('Missing historical group');
    yield [scope,v.strategy_id,v.name,v.version,...metrics(group.trades)];
    groups.delete(JSON.stringify(group.key));
  }
  if (groups.size) throw Error('Missing strategy definition');
}

function* days({scope,journal}:Research, from:string, to:string) {
  const dates = new Map<string,AnalyticsTrade[]>();
  for (const trade of decodeJournal(journal).trades) {
    const group = dates.get(trade.trade_date) ?? [];
    group.push(trade);
    dates.set(trade.trade_date,group);
  }
  const end = Date.parse(to);
  const start = Date.parse(from);
  if (!Number.isFinite(end-start) || end<start || (end-start)/86400000>=3660) throw new CsvLimit();
  for (let time=start; time<=end; time+=86400000) {
    const date = new Date(time).toISOString().slice(0,10);
    const trades = dates.get(date) ?? [];
    yield [scope,date,trades.length?'trading':'no_trades',...metrics(trades)];
    dates.delete(date);
  }
  if (dates.size) throw Error('Unexpected date outside calendar scope');
}

const projectHeader = columns(`account_id account project_id project lifecycle default_strategy_id default_strategy default_version
  default_risk_mode default_risk_value initial_balance_usd current_balance_usd posted_pnl_usd adjusted_return_pct
  adjusted_return_state maximum_trading_drawdown_usd trading_recovery_factor maximum_journal_drawdown_usd journal_recovery_factor`);
function* backtests(rows:Workspace[]) {
  for (const w of rows) {
    const journal = decodeJournal(w.journal);
    const account = realizedAccount(decodeAccount(w.ledger));
    if (account.state!=='value' || account.accountType!=='backtesting' || account.accountId!==w.id ||
      journal.trades.some(t=>t.account_type!=='backtesting')) throw Error('Inconsistent workspace');
    const posted = account.tradingPerformance;
    const curve = retrospectiveJournal(journal.trades,journal.use_exit_time);
    yield [w.id,w.name,w.project?w.id:null,w.project,w.state??'standalone',w.strategy_id,w.strategy,w.strategy_version,
      w.risk_mode,n(w.risk_value),n(w.initial_balance),n(w.current_balance),n(posted.pnl),
      posted.adjusted.state==='value'?n(posted.adjusted.returnPct):null,
      posted.adjusted.state==='value'?'value':posted.adjusted.reason,n(posted.drawdownUsd.maximum.amount),
      value(posted.recovery),n(curve.drawdownUsd.maximum.amount),value(curve.recovery),...metrics(journal.trades)];
  }
}

export function renderReport({kind,args,separator}:CsvQuery, data:unknown) {
  switch (kind) {
    case 'journal': return csv(journalHeader,positions(data as TradeRow[]),separator);
    case 'ledger': return csv(ledgerHeader,movements(data as LedgerRow[]),separator);
    case 'strategy': return csv(['scope','strategy_id','strategy','version',...metricHeader],strategies(data as Research),separator);
    case 'calendar': return csv(['scope','trade_date','day_state',...metricHeader],days(data as Research,
      String(args.p_filters.date_from),String(args.p_filters.date_to)),separator);
    case 'backtesting': return csv([...projectHeader,...metricHeader],backtests(data as Workspace[]),separator);
  }
}
