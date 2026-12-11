import { compareRules, groupJournal, interpretation, sampleInfo } from './groups';
import type { GroupDimension, GroupOptions } from './groups';
import { tradingMetrics } from './metrics';
import { retrospectiveJournal } from './series';
import type { JournalSnapshot } from './types';

/** A single snapshot can serve multiple view models without re-querying the database. */
export function journalAnalytics(snapshot: JournalSnapshot, lowSampleThreshold = 30) {
  if (!Number.isSafeInteger(lowSampleThreshold) || lowSampleThreshold < 1) {
    throw new RangeError('Choose a positive analytics sample threshold.');
  }
  return {
    accountTypes: snapshot.account_types,
    sample: sampleInfo(snapshot.trades.length, lowSampleThreshold),
    warnings: interpretation,
    settlement: {
      settled: snapshot.trades.filter((trade) => trade.settled).length,
      legacyUnsettled: snapshot.trades.filter((trade) => !trade.settled).length,
    },
    metrics: tradingMetrics(snapshot.trades),
    journal: retrospectiveJournal(snapshot.trades, snapshot.use_exit_time),
  };
}

export type JournalRequest =
  | { kind: 'summary'; lowSampleThreshold?: number }
  | { kind: 'groups'; dimension: GroupDimension; options?: GroupOptions }
  | { kind: 'rules'; strategyId: string; options?: GroupOptions };

export function calculateJournal(snapshot: JournalSnapshot, request: JournalRequest) {
  switch (request.kind) {
    case 'summary': return { kind: request.kind, report: journalAnalytics(snapshot, request.lowSampleThreshold) };
    case 'groups': return { kind: request.kind, report: groupJournal(snapshot, request.dimension, request.options) };
    case 'rules': return { kind: request.kind, report: compareRules(snapshot, request.strategyId, request.options) };
  }
}