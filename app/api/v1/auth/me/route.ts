import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { requireAuth, handleApiError } from '@/lib/auth/serverAuth';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    return NextResponse.json({
      ok: true,
      user,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
