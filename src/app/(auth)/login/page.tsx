import { AuthForm } from '../auth-form';
export default async function Login({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  return <AuthForm status={(await searchParams).status} />;
}
