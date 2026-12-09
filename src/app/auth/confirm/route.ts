import { serverClient } from '@/lib/supabase/server';
import { NextResponse, type NextRequest } from 'next/server';

export async function GET(request: NextRequest) {
  const tokenHash = request.nextUrl.searchParams.get('token_hash');
  const client = await serverClient();
  let destination = '/login?status=confirmation-failed';

  if (client && tokenHash && request.nextUrl.searchParams.get('type') === 'email') {
    const { error } = await client.auth.verifyOtp({ token_hash: tokenHash, type: 'email' });
    if (!error) destination = '/dashboard';
  }

  const response = NextResponse.redirect(new URL(destination, process.env.APP_URL ?? request.nextUrl.origin));
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}
