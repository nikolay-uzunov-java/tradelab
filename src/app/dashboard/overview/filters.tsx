'use client';

import Link from 'next/link';
import { useState } from 'react';
import { accountTypes } from '@/lib/accounts';
import { dashboardPath, periods, settlementOptions, type DashboardOptions, type DashboardQuery } from '@/lib/analytics/dashboard-query';
import styles from './overview.module.css';

type Options = { accounts: Omit<DashboardOptions['accounts'][number], 'current_balance'>[]; strategies: DashboardOptions['strategies'] };
const textFilters = [['instrument', 'Instrument', 80], ['session', 'Trading session', 80],
  ['htf', 'Higher timeframe', 40], ['ltf', 'Lower timeframe', 40]] as const;

export function OverviewFilters({ options, values, action = dashboardPath, requireStrategy = false, hidden = [], label,
  strategyScopedHidden = [], calendarMonth, calendarDay }: {
  calendarDay?: string;
  calendarMonth?: string;
  options: Options; values?: DashboardQuery['values']; action?: string;
  requireStrategy?: boolean; hidden?: readonly (readonly [string, string])[]; label?: string;
  strategyScopedHidden?: readonly (readonly [string, string])[];
}) {
  const [scope, setScope] = useState(values?.account ?? '');
  const [month, setMonth] = useState(calendarMonth);
  const [period, setPeriod] = useState(values?.preset ?? 'all');
  const [strategy, setStrategy] = useState(values?.strategy ?? '');
  const selected = options.strategies.find((item) => item.id === strategy);
  const expanded = values && Boolean((!requireStrategy && values.strategy) || values.instrument || values.session || values.htf ||
    values.ltf || values.direction || values.settlement !== 'all');
  const strategyFields = <>
    <label>Strategy <select name="strategy" value={strategy} required={requireStrategy} onChange={(event) => setStrategy(event.target.value)}>
      <option value="">{requireStrategy ? 'Select a strategy' : 'All strategies'}</option>
      {options.strategies.map((item) =>
        <option value={item.id} key={item.id}>{item.name}{item.archived ? ' (archived)' : ''}</option>)}
    </select></label>
    <label>Exact strategy version
      <input key={strategy} name="version" type="number" min={1} max={selected?.current_version}
        disabled={!selected} defaultValue={strategy === values?.strategy ? values?.version : undefined}
        placeholder={selected ? 'All versions (1–' + selected.current_version + ')' : 'Choose a strategy'} />
    </label>
  </>;
  return (
    <form method="get" action={action} className={'panel ' + styles.filters}
      aria-label={label ?? (requireStrategy ? 'Strategy Lab filters' : 'Overview filters')}>
      {hidden.map(([key, value]) => <input type="hidden" name={key} value={value} key={key + ':' + value} />)}
      {strategy === values?.strategy && strategyScopedHidden.map(([key, value]) =>
        <input type="hidden" name={key} value={value} key={key + ':' + value} />)}
      {requireStrategy && <div className={styles.secondaryFilters}>{strategyFields}</div>}
      <div className={styles.mainFilters}>
        <label>Account scope
          <select name="account" value={scope} onChange={(event) => setScope(event.target.value)} required>
            <option value="">Select an account or type scope</option>
            {options.accounts.map((account) =>
              <option key={account.id} value={account.id}>{account.name} · {accountTypes[account.account_type]}</option>)}
            <option value="types">Aggregate selected account types</option>
          </select>
        </label>
        {calendarMonth ? <label>Calendar month (UTC)
          <input type="month" name="month" min="1000-01" max="9999-12" required defaultValue={calendarMonth}
            onChange={event => setMonth(event.target.value)} />
          {calendarDay && month === calendarMonth && <input type="hidden" name="day" value={calendarDay} />}
        </label> : <label>Period (UTC)
          <select name="period" value={period} onChange={(event) => setPeriod(event.target.value as typeof period)}>
            {Object.entries(periods).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
          </select>
        </label>}
        <div className={styles.actions}>
          <button type="submit">Apply filters</button>
          <Link href={action}>Reset</Link>
        </div>
      </div>
      <fieldset hidden={scope !== 'types'} disabled={scope !== 'types'} className={styles.typeFilters}>
        <legend>Include account types</legend>
        {Object.entries(accountTypes).map(([key, label]) => <label key={key}>
          <input type="checkbox" name="types" value={key} defaultChecked={values?.types.some((type) => type === key)} />
          {label}
        </label>)}
      </fieldset>
      {!calendarMonth && <div hidden={period !== 'custom'} className={styles.customDates}>
        <label>From date <input name="from" type="date" defaultValue={values?.from} disabled={period !== 'custom'} required /></label>
        <label>To date <input name="to" type="date" defaultValue={values?.to} disabled={period !== 'custom'} required /></label>
      </div>}
      <details open={expanded} className={styles.advanced}>
        <summary>Trade filters</summary>
        <div className={styles.secondaryFilters}>
          {!requireStrategy && strategyFields}
          <label>Direction <select name="direction" defaultValue={values?.direction ?? ''}>
            <option value="">All directions</option><option value="long">Long</option><option value="short">Short</option>
          </select></label>
          <label>Settlement <select name="settlement" defaultValue={values?.settlement ?? 'all'}>
            {Object.entries(settlementOptions).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
          </select></label>
          {textFilters.map(([name, label, maxLength]) =>
            <label key={name}>{label}<input name={name} defaultValue={values?.[name]} maxLength={maxLength} /></label>)}
        </div>
      </details>
    </form>
  );
}
