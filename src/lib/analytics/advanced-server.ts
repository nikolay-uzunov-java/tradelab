import 'server-only';

import type { JournalParams } from '../journal-query';
import { AdvancedSelectionError, composeAdvancedAnalytics } from './advanced-analysis';
import { pickerPageSize, readAdvancedQuery, strategyDimension } from './advanced-query';
import { readDashboardContext } from './dashboard-server';
import { historyRules } from './lab-server';
import { readJournalSnapshot } from './server';

export async function readAdvancedAnalytics(params: JournalParams) {
  const context = await readDashboardContext(params);
  if (context.state !== 'value') return context;
  const { options, query: scope, client } = context;
  let query;
  try {
    query = readAdvancedQuery(params);
  } catch (error) {
    return { state: 'invalid' as const, scope, options,
      message: error instanceof Error ? error.message : 'Check the analysis controls.' };
  }
  try {
    const strategy = scope.filters.strategy_id;
    if (!strategy && (query.match || query.dimensions.some(strategyDimension))) {
      return { state: 'invalid' as const, options, scope, query,
        message: 'Choose a strategy before using strategy versions or rule-based analysis.' };
    }
    if (!scope.scope) return { state: 'choose' as const, options, scope, query };

    const [journal, rules] = await Promise.all([
      readJournalSnapshot(client, scope.scope, scope.filters),
      strategy && query.view === 'combined' && (!query.group || query.ruleIds.length)
        ? historyRules(client, strategy, false) : null,
    ]);
    if (journal.state !== 'value') return { ...journal, options, scope, query };
    if (rules?.state === 'unavailable') return { ...rules, options, scope, query };
    const catalog = new Map<string, { id: string; name: string; version: number }>();
    for (const row of rules?.rows ?? []) catalog.set(row.rule_id, { id: row.rule_id, name: row.name, version: row.version });
    const report = composeAdvancedAnalytics(journal.snapshot, query, {
      strategy, account: scope.account?.name, ownedRules: new Set(catalog.keys()),
    });
    const choices = query.view === 'combined' && !query.group ? [...catalog.values()]
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)) : [];
    const offset = (query.rulePage - 1) * pickerPageSize;
    const rows = choices.slice(offset, offset + pickerPageSize);
    const visible = new Set(rows.map(({ id }) => id));
    const picker = {
      rows, total: choices.length,
      selectedElsewhere: query.ruleIds.filter((id) => !visible.has(id)),
    };
    return { state: 'value' as const, scope, query, options, report, picker };
  } catch (error) {
    if (error instanceof AdvancedSelectionError) return { state: 'invalid' as const, scope, options, message: error.message };
    return { state: 'unavailable' as const, reason: 'analytics_query_failed', scope, options, query };
  }
}
