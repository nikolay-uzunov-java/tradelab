import { accountTypes } from '../accounts';
import type { JournalParams } from '../journal-query';
import { isStrategyId, strategyNumber } from '../strategies';
import type { AccountType, JournalFilters, JournalScope, Period } from './types';

export const dashboardPath = '/dashboard';
export const periods = {
  all: 'All time', today: 'Today', week: 'Last 7 days', month30: 'Last 30 days',
  month: 'Current month', year: 'Current year', custom: 'Custom date range',
} as const;
export type Preset = keyof typeof periods;

export const settlementOptions = {
  all: 'All active trades', settled: 'Settled', legacy_unsettled: 'Legacy unsettled',
} as const;

export type DashboardAccount = { id: string; name: string; account_type: AccountType; current_balance: string };
export type DashboardStrategy = { id: string; name: string; current_version: number; archived: boolean };
export type DashboardOptions = { accounts: DashboardAccount[]; strategies: DashboardStrategy[] };

function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function validDate(value: string) {
  const date = new Date(value + 'T00:00:00Z');
  return /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.valueOf()) && isoDate(date) === value;
}

export function dashboardPeriod(preset: Preset, from?: string, to?: string, now = new Date()): Period {
  if (preset === 'all') return {};
  if (preset === 'custom') {
    if (!from || !to || !validDate(from) || !validDate(to) || from > to) {
      throw new Error('Choose a valid start and end date in UTC.');
    }
    return { date_from: from, date_to: to };
  }

  const date_to = isoDate(now);
  const start = new Date(date_to + 'T00:00:00Z');
  if (preset === 'week' || preset === 'month30') start.setUTCDate(start.getUTCDate() - (preset === 'week' ? 6 : 29));
  if (preset === 'month' || preset === 'year') start.setUTCDate(1);
  if (preset === 'year') start.setUTCMonth(0);
  return { date_from: isoDate(start), date_to };
}

export function readDashboardQuery(params: JournalParams, options: DashboardOptions, now?: Date) {
  function read(key: string) {
    const value = params[key];
    if (Array.isArray(value)) throw new Error('Use one value per Overview filter.');
    return value?.trim() || undefined;
  }

  const selected = read('account');
  const requestedTypes = Array.isArray(params.types) ? params.types : params.types ? [params.types] : [];
  const types = Object.keys(accountTypes).filter((key) => requestedTypes.includes(key)) as AccountType[];
  if (requestedTypes.length > 4 || types.length !== requestedTypes.length || (selected !== 'types' && types.length)) {
    throw new Error('Choose a valid account scope.');
  }
  const account = selected && selected !== 'types'
    ? options.accounts.find(({ id }) => id === selected)
    : !selected && options.accounts.length === 1 ? options.accounts[0] : undefined;
  if (selected && selected !== 'types' && !account) throw new Error('This account is unavailable.');
  if (selected === 'types' && !types.length) throw new Error('Choose at least one account type.');
  const scope: JournalScope | undefined = account ? { accountId: account.id }
    : types[0] ? { accountTypes: [types[0], ...types.slice(1)] } : undefined;

  const preset = read('period') ?? 'all';
  if (!Object.hasOwn(periods, preset)) throw new Error('Choose a valid date period.');
  const period = dashboardPeriod(preset as Preset, read('from'), read('to'), now);
  const strategyId = read('strategy');
  const strategy = strategyId && isStrategyId(strategyId) ? options.strategies.find(({ id }) => id === strategyId) : undefined;
  const rawVersion = read('version');
  const version = strategyNumber(rawVersion);
  // Published versions are contiguous and immutable within each owned strategy.
  if ((strategyId && !strategy) || (rawVersion && (!strategy || !version || version > strategy.current_version))) {
    throw new Error('This strategy or version is unavailable.');
  }

  const direction = read('direction');
  if (direction !== undefined && direction !== 'long' && direction !== 'short') throw new Error('Choose a valid direction.');
  const settlement = read('settlement') ?? 'all';
  if (settlement !== 'all' && settlement !== 'settled' && settlement !== 'legacy_unsettled') {
    throw new Error('Choose a valid settlement filter.');
  }

  const textFilter = (key: string, limit: number) => {
    const value = read(key);
    if (value && (value.includes('\0') || [...value].length > limit)) throw new Error('One of the text filters is invalid.');
    return value;
  };

  const filters: JournalFilters = {
    ...period, strategy_id: strategy?.id, strategy_version: version ?? undefined, direction, settlement,
    instrument: textFilter('instrument', 80), session: textFilter('session', 80),
    htf: textFilter('htf', 40), ltf: textFilter('ltf', 40),
  };
  const page = read('page');
  const pageNumber = strategyNumber(page) ?? 1;
  if (page && (!strategyNumber(page) || pageNumber > 667)) throw new Error('Choose a valid journal page.');

  const values = {
    account: account?.id ?? selected ?? '', types, preset: preset as Preset, from: period.date_from, to: period.date_to,
    strategy: strategy?.id, version: version ?? undefined, direction, settlement,
    instrument: filters.instrument, session: filters.session, htf: filters.htf, ltf: filters.ltf,
  } as const;
  const tradeFilters = Boolean(strategy || direction || settlement !== 'all' ||
    filters.instrument || filters.session || filters.htf || filters.ltf);

  return { account, scope, filters, period, values, tradeFilters, pageNumber };
}

export type DashboardQuery = ReturnType<typeof readDashboardQuery>;

export function dashboardHref(query: DashboardQuery, options: { journal?: boolean; page?: number; strategy?: string } = {}) {
  const v = query.values;
  const params = new URLSearchParams();
  if (options.journal) params.set('overview', '1');
  if (v.account) params.set('account', v.account);
  for (const type of v.types) params.append('types', type);
  const preset = options.journal && v.from ? 'custom' : v.preset;
  params.set('period', preset);
  if (preset === 'custom' && v.from && v.to) {
    params.set('from', v.from);
    params.set('to', v.to);
  }
  for (const [key, value] of Object.entries({
    strategy: options.strategy ?? v.strategy, version: v.strategy === (options.strategy ?? v.strategy) ? v.version : undefined,
    instrument: v.instrument, direction: v.direction, session: v.session, settlement: v.settlement,
    htf: v.htf, ltf: v.ltf, page: options.page,
  })) {
    if (value !== undefined) params.set(key, String(value));
  }
  return (options.journal ? dashboardPath + '/journal' : dashboardPath) + '?' + params.toString();
}