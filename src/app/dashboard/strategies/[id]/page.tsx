import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isStrategyId, strategyNumber, strategyOffset, strategyPageSize, strategyPath } from '@/lib/strategies';
import { strategyDetail } from '../data';
import { ManageStrategy } from '../manage-form';
import { Pagination } from '../pagination';

const messages: Record<string, string> = {
  saved: 'Strategy saved.', duplicated: 'Strategy duplicated.', archived: 'Strategy archived.', restored: 'Strategy restored.',
};

function displayDate(value: string) {
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(value)) + ' UTC';
}

export default async function ViewStrategy({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ version?: string; page?: string; notice?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const version = strategyNumber(query.version);
  if (!isStrategyId(id) || (query.version !== undefined && version === null)) notFound();
  const { page, offset } = strategyOffset(query.page);
  const { data, error } = await strategyDetail(id, version, offset);
  if (error) return <p role="alert">This strategy could not be loaded. Try again.</p>;
  if (!data) notFound();

  const href = strategyPath + '/' + id;
  const current = data.version === data.current_version;
  const message = query.notice && Object.hasOwn(messages, query.notice) ? messages[query.notice] : null;

  return (
    <>
      <Link href={data.archived ? strategyPath + '?status=archived' : strategyPath}>All strategies</Link>
      <header className="page-heading mt-3">
        <h1 className="wrap-anywhere">{data.name}</h1>
        <p className="muted">{data.archived ? 'Archived' : 'Active'} · Version {data.version}{current ? ' · Current' : ''}</p>
        <p className="muted">Created <time dateTime={data.created_at}>{displayDate(data.created_at)}</time> · Updated <time dateTime={data.updated_at}>{displayDate(data.updated_at)}</time></p>
      </header>
      {message && <p role="status" className="mb-3">{message}</p>}
      <div className="strategy-toolbar">
        {!current && <Link href={href} className="button">View current version</Link>}
        {current && !data.archived && <Link href={href + '/edit'} className="button">Edit strategy</Link>}
        <ManageStrategy key={data.version + ':' + data.archived} id={id} duplicateId={randomUUID()}
          version={data.version} archived={data.archived} current={current} />
      </div>
      <div className="strategy-detail mt-4">
        <section className="panel form-grid">
          <h2>Version {data.version}</h2>
          <p className="muted">Published <time dateTime={data.published_at}>{displayDate(data.published_at)}</time></p>
          {data.description && <p className="wrap-anywhere whitespace-pre-wrap">{data.description}</p>}
          <h2>Rules</h2>
          {data.rules.length ? <ol className="list-decimal space-y-3 pl-5">
            {data.rules.map((rule) => (
              <li key={rule.id} className="wrap-anywhere">
                <strong>{rule.name}</strong>
                {rule.description && <p className="muted whitespace-pre-wrap">{rule.description}</p>}
              </li>
            ))}
          </ol> : <p className="muted">This version has no rules.</p>}
        </section>
        <section className="panel">
          <h2>Version history</h2>
          <ul className="strategy-list mt-3">
            {data.history.slice(0, strategyPageSize).map((entry) => (
              <li key={entry.version} className="wrap-anywhere">
                <Link href={href + '?version=' + entry.version + '&page=' + page}
                  aria-current={data.version === entry.version ? 'page' : undefined}>
                  Version {entry.version} · {entry.name}
                </Link>
                <p className="muted text-sm"><time dateTime={entry.created_at}>{displayDate(entry.created_at)}</time></p>
              </li>
            ))}
          </ul>
          <Pagination page={page} hasNext={data.history.length > strategyPageSize}
            hrefPrefix={href + '?version=' + data.version + '&page='} />
        </section>
      </div>
    </>
  );
}
