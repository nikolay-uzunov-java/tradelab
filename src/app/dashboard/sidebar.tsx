'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { navigation } from './navigation';

export function Sidebar() {
  const path = usePathname();
  return (
    <nav aria-label="Workspace" className="nav">
      {navigation.map(([slug, label]) => {
        const href = slug ? '/dashboard/' + slug : '/dashboard';
        const selected = path === href || (slug && path.startsWith(href + '/'));
        return <Link key={slug} href={href} aria-current={selected ? 'page' : undefined}>{label}</Link>;
      })}
    </nav>
  );
}
