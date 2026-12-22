import { createHash } from 'node:crypto';
import { BackupLimit, check, format, keys, limits, readSnapshot } from './schema';
import { validateRelationships } from './validate';

export function validatedBody(snapshot: unknown) {
  const body = readSnapshot(snapshot);
  validateRelationships(body.data);
  return { ...format, ...body };
}

type Body = ReturnType<typeof validatedBody>;

// Only serialize closed, validated shapes. All keys are ASCII and numbers are bounded integers.
function canonical(body: Body) {
  return JSON.stringify(body, (_, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) sorted[key] = value[key];
    return sorted;
  });
}

function checksum(text: string) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function serializeBackup(body: Body) {
  const payload = canonical(body);
  const integrity = { algorithm: 'SHA-256', digest: checksum(payload) };
  const file = payload.slice(0, -1) + ',"integrity":' + JSON.stringify(integrity) + '}';
  if (Buffer.byteLength(file) > limits.bytes) throw new BackupLimit();
  return file;
}

export function verifyBackup(file: unknown) {
  if (typeof file === 'string' && Buffer.byteLength(file) > limits.bytes) throw new BackupLimit();
  const value: unknown = typeof file === 'string' ? JSON.parse(file) : file;
  keys(value, [...Object.keys(format), 'exportedAt', 'manifest', 'data', 'integrity']);
  for (const [key, expected] of Object.entries(format)) check(value[key] === expected);
  keys(value.integrity, ['algorithm', 'digest']);
  const body = validatedBody({ exportedAt: value.exportedAt, manifest: value.manifest, data: value.data });
  check(value.integrity.algorithm === 'SHA-256' && value.integrity.digest === checksum(canonical(body)));
  return body;
}

export function backupName(exportedAt: string) {
  const utc = new Date(exportedAt).toISOString().slice(0, 19).replaceAll(':', '');
  return 'tradelab-backup-' + utc + 'Z.json';
}
