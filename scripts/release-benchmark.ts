import { readFileSync } from 'node:fs';
import { decodeAccount, decodeJournal, type CalendarWire, type AccountWire } from '../src/lib/analytics/compact';
import { composeDashboardJournal } from '../src/lib/analytics/dashboard';
import { composeStrategyLab } from '../src/lib/analytics/lab-analysis';
import { readLabQuery } from '../src/lib/analytics/lab-query';
import { composeAdvancedAnalytics } from '../src/lib/analytics/advanced-analysis';
import { readAdvancedQuery } from '../src/lib/analytics/advanced-query';
import { calendarPeriod, calendarReport, type CalendarSnapshot } from '../src/lib/analytics/calendar';
import { realizedAccount } from '../src/lib/analytics/series';
import { dailyBacktesting } from '../src/lib/backtesting';
import type { AccountSnapshot } from '../src/lib/analytics/types';

const wire = JSON.parse(readFileSync(0,'utf8')) as {journal: CalendarWire; ledger: AccountWire};
const journal: CalendarSnapshot = decodeJournal(wire.journal);
const ledger: AccountSnapshot = decodeAccount(wire.ledger);
const n = journal.trades.length;
const strategy = journal.versions[0].strategy_id;
const period = calendarPeriod({ month: '2024-01', day: '2024-01-02' });
const rules = readLabQuery({ tab: 'rules' });
const ranked = readLabQuery({ tab: 'combinations', rank: 'netr' });
const combined = readAdvancedQuery({ view: 'combined', dim: ['rule_combination','htf','ltf'], rank: 'netr' });
const reports = {
  decode: () => [decodeJournal(wire.journal).trades.length, decodeAccount(wire.ledger).movements.length],
  dashboard: () => composeDashboardJournal(journal),
  rules: () => composeStrategyLab(journal,strategy,rules),
  ranking: () => composeStrategyLab(journal,strategy,ranked),
  advanced: () => composeAdvancedAnalytics(journal,combined,{strategy}),
  testingDays: () => dailyBacktesting(journal,0,period.day),
  calendar: () => calendarReport(journal,period),
  ledger: () => realizedAccount(ledger),
};
if (ledger.movements.length !== n * 2.5 || realizedAccount(ledger).state !== 'value') throw Error('Ledger mismatch');
console.log(JSON.stringify({n, movements:ledger.movements.length,groups:new Set(journal.trades.map(t=>t.rule_ids.join())).size}));
for(const [operation, run] of Object.entries(reports)) {
  const times = [];
  let bytes = 0;
  for(let i=0;i<=5;i++){
    const start = performance.now();
    const result = run();
    if(i) times.push(performance.now()-start);
    bytes = Buffer.byteLength(JSON.stringify(result));
  }
  times.sort((a,b)=>a-b);
  console.log(JSON.stringify({n,operation,median:times[2].toFixed(2),p95:(.2*times[3]+.8*times[4]).toFixed(2),
    bytes, processPeakKiB:process.resourceUsage().maxRSS}));
}
