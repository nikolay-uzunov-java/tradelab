'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { startTransition, useActionState, useEffect, useRef, useState, useTransition, type ChangeEvent } from 'react';
import { decimal } from '@/lib/finance';
import { Feedback, useSubmitGuard } from '@/app/form-feedback';
import type { FormFeedback } from '@/lib/auth-input';
import type { LoadedTemplate, TemplateConfiguration, TradeTemplate } from '@/lib/templates';
import { calculateRisk, calculateTrade, displayDecimal, journalPath, type ExitDraft, type TargetPlan, type TradeDetail, type TradeOptions, type TradeStrategy } from '@/lib/trades';
import { workspaceHref, type BacktestingDefaults, type RiskMode } from '@/lib/backtesting';
import { saveBacktestingTrade } from '../../backtesting/actions';
import { loadTemplate } from '../../templates/actions';
import { useUnsavedChanges } from '../../unsaved-changes';
import { loadTradeAccount, saveTrade } from '../actions';
import { StrategyFields, useTradeStrategy } from '../strategy-fields';
import { Money, Result, Usd } from '../result';
import { ExitFields } from './exit-fields';
import { SaveTemplateControl, TemplatePicker } from './template-controls';

const firstExit: ExitDraft = { allocation_pct: '50', planned_rr: '2', outcome: 'tp', actual_r: '', take_profit_price: '' };
const secondExit: ExitDraft = { ...firstExit, planned_rr: '3' };

function tradeFields(today: string, configuration?: TemplateConfiguration, trade?: TradeDetail) {
  const plan = trade ?? configuration;
  return {
    account_id: plan?.account_id ?? '', instrument: plan?.instrument ?? '', trade_date: trade?.trade_date ?? today,
    direction: plan?.direction ?? 'long', session_name: plan?.session_name ?? '', outcome_label: trade?.outcome_label ?? '',
    entry_price: trade?.entry_price ?? '', stop_price: trade?.stop_price ?? '', notes: trade?.notes ?? '',
    higher_timeframe: plan?.higher_timeframe ?? '', lower_timeframe: plan?.lower_timeframe ?? '',
    duration_days: String(trade?.duration_days ?? 0), duration_hours: String(trade?.duration_hours ?? 0),
    duration_minutes: String(trade?.duration_minutes ?? 0),
    entry_at: trade?.entry_at ? new Date(trade.entry_at).toISOString().slice(0, 16) : '',
    exit_at: trade?.exit_at ? new Date(trade.exit_at).toISOString().slice(0, 16) : '',
  };
}

function draftTargets(template?: { targets: TargetPlan[] }, trade?: TradeDetail) {
  return [firstExit, secondExit].map((fallback, index) => {
    const plan = template?.targets[index];
    const exit = trade?.exits[index];
    if (template) return {
      ...fallback, outcome: '', planned_rr: plan ? displayDecimal(plan.planned_rr) : fallback.planned_rr,
      allocation_pct: plan && template.targets.length > 1 ? displayDecimal(plan.allocation_pct) : fallback.allocation_pct,
    };
    if (!exit) return fallback;
    return {
      allocation_pct: (trade?.exits.length ?? 1) > 1 ? displayDecimal(exit.allocation_pct) : fallback.allocation_pct,
      planned_rr: displayDecimal(exit.planned_rr), outcome: exit.outcome,
      actual_r: exit.outcome === 'custom' || (exit.outcome === 'tp' && exit.realized_r !== exit.planned_rr)
        ? displayDecimal(exit.realized_r) : '',
      take_profit_price: exit.take_profit_price ?? '',
    };
  });
}

function historicalDefault(account?: TradeOptions['accounts'][number]) {
  return account && !account.current_balance.startsWith('-') ? account.current_balance : '';
}

