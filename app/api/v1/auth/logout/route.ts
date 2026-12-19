import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { sessionService } from '@/lib/auth/session';

function isHttpsRequest(request: NextRequest): boolean {
  const forwardedProto = request.headers.get('x-forwarded-proto');
  if (forwardedProto) {
    return forwardedProto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return request.nextUrl.protocol === 'https:';
}

export async function POST(request: NextRequest) {
  const token = request.cookies.get('__session')?.value;
  if (token) {
    await sessionService.revokeSession(token);
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set('__session', '', {
    path: '/',
    httpOnly: true,
    maxAge: 0,
    sameSite: 'strict',
    secure: isHttpsRequest(request),
  });

  return response;
}
