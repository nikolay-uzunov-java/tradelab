import type { JournalParams } from '../journal-query';
import { isStrategyId } from '../strategies';
import { dashboardHref, type DashboardQuery } from './dashboard-query';
import { canonicalRules } from './groups';

export const labPath = '/dashboard/strategy-lab';
export const labTabs = {
  overview: 'Overview', rules: 'Individual Rules', combinations: 'Rule Combinations',
  count: 'Rule Count', versions: 'Version Comparison',
} as const;
export const labSorts = {
  trades: 'Trade count', pnl: 'Net P&L', win: 'Win rate', profit: 'Profit factor',
  expectancy: 'USD expectancy', netr: 'Net R expectancy', rr: 'Average planned RR',
  returns: 'Average trade return', drawdown: 'Maximum journal drawdown',
} as const;

export const labGroupPageSize = 10;
export const labTradePageSize = 30;
export const labRuleSelectionLimit = 100;
export type LabSort = keyof typeof labSorts;
export type LabTab = keyof typeof labTabs;

export function readLabQuery(params: JournalParams) {
  function one(key: string) {
    const value = params[key];
    if (Array.isArray(value)) throw new Error('Use one value per Strategy Lab control.');
    return value?.trim() || undefined;
  }
  function integer(key: string, fallback: number, min: number, max = 2147483647) {
    const raw = one(key);
    if (!raw) return fallback;
    const value = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < min || value > max) {
      throw new Error('Choose a valid sample, version or page number.');
    }
    return value;
  }

  const tab = one('tab') ?? 'overview';
  const sort = one('rank') ?? 'trades';
  const order = one('order') ?? 'desc';
  const chart = one('chart') ?? 'expectancy';
  const match = one('match');
  if (!Object.hasOwn(labTabs, tab) || !Object.hasOwn(labSorts, sort) || !Object.hasOwn(labSorts, chart) ||
      (order !== 'asc' && order !== 'desc') || (match && match !== 'exact' && match !== 'contains')) {
    throw new Error('Choose a valid Strategy Lab view or ranking.');
  }

  const rawIds = Array.isArray(params.rule) ? params.rule : params.rule ? [params.rule] : [];
  if (rawIds.length > labRuleSelectionLimit || rawIds.some((id) => !isStrategyId(id)) ||
      (rawIds.length > 0 && !match) || ((rawIds.length || match) && tab !== 'combinations')) {
    throw new Error('Choose up to 100 rule IDs for an Exact or Contains match.');
  }
  const group = one('group');
  const side = one('side');
  if (group && (
    tab === 'overview' ||
    (tab === 'rules' && (!isStrategyId(group) || (side !== 'selected' && side !== 'unselected'))) ||
    (tab === 'combinations' && group !== 'matches' && !/^[0-9a-f]{64}$/.test(group)) ||
    ((tab === 'count' || tab === 'versions') && !/^(?:0|[1-9]\d{0,9})$/.test(group)) ||
    (group === 'matches' && !match)
  )) throw new Error('This trade group is unavailable for the selected scope.');
  if (side && (!group || tab !== 'rules')) throw new Error('Choose a valid rule comparison group.');

  const size = integer('size', -1, 0);
  return {
    tab: tab as LabTab, sort: (tab === 'rules' ? 'trades' : sort) as LabSort, order,
    chart: chart as LabSort, min: integer('min', 0, 0, 20000), warning: integer('warning', 30, 1, 20000),
    size: size < 0 ? undefined : size,
    // A trade can have many applicable rules. Only exclusive partitions are bounded by position count.
    groupPage: integer('gpage', 1, 1, tab === 'rules' ? undefined : Math.ceil(20000 / labGroupPageSize)),
    tradePage: integer('tpage', 1, 1, Math.ceil(20000 / labTradePageSize)),
    match: match as 'exact' | 'contains' | undefined, ruleIds: canonicalRules(rawIds),
    group, side: side as 'selected' | 'unselected' | undefined,
    fromVersion: integer('baseVersion', 0, 1) || undefined, toVersion: integer('targetVersion', 0, 1) || undefined,
  } as const;
}

export type LabQuery = ReturnType<typeof readLabQuery>;

export function labSearch(scope: DashboardQuery, query: LabQuery) {
  const params = new URL(dashboardHref(scope), 'https://example.test').searchParams;
  for (const [key, value] of Object.entries({
    tab: query.tab, rank: query.sort, order: query.order, chart: query.chart, min: query.min,
    warning: query.warning, size: query.size, gpage: query.groupPage, tpage: query.tradePage,
    match: query.match, group: query.group, side: query.side,
    baseVersion: query.fromVersion, targetVersion: query.toVersion,
  })) if (value !== undefined) params.set(key, String(value));
  for (const rule of query.ruleIds) if (query.match) params.append('rule', rule);
  return params;
}

export function labHref(scope: DashboardQuery, query: LabQuery, updates: Partial<LabQuery> = {}) {
  const view = { ...query, ...updates };
  const params = labSearch(scope, view);
  if (view.group && scope.period.date_from && scope.period.date_to) {
    params.set('period', 'custom');
    params.set('from', scope.period.date_from);
    params.set('to', scope.period.date_to);
  }
  return labPath + '?' + params.toString();
}
