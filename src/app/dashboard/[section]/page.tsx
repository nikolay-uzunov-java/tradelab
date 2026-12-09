import { notFound } from 'next/navigation';
import { plannedSections } from '../navigation';

export default async function PlannedSection({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (!Object.hasOwn(plannedSections, section)) notFound();
  return (
    <>
      <header className="page-heading"><h1>{plannedSections[section as keyof typeof plannedSections]}</h1></header>
      <section className="panel"><p>This section is planned for a later phase.</p></section>
    </>
  );
}
