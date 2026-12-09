import { supabaseConfig } from '@/lib/supabase/config';
import { AuthForm } from '../auth-form';
export default async function Login({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  return <AuthForm configured={Boolean(supabaseConfig())} status={(await searchParams).status} />;
}
