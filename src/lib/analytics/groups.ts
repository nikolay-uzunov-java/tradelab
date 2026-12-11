import { number, tradingMetrics } from './metrics';
import type { AnalyticsTrade, HistoricalVersion, JournalSnapshot } from './types';

export type GroupDimension =
  | 'strategy' | 'strategy_version' | 'rule_count' | 'rule_combination'
  | 'instrument' | 'direction' | 'session' | 'htf' | 'ltf' | 'timeframes'
  | 'planned_rr' | 'duration' | 'target_configuration';

export type GroupOptions = { offset?: number; limit?: number; lowSampleThreshold?: number };

function settings({ offset = 0, limit = 25, lowSampleThreshold = 30 }: GroupOptions) {
  if (!Number.isSafeInteger(offset) || offset < 0 ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
      !Number.isSafeInteger(lowSampleThreshold) || lowSampleThreshold < 1) {
    throw new RangeError('Choose valid analytics group paging and sample options.');
  }
  return { offset, limit, lowSampleThreshold };
}

export const interpretation = [
  'Historical performance does not guarantee future results.',
  'Selection bias and overfitting can distort these comparisons.',
  'Groups across dimensions and individual rule selections can overlap.',
  'A rule association does not establish a causal effect.',
  'Version changes can alter the interpretation of a stable rule.',
] as const;

export function sampleInfo(eligible: number, threshold = 30) {
  return { eligible, lowSampleThreshold: threshold, lowSample: eligible < threshold };
}

const trimLabel = (label: string) => label.replace(/^ +| +$/g, '');
export const normalizeLabel = (label: string) => trimLabel(label).replace(/[A-Z]/g, (letter) => letter.toLowerCase());

export function canonicalRules(ids: readonly string[]) {
  return [...new Set(ids.map((id) => id.toLowerCase()))].sort();
}

function values(trade: AnalyticsTrade, dimension: GroupDimension): readonly (string | number)[] {
  switch (dimension) {
    case 'strategy': return [trade.strategy_id];
    case 'strategy_version': return [trade.strategy_id, trade.strategy_version];
    case 'rule_count': return [trade.strategy_id, canonicalRules(trade.rule_ids).length];
    case 'rule_combination': return [trade.strategy_id, ...canonicalRules(trade.rule_ids)];
    case 'instrument': return [normalizeLabel(trade.instrument)];
    case 'direction': return [trade.direction];
    case 'session': return [normalizeLabel(trade.session_name)];
    case 'htf': return [trimLabel(trade.higher_timeframe)];
    case 'ltf': return [trimLabel(trade.lower_timeframe)];
    case 'timeframes': return [trimLabel(trade.higher_timeframe), trimLabel(trade.lower_timeframe)];
    case 'planned_rr': return [number(trade.planned_rr).toFixed()];
    case 'duration': return [trade.duration_minutes];
    case 'target_configuration': return [trade.targets.length > 1 ? 'multiple' : 'single'];
  }
}

function summarize(trades: readonly AnalyticsTrade[], threshold: number) {
  return {
    ...sampleInfo(trades.length, threshold), metrics: tradingMetrics(trades),
    accountTypes: [...new Set(trades.map((trade) => trade.account_type))].sort(),
  };
}

export function groupJournal(snapshot: JournalSnapshot, dimension: GroupDimension,
  options: GroupOptions & { sort?: 'eligible' } = {}) {
  const { offset, limit, lowSampleThreshold } = settings(options);
  const groups = new Map<string, { key: ReturnType<typeof values>; trades: AnalyticsTrade[] }>();
  for (const trade of snapshot.trades) {
    const key = values(trade, dimension);
    const identity = JSON.stringify(key);
    const group = groups.get(identity);
    if (group) group.trades.push(trade);
    else groups.set(identity, { key, trades: [trade] });
  }
  const keys = [...groups.keys()].sort();
  if (options.sort === 'eligible') {
    keys.sort((a, b) => groups.get(b)!.trades.length - groups.get(a)!.trades.length);
  }
  return {
    dimension, totalGroups: keys.length, eligible: snapshot.trades.length, excluded: 0,
    accountTypes: snapshot.account_types, warnings: interpretation,
    groups: keys.slice(offset, offset + limit).map((id) => {
      const group = groups.get(id)!;
      return { key: group.key, excluded: 0, ...summarize(group.trades, lowSampleThreshold) };
    }),
  };
}

type RuleDefinition = HistoricalVersion['rules'][number];

export function compareRules(snapshot: JournalSnapshot, strategyId: string, options: GroupOptions = {}) {
  const { offset, limit, lowSampleThreshold } = settings(options);
  const versions = new Map<number, Map<string, RuleDefinition>>();
  const histories = new Map<string, { version: number; definition: RuleDefinition }[]>();
  for (const version of snapshot.versions) {
    if (version.strategy_id !== strategyId) continue;
    const definitions = new Map<string, RuleDefinition>();
    for (const rule of version.rules) {
      definitions.set(rule.id, rule);
      const entry = { version: version.version, definition: rule };
      const history = histories.get(rule.id);
      if (history) history.push(entry);
      else histories.set(rule.id, [entry]);
    }
    versions.set(version.version, definitions);
  }

  const trades = snapshot.trades.filter((trade) => trade.strategy_id === strategyId);
  const ids = [...histories.keys()].sort();
  return {
    totalGroups: ids.length, eligible: trades.length, excludedOtherStrategies: snapshot.trades.length - trades.length,
    accountTypes: [...new Set(trades.map((trade) => trade.account_type))].sort(),
    warnings: interpretation,
    groups: ids.slice(offset, offset + limit).map((id) => {
      const history = histories.get(id)!.sort((a, b) => a.version - b.version);
      const definitions = new Set(history.map(({ definition }) =>
        JSON.stringify([definition.name.trim(), definition.description?.trim() ?? ''])));
      const selected: AnalyticsTrade[] = [];
      const unselected: AnalyticsTrade[] = [];
      for (const trade of trades) {
        if (!versions.get(trade.strategy_version)?.has(id)) continue;
        (trade.rule_ids.includes(id) ? selected : unselected).push(trade);
      }
      const eligible = selected.length + unselected.length;
      return {
        strategyId, ruleId: id, eligible, excludedMissingRule: trades.length - eligible,
        definitionChanged: definitions.size > 1, definitions: history,
        selected: summarize(selected, lowSampleThreshold), unselected: summarize(unselected, lowSampleThreshold),
      };
    }),
  };
}