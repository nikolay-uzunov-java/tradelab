import { createClient } from '@supabase/supabase-js';
import { supabaseConfig } from './config';

// Recovery and reauthentication credentials live only in this request's memory.
export function isolatedAuthClient() {
  const config = supabaseConfig();
  if (!config) return null;
  return createClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
