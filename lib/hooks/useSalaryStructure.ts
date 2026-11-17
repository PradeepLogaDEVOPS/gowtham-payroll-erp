'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { localStore, Timestamp } from '@/lib/local/store';
import type {
  SalaryStructureRecord,
  SalaryRevisionRecord,
  CompanySalaryPolicy,
  SalaryApprovalHistoryRecord,
  SalaryStructureKPIs,
  Employee,
  ClientCompany,
  UserRole,
  DailyAttendanceRecord,
} from '@/lib/types/domain';
import {
  calculateSalaryStructureSummary,
  validateSalaryStructure,
  DEFAULT_COMPANY_SALARY_POLICY,
  generateDefaultComponents,
} from '@/lib/salary/calculations';
import { canApproveSalaryStructure, canManageSalaryStructure } from '@/lib/auth/roles';

const EVENT_SALARY_STORE_CHANGE = 'gowtham_salary_store_change';

function emitSalaryChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(EVENT_SALARY_STORE_CHANGE));
  }
}

export interface UseSalaryStructureReturn {
  structures: SalaryStructureRecord[];
  revisions: SalaryRevisionRecord[];
  policies: CompanySalaryPolicy[];
  approvalHistory: SalaryApprovalHistoryRecord[];
  templates: SalaryStructureRecord[];
  employees: Employee[];
  companies: ClientCompany[];
  attendanceRecords: DailyAttendanceRecord[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
  // CRUD & Workflow
  createStructure: (
    input: Omit<SalaryStructureRecord, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy' | 'version'>,
    userEmail?: string,
    userRole?: UserRole
  ) => Promise<string>;
  updateStructure: (
    id: string,
    input: Partial<SalaryStructureRecord>,
    userEmail?: string,
    userRole?: UserRole
  ) => Promise<void>;
  submitForApproval: (
    id: string,
    userEmail?: string,
    userRole?: UserRole,
    notes?: string
  ) => Promise<void>;
  approveAndActivateStructure: (
    id: string,
    userEmail?: string,
    userRole?: UserRole,
    notes?: string
  ) => Promise<void>;
  activateStructure: (
    id: string,
    userEmail?: string,
    userRole?: UserRole,
    notes?: string
  ) => Promise<void>;
  rejectStructure: (
    id: string,
    reason: string,
    userEmail?: string,
    userRole?: UserRole
  ) => Promise<void>;
  deactivateStructure: (
    id: string,
    userEmail?: string,
    userRole?: UserRole
  ) => Promise<void>;
  createRevision: (
    structureId: string,
    revisionData: {
      newGrossSalary: number;
      effectiveDate: string;
      revisionReason: string;
      newEarnings?: any[];
      newDeductions?: any[];
      newEmployerContributions?: any[];
    },
    userEmail?: string,
    userRole?: UserRole
  ) => Promise<string>;
  bulkAssignSalaryTemplate: (
    templateStructure: SalaryStructureRecord,
    employeeIds: string[],
    companyId: string,
    userEmail?: string,
    userRole?: UserRole
  ) => Promise<{ assignedCount: number; errors: string[] }>;
  saveCompanyPolicy: (
    policy: CompanySalaryPolicy,
    userEmail?: string
  ) => Promise<void>;
  saveTemplate: (
    template: Omit<SalaryStructureRecord, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
    userEmail?: string
  ) => Promise<string>;
  deleteStructure: (
    id: string,
    userEmail?: string,
    userRole?: UserRole
  ) => Promise<void>;
  getPolicyForCompany: (companyId: string) => CompanySalaryPolicy;
  getKPIs: (companyFilter?: string) => SalaryStructureKPIs;
}

export function useSalaryStructure(): UseSalaryStructureReturn {
  const [structures, setStructures] = useState<SalaryStructureRecord[]>(() => {
    return Object.values(localStore.getCollection('salaryStructures')) as SalaryStructureRecord[];
  });
  const [revisions, setRevisions] = useState<SalaryRevisionRecord[]>(() => {
    return Object.values(localStore.getCollection('salaryRevisions')) as SalaryRevisionRecord[];
  });
  const [policies, setPolicies] = useState<CompanySalaryPolicy[]>(() => {
    return Object.values(localStore.getCollection('companySalaryPolicies')) as CompanySalaryPolicy[];
  });
  const [approvalHistory, setApprovalHistory] = useState<SalaryApprovalHistoryRecord[]>(() => {
    return Object.values(localStore.getCollection('salaryApprovalHistory')) as SalaryApprovalHistoryRecord[];
  });
  const [templates, setTemplates] = useState<SalaryStructureRecord[]>(() => {
    return Object.values(localStore.getCollection('salaryTemplates')) as SalaryStructureRecord[];
  });
  const [employees, setEmployees] = useState<Employee[]>(() => {
    return Object.values(localStore.getCollection('employees')) as Employee[];
  });
  const [companies, setCompanies] = useState<ClientCompany[]>(() => {
    return Object.values(localStore.getCollection('clientCompanies')) as ClientCompany[];
  });
  const [attendanceRecords, setAttendanceRecords] = useState<DailyAttendanceRecord[]>(() => {
    return Object.values(localStore.getCollection('dailyAttendance')) as DailyAttendanceRecord[];
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(() => {
    try {
      const strCol = localStore.getCollection('salaryStructures');
      const revCol = localStore.getCollection('salaryRevisions');
      const polCol = localStore.getCollection('companySalaryPolicies');
      const histCol = localStore.getCollection('salaryApprovalHistory');
      const tplCol = localStore.getCollection('salaryTemplates');
      const empCol = localStore.getCollection('employees');
      const compCol = localStore.getCollection('clientCompanies');
      const attCol = localStore.getCollection('dailyAttendance');

      setStructures(Object.values(strCol) as SalaryStructureRecord[]);
      setRevisions(Object.values(revCol) as SalaryRevisionRecord[]);
      setPolicies(Object.values(polCol) as CompanySalaryPolicy[]);
      setApprovalHistory(Object.values(histCol) as SalaryApprovalHistoryRecord[]);
      setTemplates(Object.values(tplCol) as SalaryStructureRecord[]);
      setEmployees(Object.values(empCol) as Employee[]);
      setCompanies(Object.values(compCol) as ClientCompany[]);
      setAttendanceRecords(Object.values(attCol) as DailyAttendanceRecord[]);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to load salary structure data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();

    const handleStorageChange = () => {
      loadData();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener(EVENT_SALARY_STORE_CHANGE, handleStorageChange);
      window.addEventListener('storage', handleStorageChange);
    }

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener(EVENT_SALARY_STORE_CHANGE, handleStorageChange);
        window.removeEventListener('storage', handleStorageChange);
      }
    };
  }, [loadData]);

  const getPolicyForCompany = useCallback(
    (companyId: string): CompanySalaryPolicy => {
      const found = policies.find((p) => p.companyId === companyId);
      if (found) return found;
      return {
        ...DEFAULT_COMPANY_SALARY_POLICY,
        companyId,
        id: `policy_${companyId}`,
      };
    },
    [policies]
  );

  // ─────────────────────────────────────────────────────────
  // 1. Create Salary Structure
  // ─────────────────────────────────────────────────────────
  const createStructure = useCallback(
    async (
      input: Omit<SalaryStructureRecord, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy' | 'version'>,
      userEmail = 'admin@gowtham.local',
      userRole: UserRole = 'superAdmin'
    ): Promise<string> => {
      // Validate employee belongs to selected company (Strict Company Isolation)
      const empCol = localStore.getCollection('employees');
      const targetEmp = empCol[input.employeeId] as Employee | undefined;
      if (!targetEmp) {
        throw new Error(`Employee with ID ${input.employeeId} not found in Employee Master.`);
      }

      if (targetEmp.currentClientId !== input.companyId) {
        throw new Error(
          `Company isolation violation: Employee ${targetEmp.employeeName || targetEmp.name} (${targetEmp.employeeCode}) belongs to company ID ${targetEmp.currentClientId}, cannot assign salary structure for company ID ${input.companyId}.`
        );
      }

      const policy = getPolicyForCompany(input.companyId);

      // Calculate totals
      const calc = calculateSalaryStructureSummary(
        input.earnings,
        input.deductions,
        input.employerContributions,
        policy,
        input.salaryType,
        input.grossSalary
      );

      const validation = validateSalaryStructure(
        { ...input, grossSalary: calc.grossSalary, totalDeductions: calc.totalDeductions },
        [input.employeeId]
      );

      if (!validation.valid) {
        throw new Error(validation.errors.join('; '));
      }

      const id = `sal_struct_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const now = new Date().toISOString();

      const newRecord: SalaryStructureRecord = {
        ...input,
        id,
        version: 1,
        grossSalary: calc.grossSalary,
        totalDeductions: calc.totalDeductions,
        estimatedNetSalary: calc.estimatedNetSalary,
        employerCost: calc.employerCost,
        earnings: calc.computedEarnings,
        deductions: calc.computedDeductions,
        employerContributions: calc.computedEmployerContributions,
        status: input.status || 'draft',
        createdAt: now,
        updatedAt: now,
        createdBy: userEmail,
        updatedBy: userEmail,
      };

      // If created directly as active, ensure approval fields
      if (newRecord.status === 'active') {
        if (!canApproveSalaryStructure(userRole)) {
          throw new Error('Only Admin or Super Admin can activate salary structures directly.');
        }
        newRecord.approvedBy = userEmail;
        newRecord.approvedAt = now;

        // Supersede any existing active structures for this employee
        const strCol = localStore.getCollection('salaryStructures');
        for (const [sId, s] of Object.entries(strCol)) {
          if (s.employeeId === input.employeeId && s.status === 'active' && sId !== id) {
            strCol[sId] = {
              ...s,
              status: 'superseded',
              effectiveTo: input.effectiveFrom,
              updatedAt: now,
              updatedBy: userEmail,
            };
          }
        }

        // Update employee master record
        if (targetEmp) {
          localStore.setDoc('employees', targetEmp.id, {
            ...targetEmp,
            currentSalaryStructureId: id,
            actualGrossSalary: newRecord.grossSalary,
            updatedAt: now,
            updatedBy: userEmail,
          });
        }
      }

      localStore.setDoc('salaryStructures', id, newRecord);

      // Record approval history
      const histId = `hist_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      localStore.setDoc('salaryApprovalHistory', histId, {
        id: histId,
        structureId: id,
        fromStatus: 'draft',
        toStatus: newRecord.status,
        changedBy: userEmail,
        changedAt: now,
        notes: 'Initial structure created',
      });

      emitSalaryChange();
      loadData();
      return id;
    },
    [getPolicyForCompany, loadData]
  );

  // ─────────────────────────────────────────────────────────
  // 2. Update Salary Structure (Draft / Pending)
  // ─────────────────────────────────────────────────────────
  const updateStructure = useCallback(
    async (
      id: string,
      input: Partial<SalaryStructureRecord>,
      userEmail = 'admin@gowtham.local',
      userRole: UserRole = 'superAdmin'
    ): Promise<void> => {
      const existing = localStore.getDoc('salaryStructures', id) as SalaryStructureRecord | null;
      if (!existing) {
        throw new Error(`Salary structure ${id} not found.`);
      }

      if (existing.status === 'active' && input.grossSalary && input.grossSalary !== existing.grossSalary) {
        throw new Error('Active salary structures must be revised via Revision Workflow to preserve historical versions.');
      }

      const policy = getPolicyForCompany(existing.companyId);
      const earnings = input.earnings || existing.earnings;
      const deductions = input.deductions || existing.deductions;
      const employer = input.employerContributions || existing.employerContributions;

      const calc = calculateSalaryStructureSummary(
        earnings,
        deductions,
        employer,
        policy,
        input.salaryType || existing.salaryType,
        input.grossSalary || existing.grossSalary
      );

      const now = new Date().toISOString();
      const updated: SalaryStructureRecord = {
        ...existing,
        ...input,
        id,
        grossSalary: calc.grossSalary,
        totalDeductions: calc.totalDeductions,
        estimatedNetSalary: calc.estimatedNetSalary,
        employerCost: calc.employerCost,
        earnings: calc.computedEarnings,
        deductions: calc.computedDeductions,
        employerContributions: calc.computedEmployerContributions,
        updatedAt: now,
        updatedBy: userEmail,
      };

      localStore.setDoc('salaryStructures', id, updated);
      emitSalaryChange();
      loadData();
    },
    [getPolicyForCompany, loadData]
  );

  // ─────────────────────────────────────────────────────────
  // 3. Submit for Approval
  // ─────────────────────────────────────────────────────────
  const submitForApproval = useCallback(
    async (
      id: string,
      userEmail = 'admin@gowtham.local',
      _userRole: UserRole = 'superAdmin',
      notes = 'Submitted for review'
    ): Promise<void> => {
      const existing = localStore.getDoc('salaryStructures', id) as SalaryStructureRecord | null;
      if (!existing) throw new Error(`Salary structure ${id} not found.`);

      const now = new Date().toISOString();
      const updated: SalaryStructureRecord = {
        ...existing,
        status: 'pending_approval',
        submittedBy: userEmail,
        submittedAt: now,
        updatedAt: now,
        updatedBy: userEmail,
      };

      localStore.setDoc('salaryStructures', id, updated);

      const histId = `hist_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      localStore.setDoc('salaryApprovalHistory', histId, {
        id: histId,
        structureId: id,
        fromStatus: existing.status,
        toStatus: 'pending_approval',
        changedBy: userEmail,
        changedAt: now,
        notes,
      });

      emitSalaryChange();
      loadData();
    },
    [loadData]
  );

  // ─────────────────────────────────────────────────────────
  // 4. Approve and Activate
  // ─────────────────────────────────────────────────────────
  const approveAndActivateStructure = useCallback(
    async (
      id: string,
      userEmail = 'admin@gowtham.local',
      userRole: UserRole = 'superAdmin',
      notes = 'Approved and activated'
    ): Promise<void> => {
      if (!canApproveSalaryStructure(userRole)) {
        throw new Error('Unauthorized: Only Admin or Super Admin can approve and activate salary structures.');
      }

      const existing = localStore.getDoc('salaryStructures', id) as SalaryStructureRecord | null;
      if (!existing) throw new Error(`Salary structure ${id} not found.`);

      const now = new Date().toISOString();

      // Supersede any prior active structure for this employee
      const strCol = localStore.getCollection('salaryStructures');
      for (const [sId, s] of Object.entries(strCol)) {
        if (s.employeeId === existing.employeeId && s.status === 'active' && sId !== id) {
          strCol[sId] = {
            ...s,
            status: 'superseded',
            effectiveTo: existing.effectiveFrom,
            updatedAt: now,
            updatedBy: userEmail,
          };
        }
      }

      const updated: SalaryStructureRecord = {
        ...existing,
        status: 'active',
        approvedBy: userEmail,
        approvedAt: now,
        approvalNotes: notes,
        updatedAt: now,
        updatedBy: userEmail,
      };

      localStore.setDoc('salaryStructures', id, updated);

      // Update Employee Master record
      const emp = localStore.getDoc('employees', existing.employeeId) as Employee | null;
      if (emp) {
        localStore.setDoc('employees', emp.id, {
          ...emp,
          currentSalaryStructureId: id,
          actualGrossSalary: updated.grossSalary,
          updatedAt: now,
          updatedBy: userEmail,
        });
      }

      // History
      const histId = `hist_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      localStore.setDoc('salaryApprovalHistory', histId, {
        id: histId,
        structureId: id,
        fromStatus: existing.status,
        toStatus: 'active',
        changedBy: userEmail,
        changedAt: now,
        notes,
      });

      emitSalaryChange();
      loadData();
    },
    [loadData]
  );

  const activateStructure = approveAndActivateStructure;

  const rejectStructure = useCallback(
    async (
      id: string,
      reason: string,
      userEmail = 'admin@gowtham.local',
      userRole: UserRole = 'superAdmin'
    ): Promise<void> => {
      if (!canApproveSalaryStructure(userRole)) {
        throw new Error('Unauthorized: Only Admin or Super Admin can reject salary structures.');
      }
      if (!reason || !reason.trim()) {
        throw new Error('Rejection reason is mandatory.');
      }

      const existing = localStore.getDoc('salaryStructures', id) as SalaryStructureRecord | null;
      if (!existing) throw new Error(`Salary structure ${id} not found.`);

      const now = new Date().toISOString();
      const updated: SalaryStructureRecord = {
        ...existing,
        status: 'rejected',
        approvalNotes: `Rejected: ${reason}`,
        updatedAt: now,
        updatedBy: userEmail,
      };

      localStore.setDoc('salaryStructures', id, updated);

      const histId = `hist_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      localStore.setDoc('salaryApprovalHistory', histId, {
        id: histId,
        structureId: id,
        fromStatus: existing.status,
        toStatus: 'rejected',
        changedBy: userEmail,
        changedAt: now,
        notes: reason,
      });

      emitSalaryChange();
      loadData();
    },
    [loadData]
  );

  const deactivateStructure = useCallback(
    async (
      id: string,
      userEmail = 'admin@gowtham.local',
      userRole: UserRole = 'superAdmin'
    ): Promise<void> => {
      if (!canManageSalaryStructure(userRole)) {
        throw new Error('Unauthorized: Only Admin or Super Admin can deactivate salary structures.');
      }

      const existing = localStore.getDoc('salaryStructures', id) as SalaryStructureRecord | null;
      if (!existing) throw new Error(`Salary structure ${id} not found.`);

      const now = new Date().toISOString();
      const updated: SalaryStructureRecord = {
        ...existing,
        status: 'inactive',
        updatedAt: now,
        updatedBy: userEmail,
      };

      localStore.setDoc('salaryStructures', id, updated);

      // If employee currently points to this structure as active, clear pointer
      const emp = localStore.getDoc('employees', existing.employeeId) as Employee | null;
      if (emp && emp.currentSalaryStructureId === id) {
        localStore.setDoc('employees', emp.id, {
          ...emp,
          currentSalaryStructureId: null,
          actualGrossSalary: null,
          updatedAt: now,
          updatedBy: userEmail,
        });
      }

      const histId = `hist_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      localStore.setDoc('salaryApprovalHistory', histId, {
        id: histId,
        structureId: id,
        fromStatus: existing.status,
        toStatus: 'inactive',
        changedBy: userEmail,
        changedAt: now,
        notes: 'Structure deactivated',
      });

      emitSalaryChange();
      loadData();
    },
    [loadData]
  );

  // ─────────────────────────────────────────────────────────
  // 5. Salary Revision Management (Never overwrites historical)
  // ─────────────────────────────────────────────────────────
  const createRevision = useCallback(
    async (
      structureId: string,
      revisionData: {
        newGrossSalary: number;
        effectiveDate: string;
        revisionReason: string;
        newEarnings?: any[];
        newDeductions?: any[];
        newEmployerContributions?: any[];
      },
      userEmail = 'admin@gowtham.local',
      userRole: UserRole = 'superAdmin'
    ): Promise<string> => {
      if (!canApproveSalaryStructure(userRole)) {
        throw new Error('Unauthorized: Only Admin or Super Admin can execute salary revisions.');
      }

      const existing = localStore.getDoc('salaryStructures', structureId) as SalaryStructureRecord | null;
      if (!existing) throw new Error(`Salary structure ${structureId} not found.`);

      const policy = getPolicyForCompany(existing.companyId);
      const earnings = revisionData.newEarnings || existing.earnings;
      const deductions = revisionData.newDeductions || existing.deductions;
      const employer = revisionData.newEmployerContributions || existing.employerContributions;

      const calc = calculateSalaryStructureSummary(
        earnings,
        deductions,
        employer,
        policy,
        existing.salaryType,
        revisionData.newGrossSalary
      );

      const now = new Date().toISOString();

      // Step A: Mark current active structure as superseded (PRESERVE HISTORICAL VERSION)
      const supersededExisting: SalaryStructureRecord = {
        ...existing,
        status: 'superseded',
        effectiveTo: revisionData.effectiveDate,
        updatedAt: now,
        updatedBy: userEmail,
      };
      localStore.setDoc('salaryStructures', structureId, supersededExisting);

      // Step B: Create brand new structure with incremented version
      const newStructureId = `sal_struct_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const newStructure: SalaryStructureRecord = {
        ...existing,
        id: newStructureId,
        version: (existing.version || 1) + 1,
        grossSalary: calc.grossSalary,
        totalDeductions: calc.totalDeductions,
        estimatedNetSalary: calc.estimatedNetSalary,
        employerCost: calc.employerCost,
        earnings: calc.computedEarnings,
        deductions: calc.computedDeductions,
        employerContributions: calc.computedEmployerContributions,
        effectiveFrom: revisionData.effectiveDate,
        effectiveTo: null,
        status: 'active',
        approvedBy: userEmail,
        approvedAt: now,
        approvalNotes: `Revision: ${revisionData.revisionReason}`,
        createdAt: now,
        updatedAt: now,
        createdBy: userEmail,
        updatedBy: userEmail,
      };
      localStore.setDoc('salaryStructures', newStructureId, newStructure);

      // Step C: Record in Salary Revision Collection
      const revId = `rev_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const revisionRecord: SalaryRevisionRecord = {
        id: revId,
        structureId: newStructureId,
        companyId: existing.companyId,
        companyName: existing.companyName,
        employeeId: existing.employeeId,
        employeeCode: existing.employeeCode,
        employeeName: existing.employeeName,
        previousGrossSalary: existing.grossSalary,
        newGrossSalary: newStructure.grossSalary,
        previousNetSalary: existing.estimatedNetSalary,
        newNetSalary: newStructure.estimatedNetSalary,
        previousComponents: {
          earnings: existing.earnings,
          deductions: existing.deductions,
          employerContributions: existing.employerContributions,
        },
        newComponents: {
          earnings: newStructure.earnings,
          deductions: newStructure.deductions,
          employerContributions: newStructure.employerContributions,
        },
        effectiveDate: revisionData.effectiveDate,
        revisionReason: revisionData.revisionReason,
        approvedBy: userEmail,
        approvedAt: now,
        status: 'applied',
        createdAt: now,
      };
      localStore.setDoc('salaryRevisions', revId, revisionRecord);

      // Step D: Update Employee Master
      const emp = localStore.getDoc('employees', existing.employeeId) as Employee | null;
      if (emp) {
        localStore.setDoc('employees', emp.id, {
          ...emp,
          currentSalaryStructureId: newStructureId,
          actualGrossSalary: newStructure.grossSalary,
          updatedAt: now,
          updatedBy: userEmail,
        });
      }

      emitSalaryChange();
      loadData();
      return newStructureId;
    },
    [getPolicyForCompany, loadData]
  );

  // ─────────────────────────────────────────────────────────
  // 6. Bulk Salary Assignment (With strict company isolation)
  // ─────────────────────────────────────────────────────────
  const bulkAssignSalaryTemplate = useCallback(
    async (
      templateStructure: SalaryStructureRecord,
      employeeIds: string[],
      companyId: string,
      userEmail = 'admin@gowtham.local',
      userRole: UserRole = 'superAdmin'
    ): Promise<{ assignedCount: number; errors: string[] }> => {
      if (!canManageSalaryStructure(userRole)) {
        throw new Error('Unauthorized: Only Admin or Super Admin can bulk assign salary structures.');
      }

      const empCol = localStore.getCollection('employees');
      const strCol = localStore.getCollection('salaryStructures');
      const now = new Date().toISOString();
      const errors: string[] = [];
      let assignedCount = 0;

      for (const empId of employeeIds) {
        const emp = empCol[empId] as Employee | undefined;
        if (!emp) {
          errors.push(`Employee ID ${empId} not found.`);
          continue;
        }

        // Strict cross-company check (Section 14)
        if (emp.currentClientId !== companyId) {
          errors.push(
            `Cross-company violation: Employee ${emp.employeeName || emp.name} (${emp.employeeCode}) belongs to company ${emp.currentClientId}, cannot assign template of company ${companyId}.`
          );
          continue;
        }

        const id = `sal_struct_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

        // Supersede previous active structure
        for (const [sId, s] of Object.entries(strCol)) {
          if (s.employeeId === empId && s.status === 'active') {
            strCol[sId] = {
              ...s,
              status: 'superseded',
              effectiveTo: templateStructure.effectiveFrom,
              updatedAt: now,
              updatedBy: userEmail,
            };
          }
        }

        const newRecord: SalaryStructureRecord = {
          ...templateStructure,
          id,
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          employeeName: emp.employeeName || emp.name,
          companyId: emp.currentClientId,
          companyName: emp.currentClientName || templateStructure.companyName,
          department: emp.department || templateStructure.department,
          designation: emp.designation || templateStructure.designation,
          status: 'active',
          version: 1,
          isTemplate: false,
          approvedBy: userEmail,
          approvedAt: now,
          createdAt: now,
          updatedAt: now,
          createdBy: userEmail,
          updatedBy: userEmail,
        };

        localStore.setDoc('salaryStructures', id, newRecord);

        // Update employee master
        localStore.setDoc('employees', emp.id, {
          ...emp,
          currentSalaryStructureId: id,
          actualGrossSalary: newRecord.grossSalary,
          updatedAt: now,
          updatedBy: userEmail,
        });

        assignedCount++;
      }

      emitSalaryChange();
      loadData();
      return { assignedCount, errors };
    },
    [loadData]
  );

  // ─────────────────────────────────────────────────────────
  // 7. Policy and Template Management
  // ─────────────────────────────────────────────────────────
  const saveCompanyPolicy = useCallback(
    async (policy: CompanySalaryPolicy, userEmail = 'admin@gowtham.local'): Promise<void> => {
      const now = new Date().toISOString();
      const updated: CompanySalaryPolicy = {
        ...policy,
        updatedAt: now,
        updatedBy: userEmail,
      };
      localStore.setDoc('companySalaryPolicies', policy.id || `policy_${policy.companyId}`, updated);
      emitSalaryChange();
      loadData();
    },
    [loadData]
  );

  const saveTemplate = useCallback(
    async (
      template: Omit<SalaryStructureRecord, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>,
      userEmail = 'admin@gowtham.local'
    ): Promise<string> => {
      const id = `tpl_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const now = new Date().toISOString();
      const newTpl: SalaryStructureRecord = {
        ...template,
        id,
        isTemplate: true,
        version: 1,
        createdAt: now,
        updatedAt: now,
        createdBy: userEmail,
        updatedBy: userEmail,
      };
      localStore.setDoc('salaryTemplates', id, newTpl);
      emitSalaryChange();
      loadData();
      return id;
    },
    [loadData]
  );

  const deleteStructure = useCallback(
    async (id: string, userEmail = 'admin@gowtham.local', userRole: UserRole = 'superAdmin'): Promise<void> => {
      const existing = localStore.getDoc('salaryStructures', id) as SalaryStructureRecord | null;
      if (!existing) return;

      if (existing.status === 'active' && !canManageSalaryStructure(userRole)) {
        throw new Error('Only Admin or Super Admin can remove active structures.');
      }

      localStore.deleteDoc('salaryStructures', id);

      // If employee pointed to this structure, clear pointer
      const emp = localStore.getDoc('employees', existing.employeeId) as Employee | null;
      if (emp && emp.currentSalaryStructureId === id) {
        localStore.setDoc('employees', emp.id, {
          ...emp,
          currentSalaryStructureId: null,
          actualGrossSalary: null,
          updatedAt: new Date().toISOString(),
          updatedBy: userEmail,
        });
      }

      emitSalaryChange();
      loadData();
    },
    [loadData]
  );

  // ─────────────────────────────────────────────────────────
  // 8. Live Dashboard KPIs (Section 2)
  // ─────────────────────────────────────────────────────────
  const getKPIs = useCallback(
    (companyFilter?: string): SalaryStructureKPIs => {
      const filteredEmployees = employees.filter((e) => {
        if (e.status !== 'active') return false;
        if (companyFilter && companyFilter !== 'all' && e.currentClientId !== companyFilter) {
          return false;
        }
        return true;
      });

      const totalActiveEmployees = filteredEmployees.length;

      // Map employee to latest active salary structure
      const activeStructures = structures.filter((s) => {
        if (s.status !== 'active') return false;
        if (companyFilter && companyFilter !== 'all' && s.companyId !== companyFilter) {
          return false;
        }
        return true;
      });

      const employeesWithStructureSet = new Set(activeStructures.map((s) => s.employeeId));
      const employeesWithStructure = filteredEmployees.filter((e) => employeesWithStructureSet.has(e.id)).length;
      const employeesWithoutStructure = Math.max(0, totalActiveEmployees - employeesWithStructure);

      const pendingApprovals = structures.filter((s) => {
        if (s.status !== 'pending_approval') return false;
        if (companyFilter && companyFilter !== 'all' && s.companyId !== companyFilter) {
          return false;
        }
        return true;
      }).length;

      const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
      const recentlyUpdated = structures.filter((s) => {
        if (companyFilter && companyFilter !== 'all' && s.companyId !== companyFilter) {
          return false;
        }
        const updatedTime = typeof s.updatedAt === 'string' ? new Date(s.updatedAt).getTime() : (s.updatedAt instanceof Date ? s.updatedAt.getTime() : (s.updatedAt as any)?.toMillis?.() || 0);
        return updatedTime >= thirtyDaysAgo;
      }).length;

      const totalMonthlyGross = activeStructures.reduce((acc, curr) => acc + (curr.grossSalary || 0), 0);

      return {
        totalActiveEmployees,
        employeesWithStructure,
        employeesWithoutStructure,
        pendingApprovals,
        recentlyUpdated,
        totalMonthlyGross,
      };
    },
    [employees, structures]
  );

  return {
    structures,
    revisions,
    policies,
    approvalHistory,
    templates,
    employees,
    companies,
    attendanceRecords,
    loading,
    error,
    refresh: loadData,
    createStructure,
    updateStructure,
    submitForApproval,
    approveAndActivateStructure,
    activateStructure,
    rejectStructure,
    deactivateStructure,
    createRevision,
    bulkAssignSalaryTemplate,
    saveCompanyPolicy,
    saveTemplate,
    deleteStructure,
    getPolicyForCompany,
    getKPIs,
  };
}
