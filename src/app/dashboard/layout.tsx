import Link from 'next/link';
import { requireUser } from '@/lib/supabase/server';
import { signOut } from '@/app/(auth)/actions';
import { Sidebar } from './sidebar';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  await requireUser();

  return (
    <div className="workspace">
      <a href="#main" className="skip-link">Skip to content</a>
      <aside className="rail">
        <Link href="/dashboard" className="brand">TradeLab</Link>
        <Sidebar />
        <form action={signOut}><button className="secondary">Sign out</button></form>
      </aside>
      <main id="main" tabIndex={-1} className="workspace-main">{children}</main>
    </div>
  );
}
