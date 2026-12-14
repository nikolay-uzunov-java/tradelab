import { readFileSync } from 'node:fs';
import { composeStrategyLab } from '../src/lib/analytics/lab-analysis';
import { readLabQuery } from '../src/lib/analytics/lab-query';
import type { JournalSnapshot } from '../src/lib/analytics/types';

const datasets = JSON.parse(readFileSync(0, 'utf8')) as Record<string, JournalSnapshot>;

function percentile(sorted: number[], fraction: number) {
  const offset = (sorted.length - 1) * fraction;
  const lower = Math.floor(offset);
  return sorted[lower] + (sorted[Math.ceil(offset)] - sorted[lower]) * (offset - lower);
}

for (const [scenario, snapshot] of Object.entries(datasets)) {
  const strategy = snapshot.versions[0].strategy_id;
  const firstRule = snapshot.versions[0].rules[0].id;
  const overview = composeStrategyLab(snapshot, strategy, readLabQuery({}));
  if (overview.kind !== 'overview') throw Error('Expected overview.');
  const chart = { key: 'journal', title: 'Journal cumulative P&L', unit: 'usd',
    note: 'Retrospective results by trade date and canonical journal order. The baseline starts at $0.00.',
    points: overview.baseline.journal.points.map(({ at, value }) => ({ at, value })), pointCount: overview.baseline.journal.pointCount };
  const combinations = composeStrategyLab(snapshot, strategy, readLabQuery({ tab: 'combinations' }));
  if (combinations.kind !== 'groups') throw Error('Expected exact groups.');
  const views = {
    overview: {},
    rules: { tab: 'rules' },
    exact_rank: { tab: 'combinations', rank: 'netr' },
    contains: { tab: 'combinations', match: 'contains', rule: firstRule },
    counts: { tab: 'count' },
    versions: { tab: 'versions' },
    drill_page: { tab: 'combinations', match: 'contains', rule: firstRule, group: 'matches',
      tpage: snapshot.trades.length > 100 ? '2' : '1' },
  };
  console.log(JSON.stringify({ dataset: snapshot.trades.length, scenario, observed: combinations.observedGroups }));
  for (const [operation, params] of Object.entries(views)) {
    const query = readLabQuery(params);
    const samples = [];
    let bytes = 0;
    for (let iteration = 0; iteration <= 15; iteration++) {
      const start = performance.now();
      const result = composeStrategyLab(snapshot, strategy, query);
      samples.push(performance.now() - start);
      bytes = Math.max(bytes, Buffer.byteLength(JSON.stringify(result)));
    }
    const warm = samples.slice(1).sort((a, b) => a - b);
    console.log(JSON.stringify({ dataset: snapshot.trades.length, scenario, operation, bytes,
      chart_bytes: operation === 'overview' ? Buffer.byteLength(JSON.stringify({ series: [chart], periodLabel: 'All time · UTC' })) : 0,
      first_ms: samples[0].toFixed(3), median_ms: percentile(warm, 0.5).toFixed(3), p95_ms: percentile(warm, 0.95).toFixed(3) }));
  }
}