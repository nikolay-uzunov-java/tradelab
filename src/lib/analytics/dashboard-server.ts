import 'server-only';

import type { JournalParams } from '../journal-query';
import { requireUser } from '../supabase/server';
import { composeDashboardJournal, overviewJournalPageSize, recentJournalTrades } from './dashboard';
import { readDashboardQuery, type DashboardAccount, type DashboardStrategy } from './dashboard-query';
import { readJournalSnapshot, readRealizedAccount } from './server';

async function readAccounts(client: Awaited<ReturnType<typeof requireUser>>) {
  const accounts: DashboardAccount[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client.from('trading_account_details')
      .select('id,name,account_type,current_balance').order('id').range(offset, offset + pageSize - 1);
    if (error) return null;
    accounts.push(...data as DashboardAccount[]);
    if (data.length < pageSize) return accounts.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }
}

export async function readDashboardContext(params: JournalParams) {
  const client = await requireUser();
  const [accounts, choices] = await Promise.all([readAccounts(client), client.rpc('journal_options')]);
  if (!accounts || choices.error || !choices.data) return { state: 'unavailable' as const };
  const options = { accounts, strategies: choices.data.strategies as DashboardStrategy[] };
  try {
    return { state: 'value' as const, client, options, query: readDashboardQuery(params, options) };
  } catch (error) {
    return { state: 'invalid' as const, options, message: error instanceof Error ? error.message : 'Check the Overview filters.' };
  }
}

export async function loadDashboard(params: JournalParams) {
  const result = await readDashboardContext(params);
  if (result.state !== 'value') return result;
  const { client, options, query } = result;
  if (!query.scope) return { state: 'select_scope' as const, options, query };

  const [journal, ledger] = await Promise.all([
    readJournalSnapshot(client, query.scope, query.filters),
    query.account ? readRealizedAccount(client, query.account.id, query.period) : null,
  ]);
  return {
    state: 'value' as const, options, query, ledger,
    journal: journal.state === 'value'
      ? { state: 'value' as const, report: composeDashboardJournal(journal.snapshot, query.account?.name) }
      : journal,
  };
}

export async function loadDashboardJournalPage(params: JournalParams) {
  const result = await readDashboardContext(params);
  if (result.state !== 'value') return result;
  const { client, options, query } = result;
  if (!query.scope) return { state: 'select_scope' as const };
  const journal = await readJournalSnapshot(client, query.scope, query.filters);
  if (journal.state !== 'value') return journal;
  return {
    state: 'value' as const, query, options,
    page: recentJournalTrades(journal.snapshot, (query.pageNumber - 1) * overviewJournalPageSize,
      overviewJournalPageSize, query.account?.name),
  };
}