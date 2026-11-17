import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { sessionService } from '@/lib/auth/session';

export async function POST(request: NextRequest) {
  const token = request.cookies.get('__session')?.value;
  if (token) {
    await sessionService.revokeSession(token);
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set('__session', '', {
    path: '/',
    maxAge: 0,
  });

  return response;
}
