'use client';

import { startTransition, useActionState, useState } from 'react';
import { Feedback, useSubmitGuard } from '@/app/form-feedback';
import { projectStates, type BacktestingProject, type ProjectState } from '@/lib/backtesting';
import type { TargetPlan, TradeOptions, TradeStrategy } from '@/lib/trades';
import { StrategyFields, useTradeStrategy } from '../journal/strategy-fields';
import { TargetPlanFields } from '../journal/target-plan-fields';
import { useUnsavedChanges } from '../unsaved-changes';
import { changeProjectState, saveProject } from './actions';

export function ProjectForm({ id, options, project, strategy }: {
  id: string; options: TradeOptions['strategies']; project?: BacktestingProject; strategy?: TradeStrategy;
}) {
  const defaults = project?.defaults;
  const [feedback, submit, pending] = useActionState(saveProject.bind(null, id, project?.revision ?? 0), { message: '' });
  const guard = useSubmitGuard(pending);
  const selection = useTradeStrategy(strategy ?? null, defaults?.rule_ids ?? []);
  const [count, setCount] = useState(defaults?.targets.length ?? 1);
  const [targets, setTargets] = useState(() => ['2', '3'].map((planned_rr, i) => ({
    allocation_pct: defaults?.targets.length === 2 ? defaults.targets[i].allocation_pct : '50',
    planned_rr: defaults?.targets[i]?.planned_rr ?? planned_rr,
  })));
  const [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty, 'Leave without saving your project settings?');

  function update(position: number, patch: Partial<TargetPlan>) {
    setTargets((all) => all.map((item, index) => position === index ? { ...item, ...patch } : item));
  }

  return <form className="form-grid" action={submit} aria-busy={pending} onChange={() => setDirty(true)}
    onSubmit={(event) => {
      guard(event);
      if (event.defaultPrevented) return;
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      startTransition(() => submit(values));
    }}>
    <fieldset className="panel form-grid" disabled={pending}>
      <legend>Project details and trade defaults</legend>
      <div className="journal-fields">
        <label>Project name <input name="name" required maxLength={80} defaultValue={project?.name} /></label>
        {!project && <label>Initial virtual balance (USD) <input name="initial_balance" required inputMode="decimal" maxLength={40} /></label>}
        <label>Default risk mode <select name="risk_mode" defaultValue={defaults?.risk_mode ?? 'percentage'}>
          <option value="percentage">Percentage of balance</option><option value="fixed">Fixed USD</option>
        </select></label>
        <label>Default risk value <input name="risk_value" required inputMode="decimal" maxLength={40} defaultValue={defaults?.risk_value ?? '5'} /></label>
        <label>Default instrument <input name="instrument" required maxLength={80} defaultValue={defaults?.instrument} /></label>
        <label>Default direction <select name="direction" defaultValue={defaults?.direction ?? ''}>
          <option value="">Choose on each trade</option><option value="long">Long</option><option value="short">Short</option>
        </select></label>
        <label>Default trading session <input name="session_name" maxLength={80} defaultValue={defaults?.session_name ?? ''} /></label>
        <label>Default higher timeframe <input name="higher_timeframe" required maxLength={40} defaultValue={defaults?.higher_timeframe} /></label>
        <label>Default lower timeframe <input name="lower_timeframe" required maxLength={40} defaultValue={defaults?.lower_timeframe} /></label>
        <label>Research start <input type="date" name="date_from" defaultValue={defaults?.date_from ?? ''} /></label>
        <label>Research end <input type="date" name="date_to" defaultValue={defaults?.date_to ?? ''} /></label>
        <label>Target number of trades <input type="number" name="trade_target" min={1} max={1000000} defaultValue={defaults?.trade_target ?? ''} /></label>
      </div>
      <label>Description and research notes <textarea name="description" rows={3} maxLength={4000} defaultValue={project?.description ?? ''} /></label>
    </fieldset>
    <p className="muted">Selected rules are suggestions. Apply them explicitly during quick entry.</p>
    <StrategyFields selection={selection} strategies={options} disabled={pending} />
    <fieldset className="panel form-grid" disabled={pending}>
      <legend>Planned targets</legend>
      <label>Active targets <select name="target_count" value={count} onChange={(event) => setCount(Number(event.target.value))}>
        <option value={1}>Single target</option><option value={2}>TP1 and TP2</option>
      </select></label>
      {targets.slice(0, count).map((target, index) => <fieldset className="strategy-rule journal-fields" key={index}>
        <legend>TP{index + 1}</legend>
        <TargetPlanFields target={target} index={index} single={count === 1} change={(patch) => update(index, patch)} />
      </fieldset>)}
    </fieldset>
    <Feedback feedback={feedback} />
    <button type="submit" disabled={pending || !selection.selected || selection.loading || selection.failedVersion !== undefined}>
      {pending ? 'Saving project…' : project ? 'Save project settings' : 'Create project'}
    </button>
  </form>;
}

const operations: Record<ProjectState, [ProjectState, string][]> = {
  active: [['completed', 'Complete project'], ['archived', 'Archive project']],
  completed: [['active', 'Reopen project'], ['archived', 'Archive project']],
  archived: [['active', 'Restore project']],
};

export function ProjectLifecycle({ id, project }: { id: string; project: BacktestingProject }) {
  const [feedback, submit, pending] = useActionState(changeProjectState.bind(null, id, project.revision), { message: '' });
  return <section className="panel form-grid">
    <h2>Project lifecycle</h2>
    <p>Current state <strong>{projectStates[project.state]}</strong></p>
    <p className="muted">New positions and settings changes require an active project. Journal corrections and restoration remain available.</p>
    <form className="strategy-toolbar" action={submit} onSubmit={(event) => {
      const button = (event.nativeEvent as SubmitEvent).submitter;
      if (button instanceof HTMLButtonElement && !window.confirm(button.textContent + '?')) event.preventDefault();
    }}>
      {operations[project.state].map(([value, label]) => <button key={value} type="submit" className="secondary"
        disabled={pending} name="state" value={value}>{label}</button>)}
    </form>
    <Feedback feedback={feedback} />
  </section>;
}
