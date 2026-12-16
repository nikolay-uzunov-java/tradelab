import Link from 'next/link';
import { journalSorts, type readJournalQuery } from '@/lib/journal-query';
import { journalPath, type TradeOptions } from '@/lib/trades';

const textFilters = [
  ['instrument', 'Instrument', 80],
  ['session', 'Trading session', 80], ['htf', 'Higher timeframe', 40], ['ltf', 'Lower timeframe', 40],
] as const;
const decimalFilters = [
  ['rrMin', 'Minimum planned RR'], ['rrMax', 'Maximum planned RR'],
  ['pnlMin', 'Minimum net P&L'], ['pnlMax', 'Maximum net P&L'],
] as const;

export function JournalFilters({ query, options, action = journalPath, fixedAccount, hidden = [], reset = action }: {
  query: ReturnType<typeof readJournalQuery>; options: TradeOptions | null;
  action?: string; fixedAccount?: string; hidden?: readonly (readonly [string, string])[]; reset?: string;
}) {
  const { values, sort, order } = query;
  return (
    <form action={action} method="get" className="panel form-grid mb-4" aria-label="Filter trades">
      {hidden.map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
      <label>Search instrument, strategy name or notes
        <input name="q" defaultValue={values.q} maxLength={160} type="search" />
      </label>
      <details open={Object.keys(values).some((key) => key !== 'q' && key !== 'state') || sort !== 'date' || order !== 'desc'}>
        <summary className="cursor-pointer">Filters and sorting</summary>
        <div className="journal-fields mt-3">
          {textFilters.map(([name, label, maxLength]) =>
            <label key={name}>{label}<input name={name} defaultValue={values[name]} maxLength={maxLength} /></label>)}
          {!fixedAccount && <label>Account<select name="account" defaultValue={values.account ?? ''}>
            <option value="">All accounts</option>
            {options?.accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </select></label>}
          <label>Strategy<select name="strategy" defaultValue={values.strategy ?? ''}>
            <option value="">All strategies</option>
            {options?.strategies.map((strategy) => <option key={strategy.id} value={strategy.id}>
              {strategy.name}{strategy.archived ? ' (archived)' : ''}
            </option>)}
          </select></label>
          <label>Strategy version <input name="version" type="number" min={1} max={2147483647} defaultValue={values.version} /></label>
          <label>Direction<select name="direction" defaultValue={values.direction ?? ''}>
            <option value="">Any direction</option><option value="long">Long</option><option value="short">Short</option>
          </select></label>
          <label>Computed result<select name="result" defaultValue={values.result ?? ''}>
            <option value="">Any result</option><option value="win">Win</option><option value="loss">Loss</option><option value="even">Break Even</option>
          </select></label>
          {decimalFilters.map(([name, label]) => <label key={name}>{label}<input name={name} inputMode="decimal" maxLength={40} defaultValue={values[name]} /></label>)}
          <label>From trade date <input name="from" type="date" defaultValue={values.from} /></label>
          <label>To trade date <input name="to" type="date" defaultValue={values.to} /></label>
          <label>Trade status<select name="state" defaultValue={values.state ?? 'active'}>
            <option value="active">Active trades</option><option value="deleted">Deleted trades</option>
          </select></label>
          <label>Sort by<select name="sort" defaultValue={sort}>
            {Object.entries(journalSorts).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <label>Sort direction<select name="order" defaultValue={order}>
            <option value="desc">Descending</option><option value="asc">Ascending</option>
          </select></label>
        </div>
      </details>
      <div className="strategy-toolbar">
        <button type="submit">Apply filters</button>
        <Link href={reset}>Reset filters</Link>
      </div>
    </form>
  );
}
