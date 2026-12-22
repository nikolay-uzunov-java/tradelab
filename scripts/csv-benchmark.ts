import { readFileSync } from 'node:fs';
import { renderReport } from '../src/lib/csv/reports';
import { exportQuery } from '../src/lib/csv/query';

function times(samples: number[]) {
  if (samples.length !== 5 || !samples.every(Number.isFinite)) throw Error('Invalid timings');
  const sorted = samples.sort((a,b)=>a-b);
  return [sorted[2],sorted[4]].map(n=>n.toFixed(1)).join('/');
}

function run() {
  const [, , kind, count] = process.argv;
  const positions = Number(count);
  const rows = new Map([
    ['journal',positions], ['history',positions], ['ledger',positions * 5 / 2],
    ['calendar',31], ['strategy',2], ['backtesting',1],
  ]);
  const id = '00000000-0000-4000-8000-000000000370';
  const params = new URLSearchParams({ report:kind==='history'?'journal':kind,account:id });
  if (kind==='history') params.set('mode','history');
  if (kind==='calendar') {
    params.set('period','custom');
    params.set('from','2024-01-01');
    params.set('to','2024-01-31');
  }
  const query = exportQuery(params, {
    accounts:[{id,name:'Release sample',account_type:'backtesting',current_balance:'10000'}], strategies:[],
  });
  const input = readFileSync(0,'utf8').trimEnd();
  const split = input.indexOf('\n');
  const sql = times(JSON.parse(input.slice(0,split)));
  const body = input.slice(split+1);
  const snapshot = JSON.parse(body);
  const measured = [];
  let file = '';
  for (let i=0;i<6;i++) {
    const start = performance.now();
    file = renderReport(query,snapshot);
    if (i) measured.push(performance.now()-start);
  }
  // This controlled seed uses no embedded newlines.
  const actual = file.split('\r\n').length-2;
  if (actual!==rows.get(kind)) throw Error('Unexpected export size');
  console.log('CSV-BENCH', JSON.stringify({positions,kind,rows:actual,sqlMs:sql,renderMs:times(measured),
    snapshotBytes:Buffer.byteLength(body),fileBytes:Buffer.byteLength(file),peakKiB:process.resourceUsage().maxRSS}));
}

try { run(); } catch {
  console.error('CSV benchmark failed. Synthetic payload omitted.');
  process.exitCode = 1;
}
