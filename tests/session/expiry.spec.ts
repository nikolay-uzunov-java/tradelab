import type { BrowserContext } from '@playwright/test';
import { expect, signIn, test } from '../support/browser';
import { localClient, provision } from '../support/local';

async function accessExpiry(context: BrowserContext) {
  const cookies = (await context.cookies()).filter(({ name }) => /-auth-token(?:\.\d+)?$/.test(name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const encoded = cookies.map(({ value }) => value).join('');
  if (!encoded.startsWith('base64-')) throw new Error('Expected the local SSR session cookie.');
  const session: { access_token?: string } = JSON.parse(Buffer.from(encoded.slice(7), 'base64url').toString('utf8'));
  const payload = session.access_token?.split('.')[1];
  if (!payload) throw new Error('Expected a local access token.');
  const claims: { exp?: number } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  if (!claims.exp || !Number.isSafeInteger(claims.exp)) throw new Error('Expected a local access expiry.');
  return claims.exp;
}

test('expired access refreshes an active browser and rejects a revoked session', async ({ browser, page, owner }) => {
  test.setTimeout(110_000);
  const revokedContext = await browser.newContext();
  try {
    const revoked = await revokedContext.newPage();
    const other = await provision('expiry-revoked-user');
    await Promise.all([signIn(page, owner.credentials), signIn(revoked, other.credentials)]);
    const [activeExpiry, revokedExpiry] = await Promise.all([accessExpiry(page.context()), accessExpiry(revokedContext)]);
    const now = Math.floor(Date.now() / 1000);
    expect(activeExpiry - now).toBeGreaterThan(0);
    expect(Math.max(activeExpiry, revokedExpiry) - now).toBeLessThanOrEqual(50);

    const otherSession = localClient();
    expect((await otherSession.auth.signInWithPassword(other.credentials)).error?.code).toBeUndefined();
    expect((await otherSession.auth.signOut({ scope: 'global' })).error?.code).toBeUndefined();
    await expect.poll(() => Math.floor(Date.now() / 1000), {
      timeout: 55_000, intervals: [1000], message: 'Wait for the issued local Auth access tokens to expire',
    }).toBeGreaterThan(Math.max(activeExpiry, revokedExpiry));

    const csv = await revokedContext.request.post('/api/csv', {
      headers: { origin:new URL(revoked.url()).origin, 'x-tradelab-csv':'download' },
      form: { report:'journal', mode:'history' },
    });
    expect(csv.status()).toBe(401);
    expect(csv.headers()['cache-control']).toContain('no-store');
    for (const action of ['preview','confirm']) {
      const restore = await revokedContext.request.post('/api/restore', {
        headers:{origin:new URL(revoked.url()).origin,'x-tradelab-restore':action,'content-type':'application/json'},data:'{}',
      });
      expect(restore.status()).toBe(401);
      expect(restore.headers()['cache-control']).toContain('no-store');
      const legacy = await revokedContext.request.post('/api/legacy-import', {
        headers:{origin:new URL(revoked.url()).origin,'x-tradelab-legacy':action,'content-type':'application/json'},data:'{}',
      });
      expect(legacy.status()).toBe(401);
      expect(legacy.headers()['cache-control']).toContain('no-store');
    }
    const backup = await revokedContext.request.post('/dashboard/settings/backup', {
      headers: { origin:new URL(revoked.url()).origin, 'x-tradelab-backup':'download' },
    });
    expect(backup.status()).toBe(401);
    expect(backup.headers()['cache-control']).toContain('no-store');
    const [response] = await Promise.all([page.goto('/dashboard/accounts'), revoked.goto('/dashboard/accounts')]);
    await expect(page.getByRole('heading', { name: 'Accounts', exact: true })).toBeVisible();
    expect(response?.headers()['cache-control']).toContain('no-store');
    expect(await accessExpiry(page.context())).toBeGreaterThan(activeExpiry);
    await expect(revoked).toHaveURL(/\/login$/);
    expect((await revokedContext.cookies()).some(({ name }) => /-auth-token(?:\.\d+)?$/.test(name))).toBe(false);
  } finally { await revokedContext.close(); }
});
