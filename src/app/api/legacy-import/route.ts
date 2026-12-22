import { createHash } from 'node:crypto';
import { BackupLimit } from '@/lib/backup/schema';
import { mapLegacy, reconcileLegacy } from '@/lib/legacy/convert';
import { legacyLimits } from '@/lib/legacy/limits';
import { LegacyProblem, parseLegacy } from '@/lib/legacy/source';
import { confirmPreview, issuePreview } from '@/lib/restore/authorize';
import { fail, headers, withUpload } from '@/lib/restore/http';
import { UnsupportedFormat } from '@/lib/restore/parse';

export async function POST(request:Request) {
  return withUpload(request,'legacy',legacyLimits.bytes,async({text,owner,preview,eligible,commit})=>{
    const other=request.headers.get('x-legacy-other')??'';
    const zone=request.headers.get('x-legacy-zone')??'';
    if (!['','personal','demo','prop_firm','backtesting'].includes(other) || zone.length>64) return fail(400,'request');
    const digest=createHash('sha256').update(JSON.stringify(['legacy-v1.6',other,zone])).update(text).digest('hex');
    const binding='legacy-import:'+digest;
    const id=preview?null:confirmPreview(owner,binding,request.headers.get('x-legacy-preview')??'');
    if (!preview && (!id || request.headers.get('x-legacy-consent')!=='import-all')) return fail(409,'preview');
    let report;
    try {
      report=reconcileLegacy(mapLegacy(parseLegacy(text),other,zone));
    } catch (reason) {
      if (reason instanceof BackupLimit) return fail(413,'limit');
      if (reason instanceof UnsupportedFormat) return fail(422,'version');
      if (reason instanceof LegacyProblem) return Response.json({error:'incompatible',detail:reason.message},{headers,status:422});
      return fail(422,'invalid');
    }
    const {summary,balanced,payload,rows}=report;
    if (preview) {
      const available=await eligible();
      return Response.json({summary,balanced,eligible:available,rows,
        token:available && rows && balanced?issuePreview(owner,binding):null},{headers});
    }
    if (!id || !balanced || !rows) return fail(409,'preview');
    return commit(id,digest,payload);
  });
}
