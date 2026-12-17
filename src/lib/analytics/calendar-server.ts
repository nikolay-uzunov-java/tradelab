import 'server-only';

import type { JournalParams } from '../journal-query';
import { calendarActivity, calendarPeriod, calendarReport, type CalendarSnapshot } from './calendar';
import { overviewJournalPageSize } from './dashboard';
import { readDashboardContext } from './dashboard-server';
import { readAccountSnapshot, unavailable } from './server';
import type { ProjectState } from '../backtesting';

export async function loadCalendar(params: JournalParams) {
  let period;
  try { period = calendarPeriod(params); }
  catch { return { state: 'invalid' as const, message: 'Choose a valid UTC month, date and view.' }; }
  const context = await readDashboardContext({ ...params, period: 'custom', from: period.from, to: period.to });
  if (context.state !== 'value') return context;
  const { client, query, options } = context;
  const projects = new Map<string, { name: string; state: ProjectState }>();
  if (options.accounts.some(a => a.account_type === 'backtesting')) {
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await client.from('backtesting_projects').select('account_id,name,state')
        .order('account_id').range(offset, offset + 499);
      if (error || !data) return unavailable(error?.code);
      for (const project of data) projects.set(project.account_id, project);
      if (data.length < 500) break;
    }
  }
  const accounts = options.accounts.map(({ id, name, account_type }) => {
    const project = projects.get(id);
    return { id, account_type, name: project ? project.name + ' (project)' : name };
  });
  const base = { query, period, options: { accounts, strategies: options.strategies },
    project: query.account ? projects.get(query.account.id) : undefined };
  if (!query.scope) return { ...base, state: 'select' as const };
  if (period.view === 'activity') {
    if (!query.account) return { ...base, state: 'single' as const };
    const ledger = await readAccountSnapshot(client, query.account.id, query.period);
    return { ...base, state: 'activity' as const,
      activity: ledger.state === 'value' ? calendarActivity(ledger.snapshot) : ledger };
  }
  const { data, error } = await client.rpc('calendar_journal_snapshot', {
    p_account: query.scope.accountId ?? null, p_account_types: query.scope.accountTypes ?? null,
    p_filters: query.filters, p_day: period.day ?? null, p_offset: (query.pageNumber - 1) * overviewJournalPageSize,
  });
  if (error || !data) return { ...base, state: 'failed' as const, reason: unavailable(error?.code).reason };
  const snapshot = data as CalendarSnapshot;
  try {
    return { ...base, state: 'journal' as const, types: snapshot.account_types,
      ...calendarReport(snapshot, period, query.pageNumber) };
  } catch {
    return { ...base, state: 'failed' as const, reason: 'invalid_snapshot' };
  }
}

export type CalendarJournal = Extract<Awaited<ReturnType<typeof loadCalendar>>, { state: 'journal' }>;
