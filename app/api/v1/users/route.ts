import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { requireAuth, requireSuperAdmin, handleApiError, ConflictError, AuthError } from '@/lib/auth/serverAuth';
import { UserRepository, toSafeUser } from '@/lib/db/repositories/userRepository';
import { AuditRepository } from '@/lib/db/repositories/auditRepository';
import {
  validateDisplayName,
  validateEmail,
  validateManagedRole,
  validatePasswordStrength,
  type ManagedUserRole,
} from '@/lib/auth/userManagement';

export async function GET(request: NextRequest) {
  try {
    const actor = await requireAuth(request);
    requireSuperAdmin(actor);

    const users = await new UserRepository().listAll();
    return NextResponse.json({ ok: true, users });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAuth(request);
    requireSuperAdmin(actor);

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ ok: false, error: 'Invalid request body' }, { status: 400 });
    }

    const fieldErrors: Record<string, string> = {};
    let email = '';
    let displayName = '';
    let password = '';
    let role: ManagedUserRole = 'admin';

    try {
      displayName = validateDisplayName(body.displayName ?? body.display_name);
    } catch (e: any) {
      fieldErrors.displayName = e?.message || 'Invalid display name.';
    }
    try {
      email = validateEmail(body.email);
    } catch (e: any) {
      fieldErrors.email = e?.message || 'Invalid email address.';
    }
    try {
      role = validateManagedRole(body.role ?? 'admin');
    } catch (e: any) {
      fieldErrors.role = e?.message || "Role must be either 'superAdmin' or 'admin'.";
    }
    try {
      password = validatePasswordStrength(body.password);
    } catch (e: any) {
      fieldErrors.password = e?.message || 'Password does not meet complexity requirements.';
    }

    if (Object.keys(fieldErrors).length > 0) {
      const firstError = Object.values(fieldErrors)[0];
      throw new AuthError(firstError, 400, fieldErrors);
    }

    const userRepo = new UserRepository();
    const existing = await userRepo.findByEmail(email);
    if (existing) {
      throw new ConflictError(`An account with email '${email}' already exists.`, 'DUPLICATE_USER_EMAIL', 409);
    }

    let created;
    try {
      created = await userRepo.create({
        email,
        password,
        displayName,
        role,
      });
    } catch (dbErr: any) {
      const msg = String(dbErr?.message || '') + ' ' + String(dbErr?.cause?.message || '');
      if (msg.toLowerCase().includes('check constraint failed')) {
        return NextResponse.json(
          {
            ok: false,
            error: `Database users.role constraint rejected '${role}'. Pending migration 017_four_user_admin_roles.sql must be applied to the database.`,
            fieldErrors: { role: "Database role schema requires migration 017 to allow 'admin'." },
          },
          { status: 500 }
        );
      }
      throw dbErr;
    }
    const safeUser = toSafeUser(created);

    await new AuditRepository().log({
      userId: actor.id,
      userEmail: actor.email,
      action: 'CREATE_USER',
      module: 'users',
      recordId: safeUser.id,
      newValue: {
        id: safeUser.id,
        email: safeUser.email,
        display_name: safeUser.display_name,
        role: safeUser.role,
        is_active: safeUser.is_active,
      },
      reason: `Super Admin created ${safeUser.role} account (${safeUser.email})`,
    });

    return NextResponse.json({ ok: true, user: safeUser }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
