import { serverClient } from '@/lib/supabase/server';
import { BackupLimit } from '@/lib/backup/schema';
import { confirmPreview, databaseRequest, issuePreview, restoreKey } from '@/lib/restore/authorize';
import { decodeUpload, inspectDocument, parseDocument, UnsupportedFormat } from '@/lib/restore/parse';
import { restoreLimits as limit } from '@/lib/restore/limits';
import { remap } from '@/lib/restore/remap';

const headers = { 'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff',
  'Cross-Origin-Resource-Policy':'same-origin', 'Content-Security-Policy':"default-src 'none'; sandbox" };
const fail = (status:number, error:string) => Response.json({error},{headers,status});
const running = new Set<string>();

async function upload(request:Request, signal:AbortSignal) {
  const size = Number(request.headers.get('content-length'));
  if (!Number.isSafeInteger(size) || size <= 0 || !request.body) throw new Error();
  if (size > limit.bytes) throw new BackupLimit();
  const bytes = new Uint8Array(size);
  const reader = request.body.getReader();
  let length = 0;
  const abort = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener('abort',abort,{once:true});
  try {
    for (;;) {
      signal.throwIfAborted();
      const {done,value} = await reader.read();
      if (done) break;
      if (length + value.length > size) throw new BackupLimit();
      bytes.set(value,length);
      length += value.length;
    }
    if (length !== size) throw new Error();
    return decodeUpload(bytes);
  } finally {
    signal.removeEventListener('abort',abort);
    if (length !== size) abort();
  }
}

export async function POST(request:Request) {
  const url = new URL(request.url);
  const site = request.headers.get('sec-fetch-site');
  const action = request.headers.get('x-tradelab-restore');
  if (request.headers.get('origin') !== url.protocol + '//' + request.headers.get('host') ||
    (site && site !== 'same-origin')) return fail(403,'origin');
  if (url.search || !['preview','confirm'].includes(action ?? '') ||
      request.headers.get('content-type') !== 'application/json' || request.headers.has('content-encoding')) {
    return fail(400,'request');
  }
  try {
    const client = await serverClient();
    if (!client) return fail(503,'configuration');
    const {data:{user},error} = await client.auth.getUser();
    if (!user || error) return fail(401,'session');
    restoreKey();
    if (running.size > 0) return fail(429,'busy');
    running.add(user.id);
    try {
      const signal = AbortSignal.any([request.signal,AbortSignal.timeout(limit.uploadMs)]);
      let body, text;
      try {
        text = await upload(request,signal);
        body = inspectDocument(parseDocument(text));
      } catch (reason) {
        if (signal.aborted) return fail(408,'timeout');
        if (reason instanceof BackupLimit) return fail(413,'limit');
        if (reason instanceof UnsupportedFormat) return fail(422,'version');
        return fail(422,'invalid');
      }
      if (action === 'preview') {
        const eligible = await client.rpc('restore_eligible_v1');
        if (eligible.error) return fail(503,'configuration');
        return Response.json({
          token:eligible.data && body.rows ? issuePreview(user.id,text) : null,
          eligible:eligible.data, exportedAt:body.exportedAt, manifest:body.manifest, rows:body.rows,
          accounts:body.data.trading_accounts.map(a => ({name:a.name,type:a.account_type,
            initial:a.initial_balance,current:a.current_balance})),
        },{headers});
      }
      const id = confirmPreview(user.id,text,request.headers.get('x-restore-preview') ?? '');
      if (!id || !body.rows || request.headers.get('x-restore-consent') !== 'restore-all') return fail(409,'preview');
      const payload = JSON.stringify(remap(body.data));
      if (Buffer.byteLength(payload)>limit.bytes) return fail(413,'limit');
      const current = await client.auth.getUser();
      if (current.error || current.data.user?.id !== user.id) return fail(401,'session');
      const result = await client.rpc('restore_backup_v1',databaseRequest(user.id,id,body.digest,payload))
        .abortSignal(AbortSignal.timeout(90_000));
      if (result.error) {
        switch (result.error.code) {
          case 'TL015': return fail(429,'busy');
          case 'TL016': return fail(409,'occupied');
          case 'TL017': return fail(422,'rejected');
          case '42501': return fail(403,'configuration');
          default: return fail(503,'timeout');
        }
      }
      return Response.json(result.data,{headers});
    } finally { running.delete(user.id); }
  } catch { return fail(503,'configuration'); }
}
