import { requireLegacy } from './source';
import { scalar } from '../backup/schema';

// Match the UTC JSON representation emitted by PostgreSQL's backup function.
export function utc(ms:number) {
  return new Date(ms).toISOString().replace(/\.000Z$/,'Z').replace(/(\.\d*?[1-9])0+Z$/,'$1Z').replace('Z','+00:00');
}

export function localTimes(zone:string) {
  let formatter:Intl.DateTimeFormat | undefined;
  function wall(ms:number) {
    const parts = Object.fromEntries(formatter!.formatToParts(ms).map(p=>[p.type,p.value]));
    return Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute);
  }
  return (value:string) => {
    if (!value) return null;
    requireLegacy(/^\d{4}-\d\d-\d\dT\d\d:\d\d(:00)?$/.test(value) && value >= '1000' &&
      scalar(value.slice(0,16)+':00Z','t'),'Invalid local timestamp or unsupported seconds.');
    requireLegacy(/^[A-Za-z0-9_+/-]{1,64}$/.test(zone),'Specify the original IANA time zone for local entry and exit times.');
    try {
      formatter ??= new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',
        day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    } catch { requireLegacy(false,'Unknown source time zone. Use an IANA zone such as Europe/Sofia.'); }
    const local = Date.parse(value+'Z');
    const candidates = new Set<number>();
    for (const probe of [local-86400000,local,local+86400000]) {
      const ms = local - (wall(probe)-probe);
      if (wall(ms)===local) candidates.add(ms);
    }
    requireLegacy(candidates.size===1,'Ambiguous or nonexistent local time. Verify the source time zone.');
    return utc([...candidates][0]);
  };
}
