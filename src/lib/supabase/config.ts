import { validatePublicKey } from './public-key';

export function supabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (key) validatePublicKey(key);
  return url && key ? { url, key } : null;
}
