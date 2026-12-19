import { AuthError, ConflictError } from './serverAuth';
import type { SafeUserRow, UserRepository, UserRow } from '../db/repositories/userRepository';

export const MANAGED_USER_ROLES = ['superAdmin', 'admin'] as const;
export type ManagedUserRole = (typeof MANAGED_USER_ROLES)[number];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(email: unknown): string {
  if (typeof email !== 'string' || !EMAIL_RE.test(email.trim())) {
    throw new AuthError('Please provide a valid email address.', 400);
  }
  return email.toLowerCase().trim();
}

export function validateDisplayName(displayName: unknown): string {
  if (typeof displayName !== 'string' || displayName.trim().length < 2 || displayName.trim().length > 80) {
    throw new AuthError('Display name must be between 2 and 80 characters.', 400);
  }
  return displayName.trim();
}

export function validateManagedRole(role: unknown): ManagedUserRole {
  if (role !== 'superAdmin' && role !== 'admin') {
    throw new AuthError("Role must be either 'superAdmin' or 'admin'.", 400);
  }
  return role;
}

export function validatePasswordStrength(password: unknown): string {
  if (typeof password !== 'string' || password.length < 10) {
    throw new AuthError('Password must be at least 10 characters long.', 400);
  }
  if (!/[A-Z]/.test(password)) {
    throw new AuthError('Password must contain at least one uppercase letter.', 400);
  }
  if (!/[a-z]/.test(password)) {
    throw new AuthError('Password must contain at least one lowercase letter.', 400);
  }
  if (!/\d/.test(password)) {
    throw new AuthError('Password must contain at least one digit.', 400);
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    throw new AuthError('Password must contain at least one special character.', 400);
  }
  return password;
}

export async function assertCanMutateTargetUser(params: {
  actorId: string;
  target: SafeUserRow | UserRow;
  userRepo: UserRepository;
  nextRole?: ManagedUserRole;
  nextIsActive?: boolean;
  isDelete?: boolean;
}): Promise<void> {
  const { actorId, target, userRepo, nextRole, nextIsActive, isDelete } = params;

  if (target.id === actorId) {
    if (isDelete) {
      throw new AuthError('You cannot delete your own account.', 400);
    }
    if (nextIsActive === false) {
      throw new AuthError('You cannot deactivate your own account.', 400);
    }
    if (nextRole && nextRole !== target.role) {
      throw new AuthError('You cannot change your own role.', 400);
    }
  }

  const isTargetActiveSuperAdmin = target.role === 'superAdmin' && target.is_active === 1;
  const removesSuperAdminPower =
    Boolean(isDelete) ||
    nextIsActive === false ||
    (nextRole !== undefined && nextRole !== 'superAdmin');

  if (isTargetActiveSuperAdmin && removesSuperAdminPower) {
    const activeSuperAdmins = await userRepo.countActiveSuperAdmins();
    if (activeSuperAdmins <= 1) {
      throw new ConflictError(
        'Cannot deactivate, demote, or delete the last active Super Admin account.',
        'LAST_SUPER_ADMIN_PROTECTED',
        409
      );
    }
  }
}
