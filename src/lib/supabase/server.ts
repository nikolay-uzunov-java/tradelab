import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { supabaseConfig } from './config';
import { sessionCookieOptions } from './session-cookie';

export async function serverClient() {
  const config = supabaseConfig();
  if (!config) return null;
  const store = await cookies();
  return createServerClient(config.url, config.key, {
    cookieOptions: sessionCookieOptions,
    cookies: {
      getAll: () => store.getAll(),
      setAll(values) {
        try {
          values.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Server Components cannot write cookies. The proxy handles their refresh.
        }
      },
    },
  });
}

export async function requireUser() {
  const client = await serverClient();
  if (!client) redirect('/login');
  const { data, error } = await client.auth.getClaims();
  if (error || !data?.claims.sub) redirect('/login');
  return client;
}
