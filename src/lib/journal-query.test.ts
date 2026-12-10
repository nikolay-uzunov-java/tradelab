import { expect, it } from 'vitest';
import { readJournalQuery } from './journal-query';

it('defaults to newest active trades on the first page', () => {
  expect(readJournalQuery({})).toMatchObject({ page: 1, offset: 0, deleted: false, sort: 'date', order: 'desc', filters: {} });
});

it('preserves filters and sort in page links without carrying the current page', () => {
  const result = readJournalQuery({ q: '  ETH & BTC ', state: 'deleted', pnlMin: '-37.500', from: '2026-12-01',
    to: '2026-12-01', sort: 'pnl', order: 'asc', page: '2' });
  expect(result).toMatchObject({ page: 2, offset: 30, filters: { q: 'ETH & BTC', pnlMin: '-37.5' }, deleted: true });
  expect(new URLSearchParams(result.pagination).get('q')).toBe('ETH & BTC');
  expect(new URLSearchParams(result.pagination).has('page')).toBe(false);
});

it.each([
  { sort: 'net_pnl; delete' }, { order: 'other' }, { page: '0' }, { page: '2147483647' },
  { q: ['one', 'two'] }, { account: 'untrusted' }, { version: '-1' }, { result: 'custom' },
  { from: '2026-02-31' }, { from: '2026-12-02', to: '2026-12-01' },
  { rrMin: '-1' }, { pnlMin: 'Infinity' }, { pnlMin: '2', pnlMax: '1' },
] satisfies Parameters<typeof readJournalQuery>[0][])('rejects invalid filters %j', (params) => {
  expect(() => readJournalQuery(params)).toThrow();
});
