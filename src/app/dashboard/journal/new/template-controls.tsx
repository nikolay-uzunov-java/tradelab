'use client';

import { useRef, useState, useTransition, type RefObject } from 'react';
import { Feedback } from '@/app/form-feedback';
import { strategyPageSize } from '@/lib/strategies';
import type { TradeTemplate } from '@/lib/templates';
import { saveTemplateInline, templateChoices, type InlineTemplateFeedback } from '../../templates/actions';

export function TemplatePicker({ templates, apply, disabled }: {
  templates: TradeTemplate[]; apply: (id: string) => Promise<boolean>; disabled: boolean;
}) {
  const [offset, setOffset] = useState(0);
  const [otherPage, setOtherPage] = useState<TradeTemplate[]>([]);
  const [id, setId] = useState('');
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const rows = offset === 0 ? templates : otherPage;

  function turnPage(next: number) {
    setError('');
    start(async () => {
      try {
        const choices = next === 0 ? templates : await templateChoices(next);
        if (!choices) throw new Error();
        setOtherPage(choices);
        setOffset(next);
        setId('');
      } catch {
        setError('Template choices could not be loaded.');
      }
    });
  }

  if (!templates.length) return null;
  return (
    <fieldset className="panel form-grid" disabled={disabled || pending} aria-busy={pending}
      onChange={(event) => event.stopPropagation()}>
      <legend>Load a template</legend>
      <label>Trade template <select value={id} onChange={(event) => setId(event.target.value)}>
        <option value="">Select a template</option>
        {rows.slice(0, strategyPageSize).map((template) => <option key={template.id} value={template.id}>
          {template.name} · {template.instrument}
        </option>)}
      </select></label>
      <div className="strategy-toolbar">
        <button type="button" className="secondary" disabled={!id} onClick={() => start(async () => {
          if (await apply(id)) setId('');
        })}>Load template</button>
        {offset > 0 && <button type="button" className="secondary" onClick={() => turnPage(offset - strategyPageSize)}>Previous templates</button>}
        {rows.length > strategyPageSize && <button type="button" className="secondary" onClick={() => turnPage(offset + strategyPageSize)}>Next templates</button>}
      </div>
      {pending && <p role="status">Loading template…</p>}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}

export function SaveTemplateControl({ id, form, disabled }: {
  id: string; form: RefObject<HTMLFormElement | null>; disabled: boolean;
}) {
  const request = useRef(id);
  const inFlight = useRef(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [feedback, setFeedback] = useState<InlineTemplateFeedback>({ message: '' });
  const [pending, start] = useTransition();

  function save() {
    if (!form.current || inFlight.current || disabled || !name.trim()) return;
    const values = new FormData(form.current);
    inFlight.current = true;
    setFeedback({ message: '' });
    start(async () => {
      try {
        const result = await saveTemplateInline(request.current, values);
        if (result.nextId) {
          request.current = result.nextId;
          setName('');
          setDescription('');
        }
        setFeedback(result);
      } catch {
        setFeedback({ message: 'Could not save this template. Try again.' });
      } finally {
        inFlight.current = false;
      }
    });
  }

  return (
    <details className="panel">
      <summary className="cursor-pointer">Save as template</summary>
      <fieldset className="form-grid mt-3" disabled={disabled || pending} aria-busy={pending}>
        <label>Template name <input name="template_name" maxLength={120} value={name}
          onChange={(event) => setName(event.target.value)} onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            save();
          }
        }} /></label>
        <label>Template description <textarea name="template_description" maxLength={4000} rows={2}
          value={description} onChange={(event) => setDescription(event.target.value)} /></label>
        <div><button type="button" className="secondary" onClick={save} disabled={!name.trim()}>{pending ? 'Saving template…' : 'Save template'}</button></div>
        <Feedback feedback={feedback} />
      </fieldset>
    </details>
  );
}