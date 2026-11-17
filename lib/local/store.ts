import {
  SEED_USERS,
  SEED_CLIENTS,
  SEED_EMPLOYEES,
  SEED_DASHBOARD_LAYOUTS,
  SEED_AUDIT_LOGS,
  SEED_PAYROLL_RUNS,
  SEED_COUNTERS,
  SEED_DAILY_ATTENDANCE,
  SEED_ATTENDANCE_CORRECTIONS,
} from './seed';

export class Timestamp {
  readonly seconds: number;
  readonly nanoseconds: number;

  constructor(seconds: number, nanoseconds: number) {
    this.seconds = seconds;
    this.nanoseconds = nanoseconds;
  }

  static now(): Timestamp {
    const ms = Date.now();
    return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6);
  }

  static fromDate(date: Date): Timestamp {
    const ms = date.getTime();
    return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6);
  }

  static fromMillis(ms: number): Timestamp {
    return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6);
  }

  toDate(): Date {
    return new Date(this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6));
  }

  toMillis(): number {
    return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6);
  }
}

export function serverTimestamp(): Timestamp {
  return Timestamp.now();
}

/**
 * Storage version key bumped to v3 for a completely fresh, empty business database.
 * Previous demo keys from v1 and v2 are safely cleared on initialization.
 */
const STORAGE_KEY = 'gowtham_payroll_erp_store_v3';
const LEGACY_STORAGE_KEYS = ['gowtham_payroll_erp_store_v1', 'gowtham_payroll_erp_store_v2'];

export type StoreData = Record<string, Record<string, Record<string, any>>>;

export function getInitialStore(): StoreData {
  return {
    users: { ...SEED_USERS },
    clientCompanies: { ...SEED_CLIENTS },
    employees: { ...SEED_EMPLOYEES },
    dashboardLayouts: { ...SEED_DASHBOARD_LAYOUTS },
    auditLogs: { ...SEED_AUDIT_LOGS },
    payrollRuns: { ...SEED_PAYROLL_RUNS },
    _counters: { ...SEED_COUNTERS },
    attendanceMonths: {},
    employeeAssignments: {},
    dailyAttendance: { ...SEED_DAILY_ATTENDANCE },
    attendanceCorrections: { ...SEED_ATTENDANCE_CORRECTIONS },
    salaryStructures: {},
    salaryRevisions: {},
    companySalaryPolicies: {},
    salaryApprovalHistory: {},
    salaryTemplates: {},
    payslips: {},
    payrollTransactions: {},
  };
}

