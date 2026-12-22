import { fail, headers, withUpload } from '@/lib/restore/http';
import { BackupLimit } from '@/lib/backup/schema';
import { confirmPreview, issuePreview } from '@/lib/restore/authorize';
import { inspectDocument, parseDocument, UnsupportedFormat } from '@/lib/restore/parse';
import { restoreLimits as limit } from '@/lib/restore/limits';
import { remap } from '@/lib/restore/remap';

export async function POST(request:Request) {
  return withUpload(request,'restore',limit.bytes,async({text,owner,preview,eligible,commit})=>{
    let body;
    try {
      body = inspectDocument(parseDocument(text));
    } catch (reason) {
      if (reason instanceof BackupLimit) return fail(413,'limit');
      if (reason instanceof UnsupportedFormat) return fail(422,'version');
      return fail(422,'invalid');
    }
    if (preview) {
      const available = await eligible();
      return Response.json({
        token:available && body.rows ? issuePreview(owner,text) : null,
        eligible:available, exportedAt:body.exportedAt, manifest:body.manifest, rows:body.rows,
        accounts:body.data.trading_accounts.map(a => ({name:a.name,type:a.account_type,
          initial:a.initial_balance,current:a.current_balance})),
      },{headers});
    }
    const id = confirmPreview(owner,text,request.headers.get('x-restore-preview') ?? '');
    if (!id || !body.rows || request.headers.get('x-restore-consent') !== 'restore-all') return fail(409,'preview');
    const payload = JSON.stringify(remap(body.data));
    return commit(id,body.digest,payload);
  });
}
