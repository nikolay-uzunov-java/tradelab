import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isStrategyId, strategyPath } from '@/lib/strategies';
import { strategyDetail } from '../../data';
import { StrategyEditor } from '../../editor';

export default async function EditStrategy({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isStrategyId(id)) notFound();
  const { data, error } = await strategyDetail(id, null);

  if (error) return <p role="alert">This strategy could not be loaded. Try again.</p>;
  if (!data) notFound();
  if (data.archived) return <p>Restore this strategy before editing it. <Link href={strategyPath + '/' + id}>View strategy</Link></p>;

  return (
    <>
      <header className="page-heading">
        <h1>Edit strategy</h1>
        <p className="muted">Editing version {data.version}. Saving changes preserves this version in history.</p>
      </header>
      <StrategyEditor id={id} version={data.version} initial={{ name: data.name, description: data.description, rules: data.rules }} />
    </>
  );
}
