import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// Paths that don't require authentication
const PUBLIC_PATHS = [
  '/login',
  '/forgot-password',
  '/reset-password',
  '/api/health',
  '/api/v1/auth/login',
  '/api/v1/auth/logout',
  '/api/v1/auth/callback',
];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Allow public paths (including all auth endpoints like /api/v1/auth/login)
  if (
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/')) ||
    pathname.startsWith('/api/v1/auth/login')
  ) {
    return NextResponse.next();
  }

  // Allow Next.js internals and static files
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon') ||
    pathname.includes('.')
  ) {
    return NextResponse.next();
  }

  // Check for session cookie or authorization header (Supabase & ERP sessions)
  const sessionCookie =
    request.cookies.get('__session')?.value ||
    request.cookies.get('sb-access-token')?.value ||
    request.cookies.getAll().find((c) => c.name.startsWith('sb-') && c.name.endsWith('-auth-token'))?.value;

  const authHeader = request.headers.get('authorization');
  const hasAuth = Boolean(sessionCookie || (authHeader && authHeader.startsWith('Bearer ')));

  if (!hasAuth) {
    // If it's an API request, return JSON 401 - NEVER redirect API calls to HTML login page!
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { ok: false, error: 'Unauthorized: Authentication required.' },
        { status: 401 }
      );
    }

    // Only redirect browser page navigations to login
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('from', pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
