import { readFileSync } from 'node:fs';
import { compareRules, groupJournal } from '../src/lib/analytics/groups';
import { journalAnalytics } from '../src/lib/analytics/journal';
import { realizedAccount } from '../src/lib/analytics/series';
import type { AccountSnapshot, JournalSnapshot } from '../src/lib/analytics/types';

// The guarded stack runner supplies a snapshot of its synthetic database through stdin.
const { journal, account } = JSON.parse(readFileSync(0, 'utf8')) as { journal: JournalSnapshot; account: AccountSnapshot };
const dataset = Number(process.argv[2]);
const strategy = journal.versions[0].strategy_id;

const operations = {
  journal_summary: () => journalAnalytics(journal),
  rule_combination_groups: () => groupJournal(journal, 'rule_combination'),
  individual_rule_comparison: () => compareRules(journal, strategy),
  realized_account: () => {
    const report = realizedAccount(account);
    if (report.state !== 'value') throw Error(report.reason);
    return report;
  },
};

function percentile(sorted: number[], fraction: number) {
  const offset = (sorted.length - 1) * fraction;
  const lower = Math.floor(offset);
  return sorted[lower] + (sorted[Math.ceil(offset)] - sorted[lower]) * (offset - lower);
}

for (const [operation, calculate] of Object.entries(operations)) {
  const samples = [];
  let maxBytes = 0;
  for (let iteration = 0; iteration <= 25; iteration++) {
    const start = performance.now();
    const result = calculate();
    samples.push(performance.now() - start);
    maxBytes = Math.max(maxBytes, Buffer.byteLength(JSON.stringify(result)));
  }
  const warm = samples.slice(1).sort((a, b) => a - b);
  console.log(JSON.stringify({ dataset, operation,
    records: operation === 'realized_account' ? account.movements.length : journal.trades.length,
    first_ms: samples[0].toFixed(3), median_ms: percentile(warm, 0.5).toFixed(3),
    p95_ms: percentile(warm, 0.95).toFixed(3), max_bytes: maxBytes }));
}