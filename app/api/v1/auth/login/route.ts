import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { UserRepository } from '@/lib/db/repositories/userRepository';
import { sessionService } from '@/lib/auth/session';
import { handleApiError } from '@/lib/auth/serverAuth';
import { isSupabaseConfigured } from '@/lib/supabase/client';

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

    // 1. Attempt authentication with Supabase Auth if configured
    let supabaseUser: { id: string; email?: string } | null = null;
    let supabaseToken: string | null = null;

    if (isSupabaseConfigured()) {
      try {
        const { createClient } = await import('@/lib/supabase/server');
        const supabase = await createClient();
        const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (!authError && authData?.session && authData?.user) {
          supabaseUser = authData.user;
          supabaseToken = authData.session.access_token;
        }
      } catch {
        // Supabase is offline or unreachable; fall back to local database
      }
    }

    // 2. Verify with database repository
    const userRepo = new UserRepository();
    let user = await userRepo.verifyCredentials(email, password);

    // If initial admin is not seeded yet, seed and recheck
    if (!user && !supabaseUser && email.toLowerCase().trim() === 'admin@gowtham.local') {
      try {
        const { seedInitialAdmin } = await import('@/lib/db/seed');
        await seedInitialAdmin();
        user = await userRepo.verifyCredentials(email, password);
      } catch {
        // ignore
      }
    }

    if (!user && !supabaseUser) {
      return NextResponse.json(
        { ok: false, error: 'Invalid email or password' },
        { status: 401 }
      );
    }

    const userId = user?.id || supabaseUser?.id || 'admin-local';
    const token = await sessionService.createSession(userId);
    const assignedClientIds = user ? await userRepo.getAssignedClients(user.id) : [];

    const userProfile = {
      id: userId,
      email: user?.email || supabaseUser?.email || email,
      displayName: user?.display_name || email.split('@')[0],
      role: user?.role || 'superAdmin',
      isActive: user ? user.is_active === 1 : true,
      assignedClientIds,
    };

    const response = NextResponse.json({
      ok: true,
      token,
      supabaseToken: supabaseToken || undefined,
      user: userProfile,
    });

    // Set __session cookie
    response.cookies.set('__session', token, {
      path: '/',
      httpOnly: false, // Accessible by client auth context if needed
      maxAge: 7 * 24 * 60 * 60,
      sameSite: 'strict',
      secure: process.env.NODE_ENV === 'production',
    });

    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
