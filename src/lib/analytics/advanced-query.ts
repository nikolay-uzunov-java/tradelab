import type { JournalParams } from '../journal-query';
import { isStrategyId } from '../strategies';
import { dashboardHref, type DashboardQuery } from './dashboard-query';
import { canonicalRules } from './groups';
import { labGroupPageSize, labRuleSelectionLimit, labSorts, labTradePageSize, type LabSort } from './lab-query';

export const advancedPath = '/dashboard/advanced-analytics';
export const advancedViews = {
  overview: 'Overview', timeframes: 'Timeframes', rr: 'Risk/Reward', targets: 'Take Profit',
  duration: 'Duration', sessions: 'Sessions', instruments: 'Instruments',
  direction: 'Direction', combined: 'Combined Analysis',
} as const;
export const combinedDimensions = {
  htf: 'HTF', ltf: 'LTF', timeframes: 'HTF + LTF pair', rule_combination: 'Exact selected rules',
  rule_count: 'Selected rule count', strategy_version: 'Strategy version', instrument: 'Instrument',
  direction: 'Direction', session: 'Session', rr_band: 'Planned RR interval', duration_band: 'Duration interval',
  target_configuration: 'Target configuration',
} as const;
export const heatMetrics = {
  trades: 'Trade count', win: 'Win rate', pnl: 'Net P&L', netr: 'Net R expectancy', profit: 'Profit factor',
} as const satisfies Partial<typeof labSorts>;
export const heatPageSize = 8;
export const pickerPageSize = 40;
const maxTrades = 20000;
export type AdvancedView = keyof typeof advancedViews;
export type CombinedDimension = keyof typeof combinedDimensions;
export type HeatMetric = keyof typeof heatMetrics;

const modes = {
  timeframes: { timeframes: 'HTF + LTF pair', htf: 'Higher timeframe', ltf: 'Lower timeframe' },
  rr: { rr_band: 'Planned RR intervals', planned_rr: 'Exact planned RR', net_band: 'Realized net R intervals' },
  targets: { target_configuration: 'Target configuration', outcomes: 'Recorded exit outcomes' },
} as const;
export function advancedModes(view: AdvancedView) {
  return view === 'timeframes' || view === 'rr' || view === 'targets' ? modes[view] : undefined;
}

export type AdvancedMode = keyof typeof modes.timeframes | keyof typeof modes.rr | keyof typeof modes.targets;
export const strategyDimension = (dim: CombinedDimension) =>
  dim === 'rule_combination' || dim === 'rule_count' || dim === 'strategy_version';

export function readAdvancedQuery(params: JournalParams) {
  function one(key: string) {
    const value = params[key];
    if (Array.isArray(value)) throw new Error('Use one value per analysis control.');
    return value?.trim() || undefined;
  }
  function many(key: string) {
    const value = params[key];
    return (Array.isArray(value) ? value : value ? [value] : []).filter(Boolean);
  }
  function integer(key: string, fallback: number, min: number, max = maxTrades) {
    const raw = one(key);
    if (!raw) return fallback;
    const value = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < min || value > max) {
      throw new Error('Choose a valid sample or page number.');
    }
    return value;
  }
  const view = one('view') ?? 'overview';
  const sort = one('rank') ?? 'trades';
  const order = one('order') ?? 'desc';
  const heat = one('heat') ?? 'trades';
  const match = one('match');
  if (!Object.hasOwn(advancedViews, view) || !Object.hasOwn(labSorts, sort) ||
      !Object.hasOwn(heatMetrics, heat) || (order !== 'asc' && order !== 'desc') ||
      (match && match !== 'exact' && match !== 'contains')) {
    throw new Error('Choose a valid analysis view, metric or ranking.');
  }
  const viewModes = advancedModes(view as AdvancedView);
  const mode = one('mode') ?? (viewModes ? Object.keys(viewModes)[0] : undefined);
  if (mode && (!viewModes || !Object.hasOwn(viewModes, mode))) throw new Error('Choose a valid grouping for this view.');

  const rawDims = many('dim');
  if ((rawDims.length && view !== 'combined') || rawDims.length > 3 ||
      new Set(rawDims).size !== rawDims.length || rawDims.some((dim) => !Object.hasOwn(combinedDimensions, dim)) ||
      (rawDims.includes('timeframes') && (rawDims.includes('htf') || rawDims.includes('ltf'))) ||
      (rawDims.includes('rule_combination') && rawDims.includes('rule_count'))) {
    throw new Error('Choose up to three distinct dimensions without repeating timeframe or rule information.');
  }
  const dimensions = (view === 'combined' && !rawDims.length ? ['instrument', 'direction'] : rawDims) as CombinedDimension[];
  const rawIds = many('rule');
  if (rawIds.length > labRuleSelectionLimit || rawIds.some((id) => !isStrategyId(id)) ||
      (rawIds.length > 0 && !match) || ((rawIds.length || match) && view !== 'combined')) {
    throw new Error('Choose up to 100 rule IDs with an Exact or Contains match.');
  }
  const group = one('group');
  if (group && (view === 'overview' || !/^[0-9a-f]{64}$/.test(group))) {
    throw new Error('This position group is unavailable for the selected scope.');
  }
  return {
    view: view as AdvancedView, mode: mode as AdvancedMode | undefined, dimensions,
    sort: sort as LabSort, order, heat: heat as HeatMetric, match: match as 'exact' | 'contains' | undefined,
    ruleIds: canonicalRules(rawIds), min: integer('min', 0, 0), warning: integer('warning', 30, 1),
    group, groupPage: integer('gpage', 1, 1, Math.ceil(maxTrades / labGroupPageSize)),
    tradePage: integer('tpage', 1, 1, Math.ceil(maxTrades / labTradePageSize)),
    htfPage: integer('hpage', 1, 1, Math.ceil(maxTrades / heatPageSize)),
    ltfPage: integer('lpage', 1, 1, Math.ceil(maxTrades / heatPageSize)),
    rulePage: integer('rpage', 1, 1, Math.ceil(maxTrades / pickerPageSize)),
  } as const;
}

export type AdvancedQuery = ReturnType<typeof readAdvancedQuery>;

export function advancedSearch(scope: DashboardQuery, query: AdvancedQuery) {
  const params = new URL(dashboardHref(scope), 'https://example.test').searchParams;
  for (const [key, value] of Object.entries({
    view: query.view, mode: query.mode, rank: query.sort, order: query.order, heat: query.heat,
    min: query.min, warning: query.warning, match: query.match, group: query.group,
    gpage: query.groupPage, tpage: query.tradePage, hpage: query.htfPage, lpage: query.ltfPage,
    rpage: query.view === 'combined' ? query.rulePage : undefined,
  })) if (value !== undefined) params.set(key, String(value));
  for (const dim of query.dimensions) params.append('dim', dim);
  for (const id of query.ruleIds) if (query.match) params.append('rule', id);
  if (query.group && scope.period.date_from && scope.period.date_to) {
    params.set('period', 'custom');
    params.set('from', scope.period.date_from);
    params.set('to', scope.period.date_to);
  }
  return params;
}

export function advancedHref(scope: DashboardQuery, query: AdvancedQuery, updates: Partial<AdvancedQuery> = {}) {
  return advancedPath + '?' + advancedSearch(scope, { ...query, ...updates }).toString();
}
