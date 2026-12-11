import 'server-only';

import { requireUser } from '../supabase/server';
import { calculateJournal, type JournalRequest } from './journal';
import { realizedAccount } from './series';
import type { AccountSnapshot, JournalFilters, JournalScope, JournalSnapshot, Period } from './types';

function unavailable(code: string | undefined) {
  return {
    state: 'unavailable' as const,
    reason: code === 'TL008' ? 'narrow_analytics_scope' : 'analytics_query_failed',
  };
}

export async function readJournalAnalytics(scope: JournalScope, filters: JournalFilters, request: JournalRequest) {
  const client = await requireUser();
  const { data, error } = await client.rpc('analytics_journal_snapshot', {
    p_account: scope.accountId ?? null, p_account_types: scope.accountTypes ?? null, p_filters: filters,
  });
  if (error || !data) return unavailable(error?.code);
  return { state: 'value' as const, ...calculateJournal(data as JournalSnapshot, request) };
}

export async function readRealizedAccountAnalytics(accountId: string, period: Period = {}) {
  const client = await requireUser();
  const { data, error } = await client.rpc('analytics_account_snapshot', {
    p_account: accountId, p_from: period.date_from ?? null, p_to: period.date_to ?? null,
  });
  if (error) return unavailable(error.code);
  if (!data) return { state: 'unavailable' as const, reason: 'account_unavailable' };
  return realizedAccount(data as AccountSnapshot);
}