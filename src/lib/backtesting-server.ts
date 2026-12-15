import 'server-only';

import { journalAnalytics } from './analytics/journal';
import { readJournalSnapshot, readRealizedAccount } from './analytics/server';
import type { Period } from './analytics/types';
import { type BacktestingWorkspace } from './backtesting';
import { requireUser } from './supabase/server';

type Client = Awaited<ReturnType<typeof requireUser>>;

export async function readWorkspaces(client: Client, ids: string[] | null = null, offset = 0) {
  const { data, error } = await client.rpc('backtesting_workspaces', { p_ids: ids, p_offset: offset });
  return error ? null : (data ?? []) as BacktestingWorkspace[];
}

export async function workspaceReport(client: Client, account: string, period: Period = {}) {
  const [journal, posted] = await Promise.all([
    readJournalSnapshot(client, { accountId: account }, period),
    readRealizedAccount(client, account, period),
  ]);
  if (journal.state === 'unavailable') return { journal, posted };
  const versions = journal.snapshot.versions;
  return { journal: { state: 'value' as const, report: journalAnalytics(journal.snapshot), versionCount: versions.length,
    versions: versions.slice(0, 5).map((entry) => ({ name: entry.name, version: entry.version })) }, posted };
}
