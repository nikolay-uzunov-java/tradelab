import { createHash } from 'node:crypto';
import type { AdvancedMode, AdvancedQuery, CombinedDimension } from './advanced-query';
import { heatPageSize, strategyDimension } from './advanced-query';
import { compareTimeframes, durationBand, durationLabels, durationStatistics, netBand, netLabels,
  outcomeLabels, rrBand, rrLabels, targetStatistics } from './advanced-statistics';
import { recentJournalTrades } from './dashboard';
import { journalGroupValues, sampleInfo } from './groups';
import { journalAnalytics } from './journal';
import { labMetrics, matchCombination, rankedMetric, rankObservedGroups, type LabMetrics } from './lab-analysis';
import { labGroupPageSize, labTradePageSize } from './lab-query';
import { defined } from './metrics';
import { retrospectiveJournal } from './series';
import type { AnalyticsTrade, JournalSnapshot } from './types';

type Dimension = CombinedDimension | AdvancedMode;
type DimensionValues = ReturnType<typeof journalGroupValues>;
type Partition = { identity: string; key: DimensionValues[]; trades: AnalyticsTrade[] };
export class AdvancedSelectionError extends Error {}

function dimensionsFor(query: AdvancedQuery): readonly Dimension[] {
  switch (query.view) {
    case 'overview': return [];
    case 'timeframes': return [query.mode ?? 'timeframes'];
    case 'rr': return [query.mode ?? 'rr_band'];
    case 'targets': return [query.mode ?? 'target_configuration'];
    case 'duration': return ['duration_band'];
    case 'sessions': return ['session'];
    case 'instruments': return ['instrument'];
    case 'direction': return ['direction'];
    case 'combined': return query.dimensions;
  }
}

function valuesFor(trade: AnalyticsTrade, dim: Dimension): DimensionValues {
  switch (dim) {
    case 'rr_band': return [rrBand(trade.planned_rr)];
    case 'duration_band': return [durationBand(trade.duration_minutes)];
    case 'net_band': return [netBand(trade.net_r)];
    case 'outcomes':
      return [...trade.targets].sort((a, b) => a.position - b.position).map(({ position, outcome }) => position + ' ' + outcomeLabels[outcome]);
    default: return journalGroupValues(trade, dim);
  }
}

const identityFor = (dims: readonly Dimension[], key: readonly DimensionValues[]) => JSON.stringify([dims, key]);
const groupId = (identity: string) => createHash('sha256').update(identity).digest('hex');

function partition(trades: readonly AnalyticsTrade[], dims: readonly Dimension[]) {
  const groups = new Map<string, Partition>();
  for (const trade of trades) {
    const key = dims.map((dim) => valuesFor(trade, dim));
    const identity = identityFor(dims, key);
    const group = groups.get(identity);
    if (group) group.trades.push(trade);
    else groups.set(identity, { key, identity, trades: [trade] });
  }
  return groups;
}

function groupLabels(dims: readonly Dimension[], group: Partition, snapshot: JournalSnapshot) {
  const trade = group.trades[0];
  const versionSet = dims.some((dim) => strategyDimension(dim as CombinedDimension))
    ? new Set(group.trades.map((row) => row.strategy_version)) : new Set<number>();
  const history = dims.includes('rule_combination') || dims.includes('strategy_version')
    ? snapshot.versions.filter((version) => version.strategy_id === trade.strategy_id && versionSet.has(version.version)) : [];
  let changed = false;
  const labels = dims.map((dim, index) => {
    const key = group.key[index];
    switch (dim) {
      case 'timeframes': return key.join(' + ');
      case 'planned_rr': return key[0] + ' RR';
      case 'rr_band': return rrLabels[Number(key[0])];
      case 'duration_band': return durationLabels[Number(key[0])];
      case 'net_band': return netLabels[Number(key[0])];
      case 'target_configuration': return key[0] === 'single' ? 'Single target' : 'Multiple targets';
      case 'outcomes': return key.map((item) => 'TP' + item).join(' / ');
      case 'direction': return key[0] === 'long' ? 'Long' : 'Short';
      case 'session': return trade.session_name;
      case 'instrument': return trade.instrument;
      case 'strategy_version': return 'Version ' + key[1] + (history[0] ? ' · ' + history[0].name : '');
      case 'rule_count': return key[1] + ' selected rules';
      case 'rule_combination': {
        const ids = key.slice(1).map(String);
        if (!ids.length) return 'No rules selected';
        const selected = new Set(ids);
        const rules = new Map<string, { name: string; signature: string }>();
        for (const version of history) for (const rule of version.rules) {
          if (!selected.has(rule.id)) continue;
          const signature = JSON.stringify([rule.name.trim(), rule.description?.trim() ?? '']);
          const prior = rules.get(rule.id);
          if (prior && prior.signature !== signature) changed = true;
          rules.set(rule.id, { name: rule.name, signature });
        }
        // Keep the full identity server-side. Large combinations have a compact label.
        const names = ids.slice(0, 6).map((id) => rules.get(id)?.name ?? id);
        return names.join(' + ') + (ids.length > names.length ? ' + ' + (ids.length - names.length) + ' more' : '');
      }
      default: return String(key[0]);
    }
  });
  return { title: labels.join(' · '), changed, versions: [...versionSet].sort((a, b) => a - b) };
}

