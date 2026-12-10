'use client';

import Link from 'next/link';
import { useActionState, useEffect, useState } from 'react';
import { Feedback, SubmitButton, useSubmitGuard } from '@/app/form-feedback';
import { descriptionLimit, moveRule, nameLimit, strategyPath, type Definition, type Rule } from '@/lib/strategies';
import { publishStrategy } from './actions';

type DraftRule = Rule & { key: string };
const emptyDefinition: Definition = { name: '', description: null, rules: [] };

export function StrategyEditor({ id, version, initial = emptyDefinition }: {
  id: string; version: number; initial?: Definition;
}) {
  const [feedback, action, pending] = useActionState(publishStrategy.bind(null, id, version), { message: '' });
  const submitGuard = useSubmitGuard(pending);
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description ?? '');
  const [rules, setRules] = useState<DraftRule[]>(() =>
    initial.rules.map((rule, index) => ({ ...rule, key: rule.id ?? String(index) })));
  const [announcement, setAnnouncement] = useState('');
  const definitionRules = rules.map(({ id, name, description }) => ({ id, name, description }));
  const rulePayload = JSON.stringify(definitionRules);
  const dirty = name !== initial.name || description !== (initial.description ?? '') ||
    rulePayload !== JSON.stringify(initial.rules);
  const cancel = version ? strategyPath + '/' + id : strategyPath;

  useEffect(() => {
    if (!dirty) return;
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }
    function confirmLink(event: MouseEvent) {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === '_blank' ||
          event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!window.confirm('Leave without saving your strategy changes?')) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', confirmLink, true);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('click', confirmLink, true);
    };
  }, [dirty]);

  function changeRule(key: string, changes: Partial<Pick<Rule, 'name' | 'description'>>) {
    setRules((previous) => previous.map((rule) => rule.key === key ? { ...rule, ...changes } : rule));
  }

  function reorder(index: number, direction: -1 | 1) {
    setRules((previous) => moveRule(previous, index, direction));
    setAnnouncement('Rule moved to position ' + (index + direction + 1) + '.');
  }

  return (
    <form action={action} onSubmit={submitGuard} className="form-grid strategy-editor" aria-busy={pending}>
      <input type="hidden" name="rules" value={rulePayload} />
      <fieldset className="panel form-grid" disabled={pending}>
        <label>Strategy name <input name="name" required maxLength={nameLimit} value={name}
          onChange={(event) => setName(event.target.value)} /></label>
        <label>Description <textarea name="description" rows={3} maxLength={descriptionLimit} value={description}
          onChange={(event) => setDescription(event.target.value)} /></label>
      </fieldset>
      <section className="panel form-grid" aria-labelledby="rules-heading">
        <h2 id="rules-heading">Rules</h2>
        {!rules.length && <p className="muted">No rules added.</p>}
        <ol className="strategy-list">
          {rules.map((rule, index) => (
            <li className="strategy-rule form-grid" key={rule.key}>
              <fieldset disabled={pending} className="form-grid">
                <legend>Rule {index + 1}</legend>
                <label>Name <input required maxLength={nameLimit} value={rule.name}
                  onChange={(event) => changeRule(rule.key, { name: event.target.value })} /></label>
                <label>Description <textarea rows={2} maxLength={descriptionLimit} value={rule.description ?? ''}
                  onChange={(event) => changeRule(rule.key, { description: event.target.value || null })} /></label>
                <div className="strategy-toolbar">
                  <button type="button" className="secondary" disabled={index === 0}
                    aria-label={'Move rule ' + (index + 1) + ' up'} onClick={() => reorder(index, -1)}>Move up</button>
                  <button type="button" className="secondary" disabled={index === rules.length - 1}
                    aria-label={'Move rule ' + (index + 1) + ' down'} onClick={() => reorder(index, 1)}>Move down</button>
                  <button type="button" className="secondary" aria-label={'Remove rule ' + (index + 1)}
                    onClick={() => {
                      setRules((previous) => previous.filter((item) => item.key !== rule.key));
                      setAnnouncement('Rule ' + (index + 1) + ' removed from the draft.');
                    }}>Remove</button>
                </div>
              </fieldset>
            </li>
          ))}
        </ol>
        <button type="button" className="secondary" disabled={pending}
          onClick={() => {
            const key = crypto.randomUUID();
            setRules((previous) => [...previous, { key, id: null, name: '', description: null }]);
            setAnnouncement('Rule ' + (rules.length + 1) + ' added.');
          }}>Add rule</button>
        <p className="sr-only" role="status">{announcement}</p>
      </section>
      <div className="strategy-toolbar">
        <SubmitButton label={version ? 'Save changes' : 'Create strategy'} busy="Saving…" />
        <Link href={cancel}>Cancel</Link>
      </div>
      <Feedback feedback={feedback} />
    </form>
  );
}
