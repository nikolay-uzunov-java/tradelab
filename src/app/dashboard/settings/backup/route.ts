import { serverClient } from '@/lib/supabase/server';
import { backupName, serializeBackup, validatedBody } from '@/lib/backup/archive';
import { BackupLimit, limits } from '@/lib/backup/schema';

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'none'; sandbox",
};
const busy = new Set<string>();
function failure(status: number) {
  return Response.json({ error: 'Backup unavailable' }, { headers, status });
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  const action = request.headers.get('x-tradelab-backup');
  const site = request.headers.get('sec-fetch-site');
  if (request.headers.get('origin') !== url.protocol + '//' + request.headers.get('host') ||
      (site && site !== 'same-origin')) return failure(403);
  if (url.search || (action !== 'preview' && action !== 'download') ||
      request.headers.has('transfer-encoding') || (request.headers.get('content-length') ?? '0') !== '0') return failure(400);

  const start = performance.now();
  const signal = AbortSignal.timeout(limits.milliseconds);
  try {
    const client = await serverClient();
    if (!client) return failure(503);
    const { data: { user }, error: authError } = await client.auth.getUser();
    if (authError || !user) return failure(401);
    const preview = action === 'preview';
    if (!preview) {
      if (busy.has(user.id) || busy.size >= 2) return failure(429);
      busy.add(user.id);
    }
    try {
      const { data, error } = await client.rpc('export_backup_v1', { p_preview: preview })
        .abortSignal(AbortSignal.any([signal, request.signal]));
      if (signal.aborted || error?.code === '57014') return failure(504);
      if (error) {
        if (error.code === 'TL012') return failure(413);
        if (error.code === 'TL013') return failure(429);
        if (error.code === 'TL014') return failure(422);
        return failure(503);
      }
      if (preview) return Response.json(data, { headers });
      try {
        const body = validatedBody(data);
        const file = serializeBackup(body);
        if (signal.aborted || performance.now() - start > limits.milliseconds) return failure(504);
        return new Response(file, { headers: {
          ...headers, 'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': 'attachment; filename="' + backupName(body.exportedAt) + '"',
          'Content-Length': String(Buffer.byteLength(file)),
        } });
      } catch (error) {
        return failure(error instanceof BackupLimit ? 413 : 422);
      }
    } finally {
      if (!preview) busy.delete(user.id);
    }
  } catch {
    return failure(signal.aborted ? 504 : 503);
  }
}
