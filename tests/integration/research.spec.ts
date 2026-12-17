import { expect, test } from '@playwright/test';
import { decodeAccount, decodeJournal, type CalendarWire, type JournalWire } from '../../src/lib/analytics/compact';
import { composeDashboardJournal } from '../../src/lib/analytics/dashboard';
import { journalAnalytics } from '../../src/lib/analytics/journal';
import { composeAdvancedAnalytics } from '../../src/lib/analytics/advanced-analysis';
import { readAdvancedQuery } from '../../src/lib/analytics/advanced-query';
import { composeStrategyLab, matchCombination } from '../../src/lib/analytics/lab-analysis';
import { readLabQuery } from '../../src/lib/analytics/lab-query';
import { calendarPeriod, calendarReport } from '../../src/lib/analytics/calendar';
import { realizedAccount } from '../../src/lib/analytics/series';
import { dailyBacktesting } from '../../src/lib/backtesting';
import { identity, localClient, provision } from '../support/local';

import { researchFixture } from '../support/research';

test('compact snapshots preserve journal, lab, project, calendar and ledger financial contracts', async () => {
  const client = localClient();
  expect((await client.auth.signInWithPassword(identity('research-owner'))).error).toBeNull();
  const {accounts, strategy, ids} = await researchFixture(client);
  const scope = {p_account:accounts.backtesting};
  const day = '2025-01-03';
  const date = {...scope,p_account_types:null,p_filters:{date_from:'2025-01-01',date_to:'2025-01-31'},p_day:day};
  expect((await client.rpc('set_strategy_archived',{p_id:strategy.id,p_archived:true})).error).toBeNull();
  const raw = await client.rpc('analytics_journal_v2',scope);
  expect(raw.error).toBeNull();
  const snapshot = decodeJournal(raw.data as JournalWire);
  expect(snapshot).toEqual((await client.rpc('analytics_journal_snapshot',scope)).data);
  const calendar = decodeJournal((await client.rpc('calendar_journal_v2',date)).data as CalendarWire);
  expect(calendar).toEqual((await client.rpc('calendar_journal_snapshot',date)).data);
  const account = decodeAccount((await client.rpc('analytics_account_v2',scope)).data);
  expect(account).toEqual((await client.rpc('analytics_account_snapshot',scope)).data);
  expect(realizedAccount(account)).toMatchObject({state:'value',actualBalance:{ending:'1232.00'},
    capitalChanges:{deposits:'100.00',withdrawals:'30.00',manualAdjustments:'-5.00'},tradingPerformance:{pnl:'167.00'}});
  const journal = await client.rpc('search_trades',{p_filters:{account:accounts.backtesting,state:'active'},p_sort:'date',p_desc:true,p_offset:0});
  expect(journal.error).toBeNull();
  expect(journal.data.map((t:{net_pnl:string})=>t.net_pnl).sort()).toEqual(['-50.00','0.00','150.00','20.00','47.00']);
  const lab = composeStrategyLab(snapshot,strategy.id,readLabQuery({}));
  const advanced = composeAdvancedAnalytics(snapshot,readAdvancedQuery({}),{strategy:strategy.id});
  if(lab.kind !== 'overview' || advanced.kind !== 'overview') throw Error('Missing reference population');
  const report = calendarReport(calendar, calendarPeriod({month:'2025-01',day}));
  for(const metrics of [journalAnalytics(snapshot).metrics, composeDashboardJournal(snapshot).metrics,
    lab.baseline.metrics, advanced.baseline.metrics, report.monthly.metrics,report.daily?.metrics,
    dailyBacktesting(snapshot,0,day).selected]) {
    expect(metrics).toMatchObject({ trades:5,wins:3,losses:1,zero:1,netPnl:'167.00',positiveNetPnl:'217.00',
      absoluteNegativeNetPnl:'50.00',winRatePct:{value:'60'},profitFactor:{value:'4.34'},usdExpectancy:{value:'33.40'},
      payoffRatio:{value:'1.4466666666666666666666666666667'},netRExpectancy:{value:'0.668'},averageNetR:{value:'0.668'},
      averageGrossR:{value:'0.68'},averagePlannedRr:{value:'2.6'},averageTradeReturnPct:{value:'3.34'},
      fees:'2.00',commissions:'1.00',averageDurationMinutes:{value:'15'},
      takeProfitRates:[{hits:2,hitRatePct:{eligible:5,value:'40'}},{hits:0,hitRatePct:{eligible:1,value:'0'}}] });
  }
  expect(calendar.details[ids[0]].fixed).toBe(true);
  expect(calendar.details[ids[1]].fixed).toBe(false);
  const other = (await provision('research-stranger')).client;
  const anon = localClient();
  for (const [rpc, args] of [['analytics_account_v2',scope],['analytics_journal_v2',scope],
    ['calendar_journal_v2',date],['analytics_journal_v2',{p_account_types:['backtesting'],p_filters:{strategy_id:strategy.id}}]] as const) {
    expect((await other.rpc(rpc,args)).error?.code).toBe('42501');
    expect((await anon.rpc(rpc,args)).error?.code).toBe('42501');
  }
  expect((await anon.rpc('analytics_options')).error?.code).toBe('42501');
  expect((await other.rpc('analytics_options')).data).toEqual({accounts:[],strategies:[]});
  const types = Object.keys(accounts);
  expect((await other.rpc('analytics_journal_v2',{p_account_types:types})).data).toMatchObject({trades:[],versions:[]});
  const all = decodeJournal((await client.rpc('analytics_journal_v2',{p_account_types:types})).data as JournalWire);
  expect(journalAnalytics(all)).toMatchObject({ settlement:{settled:6,legacyUnsettled:1},
    metrics:{trades:7,netPnl:'367.00'} });
  const legacy = {p_account_types:types,p_filters:{settlement:'legacy_unsettled'}};
  const unposted = decodeJournal((await client.rpc('analytics_journal_v2',legacy)).data as JournalWire);
  expect(journalAnalytics(unposted).metrics).toMatchObject({trades:1,netPnl:'150.00',profitFactor:{state:'unbounded'}});
  const direction = composeAdvancedAnalytics(snapshot, readAdvancedQuery({view:'direction'}));
  const versions = composeStrategyLab(snapshot, strategy.id, readLabQuery({tab:'versions'}));
  if (direction.kind !== 'groups' || versions.kind !== 'groups') throw Error('Missing partition');
  expect(direction.rows.map(row => [row.metrics.trades,row.metrics.netPnl])).toEqual([[3,'197.00'],[2,'-30.00']]);
  expect(versions.rows.map(row => [row.metrics.trades,row.metrics.netPnl])).toEqual([[3,'67.00'],[2,'100.00']]);
  // Selected A+B belongs to both Contains populations. B did not exist in V2.
  expect(matchCombination(snapshot,[strategy.rules[0].id],'contains').matches).toHaveLength(3);
  expect(matchCombination(snapshot,[strategy.rules[1].id],'contains')).toMatchObject({excluded:3,matches:[{id:ids[0]}]});
  for (const [rev, deleted, count, pnl] of [[1,true,4,'120.00'],[2,false,5,'167.00']] as const) {
    expect((await client.rpc('set_trade_deleted',{p_id:ids[2],p_expected:rev,p_deleted:deleted,
      p_request_id:crypto.randomUUID()})).error).toBeNull();
    const refreshed = decodeJournal((await client.rpc('analytics_journal_v2',scope)).data as JournalWire);
    expect(journalAnalytics(refreshed).metrics).toMatchObject({trades:count,netPnl:pnl});
    expect(realizedAccount(decodeAccount((await client.rpc('analytics_account_v2',scope)).data)))
      .toMatchObject({tradingPerformance:{pnl}});
  }
});
