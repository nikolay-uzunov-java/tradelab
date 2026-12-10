import Link from 'next/link';
import { notFound } from 'next/navigation';
import { templatesPath } from '@/lib/templates';
import { loadTemplate } from '../actions';
import { TemplateSummary } from '../template-summary';

export default async function TemplateDetails({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const loaded = await loadTemplate(id);
  if (!loaded) notFound();
  return (
    <>
      <Link href={templatesPath}>All templates</Link>
      <header className="page-heading mt-3"><h1 className="wrap-anywhere">{loaded.template.name}</h1></header>
      <div className="form-grid">
        {query.saved === '1' && <p role="status">Template saved.</p>}
        <TemplateSummary template={loaded.template} full />
        <section className="panel form-grid">
          <h2>Selected strategy rules</h2>
          {loaded.template.rule_ids.length ? <ul>
            {loaded.strategy.rules.filter((rule) => rule.id && loaded.template.rule_ids.includes(rule.id))
              .map((rule) => <li className="wrap-anywhere" key={rule.id}>{rule.name}</li>)}
          </ul> : <p className="muted">No rules selected.</p>}
        </section>
      </div>
    </>
  );
}