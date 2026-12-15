import 'server-only';

import type { JournalParams } from '../journal-query';
import { readDashboardContext } from './dashboard-server';
import { composeStrategyLab, LabSelectionError, type HistoricalRule, type LabVersion } from './lab-analysis';
import { readLabQuery } from './lab-query';
import { readJournalSnapshot } from './server';
import type { HistoricalVersion } from './types';

type Client = Extract<Awaited<ReturnType<typeof readDashboardContext>>, { state: 'value' }>['client'];
type HistoricalRow = { version: number; rule_id: string; name: string; description?: string | null };

export async function historyRules(client: Client, strategy: string, definitions: boolean) {
  const size = 500;
  const rows: HistoricalRow[] = [];
  let bytes = 0;
  for (let offset = 0; ; offset += size) {
    const { data, error } = await client.from('strategy_version_rules')
      .select(definitions ? 'version,rule_id,name,description' : 'version,rule_id,name')
      .eq('strategy_id', strategy).order('version').order('position').range(offset, offset + size - 1);
    if (error || !data) return { state: 'unavailable' as const, reason: 'analytics_query_failed' };
    rows.push(...data as unknown as HistoricalRow[]);
    bytes += Buffer.byteLength(JSON.stringify(data));
    if (rows.length > 20000 || bytes > 32 * 1024 * 1024) return { state: 'unavailable' as const, reason: 'lab_definition_limit' };
    if (data.length < size) return { state: 'value' as const, rows };
  }
}

async function versionNames(client: Client, strategy: string, version?: number) {
  const versions: Omit<HistoricalVersion, 'rules'>[] = [];
  for (let offset = 0; ; offset += 500) {
    const query = client.from('strategy_versions').select('strategy_id,version,name').eq('strategy_id', strategy);
    if (version) query.eq('version', version);
    const { data, error } = await query.order('version').range(offset, offset + 499);
    if (error || !data) return { state: 'unavailable' as const, reason: 'analytics_query_failed' };
    versions.push(...data);
    if (versions.length > 20000) return { state: 'unavailable' as const, reason: 'lab_definition_limit' };
    if (data.length < 500) return { state: 'value' as const, versions };
  }
}

export async function readStrategyLab(params: JournalParams) {
  const scope = await readDashboardContext(params);
  if (scope.state !== 'value') return scope;
  const { options, query, client } = scope;
  let lab;
  try {
    lab = readLabQuery(params);
  } catch (error) {
    return { state: 'invalid' as const, scope: query, options,
      message: error instanceof Error ? error.message : 'Check the Strategy Lab filters.' };
  }
  try {
    const strategy = query.filters.strategy_id;
    if (!strategy || !query.scope) return { state: 'choose' as const, scope: query, options, lab };
    const needDefinitions = lab.tab === 'versions' && !lab.group;
    const needPicker = lab.tab === 'combinations' && (!lab.group || lab.ruleIds.length > 0);
    const [journal, rules, names] = await Promise.all([
      readJournalSnapshot(client, query.scope, query.filters),
      needDefinitions || needPicker ? historyRules(client, strategy, needDefinitions) : null,
      needDefinitions ? versionNames(client, strategy, query.filters.strategy_version) : null,
    ]);
    if (journal.state !== 'value') return { ...journal, options, scope: query, lab };
    if (rules?.state === 'unavailable') return { ...rules, options, scope: query, lab };
    if (names?.state === 'unavailable') return { ...names, options, scope: query, lab };

    const logical = new Map<string, { id: string; name: string; version: number }>();
    const definitions = new Map<number, HistoricalRule[]>();
    for (const row of rules?.rows ?? []) {
      logical.set(row.rule_id, { id: row.rule_id, name: row.name, version: row.version });
      if (!needDefinitions) continue;
      const rule = { id: row.rule_id, name: row.name, description: row.description ?? null, version: row.version };
      const list = definitions.get(row.version);
      if (list) list.push(rule);
      else definitions.set(row.version, [rule]);
    }
    const catalog: LabVersion[] = names?.versions.map((version) => ({
      ...version, rules: definitions.get(version.version) ?? [],
    })) ?? [...journal.snapshot.versions];
    const report = composeStrategyLab(journal.snapshot, strategy, lab, catalog, query.account?.name, new Set(logical.keys()));
    const picker = lab.tab === 'combinations' && !lab.group
      ? [...logical.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)) : [];
    return { state: 'value' as const, scope: query, lab, options, report, picker };
  } catch (error) {
    if (error instanceof LabSelectionError) return { state: 'invalid' as const, scope: query, lab, options, message: error.message };
    return { state: 'unavailable' as const, reason: 'analytics_query_failed', scope: query, lab, options };
  }
}
