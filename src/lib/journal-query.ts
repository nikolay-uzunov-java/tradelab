import { decimal } from './finance';
import { isStrategyId, strategyNumber, strategyOffset } from './strategies';
import { tradePageSize } from './trades';

export const journalSorts = {
  date: 'Trade date', created: 'Creation date', pnl: 'Net P&L', return: 'Percentage return',
  rr: 'Planned RR', r: 'Net realized R', duration: 'Duration',
} as const;

export type JournalParams = Record<string, string | string[] | undefined>;
const textFields = { q: 160, instrument: 80, session: 80, htf: 40, ltf: 40 } as const;

export function readJournalQuery(params: JournalParams) {
  const values: Record<string, string> = {};
  const filters: Record<string, string> = {};

  function read(key: string) {
    const value = params[key];
    if (Array.isArray(value)) throw new Error('Use one value per journal filter.');
    return value?.trim() || null;
  }

  function store(key: string, value: string) {
    values[key] = value;
    filters[key] = value;
  }

  for (const [key, limit] of Object.entries(textFields)) {
    const value = read(key);
    if (!value) continue;
    if ([...value].length > limit || value.includes('\0')) throw new Error('A text filter is too long or contains invalid characters.');
    store(key, value);
  }
  for (const key of ['account', 'strategy']) {
    const value = read(key);
    if (!value) continue;
    if (!isStrategyId(value)) throw new Error('Choose a valid account or strategy.');
    store(key, value);
  }
  const version = read('version');
  if (version) {
    if (!strategyNumber(version)) throw new Error('Enter a positive strategy version.');
    store('version', version);
  }

  for (const [key, options] of Object.entries({
    state: ['active', 'deleted'], direction: ['long', 'short'], result: ['win', 'loss', 'even'],
  })) {
    const value = read(key);
    if (!value) continue;
    if (!options.includes(value)) throw new Error('Choose a valid journal filter.');
    store(key, value);
  }

  for (const key of ['rrMin', 'rrMax', 'pnlMin', 'pnlMax']) {
    const value = read(key);
    if (!value) continue;
    try {
      const parsed = decimal(value);
      if (key.startsWith('rr') && parsed.lt(0)) throw new Error();
      store(key, parsed.toFixed());
    } catch {
      throw new Error('Enter valid decimal bounds for planned RR and net P&L.');
    }
  }
  for (const [min, max] of [['rrMin', 'rrMax'], ['pnlMin', 'pnlMax']]) {
    if (filters[min] && filters[max] && decimal(filters[min]).gt(filters[max])) {
      throw new Error('A minimum cannot be greater than its maximum.');
    }
  }

  for (const key of ['from', 'to']) {
    const value = read(key);
    if (!value) continue;
    const date = new Date(value + 'T00:00:00Z');
    if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      throw new Error('Enter a valid trade date range.');
    }
    store(key, value);
  }
  if (filters.from && filters.to && filters.from > filters.to) throw new Error('The start date must be on or before the end date.');

  const sort = read('sort') ?? 'date';
  const order = read('order') ?? 'desc';
  const requestedPage = read('page');
  if (!Object.hasOwn(journalSorts, sort) || !['asc', 'desc'].includes(order)) throw new Error('Choose a valid sort order.');
  if (requestedPage && (!strategyNumber(requestedPage) || Number(requestedPage) > Math.floor(2147483647 / tradePageSize))) {
    throw new Error('Enter a valid page number.');
  }
  const { page, offset } = strategyOffset(requestedPage);
  const pagination = new URLSearchParams({ ...values, sort, order }).toString();
  return { page, offset, filters, values, sort, order, pagination, deleted: filters.state === 'deleted' };
}
