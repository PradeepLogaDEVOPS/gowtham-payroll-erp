import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { UserRepository } from '@/lib/db/repositories/userRepository';
import { sessionService } from '@/lib/auth/session';
import { handleApiError } from '@/lib/auth/serverAuth';

function isHttpsRequest(request: NextRequest): boolean {
  const forwardedProto = request.headers.get('x-forwarded-proto');
  if (forwardedProto) {
    return forwardedProto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return request.nextUrl.protocol === 'https:';
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { email, password } = body;

    if (!email || !password) {
      return NextResponse.json(
        { ok: false, error: 'Email and password are required' },
        { status: 400 }
      );
    }

    const userRepo = new UserRepository();
    let user = await userRepo.verifyCredentials(email, password);

    if (!user && email.toLowerCase().trim() === 'admin@gowtham.local') {
      const { seedInitialAdmin } = await import('@/lib/db/seed');
      await seedInitialAdmin();
      user = await userRepo.verifyCredentials(email, password);
    }

    if (!user) {
      return NextResponse.json(
        { ok: false, error: 'Invalid email or password' },
        { status: 401 }
      );
    }

    const userId = user.id;
    await sessionService.cleanupExpired().catch(() => 0);
    const token = await sessionService.createSession(userId);
    const assignedClientIds = await userRepo.getAssignedClients(user.id);

    const userProfile = {
      id: userId,
      email: user.email,
      displayName: user.display_name,
      role: user.role,
      isActive: user.is_active === 1,
      assignedClientIds,
    };

    const response = NextResponse.json({
      ok: true,
      token,
      user: userProfile,
    });

    // Set __session HttpOnly cookie (secure derived from actual request protocol)
    response.cookies.set('__session', token, {
      path: '/',
      httpOnly: true,
      maxAge: 7 * 24 * 60 * 60,
      sameSite: 'strict',
      secure: isHttpsRequest(request),
    });

    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
