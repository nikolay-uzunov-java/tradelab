import { readFileSync } from 'node:fs';
import { composeAdvancedAnalytics } from '../src/lib/analytics/advanced-analysis';
import { readAdvancedQuery } from '../src/lib/analytics/advanced-query';
import type { JournalSnapshot } from '../src/lib/analytics/types';
import type { JournalParams } from '../src/lib/journal-query';

function percentile(sorted: number[], fraction: number) {
  const offset = (sorted.length - 1) * fraction;
  const lower = Math.floor(offset);
  return sorted[lower] + (sorted[Math.ceil(offset)] - sorted[lower]) * (offset - lower);
}

const datasets = JSON.parse(readFileSync(0, 'utf8')) as Record<string, JournalSnapshot>;
for (const [scenario, snapshot] of Object.entries(datasets)) {
  const strategy = snapshot.versions[0].strategy_id;
  const selector = { strategy };
  const timeframes = composeAdvancedAnalytics(snapshot, readAdvancedQuery({ view: 'timeframes' }), selector);
  const combined = { view: 'combined', dim: ['rule_combination', 'htf', 'ltf'] };
  const observed = composeAdvancedAnalytics(snapshot, readAdvancedQuery(combined), selector);
  if (timeframes.kind !== 'groups' || !timeframes.heatmap || observed.kind !== 'groups') throw Error('Expected groups.');
  const views: Record<string, JournalParams> = {
    overview: {},
    heatmap: { view: 'timeframes', heat: 'netr' },
    rr: { view: 'rr', rank: 'netr' },
    targets: { view: 'targets', mode: 'outcomes' },
    duration: { view: 'duration' },
    combined_rank: { ...combined, rank: 'netr' },
    contains: { ...combined, match: 'contains', rule: snapshot.versions[0].rules[0].id },
    drill_page: { ...combined, group: observed.rows[0].id, tpage: observed.rows[0].eligible > 30 ? '2' : '1' },
  };
  console.log(JSON.stringify({ dataset: snapshot.trades.length, scenario, observed: observed.observedGroups,
    htf: timeframes.heatmap.rows.total, ltf: timeframes.heatmap.columns.total,
    twoTargets: snapshot.trades.filter((trade) => trade.targets.length === 2).length }));
  for (const [operation, params] of Object.entries(views)) {
    const query = readAdvancedQuery(params);
    const samples = [];
    let bytes = 0, chart_bytes = 0;
    for (let iteration = 0; iteration <= 15; iteration++) {
      const start = performance.now();
      const result = composeAdvancedAnalytics(snapshot, query, selector);
      samples.push(performance.now() - start);
      bytes = Math.max(bytes, Buffer.byteLength(JSON.stringify(result)));
      if (result.kind === 'overview') {
        const { journal } = result.baseline;
        chart_bytes = Buffer.byteLength(JSON.stringify({ periodLabel: 'All time · UTC', series: [{
          key: 'journal', title: 'Journal cumulative P&L', unit: 'usd',
          note: 'Retrospective results by trade date and canonical journal order. The baseline starts at $0.00.',
          points: journal.points.map(({ at, value }) => ({ at, value })), pointCount: journal.pointCount,
        }] }));
      }
    }
    const warm = samples.slice(1).sort((a, b) => a - b);
    console.log(JSON.stringify({ dataset: snapshot.trades.length, scenario, operation, bytes, chart_bytes,
      first_ms: samples[0].toFixed(3), median_ms: percentile(warm, 0.5).toFixed(3), p95_ms: percentile(warm, 0.95).toFixed(3) }));
  }
}