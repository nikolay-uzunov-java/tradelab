'use client';

import Link from 'next/link';
import { startTransition, useActionState, useState } from 'react';
import { Feedback, useSubmitGuard } from '@/app/form-feedback';
import { templatesPath, type TemplateConfiguration } from '@/lib/templates';
import { displayDecimal, type TradeOptions, type TradeStrategy } from '@/lib/trades';
import { StrategyFields, useTradeStrategy } from '../journal/strategy-fields';
import { TargetPlanFields } from '../journal/target-plan-fields';
import { useUnsavedChanges } from '../unsaved-changes';
import { saveTemplate } from './actions';

export function TemplateForm({ id, request, revision, options, initial, initialStrategy, name, description }: {
  id: string; request: string; revision: number; options: TradeOptions; initial?: TemplateConfiguration;
  initialStrategy?: TradeStrategy; name?: string; description?: string | null;
}) {
  const [feedback, action, pending] = useActionState(saveTemplate.bind(null, id, revision, request), { message: '' });
  const guard = useSubmitGuard(pending);
  const [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty, 'Leave without saving your template?');
  const selection = useTradeStrategy(initialStrategy ?? null, initial?.rule_ids ?? []);
  const [risk, setRisk] = useState(initial ? displayDecimal(initial.risk_pct) : '');
  const [count, setCount] = useState(initial?.targets.length ?? 1);
  const [targets, setTargets] = useState(() => ['2', '3'].map((rr, index) => {
    const target = initial?.targets[index];
    return { allocation_pct: target && initial?.targets.length === 2 ? displayDecimal(target.allocation_pct) : '50', planned_rr: target ? displayDecimal(target.planned_rr) : rr };
  }));

  return (
    <form action={action} onSubmit={(event) => {
      guard(event);
      if (event.defaultPrevented) return;
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      startTransition(() => action(values));
    }} onChange={() => setDirty(true)} className="form-grid" aria-busy={pending}>
      <fieldset className="panel form-grid" disabled={pending}>
        <legend>Template details</legend>
        <label>Template name <input name="template_name" defaultValue={name} required maxLength={120} /></label>
        <label>Template description <textarea name="template_description" defaultValue={description ?? ''} maxLength={4000} rows={3} /></label>
        <div className="journal-fields">
          <label>Trading account <select name="account_id" defaultValue={initial?.account_id ?? ''} required onChange={(event) => {
            if (!risk) setRisk(displayDecimal(options.accounts.find((account) => account.id === event.target.value)?.default_risk_pct ?? ''));
          }}>
            <option value="">Select an account</option>
            {options.accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </select></label>
          <label>Instrument <input name="instrument" defaultValue={initial?.instrument} required maxLength={80} /></label>
          <label>Direction <select name="direction" defaultValue={initial?.direction ?? 'long'}>
            <option value="long">Long</option><option value="short">Short</option>
          </select></label>
          <label>Trading session <input name="session_name" defaultValue={initial?.session_name} required maxLength={80} /></label>
          <label>Risk percentage <input name="risk_pct" value={risk} onChange={(event) => setRisk(event.target.value)}
            required inputMode="decimal" maxLength={40} /></label>
          <label>Higher timeframe <input name="higher_timeframe" defaultValue={initial?.higher_timeframe} required maxLength={40} /></label>
          <label>Lower timeframe <input name="lower_timeframe" defaultValue={initial?.lower_timeframe} required maxLength={40} /></label>
        </div>
      </fieldset>
      <StrategyFields selection={selection} strategies={options.strategies} disabled={pending} />
      <fieldset className="panel form-grid" disabled={pending}>
        <legend>Take-profit plan</legend>
        <label>Active targets <select name="target_count" value={count} onChange={(event) => setCount(Number(event.target.value))}>
          <option value="1">Single target</option><option value="2">TP1 and TP2</option>
        </select></label>
        {targets.slice(0, count).map((target, index) => <fieldset className="strategy-rule form-grid" key={index}>
          <legend>TP{index + 1}</legend>
          <div className="journal-fields">
            <TargetPlanFields target={target} index={index} single={count === 1}
              change={(patch) => setTargets((previous) => previous.map((item, position) => position === index ? { ...item, ...patch } : item))} />
          </div>
        </fieldset>)}
      </fieldset>
      <Feedback feedback={feedback} />
      <div className="strategy-toolbar">
        <button type="submit" disabled={pending || !selection.selected || selection.loading || selection.failedVersion !== undefined}>
          {pending ? 'Saving…' : 'Save template'}
        </button>
        <Link href={revision ? templatesPath + '/' + id : templatesPath}>Cancel</Link>
      </div>
    </form>
  );
}