import Link from 'next/link';

export function Pagination({ page, hasNext, hrefPrefix }: { page: number; hasNext: boolean; hrefPrefix: string }) {
  if (page === 1 && !hasNext) return null;
  return (
    <nav className="strategy-toolbar mt-4" aria-label="Pages">
      {page > 1 && <Link href={hrefPrefix + (page - 1)}>Previous</Link>}
      <span className="muted">Page {page}</span>
      {hasNext && <Link href={hrefPrefix + (page + 1)}>Next</Link>}
    </nav>
  );
}
