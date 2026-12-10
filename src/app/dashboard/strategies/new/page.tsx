import { randomUUID } from 'node:crypto';
import { requireUser } from '@/lib/supabase/server';
import { StrategyEditor } from '../editor';

export default async function NewStrategy() {
  await requireUser();
  return (
    <>
      <header className="page-heading"><h1>New strategy</h1></header>
      <StrategyEditor id={randomUUID()} version={0} />
    </>
  );
}
