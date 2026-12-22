import { legacyFixture } from '../tests/support/legacy';
import { mapLegacy,reconcileLegacy } from '../src/lib/legacy/convert';
import { parseLegacy } from '../src/lib/legacy/source';
import { BackupLimit } from '../src/lib/backup/schema';

const trades=Number(process.argv[2]);
if (![100,1000,10000,20000].includes(trades)) throw new Error('Unsupported benchmark size');
const seed=legacyFixture();
const raw=JSON.stringify({...seed,trades:Array.from({length:trades},(_,i)=>({...seed.trades[i%4],id:'trade-'+i}))});
const samples=[[],[],[]] as number[][];
let payload='';
for(let i=0;i<6;i++) {
  const started=performance.now();
  let source;
  try { source=parseLegacy(raw); }
  catch(e) {
    if (!(e instanceof BackupLimit) || trades!==20000) throw e;
    console.log(JSON.stringify({trades,bytes:Buffer.byteLength(raw),rejected:'limit',peakKiB:process.resourceUsage().maxRSS}));
    process.exit(0);
  }
  const parsed=performance.now();
  const data=mapLegacy(source,'backtesting','');
  const mapped=performance.now();
  const result=reconcileLegacy(data);
  if (!result.balanced || result.summary.trades!==trades) throw Error('Reconciliation failed');
  payload=result.payload;
  if (i) {
    samples[0].push(parsed-started);
    samples[1].push(mapped-parsed);
    samples[2].push(performance.now()-mapped);
  }
}
const metrics=samples.map(values=>{
  values.sort((a,b)=>a-b);
  return {median:values[2],p95:values[4]};
});
const stats={trades,bytes:Buffer.byteLength(raw),mappedBytes:Buffer.byteLength(payload),metrics,peakKiB:process.resourceUsage().maxRSS};
// Emit the synthetic payload only to the guarded runner's in-memory pipe.
console.log(JSON.stringify(stats));
if (process.argv[3]==='--pipe') process.stdout.write(payload);
