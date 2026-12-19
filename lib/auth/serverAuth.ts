import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { sessionService, type AuthenticatedUser } from './session';

export class AuthError extends Error {
  statusCode: number;
  fieldErrors?: Record<string, string>;
  constructor(message: string, statusCode = 401, fieldErrors?: Record<string, string>) {
    super(message);
    this.name = 'AuthError';
    this.statusCode = statusCode;
    this.fieldErrors = fieldErrors;
  }
}

export class ConflictError extends Error {
  statusCode: number;
  errorCode: string;
  constructor(message: string, errorCode = 'PAYROLL_LOCKED_CONFLICT', statusCode = 409) {
    super(message);
    this.name = 'ConflictError';
    this.errorCode = errorCode;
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
 * Strictly enforces Main Super Admin privileges (NO 'admin' bypass).
 */
export function requireSuperAdmin(user: AuthenticatedUser): void {
  if (user.role !== 'superAdmin') {
    throw new AuthError(
      'Forbidden: Super Admin privileges are required for this operation.',
      403
    );
  }
}

export function isGlobalAdmin(user: AuthenticatedUser): boolean {
  const role = (user.role as string) || '';
  return role === 'superAdmin' || role === 'admin';
}

/**
 * Enforces client company isolation (fail-closed for non-admin users).
 */
export function requireClientAccess(user: AuthenticatedUser, clientId: string): void {
  if (isGlobalAdmin(user)) return;

  if (!clientId || clientId === 'all') {
    throw new AuthError('Forbidden: A specific authorized client company is required.', 403);
  }

  const assigned = Array.isArray(user.assignedClientIds) ? user.assignedClientIds : [];
  if (assigned.length === 0 || !assigned.includes(clientId)) {
    throw new AuthError('Forbidden: You are not authorized to access this client company.', 403);
  }
}

/**
 * Returns authorized client IDs for non-admin users, or null for global admins.
 * Throws 403 if a non-admin user has no assigned client companies or requests an unauthorized one.
 */
export function resolveAuthorizedClientIds(
  user: AuthenticatedUser,
  requestedClientId?: string | null
): string[] | null {
  if (isGlobalAdmin(user)) {
    return requestedClientId && requestedClientId !== 'all' ? [requestedClientId] : null;
  }

  const assigned = Array.isArray(user.assignedClientIds) ? user.assignedClientIds : [];
  if (assigned.length === 0) {
    throw new AuthError('Forbidden: No client companies are assigned to your account.', 403);
  }

  if (requestedClientId && requestedClientId !== 'all') {
    if (!assigned.includes(requestedClientId)) {
      throw new AuthError('Forbidden: You are not authorized to access this client company.', 403);
    }
    return [requestedClientId];
  }

  return assigned;
}

/**
 * Standard error response formatter for API routes
 */
import { classifyDatabaseError } from '@/lib/db/errorHandler';

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof AuthError) {
    return NextResponse.json(
      {
        ok: false,
        error: err.message,
        ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {}),
      },
      { status: err.statusCode }
    );
  }

  if (err instanceof ConflictError) {
    return NextResponse.json(
      { ok: false, error: err.message, errorCode: err.errorCode },
      { status: err.statusCode }
    );
  }

  const dbErr = classifyDatabaseError(err);
  if (dbErr) {
    console.error('[DB Error]:', dbErr.diagnosticMessage);
    return NextResponse.json(
      { ok: false, error: dbErr.userMessage, errorCode: dbErr.code },
      { status: dbErr.statusCode }
    );
  }

  const message = err instanceof Error ? err.message : 'Internal Server Error';
  console.error('[API Error]:', err);
  return NextResponse.json({ ok: false, error: message }, { status: 500 });
}
