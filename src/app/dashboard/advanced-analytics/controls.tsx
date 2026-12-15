import Link from 'next/link';
import { advancedHref, advancedModes, advancedPath, advancedSearch, combinedDimensions, heatMetrics, pickerPageSize,
  strategyDimension, type AdvancedQuery } from '@/lib/analytics/advanced-query';
import type { DashboardQuery } from '@/lib/analytics/dashboard-query';
import { labSorts } from '@/lib/analytics/lab-query';
import styles from './workspace.module.css';

export type Context = { scope: DashboardQuery; query: AdvancedQuery };

export function Hidden({ scope, query, omit }: Context & { omit: readonly string[] }) {
  return [...advancedSearch(scope, query)].filter(([key]) => !omit.includes(key)).map(([key, value]) =>
    <input key={key + ':' + value} type="hidden" name={key} value={value} />);
}

export function Controls({ scope, query, picker }: Context & { picker: {
  rows: readonly { id: string; name: string; version: number }[]; total: number; selectedElsewhere: readonly string[];
} }) {
  const modes = advancedModes(query.view);
  return <form action={advancedPath} method="get" className={'panel ' + styles.block} aria-label="Group and ranking controls">
    <Hidden scope={scope} query={query} omit={['mode', 'rank', 'min', 'warning', 'order', 'dim', 'rule', 'match',
      'group', 'gpage', 'tpage', 'heat', 'hpage', 'lpage']} />
    <div className={styles.controls}>
      {modes && <label>Group by <select name="mode" defaultValue={query.mode}>
        {Object.entries(modes).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
      </select></label>}
      <label>Rank by <select name="rank" defaultValue={query.sort}>
        {Object.entries(labSorts).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
      </select></label>
      <label>Order <select name="order" defaultValue={query.order}>
        <option value="desc">Descending</option><option value="asc">Ascending</option>
      </select></label>
      <label>Minimum group sample <input name="min" type="number" min={0} max={20000} defaultValue={query.min} required /></label>
      <label>Sample warning threshold <input name="warning" type="number" min={1} max={20000} defaultValue={query.warning} required /></label>
      {query.view === 'timeframes' && <label>Heatmap metric <select name="heat" defaultValue={query.heat}>
        {Object.entries(heatMetrics).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
      </select></label>}
    </div>
    {query.view === 'combined' && <>
      <fieldset className={styles.controls}><legend>Choose up to three dimensions</legend>
        {[0, 1, 2].map((index) => <label key={index}>Dimension {index + 1}
          <select name="dim" defaultValue={query.dimensions[index] ?? ''} required={!index}>
            <option value="">None</option>
            {Object.entries(combinedDimensions).map(([key, title]) =>
              <option key={key} value={key} disabled={!scope.values.strategy && strategyDimension(key as keyof typeof combinedDimensions)}>{title}</option>)}
          </select></label>)}
      </fieldset>
      {scope.values.strategy ? <details open={Boolean(query.match) || query.rulePage > 1}>
        <summary>Filter by selected strategy rules</summary>
        <p>Empty Exact matches positions with no selected rules. Empty Contains matches the full scope. Apply settings to save selections before changing rule pages.</p>
        <label>Rule match <select name="match" defaultValue={query.match ?? ''}>
          <option value="">All rule selections</option><option value="exact">Exact</option><option value="contains">Contains</option>
        </select></label>
        {picker.selectedElsewhere.map((id) => <input key={id} type="hidden" name="rule" value={id} />)}
        <fieldset className={styles.choices}><legend>Historical rule choices</legend>
          {picker.rows.map((rule) => <label key={rule.id}><input type="checkbox" name="rule" value={rule.id}
            defaultChecked={query.ruleIds.includes(rule.id)} /> {rule.name} · V{rule.version}</label>)}
          {!picker.rows.length && <span className="muted">No historical rule definitions on this page.</span>}
        </fieldset>
        {picker.selectedElsewhere.length > 0 && <p>{picker.selectedElsewhere.length} rules selected on other pages.</p>}
        <Pages label="Historical rule pages" page={query.rulePage} total={picker.total} size={pickerPageSize}
          href={(page) => advancedHref(scope, query, { rulePage: page })} />
        {query.match && <Link prefetch={false} href={advancedHref(scope, query, { match: undefined, ruleIds: [], groupPage: 1 })}>
          Clear rule filter
        </Link>}
      </details> : <p className="muted">Select a strategy in the trade filters to use rule and version dimensions.</p>}
    </>}
    <button type="submit">Apply analysis settings</button>
  </form>;
}

export function Pages({ label, page, total, size, href }: {
  label: string; page: number; total: number; size: number; href: (page: number) => string;
}) {
  const max = Math.max(1, Math.ceil(total / size));
  if (page === 1 && max === 1) return null;
  return <nav className="strategy-toolbar" aria-label={label}>
    {page > 1 && <Link prefetch={false} href={href(Math.min(max, page - 1))}>Previous page</Link>}
    <span>Page {page} of {max}</span>
    {page < max && <Link prefetch={false} href={href(page + 1)}>Next page</Link>}
  </nav>;
}
