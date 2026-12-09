import type { NextConfig } from 'next';
import { loadEnvConfig } from '@next/env';
import { validatePublicKey } from './src/lib/supabase/public-key';

loadEnvConfig(process.cwd(), process.env.NODE_ENV === 'development');
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (publicKey) validatePublicKey(publicKey);

const config: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return ['/auth/confirm', '/reset-password', '/forgot-password'].map((source) => ({
      source,
      headers: [
        { key: 'Cache-Control', value: 'private, no-store' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'X-Frame-Options', value: 'DENY' },
      ],
    }));
  },
};
export default config;
