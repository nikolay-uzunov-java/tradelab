import { supabaseConfig } from '@/lib/supabase/config';
import { AuthForm } from '../auth-form';
export default async function Register({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  return <AuthForm configured={Boolean(supabaseConfig())} register status={(await searchParams).status} />;
}
