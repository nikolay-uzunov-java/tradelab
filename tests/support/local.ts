import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';
import { isolation } from './isolation';

const local = isolation();

export function localClient() {
  return createClient(local.api, local.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.origin !== local.api) throw new Error('Unexpected Supabase request origin.');
      return fetch(input, { ...init, redirect: 'error' });
    } },
  });
}

export function testPassword(label: string) {
  const digest = createHash('sha256').update(process.env.TRADELAB_TEST_TOKEN! + ':' + label).digest('hex');
  return 'Tl-' + digest.slice(0, 28) + '!';
}

export function identity(label: string) {
  return { email: label + '@example.test', password: testPassword(label) };
}

export async function emailLink(email: string, type: 'email' | 'recovery') {
  const subject = type === 'email' ? 'Confirm your TradeLab email' : 'Reset your TradeLab password';
  const query = encodeURIComponent('to:' + email + ' subject:"' + subject + '"');
  let link: URL | undefined;
  await expect.poll(async () => {
    const response = await fetch(local.mail + '/view/latest.html?query=' + query, {
      redirect: 'error', signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) return false;
    const html = await response.text();
    const href = html.match(/href="([^"]+)"/)?.[1]?.replaceAll('&amp;', '&');
    if (!href) return false;
    const url = new URL(href);
    if (url.origin !== local.app || url.pathname !== (type === 'email' ? '/auth/confirm' : '/reset-password') ||
        url.searchParams.get('type') !== type || !url.searchParams.get('token_hash')) {
      throw new Error('Mailpit delivered an unexpected local email link.');
    }
    link = url;
    return true;
  }, { message: 'Mailpit must deliver the expected confirmation or recovery template', timeout: 20000 }).toBe(true);
  if (!link) throw new Error('No matching email link.');
  return link;
}

export async function provision(label: string) {
  const repeat = test.info().repeatEachIndex;
  const credentials = identity(repeat ? label + '-repeat-' + repeat : label);
  const client = localClient();
  const signup = await client.auth.signUp(credentials);
  expect(signup.error?.code).toBeUndefined();
  expect(Boolean(signup.data.session)).toBe(false);
  const link = await emailLink(credentials.email, 'email');
  const verified = await client.auth.verifyOtp({ token_hash: link.searchParams.get('token_hash')!, type: 'email' });
  expect(verified.error?.code).toBeUndefined();
  expect(Boolean(verified.data.user && verified.data.session)).toBe(true);
  return { client, credentials, id: verified.data.user!.id };
}

export type LocalClient = ReturnType<typeof localClient>;

export async function createAccount(client: LocalClient, name = 'Journal USD account', opening = '1000.00') {
  const id = crypto.randomUUID();
  const response = await client.rpc('create_ledger_account', {
    p_id: id, p_name: name, p_type: 'backtesting', p_opening: opening, p_risk: '5',
  });
  expect(response.error?.code).toBeUndefined();
  expect(response.data).toBe(id);
  return id;
}

export async function createStrategy(client: LocalClient, name = 'Breakout') {
  const id = crypto.randomUUID();
  const response = await client.rpc('save_strategy', {
    p_id: id, p_expected: 0, p_name: name, p_description: null,
    p_rules: [{ name: 'Volume', description: 'Original volume rule' }, { name: 'Trend' }],
  });
  expect(response.error?.code).toBeUndefined();
  expect(response.data).toBe(id);
  const detail = await client.rpc('strategy_detail', { p_id: id, p_version: 1, p_offset: 0 });
  expect(detail.error?.code).toBeUndefined();
  return { id, rules: detail.data.rules as { id: string; name: string; description: string | null }[] };
}

export async function publishStrategy(client: LocalClient, id: string, version: number, name: string, rules: unknown[]) {
  return client.rpc('save_strategy', { p_id: id, p_expected: version, p_name: name, p_description: null, p_rules: rules });
}
