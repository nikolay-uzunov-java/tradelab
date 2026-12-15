import { readFileSync } from 'node:fs';
import { journalAnalytics } from '../src/lib/analytics/journal';
import { realizedAccount } from '../src/lib/analytics/series';
import { buildChartSeries } from '../src/lib/analytics/dashboard-display';
import type { AccountSnapshot, JournalSnapshot } from '../src/lib/analytics/types';
import { dailyBacktesting } from '../src/lib/backtesting';

function quantile(sorted: number[], fraction: number) {
  const offset = (sorted.length - 1) * fraction;
  const lower = Math.floor(offset);
  return sorted[lower] + (sorted[Math.ceil(offset)] - sorted[lower]) * (offset - lower);
}

const { journal, ledger } = JSON.parse(readFileSync(0, 'utf8')) as { journal: JournalSnapshot; ledger: AccountSnapshot };
const operations = {
  overview: () => {
    const report = journalAnalytics(journal);
    const realized = realizedAccount(ledger);
    if (realized.state !== 'value') throw Error('Expected reconciled ledger.');
    const series = buildChartSeries(report, realized);
    return { data: { report, realized }, chartBytes: Buffer.byteLength(JSON.stringify({ series, periodLabel: 'All time · UTC' })) };
  },
  daily_page: () => ({ data: dailyBacktesting(journal, 0, '2024-05-01'), chartBytes: 0 }),
};
for (const [operation, run] of Object.entries(operations)) {
  const observations = [];
  let bytes = 0, chart_bytes = 0;
  for (let i = 0; i <= 15; i++) {
    const start = performance.now();
    const result = run();
    observations.push(performance.now() - start);
    bytes = Math.max(bytes, Buffer.byteLength(JSON.stringify(result.data)));
    chart_bytes = Math.max(chart_bytes, result.chartBytes);
  }
  const warm = observations.slice(1).sort((a, b) => a - b);
  console.log(JSON.stringify({ dataset: journal.trades.length, operation, bytes, chart_bytes, first_ms: observations[0].toFixed(3),
    median_ms: quantile(warm, .5).toFixed(3), p95_ms: quantile(warm, .95).toFixed(3) }));
}
