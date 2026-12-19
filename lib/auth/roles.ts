import type { UserRole } from '@/lib/types/domain';

export const ADMIN_ROLES: UserRole[] = ['superAdmin', 'admin'];

export const PAYROLL_SENSITIVE_ROLES: UserRole[] = ['superAdmin', 'admin', 'payrollStaff'];

export function isAdminRole(role: UserRole | undefined | null): boolean {
  return !!role && ADMIN_ROLES.includes(role);
}

export function canViewSensitivePii(role: UserRole | undefined | null): boolean {
  return !!role && PAYROLL_SENSITIVE_ROLES.includes(role);
}

export const ROLE_LABELS: Record<UserRole, string> = {
  superAdmin: 'Super Admin',
  admin: 'Admin',
  clientManager: 'Client Manager',
  hrStaff: 'HR Staff',
  payrollStaff: 'Payroll Staff',
  viewer: 'Viewer',
};

export const ATTENDANCE_EDIT_ROLES: UserRole[] = ['superAdmin', 'admin', 'hrStaff', 'clientManager'];

export function canEditAttendance(role: UserRole | undefined | null): boolean {
  return !!role && ATTENDANCE_EDIT_ROLES.includes(role);
}

export function canViewAttendance(role: UserRole | undefined | null): boolean {
  return !!role;
}

export function canAccessAllCompanies(role: UserRole | undefined | null): boolean {
  return role === 'superAdmin' || role === 'admin';
}

export function canAccessCompany(
  role: UserRole | undefined | null,
  assignedClientIds: string[] | undefined | null,
  companyId: string
): boolean {
  if (!role) return false;
  if (role === 'superAdmin' || role === 'admin') return true;
  if (!assignedClientIds || assignedClientIds.length === 0) return false;
  return assignedClientIds.includes(companyId);
}

export function canManageUsers(role: UserRole | undefined | null): boolean {
  return role === 'superAdmin';
}

export function canViewFullAuditLogs(role: UserRole | undefined | null): boolean {
  return role === 'superAdmin';
}

// ─────────────────────────────────────────────────────────
// Salary Structure Management Permissions
// ─────────────────────────────────────────────────────────

export const SALARY_MANAGE_ROLES: UserRole[] = ['superAdmin', 'admin'];
export const SALARY_CREATE_DRAFT_ROLES: UserRole[] = ['superAdmin', 'admin', 'hrStaff'];
export const SALARY_APPROVE_ROLES: UserRole[] = ['superAdmin', 'admin'];
export const SALARY_VIEW_ROLES: UserRole[] = ['superAdmin', 'admin', 'hrStaff', 'payrollStaff', 'clientManager'];

export function canManageSalaryStructure(role: UserRole | undefined | null): boolean {
  return !!role && SALARY_MANAGE_ROLES.includes(role);
}

export function canCreateSalaryDraft(role: UserRole | undefined | null): boolean {
  return !!role && SALARY_CREATE_DRAFT_ROLES.includes(role);
}

export function canApproveSalaryStructure(role: UserRole | undefined | null): boolean {
  return !!role && SALARY_APPROVE_ROLES.includes(role);
}

export function canViewSalaryStructure(role: UserRole | undefined | null): boolean {
  return !!role && SALARY_VIEW_ROLES.includes(role);
}
