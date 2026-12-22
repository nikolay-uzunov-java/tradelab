import { serverClient } from '@/lib/supabase/server';
import { CsvLimit } from '@/lib/csv/format';
import { exportQuery } from '@/lib/csv/query';
import { renderReport } from '@/lib/csv/reports';

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'none'; sandbox",
};
const busy = new Set<string>();
const failure = (status: number) => Response.json({ error: 'CSV unavailable' }, { headers, status });

export async function POST(request: Request) {
  const url = new URL(request.url);
  const h = request.headers;
  if (h.get('origin') !== url.protocol + '//' + h.get('host') ||
      (h.has('sec-fetch-site') && h.get('sec-fetch-site') !== 'same-origin') ||
      h.get('x-tradelab-csv') !== 'download') return failure(403);
  const length = Number(h.get('content-length'));
  if (url.search || !Number.isSafeInteger(length) || length < 1 || length > 8192 ||
      h.has('transfer-encoding') || h.has('content-encoding') ||
      h.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded') return failure(400);
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60000)]);
  try {
    const client = await serverClient();
    if (!client) return failure(503);
    const { data: { user }, error } = await client.auth.getUser();
    if (error || !user) return failure(401);
    if (busy.has(user.id) || busy.size >= 2) return failure(429);
    busy.add(user.id);
    try {
      const params = new URLSearchParams(await request.text());
      const needsOptions = ['strategy','calendar'].includes(params.get('report') ?? '') ||
        (params.get('report') === 'journal' && params.get('mode') !== 'history');
      const choices = needsOptions ? await client.rpc('analytics_options').abortSignal(signal) : null;
      if (choices?.error) return failure(503);
      let query;
      try {
        query = exportQuery(params, choices?.data ?? { accounts: [], strategies: [] });
      } catch {
        return failure(400);
      }
      const result = await client.rpc('csv_report_v1', query.args).abortSignal(signal);
      if (result.error) {
        const code = result.error.code;
        return failure(code === 'TL008' ? 413 : code === '42501' ? 403 : code.startsWith('22') ? 400 : 503);
      }
      const body = renderReport(query, result.data);
      if (signal.aborted) return failure(503);
      const stamp = new Date().toISOString().replaceAll(':','').replace(/\.\d{3}Z$/, 'Z');
      return new Response(body, { headers: {
        ...headers,
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="tradelab-' + query.kind + '-' + stamp + '.csv"',
        'Content-Length': String(Buffer.byteLength(body)),
      } });
    } finally {
      busy.delete(user.id);
    }
  } catch (error) {
    return failure(error instanceof CsvLimit ? 413 : 503);
  }
}
