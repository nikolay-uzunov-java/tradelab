import { AuthForm } from '../auth-form';
export default async function Register({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  return <AuthForm register status={(await searchParams).status} />;
}
