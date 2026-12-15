import { createHash } from 'node:crypto';
import { canonicalRules, compareRules, indexRules, partitionJournal, sampleInfo } from './groups';
import { journalAnalytics } from './journal';
import { defined, number, ratio, tradingMetrics } from './metrics';
import { retrospectiveJournal } from './series';
import type { AnalyticsTrade, HistoricalVersion, JournalSnapshot, Metric } from './types';
import { recentJournalTrades } from './dashboard';
import { labGroupPageSize, labTradePageSize, type LabQuery, type LabSort } from './lab-query';

export type LabMetrics = ReturnType<typeof tradingMetrics>;
type History = HistoricalVersion['rules'][number];
export type HistoricalRule = History & { version: number };
export type LabVersion = Omit<HistoricalVersion, 'rules'> & { rules: readonly History[] };

export class LabSelectionError extends Error {}

export function labMetrics(trades: readonly AnalyticsTrade[]) {
  return tradingMetrics(trades, { exactUsdExpectancy: true });
}

export function observedDifference(observed: Metric, reference: Metric) {
  if (observed.state !== 'value' || reference.state !== 'value') return null;
  return { delta: ratio(number(observed.value).minus(reference.value)),
    observed: observed.eligible, reference: reference.eligible };
}

export function matchCombination(snapshot: JournalSnapshot, requested: readonly string[], match: 'exact' | 'contains') {
  const ids = canonicalRules(requested);
  const availability = new Map(snapshot.versions.map((version) => [
    version.version, new Set(version.rules.map((rule) => rule.id)),
  ]));
  const eligibleVersions = new Set([...availability].filter(([, rules]) => ids.every((id) => rules.has(id))).map(([version]) => version));
  const matches: AnalyticsTrade[] = [];
  const reference: AnalyticsTrade[] = [];
  for (const trade of snapshot.trades) {
    if (ids.length && !eligibleVersions.has(trade.strategy_version)) continue;
    reference.push(trade);
    if ((match === 'contains' || trade.rule_ids.length === ids.length) && ids.every((id) => trade.rule_ids.includes(id))) {
      matches.push(trade);
    }
  }
  return { reference, matches, excluded: snapshot.trades.length - reference.length };
}

export function rankedMetric(metrics: LabMetrics, sort: LabSort, drawdown?: string): Metric {
  const n = metrics.trades;
  switch (sort) {
    case 'trades': return defined(String(n), n);
    case 'pnl': return defined(metrics.netPnl, n);
    case 'win': return metrics.winRatePct;
    case 'profit': return metrics.profitFactor;
    case 'expectancy': return metrics.usdExpectancy;
    case 'netr': return metrics.netRExpectancy;
    case 'rr': return metrics.averagePlannedRr;
    case 'returns': return metrics.averageTradeReturnPct;
    case 'drawdown': return drawdown === undefined
      ? { state: 'unavailable', reason: 'drawdown_not_computed', eligible: n } : defined(drawdown, n);
  }
}

/** Missing metrics are last in both directions. The no-loss state is above finite values. */
export function compareRank(left: Metric, right: Metric, order: LabQuery['order']) {
  const missing = { value: 0, unbounded: 0, undefined: 1, unavailable: 2 } as const;
  const presence = missing[left.state] - missing[right.state];
  if (presence) return presence;
  if (missing[left.state]) return 0;
  let difference: number;
  if (left.state === 'value' && right.state === 'value') difference = number(left.value).cmp(right.value);
  else difference = Number(left.state === 'unbounded') - Number(right.state === 'unbounded');
  return order === 'desc' ? -difference : difference;
}

const compareKey = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

export function rankObservedGroups<T extends { identity: string; trades: readonly AnalyticsTrade[] }>(
  groups: readonly T[], query: Pick<LabQuery, 'sort' | 'order'>, useExitTime: boolean,
) {
  return groups.map((group) => {
    const metrics = query.sort === 'trades' || query.sort === 'drawdown' ? null : labMetrics(group.trades);
    const journal = query.sort === 'drawdown' && group.trades.length
      ? retrospectiveJournal(group.trades, useExitTime) : null;
    const ranking = metrics ? rankedMetric(metrics, query.sort) : query.sort === 'trades'
      ? defined(String(group.trades.length), group.trades.length)
      : journal ? defined(journal.drawdownUsd.maximum.amount, group.trades.length)
        : { state: 'undefined' as const, reason: 'no_eligible_denominator', eligible: 0 };
    return { group, metrics, journal, ranking };
  }).sort((a, b) => compareRank(a.ranking, b.ranking, query.order) || compareKey(a.group.identity, b.group.identity));
}
const distinctVersions = (trades: readonly AnalyticsTrade[]) =>
  [...new Set(trades.map((trade) => trade.strategy_version))].sort((a, b) => a - b);

