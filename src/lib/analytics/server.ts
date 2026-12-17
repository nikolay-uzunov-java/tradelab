import 'server-only';

import { requireUser } from '../supabase/server';
import { calculateJournal, type JournalRequest } from './journal';
import { realizedAccount } from './series';
import type { AccountSnapshot, JournalFilters, JournalScope, JournalSnapshot, Period } from './types';

type AuthenticatedClient = Awaited<ReturnType<typeof requireUser>>;

export function unavailable(code: string | undefined) {
  return {
    state: 'unavailable' as const,
    reason: code === 'TL008' ? 'narrow_analytics_scope' : 'analytics_query_failed',
  };
}

export async function readJournalSnapshot(client: AuthenticatedClient, scope: JournalScope, filters: JournalFilters) {
  const { data, error } = await client.rpc('analytics_journal_snapshot', {
    p_account: scope.accountId ?? null, p_account_types: scope.accountTypes ?? null, p_filters: filters,
  });
  if (error || !data) return unavailable(error?.code);
  return { state: 'value' as const, snapshot: data as JournalSnapshot };
}

export async function readJournalAnalytics(scope: JournalScope, filters: JournalFilters, request: JournalRequest) {
  const result = await readJournalSnapshot(await requireUser(), scope, filters);
  if (result.state !== 'value') return result;
  return { state: 'value' as const, ...calculateJournal(result.snapshot, request) };
}

export async function readAccountSnapshot(client: AuthenticatedClient, accountId: string, period: Period = {}) {
  const { data, error } = await client.rpc('analytics_account_snapshot', {
    p_account: accountId, p_from: period.date_from ?? null, p_to: period.date_to ?? null,
  });
  if (error) return unavailable(error.code);
  if (!data) return { state: 'unavailable' as const, reason: 'account_unavailable' };
  return { state: 'value' as const, snapshot: data as AccountSnapshot };
}

export async function readRealizedAccount(client: AuthenticatedClient, accountId: string, period: Period = {}) {
  const result = await readAccountSnapshot(client, accountId, period);
  return result.state === 'value' ? realizedAccount(result.snapshot) : result;
}

export async function readRealizedAccountAnalytics(accountId: string, period: Period = {}) {
  return readRealizedAccount(await requireUser(), accountId, period);
}
