import Link from 'next/link';
import { strategyOffset, strategyPageSize, strategyPath } from '@/lib/strategies';
import { listStrategies } from './data';
import { Pagination } from './pagination';

export default async function Strategies({ searchParams }: {
  searchParams: Promise<{ status?: string; page?: string }>;
}) {
  const query = await searchParams;
  const archived = query.status === 'archived';
  const { page, offset } = strategyOffset(query.page);
  const { data, error } = await listStrategies(archived, offset);
  const pagePath = archived ? strategyPath + '?status=archived&' : strategyPath + '?';

  return (
    <>
      <header className="page-heading">
        <h1>Strategy Builder</h1>
        <p className="muted">Define the rules you use to identify a trade setup.</p>
      </header>
      <div className="strategy-toolbar">
        <nav className="strategy-toolbar" aria-label="Strategy status">
          <Link className="button secondary" href={strategyPath} aria-current={archived ? undefined : 'page'}>Active</Link>
          <Link className="button secondary" href={strategyPath + '?status=archived'} aria-current={archived ? 'page' : undefined}>Archived</Link>
        </nav>
        <Link className="button" href={strategyPath + '/new'}>New strategy</Link>
      </div>
      {error ? <p role="alert">Strategies could not be loaded. Try again or verify the database setup.</p> :
        data?.length ? (
          <ul className="strategy-list">
            {data.slice(0, strategyPageSize).map((strategy) => (
              <li className="panel" key={strategy.id}>
                <h2 className="wrap-anywhere"><Link href={strategyPath + '/' + strategy.id}>{strategy.name}</Link></h2>
                <p className="muted">Version {strategy.current_version}</p>
                {strategy.description && <p className="wrap-anywhere whitespace-pre-wrap">{strategy.description}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <section className="panel empty">
            <h2>{page > 1 ? 'No strategies on this page' : archived ? 'No archived strategies' : 'No active strategies'}</h2>
            {page === 1 && !archived && <p>Create a strategy and add the rules you look for in a setup.</p>}
          </section>
        )}
      {!error && <Pagination page={page} hasNext={(data?.length ?? 0) > strategyPageSize} hrefPrefix={pagePath + 'page='} />}
    </>
  );
}
