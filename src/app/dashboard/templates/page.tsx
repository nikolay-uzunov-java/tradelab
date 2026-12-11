import Link from 'next/link';
import { requireUser } from '@/lib/supabase/server';
import { templateFilters, templatesPath, type TradeTemplate } from '@/lib/templates';
import type { TradeOptions } from '@/lib/trades';
import { Pagination } from '../strategies/pagination';
import { TemplateSummary } from './template-summary';

export default async function Templates({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const client = await requireUser();
  const query = await searchParams;
  const { page, offset, q, account, strategy, sort } = templateFilters(query);
  const [results, options] = await Promise.all([
    client.rpc('search_trade_templates', { p_query: q, p_account: account || null, p_strategy: strategy || null, p_sort: sort, p_offset: offset }),
    client.rpc('journal_options'),
  ]);
  const rows = (results.data ?? []) as TradeTemplate[];
  const filters = new URLSearchParams({ q, account, strategy, sort });
  const choices = options.data as TradeOptions | null;
  return (
    <>
      <header className="page-heading"><h1>Templates</h1></header>
      <div className="form-grid">
        {query.saved === 'deleted' && <p role="status">Template deleted.</p>}
        <div><Link className="button" href={templatesPath + '/new'}>New template</Link></div>
        <form action={templatesPath} method="get" className="panel form-grid" aria-label="Filter templates">
          <label>Search name, instrument or strategy <input name="q" defaultValue={q} type="search" maxLength={120} /></label>
          <div className="journal-fields">
            <label>Account <select name="account" defaultValue={account}>
              <option value="">All accounts</option>
              {choices?.accounts.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select></label>
            <label>Strategy <select name="strategy" defaultValue={strategy}>
              <option value="">All strategies</option>
              {choices?.strategies.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select></label>
            <label>Sort by <select name="sort" defaultValue={sort}>
              <option value="updated">Recently updated</option><option value="name">Name</option>
            </select></label>
          </div>
          <div className="strategy-toolbar"><button>Apply filters</button><Link href={templatesPath}>Reset filters</Link></div>
        </form>
        {results.error || options.error ? <p role="alert">Templates could not be loaded. Try again.</p> :
          rows.length ? rows.slice(0, 30).map((template) => <TemplateSummary key={template.id} template={template} />) :
            <section className="panel"><h2>{q || account || strategy || page > 1 ? 'No matching templates' : 'No templates yet'}</h2></section>}
        {!results.error && <Pagination page={page} hasNext={rows.length > 30} hrefPrefix={templatesPath + '?' + filters + '&page='} />}
      </div>
    </>
  );
}