function heatmap(groups: ReadonlyMap<string, Partition>, query: AdvancedQuery) {
  const htf = new Set<string>(), ltf = new Set<string>();
  for (const group of groups.values()) {
    htf.add(String(group.key[0][0]));
    ltf.add(String(group.key[0][1]));
  }
  const axes = (axis: Set<string>, page: number) => ({
    labels: [...axis].sort(compareTimeframes).slice((page - 1) * heatPageSize, page * heatPageSize),
    total: axis.size,
  });
  const rows = axes(htf, query.htfPage), columns = axes(ltf, query.ltfPage);
  return {
    columns, rows, cells: rows.labels.map((high) => columns.labels.map((low) => {
      const group = groups.get(identityFor(['timeframes'], [[high, low]]));
      if (!group) return null;
      const count = group.trades.length;
      const metric = query.heat === 'trades' ? defined(String(count), count) : rankedMetric(labMetrics(group.trades), query.heat);
      return { id: groupId(group.identity), count, metric };
    })),
  };
}

function groupResult(group: Partition, dims: readonly Dimension[], snapshot: JournalSnapshot, warning: number,
  metrics?: LabMetrics | null, journal?: ReturnType<typeof retrospectiveJournal> | null) {
  const path = journal ?? retrospectiveJournal(group.trades, snapshot.use_exit_time);
  return { id: groupId(group.identity), ...groupLabels(dims, group, snapshot), ...sampleInfo(group.trades.length, warning),
    metrics: metrics ?? labMetrics(group.trades), maxDrawdown: path.drawdownUsd.maximum.amount, recovery: path.recovery };
}

export function composeAdvancedAnalytics(snapshot: JournalSnapshot, query: AdvancedQuery,
  options: { strategy?: string; account?: string; ownedRules?: ReadonlySet<string> } = {}) {
  const dims = dimensionsFor(query);
  const requiresStrategy = dims.some((dim) => strategyDimension(dim as CombinedDimension)) || Boolean(query.match);
  if (requiresStrategy && (!options.strategy || snapshot.trades.some((trade) => trade.strategy_id !== options.strategy) ||
      snapshot.versions.some((version) => version.strategy_id !== options.strategy))) {
    throw new AdvancedSelectionError('Choose an owned strategy for rule or strategy-version analysis.');
  }
  if (query.ruleIds.some((id) => !options.ownedRules?.has(id) &&
      !snapshot.versions.some((version) => version.rules.some((rule) => rule.id === id)))) {
    throw new AdvancedSelectionError('A selected rule is unavailable for this strategy.');
  }
  const match = query.match ? matchCombination(snapshot, query.ruleIds, query.match) : null;
  const trades = match?.matches ?? snapshot.trades;
  const base = {
    accountTypes: snapshot.account_types, ...sampleInfo(trades.length, query.warning),
    scopeCount: snapshot.trades.length,
    matching: match && { reference: match.reference.length, absent: match.excluded, unmatched: match.reference.length - trades.length },
  };
  if (query.view === 'overview') {
    return { ...base, kind: 'overview' as const, baseline: journalAnalytics(snapshot, query.warning) };
  }

  if (query.group) {
    // Match each observed tuple once. Avoid ranking or building complete group reports for a drill-down.
    const identities = new Map<string, boolean>();
    const positions: AnalyticsTrade[] = [];
    let matchedKey: DimensionValues[] = [];
    let matchedIdentity = '';
    for (const trade of trades) {
      const key = dims.map((dim) => valuesFor(trade, dim));
      const identity = identityFor(dims, key);
      let matches = identities.get(identity);
      if (matches === undefined) {
        matches = groupId(identity) === query.group;
        identities.set(identity, matches);
      }
      if (!matches) continue;
      if (!positions.length) {
        matchedKey = key;
        matchedIdentity = identity;
      }
      positions.push(trade);
    }
    if (!positions.length) throw new AdvancedSelectionError('This position group is unavailable for the selected scope.');
    const group = { key: matchedKey, identity: matchedIdentity, trades: positions };
    return {
      ...base, kind: 'trades' as const, group: groupResult(group, dims, snapshot, query.warning),
      trades: recentJournalTrades({ ...snapshot, trades: positions },
        (query.tradePage - 1) * labTradePageSize, labTradePageSize, options.account),
    };
  }

  const groups = partition(trades, dims);
  const qualified = [...groups.values()].filter((group) => group.trades.length >= query.min);
  const ranked = rankObservedGroups(qualified, query, snapshot.use_exit_time);
  const offset = (query.groupPage - 1) * labGroupPageSize;
  const rows = ranked.slice(offset, offset + labGroupPageSize).map(({ group, metrics, journal }) =>
    groupResult(group, dims, snapshot, query.warning, metrics, journal));
  return {
    ...base, kind: 'groups' as const, rows, observedGroups: groups.size, eligibleGroups: ranked.length,
    excludedSmall: groups.size - ranked.length,
    heatmap: query.view === 'timeframes' && query.mode === 'timeframes' ? heatmap(groups, query) : null,
    duration: query.view === 'duration' ? durationStatistics(trades) : null,
    targets: query.view === 'targets' ? targetStatistics(trades) : null,
  };
}

export type AdvancedReport = ReturnType<typeof composeAdvancedAnalytics>;
