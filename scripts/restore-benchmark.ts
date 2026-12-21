import { readFileSync } from 'node:fs';
import { serializeBackup, validatedBody } from '../src/lib/backup/archive';
import { restoreLimits } from '../src/lib/restore/limits';
import { inspectDocument, parseDocument, decodeUpload } from '../src/lib/restore/parse';
import { remap } from '../src/lib/restore/remap';

const bytes = Buffer.from(serializeBackup(validatedBody(JSON.parse(readFileSync(0,'utf8')))));
if (bytes.length > restoreLimits.bytes) {
  let rejected = false;
  try { decodeUpload(bytes); } catch { rejected = true; }
  if (!rejected) throw Error('Expected size rejection');
  console.log(JSON.stringify({bytes:bytes.length,rejected:'size',peakKiB:process.resourceUsage().maxRSS}));
} else {
  const phases = [[],[],[]] as number[][];
  let payload = '';
  for (let i=0;i<6;i++) {
    const start = performance.now();
    const document = parseDocument(decodeUpload(bytes));
    const parsed = performance.now();
    const body = inspectDocument(document);
    const validated = performance.now();
    payload = JSON.stringify(remap(body.data));
    if(i) {
      phases[0].push(parsed-start);
      phases[1].push(validated-parsed);
      phases[2].push(performance.now()-validated);
    }
  }
  const metrics = phases.map(times => {
    times.sort((a,b)=>a-b);
    return {median:times[2],p95:times[4]};
  });
  // Only the isolated runner captures stdout, in memory, for COPY FROM STDIN.
  process.stdout.write(JSON.stringify({bytes:bytes.length,metrics,peakKiB:process.resourceUsage().maxRSS})+'\n'+payload);
}
