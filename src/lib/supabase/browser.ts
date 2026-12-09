'use client';

import { createClient } from '@supabase/supabase-js';
import { supabaseConfig } from './config';

export function browserClient() {
  const config = supabaseConfig();
  if (!config) throw new Error('Supabase is not configured.');
  return createClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
