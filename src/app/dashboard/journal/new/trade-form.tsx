'use client';

import Link from 'next/link';
import { startTransition, useActionState, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { decimal } from '@/lib/finance';
import { Feedback, useSubmitGuard } from '@/app/form-feedback';
import { calculateTrade, displayDecimal, journalPath, type ExitDraft, type TradeDetail, type TradeOptions, type TradeStrategy } from '@/lib/trades';
import { loadTradeStrategy, saveTrade } from '../actions';
import { Money, Result, Usd } from '../result';
import { ExitFields } from './exit-fields';

const firstExit: ExitDraft = { allocation_pct: '50', planned_rr: '2', outcome: 'tp', actual_r: '', take_profit_price: '' };
const secondExit: ExitDraft = { ...firstExit, planned_rr: '3' };

export function TradeForm({ id, today, options, edit }: {
  id: string; today: string; options: TradeOptions;
  edit?: { trade: TradeDetail; strategy: TradeStrategy; requestId: string };
}) {
  const trade = edit?.trade;
  const [feedback, action, pending] = useActionState(
    saveTrade.bind(null, id, edit ? { revision: edit.trade.revision, requestId: edit.requestId } : null), { message: '' },
  );
  const guard = useSubmitGuard(pending);
  const [dirty, setDirty] = useState(false);
  const [fields, setFields] = useState({
    account_id: trade?.account_id ?? '', instrument: trade?.instrument ?? '', trade_date: trade?.trade_date ?? today,
    direction: trade?.direction ?? 'long', session_name: trade?.session_name ?? '', outcome_label: trade?.outcome_label ?? '',
    entry_price: trade?.entry_price ?? '', stop_price: trade?.stop_price ?? '', notes: trade?.notes ?? '',
    higher_timeframe: trade?.higher_timeframe ?? '', lower_timeframe: trade?.lower_timeframe ?? '',
    duration_days: String(trade?.duration_days ?? 0), duration_hours: String(trade?.duration_hours ?? 0),
    duration_minutes: String(trade?.duration_minutes ?? 0),
    entry_at: trade?.entry_at ? new Date(trade.entry_at).toISOString().slice(0, 16) : '',
    exit_at: trade?.exit_at ? new Date(trade.exit_at).toISOString().slice(0, 16) : '',
  });
  const [ruleIds, setRuleIds] = useState<string[]>(() => trade?.rules.flatMap((rule) => rule.id ? [rule.id] : []) ?? []);

  function field(name: keyof typeof fields) {
    return {
      name, value: fields[name],
      onChange(event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) {
        const value = event.target.value;
        setFields((previous) => ({ ...previous, [name]: value }));
      },
    };
  }
  const [strategyId, setStrategyId] = useState(trade?.strategy_id ?? '');
  const [selected, setSelected] = useState<TradeStrategy | null>(edit?.strategy ?? null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const strategyRequest = useRef(0);
  const [balance, setBalance] = useState(trade?.balance_before ?? '');
  const [riskPct, setRiskPct] = useState(trade ? displayDecimal(trade.risk_pct) : '');
  const [fees, setFees] = useState(trade?.fees ?? '0');
  const [commissions, setCommissions] = useState(trade?.commissions ?? '0');
  const [count, setCount] = useState(trade?.exits.length ?? 1);
  const [targets, setTargets] = useState(() => [firstExit, secondExit].map((fallback, index) => {
    const exit = trade?.exits[index];
    if (!exit) return fallback;
    return {
      allocation_pct: displayDecimal(exit.allocation_pct),
      planned_rr: displayDecimal(exit.planned_rr),
      outcome: exit.outcome,
      actual_r: exit.outcome === 'custom' || (exit.outcome === 'tp' && exit.realized_r !== exit.planned_rr)
        ? displayDecimal(exit.realized_r) : '',
      take_profit_price: exit.take_profit_price ?? '',
    };
  }));
  const account = options.accounts.find((item) => item.id === fields.account_id);
  const active = count === 1 ? [{ ...targets[0], allocation_pct: '100' }] : targets;

  function loadAccountDefaults(accountId: string) {
    const account = options.accounts.find((item) => item.id === accountId);
    setBalance(account && !account.current_balance.startsWith('-') ? account.current_balance : '');
    setRiskPct(account ? displayDecimal(account.default_risk_pct) : '');
  }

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
      if (!window.confirm('Leave without saving your trade?')) {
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

  async function loadVersion(nextId: string, version: number | null) {
    const request = ++strategyRequest.current;
    setLoading(Boolean(nextId));
    setLoadError(false);
    if (!nextId) return;
    try {
      const result = await loadTradeStrategy(nextId, version);
      if (request !== strategyRequest.current) return;
      setSelected(result);
      setRuleIds([]);
      setLoadError(!result);
    } catch {
      if (request === strategyRequest.current) setLoadError(true);
    } finally {
      if (request === strategyRequest.current) setLoading(false);
    }
  }

  let metrics;
  let financialMessage = 'Select an account to see a preview.';
  if (balance || riskPct) {
    try {
      metrics = calculateTrade({ balance_before: balance, risk_pct: riskPct, fees, commissions, exits: active }).metrics;
    } catch (error) {
      financialMessage = error instanceof Error ? error.message : 'Check the financial inputs.';
    }
  }

  return (
    <form action={action} onSubmit={(event) => {
      guard(event);
      if (event.defaultPrevented) return;
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      startTransition(() => action(form));
    }} onChange={() => setDirty(true)} className="form-grid" aria-busy={pending}>
      <fieldset className="panel form-grid" disabled={pending}>
        <legend>Position</legend>
        <div className="journal-fields">
          <label>Trading account
            <select {...field('account_id')} required onChange={(event) => {
              field('account_id').onChange(event);
              if (!edit) loadAccountDefaults(event.target.value);
            }}>
              <option value="">Select an account</option>
              {options.accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
            </select>
          </label>
          <label>Instrument <input {...field('instrument')} required maxLength={80} placeholder="BTC/USDT" /></label>
          <label>Trade date <input {...field('trade_date')} type="date" required min="1000-01-01" max="9999-12-31" /></label>
          <label>Direction
            <select {...field('direction')}><option value="long">Long</option><option value="short">Short</option></select>
          </label>
          <label>Trading session <input {...field('session_name')} required maxLength={80} list="journal-sessions" /></label>
          <label>Outcome label <input {...field('outcome_label')} required maxLength={80} list="journal-labels" /></label>
          <label>Entry price <input {...field('entry_price')} inputMode="decimal" maxLength={40} /></label>
          <label>Stop-loss price <input {...field('stop_price')} inputMode="decimal" maxLength={40} /></label>
        </div>
        <datalist id="journal-sessions"><option value="Asia" /><option value="London" /><option value="New York" /></datalist>
        <datalist id="journal-labels"><option value="Win" /><option value="Loss" /><option value="Break Even" /></datalist>
        <label>Notes <textarea {...field('notes')} maxLength={8000} rows={3} /></label>
      </fieldset>
      <fieldset className="panel form-grid" disabled={pending}>
        <legend>Strategy and fulfilled rules</legend>
        <div className="journal-fields">
          <label>Strategy <select name="strategy_id" value={strategyId} required onChange={(event) => {
            const nextId = event.target.value;
            setStrategyId(nextId);
            setSelected(null);
            void loadVersion(nextId, null);
          }}>
            <option value="">Select a strategy</option>
            {options.strategies.map((strategy) => <option key={strategy.id} value={strategy.id}>
              {strategy.name}{strategy.archived ? ' (archived)' : ''}
            </option>)}
          </select></label>
          <label>Strategy version
            <select name="strategy_version" value={selected?.version ?? ''} disabled={!selected || loading || loadError}
              onChange={(event) => void loadVersion(strategyId, Number(event.target.value))} required>
              {!selected && <option value="">Select a strategy first</option>}
              {selected?.versions.map((version) => <option key={version} value={version}>Version {version}</option>)}
            </select>
          </label>
        </div>
        {loading && <p role="status">Loading strategy rules…</p>}
        {loadError && <div className="form-grid">
          <p role="alert">This strategy version could not be loaded.</p>
          <button type="button" className="secondary" onClick={() => void loadVersion(strategyId, null)}>Reload current version</button>
        </div>}
        {selected && !loading && !loadError && (selected.rules.length ? (
          <ul className="strategy-list" key={selected.id + ':' + selected.version}>
            {selected.rules.map((rule) => <li key={rule.id}>
              <label className="journal-rule">
                <input type="checkbox" name="rule_id" value={rule.id ?? ''} checked={ruleIds.includes(rule.id ?? '')}
                onChange={(event) => {
                  const value = event.target.value;
                  const checked = event.target.checked;
                  setRuleIds((previous) => checked ? [...previous, value] : previous.filter((item) => item !== value));
                }} />
                <span className="wrap-anywhere">{rule.name}{rule.description && <span className="muted block">{rule.description}</span>}</span>
              </label>
            </li>)}
          </ul>
        ) : <p className="muted">This strategy version has no rules.</p>)}
      </fieldset>
      <fieldset className="panel form-grid" disabled={pending}>
        <legend>Risk and costs</legend>
                <p className="muted">{edit ? 'Historical balance and risk are preserved when you change accounts.' :
          'The account supplies defaults. Enter the balance and risk that applied when this trade was taken.'}</p>
        {account && <p>Actual current account balance <Usd value={account.current_balance} /></p>}
        {account?.current_balance.startsWith('-') &&
          <p className="muted">Enter a nonnegative historical balance to calculate risk for this trade.</p>}
        {edit && <button type="button" className="secondary" disabled={!fields.account_id} onClick={() => {
          loadAccountDefaults(fields.account_id);
          setDirty(true);
        }}>Load account defaults</button>}
        <div className="journal-fields">
          <label>Balance before trade (USD) <input name="balance_before" value={balance} onChange={(event) => setBalance(event.target.value)}
            inputMode="decimal" maxLength={40} required /></label>
          <label>Risk percentage <input name="risk_pct" value={riskPct} onChange={(event) => setRiskPct(event.target.value)}
            inputMode="decimal" maxLength={40} required /></label>
          <label>Fees (USD) <input name="fees" value={fees} onChange={(event) => setFees(event.target.value)}
            inputMode="decimal" maxLength={40} required /></label>
          <label>Commissions (USD) <input name="commissions" value={commissions} onChange={(event) => setCommissions(event.target.value)}
            inputMode="decimal" maxLength={40} required /></label>
        </div>
      </fieldset>
      <fieldset className="panel form-grid" disabled={pending}>
        <legend>Take-profit plan and exits</legend>
        <label>Active targets <select name="target_count" value={count} onChange={(event) => setCount(Number(event.target.value))}>
          <option value="1">Single target</option><option value="2">TP1 and TP2</option>
        </select></label>
        {active.map((target, index) => <ExitFields key={index} target={target} index={index} single={count === 1}
          change={(patch) => setTargets((previous) => previous.map((item, position) => position === index ? { ...item, ...patch } : item))} />)}
      </fieldset>
      <section className="panel form-grid" aria-labelledby="journal-preview">
        <h2 id="journal-preview">Result preview</h2>
        {metrics ? <>
          <Result metrics={metrics} />
          {edit && !trade?.settlement_enabled ? <p>Expected ledger effect: none until you explicitly settle this legacy trade.</p> :
            edit && trade && trade.account_id !== fields.account_id ? <p>Expected ledger effect on save:
              <Money value={decimal(trade.net_pnl).negated().toFixed(2)} /> on the original account and{' '}
              <Money value={metrics.net_pnl} /> on the destination account.</p> :
              <p>Expected ledger effect on save: <Money value={edit && trade
                ? decimal(metrics.net_pnl).minus(trade.net_pnl).toFixed(2) : metrics.net_pnl} />.</p>}
        </> : <p className="muted">{financialMessage}</p>}
      </section>
      <fieldset className="panel form-grid" disabled={pending}>
        <legend>Timeframes and duration</legend>
        <div className="journal-fields">
          <label>Higher timeframe <input {...field('higher_timeframe')} maxLength={40} list="journal-timeframes" required /></label>
          <label>Lower timeframe <input {...field('lower_timeframe')} maxLength={40} list="journal-timeframes" required /></label>
          <label>Duration days <input {...field('duration_days')} type="number" min={0} max={999999} required /></label>
          <label>Duration hours <input {...field('duration_hours')} type="number" min={0} max={23} required /></label>
          <label>Duration minutes <input {...field('duration_minutes')} type="number" min={0} max={59} required /></label>
          <label>Entry timestamp (UTC) <input {...field('entry_at')} type="datetime-local" /></label>
          <label>Exit timestamp (UTC) <input {...field('exit_at')} type="datetime-local" /></label>
        </div>
        <datalist id="journal-timeframes">{['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W'].map((frame) => <option key={frame} value={frame} />)}</datalist>
        <p className="muted">Use UTC for optional timestamps. With both timestamps, enter the matching duration.</p>
      </fieldset>
      <Feedback feedback={feedback} />
      <div className="strategy-toolbar">
        <button type="submit" disabled={pending || !selected || loading || loadError}>{pending ? (edit ? 'Saving…' : 'Recording…') : (edit ? 'Save trade changes' : 'Record trade')}</button>
        <Link href={edit ? journalPath + '/' + id : journalPath}>Cancel</Link>
      </div>
    </form>
  );
}
