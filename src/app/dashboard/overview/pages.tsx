import Link from 'next/link';

export function Pages({ label, page, total, size, href }: {
  label: string; page: number; total: number; size: number; href: (page: number) => string;
}) {
  const max = Math.max(1, Math.ceil(total / size));
  if (page === 1 && max === 1) return null;
  if (page > max) return <nav className="strategy-toolbar" aria-label={label}>
    <span role="status">No results on this page.</span>
    <Link prefetch={false} href={href(max)}>Go to page {max}</Link>
  </nav>;
  return <nav className="strategy-toolbar" aria-label={label}>
    {page > 2 && <Link prefetch={false} href={href(1)}>First page</Link>}
    {page > 1 && <Link prefetch={false} href={href(page - 1)}>Previous page</Link>}
    <span aria-current="page">Page {page} of {max}</span>
    {page < max && <Link prefetch={false} href={href(page + 1)}>Next page</Link>}
    {page + 1 < max && <Link prefetch={false} href={href(max)}>Last page</Link>}
  </nav>;
}
