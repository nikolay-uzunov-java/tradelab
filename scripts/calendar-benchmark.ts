import { readFileSync } from 'node:fs';
import { calendarPeriod, calendarReport, type CalendarSnapshot } from '../src/lib/analytics/calendar';

const snapshot = JSON.parse(readFileSync(0, 'utf8')) as CalendarSnapshot;
for (const day of [undefined, '2024-01-02']) {
  const period = calendarPeriod({ month: '2024-01', day });
  const warm = [];
  let bytes = 0, dailyBytes = 0;
  for (let i = 0; i <= 15; i++) {
    const start = performance.now();
    const report = calendarReport(snapshot, period);
    if (i) warm.push(performance.now() - start);
    bytes = Buffer.byteLength(JSON.stringify(report.monthly));
    if (report.daily) dailyBytes = Buffer.byteLength(JSON.stringify(report.daily));
  }
  warm.sort((a,b) => a - b);
  console.log(JSON.stringify({ dataset: snapshot.trades.length, operation: day ? 'compose_day' : 'compose_month',
    median_ms: warm[7].toFixed(3), p95_ms: (warm[13] * .7 + warm[14] * .3).toFixed(3), bytes, dailyBytes }));
}
