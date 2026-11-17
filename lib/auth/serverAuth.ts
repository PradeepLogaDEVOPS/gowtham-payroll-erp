import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { sessionService, type AuthenticatedUser } from './session';

export class AuthError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 401) {
    super(message);
    this.name = 'AuthError';
    this.statusCode = statusCode;
  }
}

/**
 * Extracts and verifies session token from NextRequest (Cookie or Bearer header).
 */
export async function getAuthenticatedUser(request: NextRequest): Promise<AuthenticatedUser | null> {
  // 1. Check Cookie
  let token = request.cookies.get('__session')?.value;

  // 2. Fallback to Authorization Header
  if (!token) {
    const authHeader = request.headers.get('authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7).trim();
    }
  }

  if (!token) return null;

  return sessionService.validateSession(token);
}

/**
 * Enforces valid authentication or throws AuthError (401).
 */
export async function requireAuth(request: NextRequest): Promise<AuthenticatedUser> {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    throw new AuthError('Authentication required. Please sign in.', 401);
  }
  return user;
}

/**
 * Enforces role-based authorization or throws AuthError (403).
 */
export function requireRole(
  user: AuthenticatedUser,
  allowedRoles: Array<string>
): void {
  const role = (user.role as string) || '';
  if (role === 'superAdmin' || role === 'admin') return; // Admins have global bypass

  // Normalize role aliases
  const normalizedUserRole =
    role === 'hrStaff' ? 'hrAdmin' :
    role === 'payrollStaff' ? 'payrollFinance' : role;

  const matches = allowedRoles.some((r) => {
    if (r === role || r === normalizedUserRole) return true;
    if (r === 'hrAdmin' && (role === 'hrStaff' || role === 'admin')) return true;
    if (r === 'payrollFinance' && (role === 'payrollStaff' || role === 'admin')) return true;
    return false;
  });

  if (!matches) {
    throw new AuthError(
      `Forbidden: Your role '${user.role}' lacks permission for this operation.`,
      403
    );
  }
}

/**
 * Enforces client company isolation.
 */
export function requireClientAccess(user: AuthenticatedUser, clientId: string): void {
  const role = (user.role as string) || '';
  if (role === 'superAdmin' || role === 'admin') return;

  if (user.assignedClientIds && user.assignedClientIds.length > 0 && !user.assignedClientIds.includes(clientId)) {
    throw new AuthError('Forbidden: You are not authorized to access this client company.', 403);
  }
}

/**
 * Standard error response formatter for API routes
 */
export function handleApiError(err: unknown): NextResponse {
  if (err instanceof AuthError) {
    return NextResponse.json(
      { ok: false, error: err.message },
      { status: err.statusCode }
    );
  }

  const message = err instanceof Error ? err.message : 'Internal Server Error';
  console.error('[API Error]:', err);
  return NextResponse.json({ ok: false, error: message }, { status: 500 });
}