export function definitionDiff(from: LabVersion, to: LabVersion) {
  const previous = new Map(from.rules.map((rule) => [rule.id, rule]));
  const next = new Map(to.rules.map((rule) => [rule.id, rule]));
  return {
    from: from.version, to: to.version,
    added: to.rules.filter((rule) => !previous.has(rule.id)),
    removed: from.rules.filter((rule) => !next.has(rule.id)),
    changed: to.rules.flatMap((rule) => {
      const before = previous.get(rule.id);
      if (!before || (before.name.trim() === rule.name.trim() &&
        (before.description?.trim() ?? '') === (rule.description?.trim() ?? ''))) return [];
      return [{ before, after: rule, renamed: before.name.trim() !== rule.name.trim() }];
    }),
  };
}

function groupId(key: string) {
  return createHash('sha256').update(key).digest('hex');
}

function historiesFor(ids: readonly string[], versions: ReadonlyMap<number, LabVersion>, contributing: readonly number[]) {
  const histories = new Map(ids.map((id) => [id, [] as HistoricalRule[]]));
  for (const version of contributing) {
    for (const rule of versions.get(version)?.rules ?? []) {
      histories.get(rule.id)?.push({ ...rule, version });
    }
  }
  return ids.map((id) => {
    const history = histories.get(id)!;
    const signatures = new Set(history.map((item) => JSON.stringify([item.name.trim(), item.description?.trim() ?? ''])));
    return { id, name: history.at(-1)?.name ?? id, changed: signatures.size > 1, history };
  });
}

function drill(snapshot: JournalSnapshot, positions: readonly AnalyticsTrade[], query: LabQuery, title: string, account?: string) {
  return { title, ...recentJournalTrades({ ...snapshot, trades: positions },
    (query.tradePage - 1) * labTradePageSize, labTradePageSize, account) };
}

