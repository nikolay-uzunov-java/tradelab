import type { NextConfig } from 'next';
import { loadEnvConfig } from '@next/env';
import { validatePublicKey } from './src/lib/supabase/public-key';

loadEnvConfig(process.cwd(), process.env.NODE_ENV === 'development');
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (publicKey) validatePublicKey(publicKey);

const config: NextConfig = { poweredByHeader: false };
export default config;
