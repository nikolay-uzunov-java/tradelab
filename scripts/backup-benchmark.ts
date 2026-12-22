import { readFileSync } from 'node:fs';
import { inspectDocument, parseDocument } from '../src/lib/restore/parse';
import { remap } from '../src/lib/restore/remap';
import { serializeBackup, validatedBody, verifyBackup } from '../src/lib/backup/archive';

function report() {
  const input = readFileSync(0, 'utf8');
  if (process.argv[2] === '--remap-upgrade') {
    const file = serializeBackup(validatedBody(JSON.parse(input)));
    const archive = inspectDocument(parseDocument(file));
    process.stdout.write(JSON.stringify(remap(archive.data)));
    return;
  }
  if (process.argv[2] === '--verify-upgrade') {
    const { data } = verifyBackup(serializeBackup(validatedBody(JSON.parse(input))));
    if (!data.trade_revisions.some(r => !('fixed_risk_amount' in r.snapshot) && r.snapshot.net_pnl === '150.00')) {
      throw new Error('Missing pre-ledger trade');
    }
    console.log('Populated upgrade backup verified.');
    return;
  }
  const validation: number[] = [], generation: number[] = [];
  let bytes = 0;
  let counts;
  for (let i = 0; i <= 5; i++) {
    const start = performance.now();
    const snapshot = JSON.parse(input);
    const parsed = performance.now();
    const body = validatedBody(snapshot);
    const checked = performance.now();
    bytes = Buffer.byteLength(serializeBackup(body));
    if (i) {
      validation.push(checked - parsed);
      generation.push(performance.now() - start);
    }
    counts = body.manifest;
  }
  const stats = (times: number[]) => {
    times.sort((a,b) => a-b);
    return {median:times[2],p95:times[4]};
  };
  console.log(JSON.stringify({ trades:counts?.trades, revisions:counts?.trade_revisions, movements:counts?.account_ledger,
    bytes, validation:stats(validation), generation:stats(generation), peakKiB:process.resourceUsage().maxRSS }));
}
try { report(); }
catch (error) {
  // A JSON parse exception can contain part of the input. Only report code locations.
  console.error(error instanceof Error ? error.stack?.split('\n').filter(line => /^ +at /.test(line)).slice(0,5) : 'Backup failed');
  process.exitCode = 1;
}
