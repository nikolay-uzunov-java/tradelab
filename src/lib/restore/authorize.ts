import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { restoreLimits } from './limits';

export function restoreKey() {
  const secret = process.env.TRADELAB_RESTORE_SECRET;
  if (!secret || !/^[0-9a-f]{64}$/.test(secret)) throw new Error('Restore signing is unavailable');
  return Buffer.from(secret,'hex');
}

const hash = (value:string) => createHash('sha256').update(value,'utf8').digest('hex');
const now = () => Math.floor(Date.now()/1000);
const proof = (parts:(string|number)[]) => createHmac('sha256',restoreKey()).update(parts.join(':')).digest('hex');

export function issuePreview(owner:string, text:string) {
  const id = randomUUID();
  const expires = now() + restoreLimits.previewSeconds;
  return [id,expires,proof(['preview-v1',owner,id,expires,hash(text)])].join('.');
}

export function confirmPreview(owner:string, text:string, token:string) {
  const [id,expires,signature,extra] = token.split('.');
  if (extra !== undefined || !/^[a-f0-9-]{36}$/.test(id) || !/^\d{10}$/.test(expires) ||
    !/^[a-f0-9]{64}$/.test(signature) || Number(expires)<now()) return null;
  const expected = proof(['preview-v1',owner,id,expires,hash(text)]);
  return timingSafeEqual(Buffer.from(signature),Buffer.from(expected)) ? id : null;
}

export function databaseRequest(owner:string, request:string, digest:string, payload:string) {
  const expires = now() + 120;
  return { p_request:request, p_digest:digest, p_expires:expires, p_payload:payload,
    p_proof:proof(['restore-v1',owner,request,digest,expires,hash(payload)]) };
}
