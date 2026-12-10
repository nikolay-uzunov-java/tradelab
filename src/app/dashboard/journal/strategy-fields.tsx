'use client';

import { useRef, useState } from 'react';
import { matchVersionRules } from '@/lib/templates';
import type { TradeOptions, TradeStrategy } from '@/lib/trades';
import { loadTradeStrategy } from './actions';

export function useTradeStrategy(initial: TradeStrategy | null, initialRules: string[]) {
  const [id, setId] = useState(initial?.id ?? '');
  const [selected, setSelected] = useState(initial);
  const [ruleIds, setRuleIds] = useState(initialRules);
  const [loading, setLoading] = useState(false);
  const [failedVersion, setFailedVersion] = useState<number | null | undefined>();
  const [ruleUpdate, setRuleUpdate] = useState<ReturnType<typeof matchVersionRules> | null>(null);
  const request = useRef(0);

  function replace(strategy: TradeStrategy, rules: string[]) {
    request.current++;
    setId(strategy.id);
    setSelected(strategy);
    setRuleIds(rules);
    setLoading(false);
    setFailedVersion(undefined);
    setRuleUpdate(null);
  }

  async function load(nextId: string, version: number | null) {
    const current = ++request.current;
    const previous = selected?.id === nextId ? selected : null;
    setId(nextId);
    setLoading(Boolean(nextId));
    setFailedVersion(undefined);
    setRuleUpdate(null);
    if (!previous) {
      setSelected(null);
      setRuleIds([]);
    }
    if (!nextId) return;
    try {
      const result = await loadTradeStrategy(nextId, version);
      if (current !== request.current) return;
      if (!result) {
        setFailedVersion(version);
        return;
      }
      setSelected(result);
      if (previous && previous.version !== result.version) {
        const matched = matchVersionRules(previous, result, ruleIds);
        setRuleIds(matched.selected);
        setRuleUpdate(matched);
      }
    } catch {
      if (current === request.current) setFailedVersion(version);
    } finally {
      if (current === request.current) setLoading(false);
    }
  }

  function toggle(ruleId: string, checked: boolean) {
    setRuleIds((previous) => checked ? [...previous, ruleId] : previous.filter((id) => id !== ruleId));
  }

  return { id, selected, ruleIds, loading, failedVersion, ruleUpdate, load, replace, toggle };
}

export function StrategyFields({ selection, strategies, disabled }: {
  selection: ReturnType<typeof useTradeStrategy>; strategies: TradeOptions['strategies']; disabled: boolean;
}) {
  const { id, selected, ruleIds, loading, failedVersion, ruleUpdate, load, toggle } = selection;
  const failed = failedVersion !== undefined;
  return (
    <fieldset className="panel form-grid" disabled={disabled}>
      <legend>Strategy and fulfilled rules</legend>
      <div className="journal-fields">
        <label>Strategy <select name="strategy_id" value={id} required onChange={(event) => void load(event.target.value, null)}>
          <option value="">Select a strategy</option>
          {strategies.map((strategy) => <option key={strategy.id} value={strategy.id}>
            {strategy.name}{strategy.archived ? ' (archived)' : ''}
          </option>)}
        </select></label>
        <label>Strategy version
          <select name="strategy_version" value={selected?.version ?? ''} disabled={!selected || loading || failed}
            onChange={(event) => void load(id, Number(event.target.value))} required>
            {!selected && <option value="">Select a strategy first</option>}
            {selected?.versions.map((version) => <option key={version} value={version}>Version {version}</option>)}
          </select>
        </label>
      </div>
      {loading && <p role="status">Loading strategy rules…</p>}
      {failed && <div className="form-grid">
        <p role="alert">This strategy version could not be loaded.</p>
        <button type="button" className="secondary" onClick={() => void load(id, failedVersion)}>Retry version</button>
      </div>}
      {selected && !loading && !failed && <>
        {selected.archived && <p className="muted">This strategy is archived. Its historical versions are available.</p>}
        {selected.current_version > selected.version && <p className="muted">
          Using Version {selected.version}. Latest version is Version {selected.current_version}. Use the version selector to switch.
        </p>}
        {ruleUpdate && <div role="status">
          <p>Selections were retained for matching rules.</p>
          {ruleUpdate.changed.length > 0 && <p className="wrap-anywhere">Changed rules: {ruleUpdate.changed.join(', ')}</p>}
          {ruleUpdate.removed.length > 0 && <p className="wrap-anywhere">Removed rules: {ruleUpdate.removed.join(', ')}</p>}
          {ruleUpdate.added.length > 0 && <p className="wrap-anywhere">New unselected rules: {ruleUpdate.added.join(', ')}</p>}
        </div>}
        {selected.rules.length ? <ul className="strategy-list" key={selected.id + ':' + selected.version}>
          {selected.rules.map((rule) => rule.id && <li key={rule.id}>
            <label className="journal-rule">
              <input type="checkbox" name="rule_id" value={rule.id} checked={ruleIds.includes(rule.id)}
                onChange={(event) => toggle(event.target.value, event.target.checked)} />
              <span className="wrap-anywhere">{rule.name}{rule.description && <span className="muted block">{rule.description}</span>}</span>
            </label>
          </li>)}
        </ul> : <p className="muted">This strategy version has no rules.</p>}
      </>}
    </fieldset>
  );
}