export function composeStrategyLab(snapshot: JournalSnapshot, strategy: string, query: LabQuery,
  catalog: readonly LabVersion[] = snapshot.versions, account?: string, ruleCatalog?: ReadonlySet<string>) {
  if (snapshot.trades.some((trade) => trade.strategy_id !== strategy) ||
      snapshot.versions.some((version) => version.strategy_id !== strategy)) {
    throw new LabSelectionError('This snapshot does not match the selected strategy.');
  }
  const versions = new Map(snapshot.versions.map((version) => [version.version, version]));
  const base = {
    accountTypes: snapshot.account_types, contributing: distinctVersions(snapshot.trades),
    ...sampleInfo(snapshot.trades.length, query.warning),
  };
  if (query.tab === 'overview') {
    return { ...base, kind: 'overview' as const, baseline: journalAnalytics(snapshot, query.warning) };
  }

  if (query.tab === 'rules') {
    if (query.group) {
      const rule = indexRules(snapshot, strategy).groups.find(({ ruleId }) => ruleId === query.group);
      if (!rule) throw new LabSelectionError('This rule group is unavailable for the selected scope.');
      const positions = query.side === 'selected' ? rule.selected : rule.unselected();
      const name = rule.definitions.at(-1)!.definition.name;
      return { ...base, kind: 'trades' as const, trades: drill(snapshot, positions, query, name + ' · ' + query.side, account) };
    }
    const rules = compareRules(snapshot, strategy, {
      offset: (query.groupPage - 1) * labGroupPageSize, limit: labGroupPageSize,
      lowSampleThreshold: query.warning, minimum: query.min, eligibleOrder: query.order, exactUsdExpectancy: true,
    });
    return { ...base, kind: 'rules' as const, rules };
  }

  if (query.ruleIds.some((id) => !ruleCatalog?.has(id) && !catalog.some((version) => version.rules.some((rule) => rule.id === id)))) {
    throw new LabSelectionError('A selected rule is unavailable for this strategy.');
  }
  const comparison = query.tab === 'combinations' && query.match && (!query.group || query.group === 'matches')
    ? matchCombination(snapshot, query.ruleIds, query.match) : null;
  if (query.group === 'matches' && comparison) {
    return { ...base, kind: 'trades' as const,
      trades: drill(snapshot, comparison.matches, query, 'Explorer · ' + query.match + ' matches', account) };
  }

  const dimension = query.tab === 'combinations' ? 'rule_combination' : query.tab === 'count' ? 'rule_count' : 'strategy_version';
  const observed = partitionJournal(snapshot, dimension);
  if (query.tab === 'versions') {
    for (const version of catalog) {
      const key = [strategy, version.version];
      const id = JSON.stringify(key);
      if (!observed.has(id)) observed.set(id, { key, trades: [] });
      versions.set(version.version, version);
    }
  }

  const groups = [...observed].map(([key, group]) => ({
    ...group, identity: key, id: dimension === 'rule_combination' ? groupId(key) : String(group.key[1]),
  }));
  function name(group: (typeof groups)[number]) {
    if (dimension === 'rule_count') return group.key[1] + ' selected rules';
    if (dimension === 'strategy_version') return 'Version ' + group.key[1];
    return historiesFor(group.key.slice(1).map(String), versions, distinctVersions(group.trades)).map((rule) => rule.name).join(' + ') || 'No rules selected';
  }
  if (query.group) {
    const group = groups.find(({ id }) => id === query.group);
    if (!group) throw new LabSelectionError('This trade group is unavailable for the selected scope.');
    return { ...base, kind: 'trades' as const, trades: drill(snapshot, group.trades, query, name(group), account) };
  }

  const bySize = query.tab === 'combinations' && query.size !== undefined
    ? groups.filter((group) => group.key.length - 1 === query.size) : groups;
  const qualified = bySize.filter((group) => group.trades.length >= query.min);
  const ranked = rankObservedGroups(qualified, query, snapshot.use_exit_time);
  const offset = (query.groupPage - 1) * labGroupPageSize;
  const rows = ranked.slice(offset, offset + labGroupPageSize).map(({ group, metrics, journal }) => {
    const first = Number(group.key[1]);
    const contributing = distinctVersions(group.trades);
    const rules = dimension === 'rule_combination' ? historiesFor(group.key.slice(1).map(String), versions, contributing) : [];
    const version = dimension === 'strategy_version' ? versions.get(first) : undefined;
    const stats = metrics ?? labMetrics(group.trades);
    const path = journal ?? (group.trades.length ? retrospectiveJournal(group.trades, snapshot.use_exit_time) : null);
    return {
      id: group.id, title: dimension === 'rule_combination' ? rules.map((rule) => rule.name).join(' + ') || 'No rules selected' : name(group),
      version: version && { number: version.version, name: version.name, ruleCount: version.rules.length },
      ruleCount: dimension === 'rule_count' ? first : undefined,
      rules, contributing, availability: dimension === 'rule_count' ? contributing.map((version) => ({
        version, rules: versions.get(version)?.rules.length ?? 0,
      })) : [],
      metrics: stats, maxDrawdown: path?.drawdownUsd.maximum.amount, recovery: path?.recovery,
      ...sampleInfo(group.trades.length, query.warning),
    };
  });

  const requested = query.fromVersion !== undefined || query.toVersion !== undefined;
  const entries = [...versions.values()].sort((a, b) => a.version - b.version);
  const from = versions.get(query.fromVersion ?? entries.at(-2)?.version ?? -1);
  const to = versions.get(query.toVersion ?? entries.at(-1)?.version ?? -1);
  if (query.tab === 'versions' && requested && (!from || !to)) {
    throw new LabSelectionError('One of the requested historical versions is unavailable.');
  }
  return {
    ...base, kind: 'groups' as const, rows, observedGroups: groups.length, excludedSize: groups.length - bySize.length,
    excludedSmall: bySize.length - qualified.length, eligibleGroups: ranked.length,
    explorer: comparison && { excluded: comparison.excluded, observed: labMetrics(comparison.matches), baseline: labMetrics(comparison.reference) },
    versionOptions: query.tab === 'versions' ? entries.map(({ version, name }) => ({ version, name })) : [],
    diff: query.tab === 'versions' && from && to ? definitionDiff(from, to) : null,
    leader: query.sort !== 'trades' && ranked[0] ? { id: ranked[0].group.id, title: name(ranked[0].group), metric: ranked[0].ranking } : null,
  };
}

export type LabReport = ReturnType<typeof composeStrategyLab>;
