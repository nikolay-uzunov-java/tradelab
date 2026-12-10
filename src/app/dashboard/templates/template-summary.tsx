import Link from 'next/link';
import { randomUUID } from 'node:crypto';
import { templatesPath, type TradeTemplate } from '@/lib/templates';
import { displayDecimal, journalPath } from '@/lib/trades';
import { RemoveTemplate } from './remove-template';

export function TemplateSummary({ template, full = false }: { template: TradeTemplate; full?: boolean }) {
  const href = templatesPath + '/' + template.id;
  return (
    <section className="panel form-grid">
      {!full && <h2 className="wrap-anywhere"><Link href={href}>{template.name}</Link></h2>}
      {full && template.description && <p className="whitespace-pre-wrap wrap-anywhere">{template.description}</p>}
      <dl className="journal-metrics">
        <div><dt>Account</dt><dd className="wrap-anywhere">{template.account}</dd></div>
        <div><dt>Instrument</dt><dd className="wrap-anywhere">{template.instrument}</dd></div>
        <div><dt>Strategy</dt><dd className="wrap-anywhere">{template.strategy} · Version {template.strategy_version}</dd></div>
        <div><dt>Direction</dt><dd>{template.direction === 'long' ? 'Long' : 'Short'}</dd></div>
        <div><dt>Risk percentage</dt><dd>{displayDecimal(template.risk_pct)}%</dd></div>
        <div><dt>Timeframes</dt><dd className="wrap-anywhere">{template.higher_timeframe} / {template.lower_timeframe}</dd></div>
        <div><dt>Trading session</dt><dd className="wrap-anywhere">{template.session_name}</dd></div>
        <div><dt>Last updated (UTC)</dt><dd><time dateTime={template.updated_at}>
          {new Date(template.updated_at).toISOString().slice(0, 16).replace('T', ' ')}
        </time></dd></div>
        {template.targets.map((target, index) => <div key={index}><dt>TP{index + 1}</dt>
          <dd>{displayDecimal(target.allocation_pct)}% at {displayDecimal(target.planned_rr)} RR</dd>
        </div>)}
      </dl>
      {template.archived && <p className="muted">This strategy is archived. The saved version is available.</p>}
      {template.current_version > template.strategy_version && <p className="muted">
        Uses Version {template.strategy_version}. Latest version is Version {template.current_version}. Edit to switch.
      </p>}
      <div className="strategy-toolbar">
        <Link className="button" prefetch={false} href={journalPath + '/new?template=' + template.id}>Use template</Link>
        <Link href={href + '/edit'}>Edit</Link>
        <Link href={templatesPath + '/new?copy=' + template.id}>Duplicate</Link>
        <RemoveTemplate id={template.id} revision={template.revision} request={randomUUID()} />
      </div>
    </section>
  );
}