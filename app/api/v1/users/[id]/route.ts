import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { requireAuth, requireSuperAdmin, handleApiError, ConflictError } from '@/lib/auth/serverAuth';
import { UserRepository } from '@/lib/db/repositories/userRepository';
import { AuditRepository } from '@/lib/db/repositories/auditRepository';
import { sessionService } from '@/lib/auth/session';
import {
  assertCanMutateTargetUser,
  validateDisplayName,
  validateEmail,
  validateManagedRole,
  validatePasswordStrength,
  type ManagedUserRole,
} from '@/lib/auth/userManagement';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireAuth(request);
    requireSuperAdmin(actor);

    const { id } = await context.params;
    const user = await new UserRepository().findSafeById(id);
    if (!user) {
      return NextResponse.json({ ok: false, error: 'User account not found.' }, { status: 404 });
    }

    return NextResponse.json({ ok: true, user });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireAuth(request);
    requireSuperAdmin(actor);

    const { id } = await context.params;
    const userRepo = new UserRepository();
    const target = await userRepo.findSafeById(id);
    if (!target) {
      return NextResponse.json({ ok: false, error: 'User account not found.' }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ ok: false, error: 'Invalid request body' }, { status: 400 });
    }

    const updates: {
      displayName?: string;
      email?: string;
      role?: ManagedUserRole;
      isActive?: boolean;
      password?: string;
    } = {};

    if (body.displayName !== undefined || body.display_name !== undefined) {
      updates.displayName = validateDisplayName(body.displayName ?? body.display_name);
    }
    if (body.email !== undefined) {
      const normalizedEmail = validateEmail(body.email);
      if (normalizedEmail !== target.email.toLowerCase()) {
        const dup = await userRepo.findByEmail(normalizedEmail);
        if (dup && dup.id !== id) {
          throw new ConflictError(`An account with email '${normalizedEmail}' already exists.`, 'DUPLICATE_USER_EMAIL', 409);
        }
      }
      updates.email = normalizedEmail;
    }
    if (body.role !== undefined) {
      updates.role = validateManagedRole(body.role);
    }
    if (body.isActive !== undefined || body.is_active !== undefined) {
      const rawActive = body.isActive ?? body.is_active;
      if (typeof rawActive !== 'boolean' && rawActive !== 0 && rawActive !== 1) {
        return NextResponse.json({ ok: false, error: 'isActive must be a boolean.' }, { status: 400 });
      }
      updates.isActive = Boolean(rawActive);
    }
    if (body.password !== undefined && body.password !== '') {
      updates.password = validatePasswordStrength(body.password);
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ ok: false, error: 'No valid update fields supplied.' }, { status: 400 });
    }

    await assertCanMutateTargetUser({
      actorId: actor.id,
      target,
      userRepo,
      nextRole: updates.role,
      nextIsActive: updates.isActive,
    });

    const updated = await userRepo.updateUser(id, updates);

    // Revoke all target sessions on deactivation, password reset, or role change
    const shouldRevokeSessions =
      updates.isActive === false ||
      updates.password !== undefined ||
      (updates.role !== undefined && updates.role !== target.role);

    if (shouldRevokeSessions) {
      await sessionService.revokeAllUserSessions(id);
    }

    let action = 'UPDATE_USER';
    if (updates.role && updates.role !== target.role) action = 'CHANGE_USER_ROLE';
    else if (updates.isActive === false && target.is_active === 1) action = 'DEACTIVATE_USER';
    else if (updates.isActive === true && target.is_active === 0) action = 'ACTIVATE_USER';
    else if (updates.password !== undefined) action = 'RESET_USER_PASSWORD';

    await new AuditRepository().log({
      userId: actor.id,
      userEmail: actor.email,
      action,
      module: 'users',
      recordId: id,
      previousValue: {
        email: target.email,
        display_name: target.display_name,
        role: target.role,
        is_active: target.is_active,
      },
      newValue: {
        email: updated.email,
        display_name: updated.display_name,
        role: updated.role,
        is_active: updated.is_active,
        passwordChanged: updates.password !== undefined,
        sessionsRevoked: shouldRevokeSessions,
      },
      reason: `Super Admin performed ${action} on ${updated.email}`,
    });

    return NextResponse.json({ ok: true, user: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireAuth(request);
    requireSuperAdmin(actor);

    const { id } = await context.params;
    const userRepo = new UserRepository();
    const target = await userRepo.findSafeById(id);
    if (!target) {
      return NextResponse.json({ ok: false, error: 'User account not found.' }, { status: 404 });
    }

    await assertCanMutateTargetUser({
      actorId: actor.id,
      target,
      userRepo,
      isDelete: true,
    });

    await sessionService.revokeAllUserSessions(id);
    await userRepo.deleteUser(id);

    await new AuditRepository().log({
      userId: actor.id,
      userEmail: actor.email,
      action: 'DELETE_USER',
      module: 'users',
      recordId: id,
      previousValue: {
        email: target.email,
        display_name: target.display_name,
        role: target.role,
        is_active: target.is_active,
      },
      reason: `Super Admin safely deleted user account ${target.email}`,
    });

    return NextResponse.json({ ok: true, deletedId: id });
  } catch (err) {
    return handleApiError(err);
  }
}