export function TradeForm({ id, today, options, edit, initialTemplate, templates, templateRequest, quick }: {
  id: string; today: string; options: TradeOptions;
  edit?: { trade: TradeDetail; strategy: TradeStrategy; requestId: string };
  initialTemplate?: LoadedTemplate; templates?: TradeTemplate[]; templateRequest?: string;
  quick?: { accountId: string; revision: number; defaults: BacktestingDefaults | null; strategy: TradeStrategy | null; focus?: boolean };
}) {
  const trade = edit?.trade;
  const router = useRouter();
  const [feedback, action, pending] = useActionState<FormFeedback & { next?: string }, FormData>(async (previous, form) => {
    if (!quick) return saveTrade(id, edit ? { revision: edit.trade.revision, requestId: edit.requestId } : null, previous, form);
    try { return await saveBacktestingTrade(quick.accountId, quick.revision, id, previous, form); }
    catch { return { message: 'The connection was interrupted. Retry this same form to check or complete the save.' }; }
  }, { message: '' });
  useEffect(() => {
    // Let the new form manage focus, without a competing route or fragment scroll.
    if (feedback.next) router.replace(feedback.next, { scroll: false });
  }, [feedback.next, router]);
  const guard = useSubmitGuard(pending);
  const [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty, 'Leave without saving your trade?');
  const template = initialTemplate?.template;
  const [fields, setFields] = useState(() => {
    const defaults = quick?.defaults;
    const initial = tradeFields(today, template, trade);
    return quick ? { ...initial, account_id: quick.accountId, instrument: defaults?.instrument ?? '',
      session_name: defaults?.session_name ?? '', direction: defaults?.direction ?? '',
      higher_timeframe: defaults?.higher_timeframe ?? '', lower_timeframe: defaults?.lower_timeframe ?? '',
      outcome_label: 'Backtest' } : initial;
  });
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!quick?.focus) return;
    formRef.current?.closest('#quick-entry')?.scrollIntoView({ block: 'start' });
    formRef.current?.querySelector<HTMLElement>('[name="direction"]')?.focus();
  }, [quick?.focus]);
  const selection = useTradeStrategy(edit?.strategy ?? initialTemplate?.strategy ?? quick?.strategy ?? null,
    template?.rule_ids ?? trade?.rules.flatMap((rule) => rule.id ? [rule.id] : []) ?? []);
  const [loadedName, setLoadedName] = useState(template?.name);
  const [templateError, setTemplateError] = useState('');
  const [applying, setApplying] = useState(false);
  const [accountOverride, setAccountOverride] = useState(initialTemplate?.account);
  const [riskError, setRiskError] = useState('');
  const [refreshingRisk, refreshRisk] = useTransition();

  function field(name: keyof typeof fields) {
    return {
      name, value: fields[name],
      onChange(event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) {
        const value = event.target.value;
        setFields((previous) => ({ ...previous, [name]: value }));
      },
    };
  }
  const quickAccount = quick ? options.accounts[0] : undefined;
  const [balance, setBalance] = useState(trade?.balance_before ?? historicalDefault(quickAccount ?? initialTemplate?.account));
  const [riskMode, setRiskMode] = useState<RiskMode>(trade?.fixed_risk_amount != null ? 'fixed' : quick?.defaults?.risk_mode ?? 'percentage');
  const [fixedRisk, setFixedRisk] = useState(displayDecimal(trade?.fixed_risk_amount ??
    (quick?.defaults?.risk_mode === 'fixed' ? quick.defaults.risk_value : '')));
  const [riskPct, setRiskPct] = useState(displayDecimal(trade?.risk_pct ?? template?.risk_pct ??
    (quick?.defaults?.risk_mode === 'percentage' ? quick.defaults.risk_value : quickAccount?.default_risk_pct ?? '')));
  const [fees, setFees] = useState(trade?.fees ?? '0');
  const [commissions, setCommissions] = useState(trade?.commissions ?? '0');
  const [count, setCount] = useState(trade?.exits.length ?? template?.targets.length ?? quick?.defaults?.targets.length ?? 1);
  const [targets, setTargets] = useState(() => draftTargets(template ?? (quick ? { targets: quick.defaults?.targets ?? [] } : undefined), trade));
  const account = accountOverride?.id === fields.account_id ? accountOverride :
    options.accounts.find((item) => item.id === fields.account_id);
  const active = count === 1 ? [{ ...targets[0], allocation_pct: '100' }] : targets;
  const requestedFixedRisk = riskMode === 'fixed' ? fixedRisk : undefined;
  const incompleteExits = active.some((target) => !target.outcome);
  const disabled = pending || Boolean(feedback.next) || applying || refreshingRisk;

  function loadAccountDefaults(accountId: string) {
    const account = options.accounts.find((item) => item.id === accountId);
    setBalance(historicalDefault(account));
    setRiskPct(account ? displayDecimal(account.default_risk_pct) : '');
  }

  async function applyTemplate(templateId: string) {
    if (dirty && !window.confirm('Replace the unsaved trade fields with this template?')) return false;
    setTemplateError('');
    setApplying(true);
    try {
      const loaded = await loadTemplate(templateId);
      if (!loaded) throw new Error();
      const plan = loaded.template;
      selection.replace(loaded.strategy, plan.rule_ids);
      setAccountOverride(loaded.account);
      setFields(tradeFields(new Date().toISOString().slice(0, 10), plan));
      setBalance(historicalDefault(loaded.account));
      setRiskPct(displayDecimal(plan.risk_pct));
      setFixedRisk('');
      setRiskMode('percentage');
      setFees('0');
      setCommissions('0');
      setCount(plan.targets.length);
      setTargets(draftTargets(plan));
      setLoadedName(plan.name);
      setRiskError('');
      setDirty(false);
      return true;
    } catch {
      setTemplateError('This template could not be loaded. Your trade draft was preserved.');
      return false;
    } finally {
      setApplying(false);
    }
  }

  function loadAccountRisk() {
    setRiskError('');
    refreshRisk(async () => {
      try {
        const latest = await loadTradeAccount(fields.account_id);
        if (!latest) throw new Error();
        setAccountOverride(latest);
        if (quick) setBalance(historicalDefault(latest));
        else {
          setRiskPct(displayDecimal(latest.default_risk_pct));
          setRiskMode('percentage');
        }
        setDirty(true);
      } catch {
        setRiskError(quick ? 'The latest virtual balance could not be loaded.' : 'The current account default risk could not be loaded.');
      }
    });
  }

  let metrics;
  let monetaryRisk;
  let financialMessage = 'Select an account to see a preview.';
  if (balance || riskPct || fixedRisk) {
    try {
      if (incompleteExits) monetaryRisk = calculateRisk(balance, riskPct, requestedFixedRisk).risk.toFixed();
      else metrics = calculateTrade({ balance_before: balance, risk_pct: riskPct, fixed_risk_amount: requestedFixedRisk, fees, commissions, exits: active }).metrics;
    } catch (error) {
      financialMessage = error instanceof Error ? error.message : 'Check the financial inputs.';
    }
  }

  return (
    <form ref={formRef} action={action} onSubmit={(event) => {
      guard(event);
      if (event.defaultPrevented) return;
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      startTransition(() => action(form));
    }} onChange={() => setDirty(true)} className="form-grid" aria-busy={disabled}>
      {templates && <TemplatePicker templates={templates} apply={applyTemplate} disabled={disabled || selection.loading} />}
      {loadedName && <p className="muted wrap-anywhere">Loaded template: {loadedName}</p>}
      {templateError && <p role="alert">{templateError}</p>}
      <fieldset className="panel form-grid" disabled={disabled}>
        <legend>Position</legend>
        <div className="journal-fields">
          {quick ? <input type="hidden" name="account_id" value={quick.accountId} /> : <label>Trading account
            <select {...field('account_id')} required onChange={(event) => {
              field('account_id').onChange(event);
              setAccountOverride(undefined);
              setRiskError('');
              if (!edit) loadAccountDefaults(event.target.value);
            }}>
              <option value="">Select an account</option>
              {options.accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
            </select>
          </label>}
          <label>Instrument <input {...field('instrument')} required maxLength={80} placeholder="BTC/USDT" /></label>
          <label>Trade date <input {...field('trade_date')} type="date" required min="1000-01-01" max={quick ? new Date().toISOString().slice(0, 10) : '9999-12-31'} /></label>
          <label>Direction
            <select {...field('direction')} required>
              {quick && <option value="">Select a direction</option>}
              <option value="long">Long</option><option value="short">Short</option>
            </select>
          </label>
          <label>Trading session <input {...field('session_name')} required maxLength={80} list="journal-sessions" /></label>
        </div>
        <details open={!quick}>
          <summary>Prices, outcome label and notes</summary>
          <div className="journal-fields mt-3">
            <label>Outcome label <input {...field('outcome_label')} required maxLength={80} list="journal-labels" /></label>
            <label>Entry price <input {...field('entry_price')} inputMode="decimal" maxLength={40} /></label>
            <label>Stop-loss price <input {...field('stop_price')} inputMode="decimal" maxLength={40} /></label>
          </div>
          <label htmlFor="journal-notes">Notes</label>
          <textarea id="journal-notes" {...field('notes')} maxLength={8000} rows={3} />
        </details>
        <datalist id="journal-sessions"><option value="Asia" /><option value="London" /><option value="New York" /></datalist>
        <datalist id="journal-labels"><option value="Win" /><option value="Loss" /><option value="Break Even" /></datalist>
      </fieldset>
      {Boolean(quick?.defaults?.rule_ids.length) && selection.selected && quick?.strategy?.id === selection.selected.id &&
        <button type="button" className="secondary" disabled={disabled || selection.loading}
          onClick={() => {
            const strategy = selection.selected;
            if (!strategy) return;
            const allowed = new Set(strategy.rules.map((rule) => rule.id));
            const copied = (quick.defaults?.rule_ids ?? []).filter((rule) => allowed.has(rule));
            selection.replace(strategy, [...new Set([...selection.ruleIds, ...copied])]);
            setDirty(true);
          }}>Apply project rule selections</button>}
      <StrategyFields selection={selection} strategies={options.strategies} disabled={disabled} />
      <fieldset className="panel form-grid" disabled={disabled}>
        <legend>Risk and costs</legend>
        <p className="muted">{quick ? 'Quick entry uses the current virtual balance. Review the risk and each exit before recording.' :
          edit ? 'Historical balance and risk are preserved when you change accounts.' :
          'The account supplies defaults. Enter the balance and risk that applied when this trade was taken.'}</p>
        {account && <p>Actual current account balance <Usd value={account.current_balance} /></p>}
        {account?.current_balance.startsWith('-') &&
          <p className="muted">{quick ? 'Quick entry needs a nonnegative virtual balance. Review the financial history before continuing.' :
            'Enter a nonnegative historical balance to calculate risk for this trade.'}</p>}
        {edit && <button type="button" className="secondary" disabled={!fields.account_id} onClick={() => {
          loadAccountDefaults(fields.account_id);
          setRiskMode('percentage');
          setDirty(true);
        }}>Load account defaults</button>}
        {!edit && account && <button type="button" className="secondary" onClick={loadAccountRisk}>
          {refreshingRisk ? 'Loading account…' : quick ? 'Load latest virtual balance' : 'Load current account default risk'}
        </button>}
        {riskError && <p role="alert">{riskError}</p>}
        <div className="journal-fields">
          <label>Balance before trade (USD) <input name="balance_before" value={balance} onChange={(event) => setBalance(event.target.value)}
            inputMode="decimal" maxLength={40} readOnly={Boolean(quick)} required /></label>
          <label>Risk mode <select name="risk_mode" value={riskMode} onChange={(event) => setRiskMode(event.target.value as RiskMode)}>
            <option value="percentage">Percentage of balance</option><option value="fixed">Fixed USD</option>
          </select></label>
          {riskMode === 'fixed' ? <label>Fixed USD risk <input name="fixed_risk_amount" value={fixedRisk}
            onChange={(event) => setFixedRisk(event.target.value)} inputMode="decimal" maxLength={40} required /></label> :
            <label>Risk percentage <input name="risk_pct" value={riskPct} onChange={(event) => setRiskPct(event.target.value)}
              inputMode="decimal" maxLength={40} required /></label>}
        </div>
        <details open={!quick}>
          <summary>Fees and commissions</summary>
          <div className="journal-fields mt-3">
            <label>Fees (USD) <input name="fees" value={fees} onChange={(event) => setFees(event.target.value)}
            inputMode="decimal" maxLength={40} required /></label>
            <label>Commissions (USD) <input name="commissions" value={commissions} onChange={(event) => setCommissions(event.target.value)}
            inputMode="decimal" maxLength={40} required /></label>
          </div>
        </details>
      </fieldset>
      <fieldset className="panel form-grid" disabled={disabled}>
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
        </> : monetaryRisk !== undefined ? <>
          <p>Monetary risk <Usd value={monetaryRisk} /></p>
          <p className="muted">Choose an actual exit result for every active target to preview P&amp;L.</p>
        </> : <p className="muted">{financialMessage}</p>}
      </section>
      <fieldset className="panel form-grid" disabled={disabled}>
        <legend>Timeframes and duration</legend>
        <div className="journal-fields">
          <label>Higher timeframe <input {...field('higher_timeframe')} maxLength={40} list="journal-timeframes" required /></label>
          <label>Lower timeframe <input {...field('lower_timeframe')} maxLength={40} list="journal-timeframes" required /></label>
        </div>
        <details open={!quick}>
          <summary>Duration and UTC timestamps</summary>
          <div className="journal-fields mt-3">
            <label>Duration days <input {...field('duration_days')} type="number" min={0} max={999999} required /></label>
            <label>Duration hours <input {...field('duration_hours')} type="number" min={0} max={23} required /></label>
            <label>Duration minutes <input {...field('duration_minutes')} type="number" min={0} max={59} required /></label>
            <label>Entry timestamp (UTC) <input {...field('entry_at')} type="datetime-local" /></label>
            <label>Exit timestamp (UTC) <input {...field('exit_at')} type="datetime-local" /></label>
          </div>
          <p className="muted">Use UTC for optional timestamps. With both timestamps, enter the matching duration.</p>
        </details>
        <datalist id="journal-timeframes">{['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W'].map((frame) => <option key={frame} value={frame} />)}</datalist>
      </fieldset>
      {templateRequest && riskMode === 'percentage' && <SaveTemplateControl id={templateRequest} form={formRef}
        disabled={disabled || !selection.selected || selection.loading || selection.failedVersion !== undefined} />}
      <Feedback feedback={feedback} />
      <div className="strategy-toolbar">
        <button type="submit" disabled={disabled || !selection.selected || selection.loading || selection.failedVersion !== undefined || incompleteExits || Boolean(quick && !metrics)}>{pending ? (edit ? 'Saving…' : 'Recording…') : (edit ? 'Save trade changes' : 'Record trade')}</button>
        <Link href={quick ? workspaceHref(quick.accountId) : edit ? journalPath + '/' + id : journalPath}>Cancel</Link>
      </div>
    </form>
  );
}
