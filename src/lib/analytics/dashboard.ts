import { groupJournal } from './groups';
import { journalAnalytics } from './journal';
import type { JournalSnapshot } from './types';

const recentLimit = 8;
const strategyLimit = 8;
export const overviewJournalPageSize = 30;

function key(id: string, version: number) {
  return id + ':' + version;
}

export function recentJournalTrades(snapshot: JournalSnapshot, offset: number, limit: number, accountName?: string) {
  const names = new Map(snapshot.versions.map((version) => [key(version.strategy_id, version.version), version.name]));
  const end = Math.max(0, snapshot.trades.length - offset);
  const start = Math.max(0, end - limit);
  const trades = snapshot.trades.slice(start, end).reverse().map((trade) => ({
    id: trade.id, date: trade.trade_date, instrument: trade.instrument, direction: trade.direction,
    accountType: trade.account_type, accountName, strategyId: trade.strategy_id, version: trade.strategy_version,
    strategy: names.get(key(trade.strategy_id, trade.strategy_version)) ?? 'Strategy version unavailable',
    pnl: trade.net_pnl, netR: trade.net_r,
  }));
  return {
    trades, total: snapshot.trades.length, usedExitTime: snapshot.use_exit_time, hasNext: start > 0,
  };
}

export function composeDashboardJournal(snapshot: JournalSnapshot, accountName?: string) {
  const analytics = journalAnalytics(snapshot);
  const strategies = groupJournal(snapshot, 'strategy', { limit: strategyLimit, sort: 'eligible' });
  const historical = new Map<string, { name: string; version: number; versions: number }>();
  for (const entry of snapshot.versions) {
    const previous = historical.get(entry.strategy_id);
    const latest = previous && previous.version > entry.version ? previous : entry;
    historical.set(entry.strategy_id, { name: latest.name, version: latest.version, versions: (previous?.versions ?? 0) + 1 });
  }
  return {
    ...analytics,
    strategies: {
      total: strategies.totalGroups,
      rows: strategies.groups.map((group) => {
        const id = String(group.key[0]);
        const label = historical.get(id);
        const metrics = group.metrics;
        return {
          id, name: label?.name ?? 'Strategy version unavailable', version: label?.version, versions: label?.versions,
          eligible: group.eligible, lowSample: group.lowSample, winRatePct: metrics.winRatePct,
          netPnl: metrics.netPnl, profitFactor: metrics.profitFactor,
          usdExpectancy: metrics.usdExpectancy, averagePlannedRr: metrics.averagePlannedRr,
        };
      }),
    },
    recent: recentJournalTrades(snapshot, 0, recentLimit, accountName),
  };
}

export type DashboardJournal = ReturnType<typeof composeDashboardJournal>;