class LocalStoreManager {
  private cache: StoreData | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      this.clearLegacyStorage();
    }
  }

  private clearLegacyStorage(): void {
    if (typeof window === 'undefined') return;
    for (const legacyKey of LEGACY_STORAGE_KEYS) {
      try {
        if (localStorage.getItem(legacyKey)) {
          localStorage.removeItem(legacyKey);
        }
      } catch {
        // ignore
      }
    }
  }

  private load(): StoreData {
    if (this.cache) return this.cache;

    if (typeof window === 'undefined') {
      this.cache = getInitialStore();
      return this.cache;
    }

    this.clearLegacyStorage();

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        // Ensure default collections and structure exist
        const initial = getInitialStore();
        const combined: StoreData = {
          ...initial,
          ...parsed,
          users: { ...initial.users, ...(parsed.users || {}) },
          dashboardLayouts: { ...initial.dashboardLayouts, ...(parsed.dashboardLayouts || {}) },
          _counters: { ...initial._counters, ...(parsed._counters || {}) },
          clientCompanies: { ...(parsed.clientCompanies || {}) },
          employees: { ...(parsed.employees || {}) },
          dailyAttendance: { ...(parsed.dailyAttendance || {}) },
          attendanceCorrections: { ...(parsed.attendanceCorrections || {}) },
          auditLogs: { ...(parsed.auditLogs || {}) },
          payrollRuns: { ...(parsed.payrollRuns || {}) },
          attendanceMonths: { ...(parsed.attendanceMonths || {}) },
          employeeAssignments: { ...(parsed.employeeAssignments || {}) },
          salaryStructures: { ...(parsed.salaryStructures || {}) },
          salaryRevisions: { ...(parsed.salaryRevisions || {}) },
          companySalaryPolicies: { ...(parsed.companySalaryPolicies || {}) },
          salaryApprovalHistory: { ...(parsed.salaryApprovalHistory || {}) },
          salaryTemplates: { ...(parsed.salaryTemplates || {}) },
          payslips: { ...(parsed.payslips || {}) },
          payrollTransactions: { ...(parsed.payrollTransactions || {}) },
        };
        this.cache = combined;
        return combined;
      }
    } catch {
      // JSON parse error or localStorage blocked
    }

    const fallback = getInitialStore();
    this.cache = fallback;
    this.save();
    return fallback;
  }

  private save(): void {
    if (typeof window === 'undefined' || !this.cache) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.cache));
    } catch {
      // ignore quota errors in local dev
    }
  }

  /**
   * Resets the entire local development database to a fresh empty state,
   * retaining only the local Super Admin credentials and default widget layouts.
   */
  resetStore(): void {
    this.clearLegacyStorage();
    this.cache = getInitialStore();
    this.save();
  }

  /**
   * Clears all business records (clients, employees, attendance, payroll, audit logs).
   */
  clearBusinessData(): void {
    this.resetStore();
  }

  getCollection(name: string): Record<string, any> {
    const store = this.load();
    if (!store[name]) {
      store[name] = {};
    }
    return store[name];
  }

  getDoc(collectionName: string, id: string): any | null {
    const col = this.getCollection(collectionName);
    const data = col[id];
    return data ? structuredClone(data) : null;
  }

  setDoc(collectionName: string, id: string, data: any, merge = false): void {
    const col = this.getCollection(collectionName);
    const resolved = this.resolveTimestamps(data);
    if (merge && col[id]) {
      col[id] = { ...col[id], ...resolved, id };
    } else {
      col[id] = { ...resolved, id };
    }
    this.save();
  }

  setBatchDocs(
    collectionName: string,
    items: Array<{ id: string; data: any; merge?: boolean }>
  ): void {
    const col = this.getCollection(collectionName);
    for (const item of items) {
      const resolved = this.resolveTimestamps(item.data);
      if (item.merge && col[item.id]) {
        col[item.id] = { ...col[item.id], ...resolved, id: item.id };
      } else {
        col[item.id] = { ...resolved, id: item.id };
      }
    }
    this.save();
  }

  addDoc(collectionName: string, data: any): string {
    const id = `rec_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    this.setDoc(collectionName, id, data, false);
    return id;
  }

  updateDoc(collectionName: string, id: string, data: any): void {
    this.setDoc(collectionName, id, data, true);
  }

  deleteDoc(collectionName: string, id: string): void {
    const col = this.getCollection(collectionName);
    delete col[id];
    this.save();
  }

  private resolveTimestamps(obj: any): any {
    if (!obj || typeof obj !== 'object') return obj;
    if (obj instanceof Timestamp) return obj;
    if (obj.seconds !== undefined && obj.nanoseconds !== undefined) {
      return new Timestamp(obj.seconds, obj.nanoseconds);
    }
    if (Array.isArray(obj)) {
      return obj.map((item) => this.resolveTimestamps(item));
    }
    const result: Record<string, any> = {};
    for (const [key, val] of Object.entries(obj)) {
      result[key] = this.resolveTimestamps(val);
    }
    return result;
  }
}

export const localStore = new LocalStoreManager();

/**
 * Helper function for manually resetting local database from code or browser console.
 */
export function resetLocalDatabase(): void {
  localStore.resetStore();
}

if (typeof window !== 'undefined') {
  (window as any).__resetPayrollDatabase = () => localStore.resetStore();
  (window as any).__payrollStore = localStore;
}
