// Phase 1 uses server-side sessions. Browser-side operations requiring a session go through the server.
export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
} as const;
