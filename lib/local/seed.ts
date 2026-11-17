import type {
  ClientCompany,
  Employee,
  DashboardWidget,
  AuditLog,
  PayrollRun,
  DailyAttendanceRecord,
  AttendanceCorrection,
} from '@/lib/types/domain';
import { DEFAULT_DASHBOARD_WIDGETS } from '@/lib/types/domain';

export interface UserRecord {
  uid: string;
  email: string;
  displayName: string;
  role: 'superAdmin' | 'admin' | 'clientManager' | 'hrStaff' | 'payrollStaff' | 'viewer';
  assignedClientIds: string[];
  isActive: boolean;
  createdAt: string;
}

export const LOCAL_DEMO_CREDENTIALS = {
  email: process.env.NEXT_PUBLIC_LOCAL_DEMO_EMAIL || 'admin@gowtham.local',
  password: process.env.NEXT_PUBLIC_LOCAL_DEMO_PASSWORD || 'Gowtham@123',
};

/**
 * Super Admin user account preserved for local development authentication.
 * Email: admin@gowtham.local
 * Password: Gowtham@123
 */
export const SEED_USERS: Record<string, UserRecord> = {
  'admin-local': {
    uid: 'admin-local',
    email: LOCAL_DEMO_CREDENTIALS.email,
    displayName: 'Gowtham Admin (Demo)',
    role: 'superAdmin',
    assignedClientIds: [],
    isActive: true,
    createdAt: new Date().toISOString(),
  },
};

/**
 * Fresh empty state: Client Companies (0 records)
 * Ready for manual data entry.
 */
export const SEED_CLIENTS: Record<string, ClientCompany> = {};

/**
 * Fresh empty state: Employees (0 records)
 * Ready for manual data entry.
 */
export const SEED_EMPLOYEES: Record<string, Employee> = {};

/**
 * Dashboard widget layout configuration (Preserved for Super Admin)
 */
export const SEED_DASHBOARD_LAYOUTS: Record<string, { widgets: DashboardWidget[] }> = {
  'admin-local': {
    widgets: DEFAULT_DASHBOARD_WIDGETS,
  },
};

/**
 * Fresh empty state: Audit Logs (0 records)
 */
export const SEED_AUDIT_LOGS: Record<string, AuditLog> = {};

/**
 * Fresh empty state: Payroll Runs (0 records)
 */
export const SEED_PAYROLL_RUNS: Record<string, PayrollRun> = {};

/**
 * Database counter initialized to 0 so new employees start at 1 (EMP-00001)
 */
export const SEED_COUNTERS: Record<string, { value: number }> = {
  employeeCode: {
    value: 0,
  },
};

/**
 * Fresh empty state: Daily Attendance Records (0 records)
 */
export const SEED_DAILY_ATTENDANCE: Record<string, DailyAttendanceRecord> = {};

/**
 * Fresh empty state: Attendance Correction Records (0 records)
 */
export const SEED_ATTENDANCE_CORRECTIONS: Record<string, AttendanceCorrection> = {};
