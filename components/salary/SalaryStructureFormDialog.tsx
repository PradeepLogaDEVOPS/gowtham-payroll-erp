'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { toast } from '@/components/ui/use-toast';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Plus,
  Trash2,
  AlertTriangle,
  CheckCircle,
  FileText,
  Calculator,
  Building2,
  UserCheck,
  Calendar,
  Layers,
  ArrowRight,
  ArrowLeft,
  DollarSign,
  ShieldAlert,
  Code2,
  Sparkles,
  Scale,
  CalendarCheck,
  Clock,
} from 'lucide-react';
import type {
  Employee,
  ClientCompany,
  SalaryType,
  SalaryComponentConfig,
  SalaryStructureRecord,
  CompanySalaryPolicy,
  UserRole,
  GrossCalculationMode,
} from '@/lib/types/domain';
import {
  generateDefaultComponents,
  calculateDynamicSalaryStructure,
  calculateSalaryStructureSummary,
  detectCircularDependencies,
  DEFAULT_COMPANY_SALARY_POLICY,
  formatINR,
} from '@/lib/salary/calculations';
import { SalaryStructurePreviewCard } from './SalaryStructurePreviewCard';
import { CustomFormulaBuilderDialog } from './CustomFormulaBuilderDialog';
import { canApproveSalaryStructure } from '@/lib/auth/roles';

interface SalaryStructureFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companies: ClientCompany[];
  employees: Employee[];
  existingStructures: SalaryStructureRecord[];
  initialStructure?: SalaryStructureRecord | null;
  onSave: (
    data: Omit<SalaryStructureRecord, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy' | 'version'>,
    mode: 'draft' | 'submit' | 'activate'
  ) => Promise<any>;
  userRole?: UserRole;
  userEmail?: string;
  defaultCompanyId?: string;
}

export function SalaryStructureFormDialog({
  open,
  onOpenChange,
  companies,
  employees,
  existingStructures,
  initialStructure,
  onSave,
  userRole = 'superAdmin',
  userEmail = 'admin@gowtham.local',
  defaultCompanyId,
}: SalaryStructureFormDialogProps) {
  const [activeTab, setActiveTab] = useState<'info' | 'earnings' | 'deductions' | 'employer' | 'policy' | 'preview'>('info');

  // Form states
  const [companyId, setCompanyId] = useState<string>(defaultCompanyId || '');
  const [employeeId, setEmployeeId] = useState<string>('');
  const [salaryType, setSalaryType] = useState<SalaryType>('monthly_fixed');
  const [effectiveFrom, setEffectiveFrom] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [grossCalculationMode, setGrossCalculationMode] = useState<GrossCalculationMode>('component_driven');
  const [targetGross, setTargetGross] = useState<number>(0);

  // Components state
  const [earnings, setEarnings] = useState<SalaryComponentConfig[]>([]);
  const [deductions, setDeductions] = useState<SalaryComponentConfig[]>([]);
  const [employerContributions, setEmployerContributions] = useState<SalaryComponentConfig[]>([]);

  // Policy override state
  const [policy, setPolicy] = useState<CompanySalaryPolicy>(DEFAULT_COMPANY_SALARY_POLICY);

  // Custom Formula dialog state
  const [formulaDialogOpen, setFormulaDialogOpen] = useState(false);
  const [editingFormulaComponent, setEditingFormulaComponent] = useState<SalaryComponentConfig | null>(null);

  // Attendance simulation inputs for Step 5
  const [simAttendance, setSimAttendance] = useState({
    presentDays: 22,
    halfDays: 0,
    weeklyOffDays: 4,
    paidLeaveDays: 0,
    sickLeaveDays: 0,
    casualLeaveDays: 0,
    holidayDays: 0,
    lwpDays: 0,
    otHours: 0,
  });

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Filter employees strictly belonging to selected company (Strict Company Isolation)
  const companyEmployees = useMemo(() => {
    if (!companyId) return [];
    return employees.filter(
      (e) => e.currentClientId === companyId && e.status === 'active'
    );
  }, [employees, companyId]);

  const selectedEmployee = useMemo(() => {
    return employees.find((e) => e.id === employeeId);
  }, [employees, employeeId]);

  const selectedCompany = useMemo(() => {
    return companies.find((c) => c.id === companyId);
  }, [companies, companyId]);

  // Existing structure for this employee
  const existingEmpStructure = useMemo(() => {
    if (!employeeId) return null;
    return existingStructures.find(
      (s) => s.employeeId === employeeId && s.status === 'active'
    );
  }, [existingStructures, employeeId]);

  // Reset or populate on open
  useEffect(() => {
    if (!open) return;

    if (initialStructure) {
      setCompanyId(initialStructure.companyId);
      setEmployeeId(initialStructure.employeeId);
      setSalaryType(initialStructure.salaryType);
      setEffectiveFrom(initialStructure.effectiveFrom);
      setTargetGross(initialStructure.targetGross || initialStructure.grossSalary);
      setGrossCalculationMode(initialStructure.grossCalculationMode || 'component_driven');
      if (initialStructure.policyConfig) {
        setPolicy({ ...DEFAULT_COMPANY_SALARY_POLICY, ...initialStructure.policyConfig });
      }

      const defaults = generateDefaultComponents();
      // Merge initialStructure earnings with default components to guarantee standard components like OTHER_ALLOWANCE exist
      const defaultEarnings = defaults.earnings;
      const mergedEarnings = defaultEarnings.map((defComp) => {
        const existing = initialStructure.earnings?.find(
          (e) => e.code === defComp.code || e.id === defComp.id
        );
        return existing ? { ...defComp, ...existing } : defComp;
      });
      const customEarnings = (initialStructure.earnings || []).filter(
        (e) => !defaultEarnings.some((def) => def.code === e.code || def.id === e.id)
      );
      setEarnings([...mergedEarnings, ...customEarnings]);

      const defaultDeductions = defaults.deductions;
      const mergedDeductions = defaultDeductions.map((defComp) => {
        const existing = initialStructure.deductions?.find(
          (e) => e.code === defComp.code || e.id === defComp.id
        );
        return existing ? { ...defComp, ...existing } : defComp;
      });
      const customDeductions = (initialStructure.deductions || []).filter(
        (e) => !defaultDeductions.some((def) => def.code === e.code || def.id === e.id)
      );
      setDeductions([...mergedDeductions, ...customDeductions]);

      const defaultEmployer = defaults.employerContributions;
      const mergedEmployer = defaultEmployer.map((defComp) => {
        const existing = initialStructure.employerContributions?.find(
          (e) => e.code === defComp.code || e.id === defComp.id
        );
        return existing ? { ...defComp, ...existing } : defComp;
      });
      const customEmployer = (initialStructure.employerContributions || []).filter(
        (e) => !defaultEmployer.some((def) => def.code === e.code || def.id === e.id)
      );
      setEmployerContributions([...mergedEmployer, ...customEmployer]);

      // Open to 'earnings' or 'info' tab so HR can inspect and edit components immediately
      setActiveTab(initialStructure.status === 'draft' ? 'earnings' : 'info');
    } else {
      const defaults = generateDefaultComponents();
      // In component-driven mode, Basic must use a fixed amount or independent base (Requirements 2 & 3.B)
      const adjustedEarnings = defaults.earnings.map((c) =>
        c.code === 'BASIC'
          ? { ...c, calculationType: 'fixed' as const, amount: 15000, baseComponentCode: 'BASIC' as const }
          : c
      );
      setCompanyId(defaultCompanyId || (companies[0]?.id ?? ''));
      setEmployeeId('');
      setSalaryType('monthly_fixed');
      setEffectiveFrom(new Date().toISOString().slice(0, 10));
      setGrossCalculationMode('component_driven');
      setTargetGross(0);
      setEarnings(adjustedEarnings);
      setDeductions(defaults.deductions);
      setEmployerContributions(defaults.employerContributions);
      setActiveTab('info');
    }
    setFormError(null);
  }, [open, initialStructure, defaultCompanyId, companies]);

  // When company changes, reset employee selection to ensure no cross-company leak
  const handleCompanyChange = (newCompId: string) => {
    setCompanyId(newCompId);
    setEmployeeId('');
    setFormError(null);
    const defaults = generateDefaultComponents();
    const adjustedEarnings = defaults.earnings.map((c) =>
      c.code === 'BASIC'
        ? { ...c, calculationType: 'fixed' as const, amount: 15000, baseComponentCode: 'BASIC' as const }
        : c
    );
    setEarnings(adjustedEarnings);
    setDeductions(defaults.deductions);
    setEmployerContributions(defaults.employerContributions);
  };

  // When employee changes, load that employee's own saved data or fresh defaults (Never share editable values)
  const handleEmployeeChange = (newEmpId: string) => {
    setEmployeeId(newEmpId);
    setFormError(null);

    if (!newEmpId) return;

    // Check if employee has existing structure
    const existing = existingStructures.find(
      (s) => s.employeeId === newEmpId && (s.status === 'active' || s.status === 'draft' || s.status === 'pending_approval')
    );

    if (existing) {
      setSalaryType(existing.salaryType);
      setEffectiveFrom(existing.effectiveFrom || new Date().toISOString().slice(0, 10));
      setTargetGross(existing.targetGross || existing.grossSalary);
      setGrossCalculationMode(existing.grossCalculationMode || 'component_driven');
      if (existing.policyConfig) {
        setPolicy({ ...DEFAULT_COMPANY_SALARY_POLICY, ...existing.policyConfig });
      }
      setEarnings(existing.earnings || []);
      setDeductions(existing.deductions || []);
      setEmployerContributions(existing.employerContributions || []);
    } else {
      const defaults = generateDefaultComponents();
      const adjustedEarnings = defaults.earnings.map((c) =>
        c.code === 'BASIC'
          ? { ...c, calculationType: 'fixed' as const, amount: 15000, baseComponentCode: 'BASIC' as const }
          : c
      );
      setSalaryType('monthly_fixed');
      setEffectiveFrom(new Date().toISOString().slice(0, 10));
      setGrossCalculationMode('component_driven');
      setTargetGross(0);
      setEarnings(adjustedEarnings);
      setDeductions(defaults.deductions);
      setEmployerContributions(defaults.employerContributions);
      setPolicy(DEFAULT_COMPANY_SALARY_POLICY);
    }
  };

  // Recalculate summary live using the Centralized Dynamic Salary Calculation Engine
  const summary = useMemo(() => {
    return calculateDynamicSalaryStructure(
      earnings,
      deductions,
      employerContributions,
      policy,
      salaryType,
      {
        grossCalculationMode,
        targetGross: grossCalculationMode === 'fixed_target' ? targetGross : 0,
        autoBalanceSpecial: false,
        attendanceInput: simAttendance,
      }
    );
  }, [
    earnings,
    deductions,
    employerContributions,
    policy,
    salaryType,
    grossCalculationMode,
    targetGross,
    simAttendance,
  ]);

  // Handler for custom formula approval and application
  const handleApplyFormula = (
    componentId: string,
    formulaExpression: string,
    approvedBy: string
  ) => {
    const now = new Date().toISOString();
    const updater = (list: SalaryComponentConfig[]) =>
      list.map((c) =>
        c.id === componentId
          ? {
              ...c,
              calculationType: 'formula' as const,
              formulaExpression,
              formulaApprovedBy: approvedBy,
              formulaApprovedAt: now,
            }
          : c
      );

    if (earnings.some((c) => c.id === componentId)) setEarnings(updater);
    else if (deductions.some((c) => c.id === componentId)) setDeductions(updater);
    else setEmployerContributions(updater);
  };

  // Detect circular calculation dependencies dynamically (Requirements 1 & 9)
  const cycleWarning = useMemo(() => {
    return detectCircularDependencies(earnings, grossCalculationMode);
  }, [earnings, grossCalculationMode]);

  // Set target gross without silently mutating user-defined components (Requirement 7)
  const handleGrossChange = (newGross: number) => {
    setTargetGross(newGross);
  };

  // Component toggling and editing helpers
  const updateComponent = (
    category: 'earnings' | 'deductions' | 'employer',
    id: string,
    field: keyof SalaryComponentConfig,
    value: any
  ) => {
    const updater = (list: SalaryComponentConfig[]) =>
      list.map((c) => (c.id === id || (c.code && c.code === id) ? { ...c, [field]: value } : c));

    if (category === 'earnings') setEarnings(updater);
    else if (category === 'deductions') setDeductions(updater);
    else setEmployerContributions(updater);
  };

  const addCustomComponent = (category: 'earning' | 'deduction' | 'employer_contribution') => {
    const id = `custom_${Date.now()}`;
    const newComp: SalaryComponentConfig = {
      id,
      code: `CUST_${Date.now().toString().slice(-4)}`,
      name: `Custom ${category === 'earning' ? 'Allowance' : category === 'deduction' ? 'Deduction' : 'Contribution'}`,
      category,
      calculationType: 'fixed',
      amount: 1000,
      percentage: 0,
      baseComponentCode: 'BASIC',
      isAttendanceDependent: category === 'earning',
      isIncludedInGross: category === 'earning',
      isTaxable: category === 'earning',
      isActive: true,
      sortOrder: 99,
    };

    if (category === 'earning') setEarnings([...earnings, newComp]);
    else if (category === 'deduction') setDeductions([...deductions, newComp]);
    else setEmployerContributions([...employerContributions, newComp]);
  };

  const removeCustomComponent = (
    category: 'earnings' | 'deductions' | 'employer',
    id: string
  ) => {
    if (category === 'earnings') setEarnings(earnings.filter((c) => c.id !== id));
    else if (category === 'deductions') setDeductions(deductions.filter((c) => c.id !== id));
    else setEmployerContributions(employerContributions.filter((c) => c.id !== id));
  };

  // Submit action handler
  const handleSaveAction = async (mode: 'draft' | 'submit' | 'activate') => {
    try {
      setFormError(null);
      if (cycleWarning.hasCycle) {
        throw new Error(cycleWarning.error || 'Circular calculation dependency detected in earning components.');
      }
      if (!companyId) {
        throw new Error('Please select a company.');
      }
      if (!employeeId || !selectedEmployee) {
        throw new Error('Please select an employee.');
      }
      if (selectedEmployee.currentClientId !== companyId) {
        throw new Error('Company Isolation Error: Employee does not belong to selected company.');
      }
      if (!effectiveFrom) {
        throw new Error('Please enter an effective date.');
      }

      setSaving(true);

      const status =
        mode === 'activate' ? 'active' : mode === 'submit' ? 'pending_approval' : 'draft';

      const response = await onSave(
        {
          companyId,
          companyName: selectedCompany?.name || 'Selected Company',
          employeeId: selectedEmployee.id,
          employeeCode: selectedEmployee.employeeCode,
          employeeName: selectedEmployee.employeeName || selectedEmployee.name,
          department: selectedEmployee.department || 'General',
          designation: selectedEmployee.designation || 'Staff',
          salaryType,
          grossCalculationMode,
          targetGross: grossCalculationMode === 'fixed_target' ? targetGross : summary.grossSalary,
          targetGrossDifference: summary.targetGrossDifference,
          baseRate: summary.grossSalary,
          effectiveFrom,
          effectiveTo: null,
          earnings: summary.computedEarnings,
          deductions: summary.computedDeductions,
          employerContributions: summary.computedEmployerContributions,
          grossSalary: summary.grossSalary,
          totalDeductions: summary.totalDeductions,
          estimatedNetSalary: summary.estimatedNetSalary,
          employerCost: summary.employerCost,
          status,
          policyConfig: policy,
          notes: `Created via 12-Step Salary Workflow by ${userEmail}`,
        },
        mode
      );

      if ((response as any)?.status === 409) {
        const data = (response as any)?.data || response;
        toast({ title: 'Duplicate Salary Structure', description: data?.error || 'An active salary structure already exists for this employee and effective date. Please deactivate the existing one first.', variant: 'destructive' });
        return;
      }

      onOpenChange(false);
    } catch (err: any) {
      if (err?.status === 409 || err?.response?.status === 409 || err?.message?.includes('409') || err?.message?.includes('already exists')) {
        const errorMsg = err?.data?.error || err?.response?.data?.error || err?.error || err?.message || 'An active salary structure already exists for this employee and effective date. Please deactivate the existing one first.';
        toast({ title: 'Duplicate Salary Structure', description: errorMsg, variant: 'destructive' });
        return;
      }
      setFormError(err?.message || 'Failed to save salary structure');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92vh] flex flex-col p-0">
        <DialogHeader className="p-4 border-b bg-muted/20">
          <div className="flex items-center justify-between">
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Calculator className="h-5 w-5 text-primary" />
              {initialStructure ? 'Edit Salary Structure' : '12-Step Salary Structure Builder'}
            </DialogTitle>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-xs">
                {salaryType.replace('_', ' ').toUpperCase()}
              </Badge>
              {selectedCompany && (
                <Badge variant="secondary" className="text-xs">
                  {selectedCompany.name}
                </Badge>
              )}
            </div>
          </div>
        </DialogHeader>

        {formError && (
          <div className="mx-4 mt-3 p-3 rounded-md bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {/* Tab Navigation */}
        <div className="px-4 pt-2 border-b">
          <Tabs value={activeTab} onValueChange={(v: any) => setActiveTab(v)}>
            <TabsList className="grid grid-cols-6 h-9">
              <TabsTrigger value="info" className="text-xs">
                1. Selection
              </TabsTrigger>
              <TabsTrigger value="earnings" className="text-xs">
                2. Earnings ({earnings.filter((c) => c.isActive).length})
              </TabsTrigger>
              <TabsTrigger value="deductions" className="text-xs">
                3. Deductions ({deductions.filter((c) => c.isActive).length})
              </TabsTrigger>
              <TabsTrigger value="employer" className="text-xs">
                4. Employer ({employerContributions.filter((c) => c.isActive).length})
              </TabsTrigger>
              <TabsTrigger value="policy" className="text-xs">
                5. Policy & Leave
              </TabsTrigger>
              <TabsTrigger value="preview" className="text-xs font-semibold text-primary">
                6. Preview & Save
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {/* Scrollable Tab Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* TAB 1: SELECTION */}
          {activeTab === 'info' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Step 1: Select Client Company (Mandatory) */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold flex items-center gap-1.5">
                    <Building2 className="h-3.5 w-3.5 text-primary" />
                    Step 1: Select Client Company *
                  </Label>
                  <Select
                    value={companyId}
                    onValueChange={handleCompanyChange}
                    disabled={!!initialStructure}
                  >
                    <SelectTrigger className="h-9">
                      <SelectValue placeholder="-- Select Company --" />
                    </SelectTrigger>
                    <SelectContent>
                      {companies.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name} ({c.code || c.id})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">
                    Strict company isolation: only employees assigned to this company will load.
                  </p>
                </div>

                {/* Step 2: Select Employee */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold flex items-center gap-1.5">
                    <UserCheck className="h-3.5 w-3.5 text-primary" />
                    Step 2: Select Employee *
                  </Label>
                  <Select
                    value={employeeId}
                    onValueChange={handleEmployeeChange}
                    disabled={!companyId || companyEmployees.length === 0 || !!initialStructure}
                  >
                    <SelectTrigger className="h-9">
                      <SelectValue
                        placeholder={
                          !companyId
                            ? 'Select company first'
                            : companyEmployees.length === 0
                            ? 'No active employees in company'
                            : '-- Select Employee --'
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {companyEmployees.map((e) => (
                        <SelectItem key={e.id} value={e.id}>
                          {e.employeeName || e.name} ({e.employeeCode}) - {e.designation || 'Staff'}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {companyId && (
                    <p className="text-[11px] text-muted-foreground">
                      Loaded {companyEmployees.length} employee(s) assigned to this company.
                    </p>
                  )}
                </div>
              </div>

              {/* Employee Master Details Card (Section 4 Display fields) */}
              {selectedEmployee && (
                <div className="p-3.5 rounded-lg border bg-muted/30 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <span className="text-muted-foreground block">Employee ID / Code:</span>
                    <span className="font-semibold text-foreground">
                      {selectedEmployee.employeeCode}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Old Code:</span>
                    <span className="font-semibold text-foreground">
                      {selectedEmployee.oldCode || 'N/A'}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Employee Name:</span>
                    <span className="font-semibold text-foreground">
                      {selectedEmployee.employeeName || selectedEmployee.name}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Company:</span>
                    <span className="font-semibold text-foreground">
                      {selectedCompany?.name}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Department:</span>
                    <span className="font-semibold text-foreground">
                      {selectedEmployee.department || 'General'}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Designation:</span>
                    <span className="font-semibold text-foreground">
                      {selectedEmployee.designation || 'Staff'}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Date of Joining:</span>
                    <span className="font-semibold text-foreground">
                      {selectedEmployee.joiningDate || selectedEmployee.dateOfJoining || 'N/A'}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Current Status:</span>
                    <Badge variant="outline" className="text-[10px] mt-0.5">
                      {selectedEmployee.status.toUpperCase()}
                    </Badge>
                  </div>
                  {existingEmpStructure && (
                    <div className="col-span-2 sm:col-span-4 p-2 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300 text-xs flex items-center justify-between">
                      <span>
                        ⚠️ Employee currently has an active structure (Gross: {formatINR(existingEmpStructure.grossSalary)}).
                        Saving a new active structure will preserve the old one as superseded.
                      </span>
                      <Badge variant="secondary" className="text-[10px]">
                        v{existingEmpStructure.version || 1}
                      </Badge>
                    </div>
                  )}
                </div>
              )}

              {/* Step 3: Salary Type & Step 4: Effective Date */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Step 3: Salary Type *</Label>
                  <Select value={salaryType} onValueChange={(v: any) => setSalaryType(v)}>
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="monthly_fixed">Monthly Fixed Salary</SelectItem>
                      <SelectItem value="daily_wage">Daily Wage</SelectItem>
                      <SelectItem value="hourly_wage">Hourly Wage</SelectItem>
                      <SelectItem value="monthly_rate">Monthly Rate</SelectItem>
                      <SelectItem value="custom">Custom Salary Structure</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-primary" />
                    Step 4: Effective Date *
                  </Label>
                  <Input
                    type="date"
                    className="h-9"
                    value={effectiveFrom}
                    onChange={(e) => setEffectiveFrom(e.target.value)}
                  />
                </div>
              </div>

              {/* Gross Calculation Mode Selector */}
              <div className="p-3.5 rounded-lg border bg-muted/20 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <Scale className="h-4 w-4 text-primary" />
                      Gross Salary Calculation Mode
                    </Label>
                    <p className="text-[11px] text-muted-foreground">
                      Choose whether Gross is determined bottom-up from components or compared against a target gross.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={grossCalculationMode === 'component_driven' ? 'default' : 'outline'}
                      className="h-7 text-xs"
                      onClick={() => {
                        setGrossCalculationMode('component_driven');
                        // In component-driven mode, Basic and other components must not use GROSS as base (Requirement 2 & 3.B)
                        setEarnings((prev) =>
                          prev.map((c) => {
                            if (c.code === 'BASIC' && (c.baseComponentCode === 'GROSS' || c.calculationType === 'percentage')) {
                              const currAmt = summary.computedEarnings.find((e) => e.code === 'BASIC')?.amount || c.amount || 15000;
                              return { ...c, calculationType: 'fixed' as const, amount: currAmt, baseComponentCode: 'BASIC' as const };
                            }
                            if (c.baseComponentCode === 'GROSS') {
                              return { ...c, baseComponentCode: 'BASIC' as const };
                            }
                            return c;
                          })
                        );
                      }}
                    >
                      Component-Driven (Bottom-Up)
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={grossCalculationMode === 'fixed_target' ? 'default' : 'outline'}
                      className="h-7 text-xs"
                      onClick={() => {
                        setGrossCalculationMode('fixed_target');
                        if (targetGross === 0 && summary.grossSalary > 0) {
                          setTargetGross(summary.grossSalary);
                        }
                      }}
                    >
                      Fixed Target Gross (Top-Down)
                    </Button>
                  </div>
                </div>

                {grossCalculationMode === 'fixed_target' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t">
                    <div className="space-y-1">
                      <Label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                        <DollarSign className="h-3 w-3 text-primary" />
                        Target Monthly Gross (₹)
                      </Label>
                      <Input
                        type="number"
                        min="0"
                        step="100"
                        className="h-8 font-semibold text-xs"
                        value={targetGross === 0 ? '' : targetGross}
                        placeholder="e.g. 30000"
                        onChange={(e) => handleGrossChange(Number(e.target.value) || 0)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-semibold text-muted-foreground">
                        Calculated Components Sum
                      </Label>
                      <div className="h-8 flex items-center px-2.5 rounded-md border bg-background font-semibold text-xs text-primary">
                        {formatINR(summary.grossSalary)}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] font-semibold text-muted-foreground">
                        Target Difference
                      </Label>
                      <div className="h-8 flex items-center px-2.5 rounded-md border bg-background text-xs">
                        {summary.targetGrossDifference === 0 ? (
                          <Badge variant="outline" className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-300 text-[10px]">
                            ✓ Exactly Balanced
                          </Badge>
                        ) : (summary.targetGrossDifference || 0) > 0 ? (
                          <Badge variant="outline" className="bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-300 text-[10px]">
                            +{formatINR(summary.targetGrossDifference || 0)} Over Target
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-300 text-[10px]">
                            {formatINR(summary.targetGrossDifference || 0)} Under Target
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-2.5 rounded bg-muted/40 text-[11px] text-muted-foreground flex items-center justify-between">
                    <span>
                      In <strong>Component-Driven Mode</strong>, Gross Salary is calculated automatically as the exact sum of all active earning allowances.
                    </span>
                    <span className="font-bold text-foreground text-xs">
                      Current Gross: {formatINR(summary.grossSalary)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: EARNINGS COMPONENTS (Section 6) */}
          {activeTab === 'earnings' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-foreground">Step 5: Earnings Components</h4>
                  <p className="text-[11px] text-muted-foreground">
                    Configurable allowances. Fixed amount or % of Base Component (e.g. Basic or Gross).
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1"
                  onClick={() => addCustomComponent('earning')}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Custom Earning
                </Button>
              </div>

              {/* Circular Dependency Warning Banner (Requirements 1 & 9) */}
              {cycleWarning.hasCycle && (
                <div className="p-3 rounded-md bg-destructive/10 border border-destructive/30 text-destructive text-xs space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    Circular Calculation Dependency Detected
                  </div>
                  <p>{cycleWarning.error}</p>
                  <p className="text-[11px] text-muted-foreground">
                    Resolve this circular dependency by selecting an independent base or fixed amount before proceeding.
                  </p>
                </div>
              )}

              {/* 3-Metric Summary: Target Gross, Total Calculated Earnings, Difference (Requirement 6) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-3 rounded-lg bg-blue-50/50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900 text-xs">
                <div>
                  <span className="text-[10px] text-muted-foreground block font-medium">Calculation Mode</span>
                  <span className="font-bold text-foreground">
                    {grossCalculationMode === 'fixed_target' ? 'Target Gross Mode' : 'Component-Driven Mode'}
                  </span>
                  {grossCalculationMode === 'fixed_target' ? (
                    <span className="text-[11px] text-muted-foreground block font-semibold mt-0.5">
                      Target Gross: {formatINR(targetGross)}
                    </span>
                  ) : (
                    <span className="text-[10px] text-muted-foreground block mt-0.5">
                      Gross = sum of components
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground block font-medium">Total Calculated Earnings</span>
                  <span className="font-bold text-blue-700 dark:text-blue-300 text-sm">
                    {formatINR(summary.grossSalary)}
                  </span>
                  <span className="text-[10px] text-muted-foreground block">
                    {earnings.filter((c) => c.isActive && c.isIncludedInGross).length} active earning allowances
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-muted-foreground block font-medium">Target Difference</span>
                  {grossCalculationMode === 'fixed_target' ? (
                    summary.targetGrossDifference === 0 ? (
                      <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-300 mt-0.5">
                        ✓ Exactly Balanced ({formatINR(0)})
                      </Badge>
                    ) : (summary.targetGrossDifference || 0) > 0 ? (
                      <Badge className="bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 border-blue-300 mt-0.5">
                        +{formatINR(summary.targetGrossDifference || 0)} Over Target
                      </Badge>
                    ) : (
                      <Badge className="bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 border-rose-300 mt-0.5">
                        {formatINR(summary.targetGrossDifference || 0)} Under Target
                      </Badge>
                    )
                  ) : (
                    <Badge variant="outline" className="text-muted-foreground mt-0.5 text-[10px]">
                      Bottom-Up (Exact Sum)
                    </Badge>
                  )}
                </div>
              </div>

              <div className="border rounded-md overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 border-b text-muted-foreground">
                    <tr>
                      <th className="p-2 text-left font-medium w-10">Active</th>
                      <th className="p-2 text-left font-medium">Component</th>
                      <th className="p-2 text-left font-medium w-28">Type</th>
                      <th className="p-2 text-left font-medium w-36">Calculation Base</th>
                      <th className="p-2 text-right font-medium w-28">Amount (₹)</th>
                      <th className="p-2 text-center font-medium w-20">Att. Dep.</th>
                      <th className="p-2 text-center font-medium w-16">In Gross</th>
                      <th className="p-2 text-center font-medium w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {earnings.map((c) => {
                      const isOther = c.code === 'OTHER_ALLOWANCE';
                      const isOT = c.code === 'OT_EARNING' || c.code === 'OVERTIME';
                      const computedComp = summary.computedEarnings.find(
                        (e) => e.id === c.id || e.code === c.code
                      );
                      const computedAmount = computedComp?.amount || 0;

                      return (
                        <tr
                          key={c.id}
                          className={`transition-colors ${
                            isOther
                              ? c.isActive
                                ? 'bg-blue-50/30 dark:bg-blue-950/20 font-medium'
                                : 'bg-muted/10'
                              : isOT
                              ? c.isActive
                                ? 'bg-amber-50/30 dark:bg-amber-950/20 font-medium'
                                : 'bg-muted/10'
                              : !c.isActive
                              ? 'bg-muted/10 text-muted-foreground'
                              : 'bg-background hover:bg-muted/20'
                          }`}
                        >
                          <td className="p-2 text-center">
                            <div className="flex flex-col items-center justify-center gap-0.5">
                              <Switch
                                id={`switch-earn-${c.id}`}
                                checked={c.isActive}
                                onCheckedChange={(val: boolean) =>
                                  updateComponent('earnings', c.id, 'isActive', val)
                                }
                                aria-label={`Toggle ${c.name}`}
                              />
                              <span
                                className={`text-[9px] ${
                                  c.isActive
                                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                    : 'text-muted-foreground'
                                }`}
                              >
                                {c.isActive ? 'Active' : 'Off'}
                              </span>
                            </div>
                          </td>
                          <td className="p-2">
                            <div className="space-y-0.5">
                              <Input
                                className="h-7 text-xs font-medium"
                                value={c.name}
                                onChange={(e) => updateComponent('earnings', c.id, 'name', e.target.value)}
                                disabled={!c.isActive}
                              />
                              {isOther && (
                                <Badge
                                  variant="outline"
                                  className="text-[9px] text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/30 font-medium px-1 py-0"
                                >
                                  Configurable Allowance
                                </Badge>
                              )}
                              {isOT && (
                                <Badge
                                  variant="outline"
                                  className="text-[9px] text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/30 font-medium px-1 py-0"
                                >
                                  Attendance & Approved OT Policy
                                </Badge>
                              )}
                              {summary.breakdowns[c.code]?.formula && (
                                <span className="text-[9px] text-muted-foreground block truncate max-w-[200px]" title={summary.breakdowns[c.code].explanation || summary.breakdowns[c.code].formula}>
                                  {summary.breakdowns[c.code].formula}
                                </span>
                              )}
                              {c.calculationType === 'formula' && c.formulaApprovedBy && (
                                <span className="text-[9px] text-emerald-600 dark:text-emerald-400 block font-medium">
                                  ✓ Formula Approved
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-2">
                            {isOT ? (
                              <div className="h-7 flex items-center px-2 rounded border bg-muted/40 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                                OT Policy Rule
                              </div>
                            ) : (
                              <Select
                                value={c.calculationType}
                                onValueChange={(val: any) =>
                                  updateComponent('earnings', c.id, 'calculationType', val)
                                }
                                disabled={!c.isActive}
                              >
                                <SelectTrigger className="h-7 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="fixed">Fixed (₹)</SelectItem>
                                  <SelectItem value="percentage">Percentage (%)</SelectItem>
                                  <SelectItem value="formula">Formula (AST)</SelectItem>
                                </SelectContent>
                              </Select>
                            )}
                          </td>
                          <td className="p-2">
                            {isOT ? (
                              <span className="text-[10px] text-muted-foreground font-mono block leading-tight">
                                (Gross ÷ Divisor ÷ 8h) × 1.5x OT
                              </span>
                            ) : c.calculationType === 'formula' ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 text-[11px] gap-1 px-2 border-primary/40 text-primary hover:bg-primary/10 max-w-[140px]"
                                onClick={() => {
                                  setEditingFormulaComponent(c);
                                  setFormulaDialogOpen(true);
                                }}
                                disabled={!c.isActive}
                              >
                                <Code2 className="h-3 w-3 shrink-0" />
                                <span className="truncate font-mono">
                                  {c.formulaExpression || 'Set Formula'}
                                </span>
                              </Button>
                            ) : c.calculationType === 'percentage' ? (
                              <div className="flex items-center gap-1">
                                <Input
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="any"
                                  className="h-7 w-14 text-xs font-semibold text-right"
                                  value={c.percentage === 0 && !c.isActive ? '' : c.percentage}
                                  placeholder="0"
                                  onChange={(e) =>
                                    updateComponent(
                                      'earnings',
                                      c.id,
                                      'percentage',
                                      parseFloat(e.target.value) || 0
                                    )
                                  }
                                  disabled={!c.isActive}
                                />
                                <span className="text-[10px] text-muted-foreground whitespace-nowrap">% of</span>
                                <Select
                                  value={c.baseComponentCode || 'BASIC'}
                                  onValueChange={(val) =>
                                    updateComponent('earnings', c.id, 'baseComponentCode', val)
                                  }
                                  disabled={!c.isActive}
                                >
                                  <SelectTrigger className="h-7 text-[11px] w-24">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="BASIC">Basic</SelectItem>
                                    <SelectItem value="BASIC_DA">Basic+DA</SelectItem>
                                    {grossCalculationMode === 'fixed_target' && (
                                      <SelectItem value="GROSS">Target Gross</SelectItem>
                                    )}
                                  </SelectContent>
                                </Select>
                              </div>
                            ) : (
                              <span className="text-[11px] text-muted-foreground italic">Fixed Amount</span>
                            )}
                          </td>
                          <td className="p-2 text-right">
                            {isOT ? (
                              <div className="flex flex-col items-end">
                                <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                                  {formatINR(computedAmount)}
                                </span>
                                <span className="text-[9px] text-muted-foreground">
                                  {simAttendance.otHours > 0 ? `${simAttendance.otHours}h logged` : 'Attendance-driven'}
                                </span>
                              </div>
                            ) : c.calculationType === 'percentage' || c.calculationType === 'formula' ? (
                              <div className="flex flex-col items-end">
                                <span className="text-xs font-semibold text-primary">
                                  {formatINR(computedAmount)}
                                </span>
                                <span className="text-[9px] text-muted-foreground">
                                  {c.calculationType === 'formula' ? 'formula' : 'calculated'}
                                </span>
                              </div>
                            ) : (
                              <Input
                                type="number"
                                min="0"
                                step="any"
                                placeholder="0.00"
                                className="h-7 text-xs text-right font-semibold"
                                value={c.amount === 0 && !c.isActive ? '' : c.amount}
                                onChange={(e) => {
                                  const val = e.target.value === '' ? 0 : parseFloat(e.target.value) || 0;
                                  updateComponent('earnings', c.id, 'amount', val);
                                }}
                                disabled={!c.isActive}
                              />
                            )}
                          </td>
                          <td className="p-2 text-center">
                            <Switch
                              checked={c.isAttendanceDependent}
                              onCheckedChange={(val: boolean) =>
                                updateComponent('earnings', c.id, 'isAttendanceDependent', val)
                              }
                              disabled={!c.isActive}
                            />
                          </td>
                          <td className="p-2 text-center">
                            <Switch
                              checked={c.isIncludedInGross}
                              onCheckedChange={(val: boolean) =>
                                updateComponent('earnings', c.id, 'isIncludedInGross', val)
                              }
                              disabled={!c.isActive}
                            />
                          </td>
                          <td className="p-2 text-center">
                            {c.id.startsWith('custom_') && (
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-6 w-6 text-destructive"
                                onClick={() => removeCustomComponent('earnings', c.id)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between p-3 rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 text-xs gap-2">
                <div className="space-y-0.5">
                  <div className="font-bold text-sm text-blue-900 dark:text-blue-100 flex items-center gap-2">
                    <span>Total Gross Earnings: {formatINR(summary.grossSalary)}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {grossCalculationMode === 'component_driven'
                      ? 'Dynamic sum of all active earning components included in gross salary'
                      : 'Fixed Target Gross Mode active: compare components sum to target baseline'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {summary.computedEarnings.some(
                    (e) => e.code === 'OTHER_ALLOWANCE' && e.isActive && (e.amount || 0) > 0
                  ) && (
                    <Badge
                      variant="outline"
                      className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-300 text-[11px] py-1"
                    >
                      ✓ Other Allowance: {formatINR(summary.computedEarnings.find((e) => e.code === 'OTHER_ALLOWANCE')?.amount || 0)} active
                    </Badge>
                  )}
                  {grossCalculationMode === 'fixed_target' ? (
                    <>
                      <Badge variant="secondary" className="text-xs py-1">
                        Target: {formatINR(targetGross)}
                      </Badge>
                      {summary.targetGrossDifference === 0 ? (
                        <Badge variant="outline" className="bg-emerald-100 text-emerald-800 border-emerald-300 text-xs py-1">
                          ✓ Balanced
                        </Badge>
                      ) : (summary.targetGrossDifference || 0) > 0 ? (
                        <Badge variant="outline" className="bg-amber-100 text-amber-800 border-amber-300 text-xs py-1">
                          +{formatINR(summary.targetGrossDifference || 0)} Over Target
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="bg-rose-100 text-rose-800 border-rose-300 text-xs py-1">
                          {formatINR(summary.targetGrossDifference || 0)} Under Target
                        </Badge>
                      )}
                    </>
                  ) : (
                    <Badge variant="secondary" className="text-xs py-1">
                      Mode: Component-Driven
                    </Badge>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: DEDUCTION COMPONENTS (Section 7) */}
          {activeTab === 'deductions' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-foreground">Step 6: Employee Deductions</h4>
                  <p className="text-[11px] text-muted-foreground">
                    PF (12%), ESI (0.75%), PT, TDS, Loan Recovery. Statutory rules validated automatically.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1"
                  onClick={() => addCustomComponent('deduction')}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Custom Deduction
                </Button>
              </div>

              <div className="border rounded-md overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 border-b text-muted-foreground">
                    <tr>
                      <th className="p-2 text-left font-medium w-10">Active</th>
                      <th className="p-2 text-left font-medium">Component</th>
                      <th className="p-2 text-left font-medium w-28">Type</th>
                      <th className="p-2 text-left font-medium w-48">Rule & Calculation Base</th>
                      <th className="p-2 text-right font-medium w-28">Amount (₹)</th>
                      <th className="p-2 text-center font-medium w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {deductions.map((c) => {
                      const computedComp = summary.computedDeductions.find(
                        (d) => d.id === c.id || d.code === c.code
                      );
                      const isStatutoryOrDynamic =
                        c.code === 'EPF' ||
                        c.code === 'ESI' ||
                        c.code === 'PT' ||
                        c.calculationType === 'percentage' ||
                        c.calculationType === 'formula';

                      return (
                        <tr
                          key={c.id}
                          className={`transition-colors ${
                            !c.isActive
                              ? 'bg-muted/10 text-muted-foreground'
                              : 'bg-background hover:bg-muted/20'
                          }`}
                        >
                          <td className="p-2 text-center">
                            <div className="flex flex-col items-center justify-center gap-0.5">
                              <Switch
                                id={`switch-ded-${c.id}`}
                                checked={c.isActive}
                                onCheckedChange={(val: boolean) =>
                                  updateComponent('deductions', c.id, 'isActive', val)
                                }
                                aria-label={`Toggle ${c.name}`}
                              />
                              <span
                                className={`text-[9px] ${
                                  c.isActive
                                    ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                    : 'text-muted-foreground'
                                }`}
                              >
                                {c.isActive ? 'Active' : 'Off'}
                              </span>
                            </div>
                          </td>
                          <td className="p-2">
                            <div className="space-y-0.5">
                              <Input
                                className="h-7 text-xs font-medium"
                                value={c.name}
                                onChange={(e) => updateComponent('deductions', c.id, 'name', e.target.value)}
                                disabled={!c.isActive}
                              />
                              {c.code === 'EPF' && (
                                <span className="text-[10px] text-muted-foreground block font-mono">
                                  {summary.breakdowns['EPF']?.explanation || '12% on Basic+DA (Ceiling: ₹15,000 / Max ₹1,800)'}
                                </span>
                              )}
                              {c.code === 'ESI' && (
                                <span className={`text-[10px] block font-mono ${summary.grossSalary > 21000 ? 'text-amber-600 dark:text-amber-400 font-medium' : 'text-muted-foreground'}`}>
                                  {summary.breakdowns['ESI']?.explanation || '0.75% of Gross (Eligible only if Gross ≤ ₹21,000)'}
                                </span>
                              )}
                              {c.code === 'PT' && (
                                <span className="text-[10px] text-muted-foreground block font-mono">
                                  {summary.breakdowns['PT']?.explanation || 'Applicable state tax slab'}
                                </span>
                              )}
                              {c.calculationType === 'formula' && summary.breakdowns[c.code]?.formula && (
                                <span className="text-[9px] text-muted-foreground block truncate max-w-[200px]" title={summary.breakdowns[c.code].explanation}>
                                  {summary.breakdowns[c.code].formula}
                                </span>
                              )}
                              {c.calculationType === 'formula' && c.formulaApprovedBy && (
                                <span className="text-[9px] text-emerald-600 dark:text-emerald-400 block font-medium">
                                  ✓ Formula Approved
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-2">
                            <Select
                              value={c.calculationType}
                              onValueChange={(val) => updateComponent('deductions', c.id, 'calculationType', val)}
                              disabled={!c.isActive}
                            >
                              <SelectTrigger className="h-7 text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="fixed">Fixed (₹)</SelectItem>
                                <SelectItem value="percentage">Percentage (%)</SelectItem>
                                <SelectItem value="formula">Formula (AST)</SelectItem>
                              </SelectContent>
                            </Select>
                          </td>
                          <td className="p-2">
                            {c.calculationType === 'formula' ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 text-[11px] gap-1 px-2 border-primary/40 text-primary hover:bg-primary/10 max-w-[150px]"
                                onClick={() => {
                                  setEditingFormulaComponent(c);
                                  setFormulaDialogOpen(true);
                                }}
                                disabled={!c.isActive}
                              >
                                <Code2 className="h-3 w-3 shrink-0" />
                                <span className="truncate font-mono">
                                  {c.formulaExpression || 'Set Formula'}
                                </span>
                              </Button>
                            ) : c.calculationType === 'percentage' ? (
                              <div className="flex items-center gap-1">
                                <Input
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="any"
                                  className="h-7 w-14 text-xs font-semibold text-right"
                                  value={c.percentage === 0 && !c.isActive ? '' : c.percentage}
                                  placeholder="0"
                                  onChange={(e) =>
                                    updateComponent('deductions', c.id, 'percentage', Number(e.target.value) || 0)
                                  }
                                  disabled={!c.isActive}
                                />
                                <span className="text-[10px] text-muted-foreground whitespace-nowrap">% of</span>
                                <Select
                                  value={c.baseComponentCode}
                                  onValueChange={(val) => updateComponent('deductions', c.id, 'baseComponentCode', val)}
                                  disabled={!c.isActive}
                                >
                                  <SelectTrigger className="h-7 text-[11px] w-24">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="BASIC">Basic</SelectItem>
                                    <SelectItem value="BASIC_DA">Basic+DA</SelectItem>
                                    <SelectItem value="GROSS">Gross</SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>
                            ) : (
                              <Input
                                placeholder="Reason / Notes"
                                className="h-7 text-[11px]"
                                value={c.manualAdjustmentReason || ''}
                                onChange={(e) =>
                                  updateComponent('deductions', c.id, 'manualAdjustmentReason', e.target.value)
                                }
                                disabled={!c.isActive}
                              />
                            )}
                          </td>
                          <td className="p-2 text-right">
                            {isStatutoryOrDynamic ? (
                              <div className="flex flex-col items-end">
                                <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                                  -{formatINR(computedComp?.amount || 0)}
                                </span>
                                <span className="text-[9px] text-muted-foreground">calculated</span>
                              </div>
                            ) : (
                              <Input
                                type="number"
                                min="0"
                                step="any"
                                placeholder="0.00"
                                className="h-7 text-xs text-right font-semibold text-rose-600 dark:text-rose-400"
                                value={c.amount === 0 && !c.isActive ? '' : c.amount}
                                onChange={(e) =>
                                  updateComponent('deductions', c.id, 'amount', Number(e.target.value) || 0)
                                }
                                disabled={!c.isActive}
                              />
                            )}
                          </td>
                          <td className="p-2 text-center">
                            {c.id.startsWith('custom_') && (
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-6 w-6 text-destructive"
                                onClick={() => removeCustomComponent('deductions', c.id)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end p-2 rounded bg-muted/30 text-xs font-bold text-rose-700 dark:text-rose-300">
                Total Employee Deductions: -{formatINR(summary.totalDeductions)}
              </div>
            </div>
          )}

          {/* TAB 4: EMPLOYER CONTRIBUTIONS (Section 8) */}
          {activeTab === 'employer' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-foreground">Step 7: Employer Contributions</h4>
                  <p className="text-[11px] text-muted-foreground">
                    Strictly separated from employee deductions. Part of Employer Cost (CTC), never reduces take-home pay.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1"
                  onClick={() => addCustomComponent('employer_contribution')}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Contribution
                </Button>
              </div>

              <div className="border rounded-md overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 border-b text-muted-foreground">
                    <tr>
                      <th className="p-2 text-left font-medium w-10">Active</th>
                      <th className="p-2 text-left font-medium">Contribution Component</th>
                      <th className="p-2 text-left font-medium w-28">Type</th>
                      <th className="p-2 text-left font-medium w-48">Calculation Base</th>
                      <th className="p-2 text-right font-medium w-28">Amount (₹)</th>
                      <th className="p-2 text-center font-medium w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {employerContributions.map((c) => {
                      const computedComp = summary.computedEmployerContributions.find(
                        (e) => e.id === c.id || e.code === c.code
                      );
                      const isDynamic =
                        c.code === 'EMPLOYER_PF' ||
                        c.code === 'EMPLOYER_ESI' ||
                        c.calculationType === 'percentage' ||
                        c.calculationType === 'formula';

                      return (
                        <tr
                          key={c.id}
                          className={`transition-colors ${
                            !c.isActive
                              ? 'bg-muted/10 text-muted-foreground'
                              : 'bg-background hover:bg-muted/20'
                          }`}
                        >
                          <td className="p-2 text-center">
                            <div className="flex flex-col items-center justify-center gap-0.5">
                              <Switch
                                id={`switch-emp-${c.id}`}
                                checked={c.isActive}
                                onCheckedChange={(val: boolean) =>
                                  updateComponent('employer', c.id, 'isActive', val)
                                }
                                aria-label={`Toggle ${c.name}`}
                              />
                              <span
                                className={`text-[9px] ${
                                  c.isActive
                                    ? 'text-purple-600 dark:text-purple-400 font-semibold'
                                    : 'text-muted-foreground'
                                }`}
                              >
                                {c.isActive ? 'Active' : 'Off'}
                              </span>
                            </div>
                          </td>
                          <td className="p-2">
                            <div className="space-y-0.5">
                              <Input
                                className="h-7 text-xs font-medium"
                                value={c.name}
                                onChange={(e) => updateComponent('employer', c.id, 'name', e.target.value)}
                                disabled={!c.isActive}
                              />
                              {c.code === 'EMPLOYER_PF' && (
                                <span className="text-[10px] text-muted-foreground block font-mono">
                                  {summary.breakdowns['EMPLOYER_PF']?.explanation || '12% Employer PF on Basic+DA (Max ₹1,800 on ₹15,000 base)'}
                                </span>
                              )}
                              {c.code === 'EMPLOYER_ESI' && (
                                <span className={`text-[10px] block font-mono ${summary.grossSalary > 21000 ? 'text-amber-600 dark:text-amber-400 font-medium' : 'text-muted-foreground'}`}>
                                  {summary.breakdowns['EMPLOYER_ESI']?.explanation || '3.25% Employer ESI on Gross (Only if Gross ≤ ₹21,000)'}
                                </span>
                              )}
                              {c.calculationType === 'formula' && summary.breakdowns[c.code]?.formula && (
                                <span className="text-[9px] text-muted-foreground block truncate max-w-[200px]" title={summary.breakdowns[c.code].explanation}>
                                  {summary.breakdowns[c.code].formula}
                                </span>
                              )}
                              {c.calculationType === 'formula' && c.formulaApprovedBy && (
                                <span className="text-[9px] text-emerald-600 dark:text-emerald-400 block font-medium">
                                  ✓ Formula Approved
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-2">
                            <Select
                              value={c.calculationType}
                              onValueChange={(val) => updateComponent('employer', c.id, 'calculationType', val)}
                              disabled={!c.isActive}
                            >
                              <SelectTrigger className="h-7 text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="fixed">Fixed (₹)</SelectItem>
                                <SelectItem value="percentage">Percentage (%)</SelectItem>
                                <SelectItem value="formula">Formula (AST)</SelectItem>
                              </SelectContent>
                            </Select>
                          </td>
                          <td className="p-2">
                            {c.calculationType === 'formula' ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 text-[11px] gap-1 px-2 border-primary/40 text-primary hover:bg-primary/10 max-w-[150px]"
                                onClick={() => {
                                  setEditingFormulaComponent(c);
                                  setFormulaDialogOpen(true);
                                }}
                                disabled={!c.isActive}
                              >
                                <Code2 className="h-3 w-3 shrink-0" />
                                <span className="truncate font-mono">
                                  {c.formulaExpression || 'Set Formula'}
                                </span>
                              </Button>
                            ) : c.calculationType === 'percentage' ? (
                              <div className="flex items-center gap-1">
                                <Input
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="any"
                                  className="h-7 w-14 text-xs font-semibold text-right"
                                  value={c.percentage === 0 && !c.isActive ? '' : c.percentage}
                                  placeholder="0"
                                  onChange={(e) =>
                                    updateComponent('employer', c.id, 'percentage', Number(e.target.value) || 0)
                                  }
                                  disabled={!c.isActive}
                                />
                                <span className="text-[10px] text-muted-foreground whitespace-nowrap">% of</span>
                                <Select
                                  value={c.baseComponentCode}
                                  onValueChange={(val) => updateComponent('employer', c.id, 'baseComponentCode', val)}
                                  disabled={!c.isActive}
                                >
                                  <SelectTrigger className="h-7 text-[11px] w-24">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="BASIC">Basic</SelectItem>
                                    <SelectItem value="BASIC_DA">Basic+DA</SelectItem>
                                    <SelectItem value="GROSS">Gross</SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>
                            ) : (
                              <span className="text-[11px] text-muted-foreground italic">Fixed Contribution</span>
                            )}
                          </td>
                          <td className="p-2 text-right">
                            {isDynamic ? (
                              <div className="flex flex-col items-end">
                                <span className="text-xs font-semibold text-purple-700 dark:text-purple-400">
                                  {formatINR(computedComp?.amount || 0)}
                                </span>
                                <span className="text-[9px] text-muted-foreground">calculated</span>
                              </div>
                            ) : (
                              <Input
                                type="number"
                                min="0"
                                step="any"
                                placeholder="0.00"
                                className="h-7 text-xs text-right font-semibold text-purple-700 dark:text-purple-400"
                                value={c.amount === 0 && !c.isActive ? '' : c.amount}
                                onChange={(e) =>
                                  updateComponent('employer', c.id, 'amount', Number(e.target.value) || 0)
                                }
                                disabled={!c.isActive}
                              />
                            )}
                          </td>
                          <td className="p-2 text-center">
                            {c.id.startsWith('custom_') && (
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-6 w-6 text-destructive"
                                onClick={() => removeCustomComponent('employer', c.id)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="p-3 rounded-lg bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-900 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-purple-950 dark:text-purple-100 flex items-center gap-1.5">
                    <ShieldAlert className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                    Total Employer Cost (CTC): {formatINR(summary.employerCost)}
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Employer PF & ESI contributions are strictly company liabilities and never deducted from employee net pay.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="bg-purple-100 dark:bg-purple-900/40 text-purple-800 dark:text-purple-200 text-xs py-1">
                    Contributions: +{formatINR(summary.totalEmployerContributions)}
                  </Badge>
                  <Badge variant="outline" className="bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200 text-xs py-1 font-semibold">
                    Take-Home: {formatINR(summary.estimatedNetSalary)}
                  </Badge>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: POLICY & ATTENDANCE RULES (Section 8 & 10) */}
          {activeTab === 'policy' && (
            <div className="space-y-4 text-xs">
              <div>
                <h4 className="text-xs font-bold text-foreground">Step 8: Company Attendance & Salary Policy</h4>
                <p className="text-[11px] text-muted-foreground">
                  Company-specific payable day formulas and leave treatment rules.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5 p-3 rounded-lg border bg-muted/20">
                  <Label className="font-semibold">Payable Day Divisor Formula</Label>
                  <Select
                    value={policy.payableDayFormula}
                    onValueChange={(val: any) =>
                      setPolicy({ ...policy, payableDayFormula: val })
                    }
                  >
                    <SelectTrigger className="h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="standard_26">Standard 26 Days / Month</SelectItem>
                      <SelectItem value="standard_30">Standard 30 Days / Month</SelectItem>
                      <SelectItem value="calendar_days">Actual Calendar Days (28-31)</SelectItem>
                      <SelectItem value="working_days_only">Working Days Only</SelectItem>
                    </SelectContent>
                  </Select>
                  <span className="text-[10px] text-muted-foreground">
                    Per-day rate = Gross Salary ÷ Selected Divisor Days
                  </span>
                </div>

                <div className="space-y-1.5 p-3 rounded-lg border bg-muted/20">
                  <Label className="font-semibold">Overtime Rate Multiplier</Label>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      step="0.1"
                      className="h-8 w-24"
                      value={policy.otRateMultiplier}
                      onChange={(e) =>
                        setPolicy({ ...policy, otRateMultiplier: Number(e.target.value) || 1.0 })
                      }
                    />
                    <span className="text-[11px] text-muted-foreground">x standard hourly rate</span>
                  </div>
                  <span className="text-[10px] text-muted-foreground">
                    Hourly rate = (Gross ÷ standard days) ÷ {policy.otStandardHoursPerDay || 8}h
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-lg border space-y-2">
                <h5 className="font-semibold text-foreground">Paid Leave Treatment & Off Days</h5>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div className="flex items-center justify-between p-2 rounded bg-muted/30">
                    <span>Paid Leave (PL) is Paid</span>
                    <Switch
                      checked={policy.paidLeavePaid}
                      onCheckedChange={(val: boolean) => setPolicy({ ...policy, paidLeavePaid: val })}
                    />
                  </div>
                  <div className="flex items-center justify-between p-2 rounded bg-muted/30">
                    <span>Sick Leave (SL) is Paid</span>
                    <Switch
                      checked={policy.sickLeavePaid}
                      onCheckedChange={(val: boolean) => setPolicy({ ...policy, sickLeavePaid: val })}
                    />
                  </div>
                  <div className="flex items-center justify-between p-2 rounded bg-muted/30">
                    <span>Casual Leave (CL) is Paid</span>
                    <Switch
                      checked={policy.casualLeavePaid}
                      onCheckedChange={(val: boolean) => setPolicy({ ...policy, casualLeavePaid: val })}
                    />
                  </div>
                  <div className="flex items-center justify-between p-2 rounded bg-muted/30">
                    <span>Weekly Off (WO) is Paid</span>
                    <Switch
                      checked={policy.weeklyOffPaid}
                      onCheckedChange={(val: boolean) => setPolicy({ ...policy, weeklyOffPaid: val })}
                    />
                  </div>
                  <div className="flex items-center justify-between p-2 rounded bg-muted/30">
                    <span>Public Holidays (H) Paid</span>
                    <Switch
                      checked={policy.holidayPaid}
                      onCheckedChange={(val: boolean) => setPolicy({ ...policy, holidayPaid: val })}
                    />
                  </div>
                  <div className="flex items-center justify-between p-2 rounded bg-muted/30">
                    <span>Half Day Ratio (0.5)</span>
                    <span className="font-semibold">{policy.halfDayDeductionRatio || 0.5}</span>
                  </div>
                </div>
              </div>

              {/* Interactive Live Monthly Attendance Simulation */}
              <div className="p-3.5 rounded-lg border bg-card space-y-3 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <div>
                    <h5 className="font-bold text-xs flex items-center gap-1.5 text-foreground">
                      <Sparkles className="h-3.5 w-3.5 text-primary" />
                      Live Attendance & Monthly Payroll Simulation
                    </h5>
                    <p className="text-[11px] text-muted-foreground">
                      Simulate a payroll month with actual attendance days to see dynamic per-day rates, overtime pay, and adjusted net pay in real time.
                    </p>
                  </div>
                  <Badge variant="secondary" className="text-[10px] w-fit">
                    Interactive Simulator
                  </Badge>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 text-xs">
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground font-semibold">Present Days</Label>
                    <Input
                      type="number"
                      min="0"
                      max="31"
                      className="h-7 text-xs font-semibold"
                      value={simAttendance.presentDays}
                      onChange={(e) =>
                        setSimAttendance({
                          ...simAttendance,
                          presentDays: Number(e.target.value) || 0,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground font-semibold">Weekly Off (WO)</Label>
                    <Input
                      type="number"
                      min="0"
                      max="10"
                      className="h-7 text-xs font-semibold"
                      value={simAttendance.weeklyOffDays}
                      onChange={(e) =>
                        setSimAttendance({
                          ...simAttendance,
                          weeklyOffDays: Number(e.target.value) || 0,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground font-semibold">Paid Leaves (PL/SL/CL)</Label>
                    <Input
                      type="number"
                      min="0"
                      max="15"
                      className="h-7 text-xs font-semibold"
                      value={simAttendance.paidLeaveDays}
                      onChange={(e) =>
                        setSimAttendance({
                          ...simAttendance,
                          paidLeaveDays: Number(e.target.value) || 0,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground font-semibold">Half Days (0.5)</Label>
                    <Input
                      type="number"
                      min="0"
                      max="10"
                      className="h-7 text-xs font-semibold"
                      value={simAttendance.halfDays}
                      onChange={(e) =>
                        setSimAttendance({
                          ...simAttendance,
                          halfDays: Number(e.target.value) || 0,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-rose-600 dark:text-rose-400 font-semibold">LWP Days</Label>
                    <Input
                      type="number"
                      min="0"
                      max="31"
                      className="h-7 text-xs font-semibold border-rose-300 dark:border-rose-900"
                      value={simAttendance.lwpDays}
                      onChange={(e) =>
                        setSimAttendance({
                          ...simAttendance,
                          lwpDays: Number(e.target.value) || 0,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">OT Hours</Label>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      className="h-7 text-xs font-semibold border-amber-300 dark:border-amber-900"
                      value={simAttendance.otHours}
                      onChange={(e) =>
                        setSimAttendance({
                          ...simAttendance,
                          otHours: Number(e.target.value) || 0,
                        })
                      }
                    />
                  </div>
                </div>

                {/* Simulation KPI results */}
                {summary.attendanceSimulation && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t text-xs">
                    <div className="p-2 rounded bg-muted/30">
                      <span className="text-[10px] text-muted-foreground block">Divisor / Per-Day Rate</span>
                      <span className="font-semibold text-foreground">
                        {summary.attendanceSimulation.divisorDays} days • {formatINR(summary.attendanceSimulation.perDayRate)}/day
                      </span>
                    </div>
                    <div className="p-2 rounded bg-muted/30">
                      <span className="text-[10px] text-muted-foreground block">Hourly / OT Rate</span>
                      <span className="font-semibold text-foreground">
                        {formatINR(summary.attendanceSimulation.normalHourlyRate)}/h • {formatINR(summary.attendanceSimulation.otHourlyRate)}/h
                      </span>
                    </div>
                    <div className="p-2 rounded bg-blue-50/50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900">
                      <span className="text-[10px] text-blue-700 dark:text-blue-300 block font-medium">Payable Days</span>
                      <span className="font-bold text-blue-900 dark:text-blue-100">
                        {summary.attendanceSimulation.simulatedPayableDays} days
                      </span>
                    </div>
                    <div className="p-2 rounded bg-emerald-50/50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                      <span className="text-[10px] text-emerald-700 dark:text-emerald-300 block font-medium">Simulated Net Pay</span>
                      <span className="font-bold text-emerald-900 dark:text-emerald-100">
                        {formatINR(summary.attendanceSimulation.simulatedAdjustedNet)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 6: PREVIEW & SAVE (Section 9, 11) */}
          {activeTab === 'preview' && (
            <div className="space-y-4">
              <SalaryStructurePreviewCard
                employeeDetails={{
                  employeeCode: selectedEmployee?.employeeCode,
                  employeeName: selectedEmployee ? (selectedEmployee.employeeName || selectedEmployee.name) : undefined,
                  companyName: selectedCompany?.name,
                  department: selectedEmployee?.department,
                  designation: selectedEmployee?.designation,
                }}
                salaryType={salaryType}
                effectiveDate={effectiveFrom}
                grossCalculationMode={grossCalculationMode}
                targetGross={targetGross}
                targetGrossDifference={summary.targetGrossDifference}
                earnings={summary.computedEarnings}
                deductions={summary.computedDeductions}
                employerContributions={summary.computedEmployerContributions}
                grossSalary={summary.grossSalary}
                totalDeductions={summary.totalDeductions}
                estimatedNetSalary={summary.estimatedNetSalary}
                employerCost={summary.employerCost}
                breakdowns={summary.breakdowns}
                attendanceSimulation={summary.attendanceSimulation}
              />
            </div>
          )}
        </div>

        {/* Footer with Step Flow & 3 Save Actions (Section 11) */}
        <DialogFooter className="p-3 border-t bg-muted/20 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {activeTab !== 'info' && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs gap-1"
                onClick={() => {
                  const tabs: any[] = ['info', 'earnings', 'deductions', 'employer', 'policy', 'preview'];
                  const idx = tabs.indexOf(activeTab);
                  if (idx > 0) setActiveTab(tabs[idx - 1]);
                }}
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back
              </Button>
            )}
            {activeTab !== 'preview' && (
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs gap-1"
                disabled={activeTab === 'earnings' && cycleWarning.hasCycle}
                onClick={() => {
                  const tabs: any[] = ['info', 'earnings', 'deductions', 'employer', 'policy', 'preview'];
                  const idx = tabs.indexOf(activeTab);
                  if (idx < tabs.length - 1) setActiveTab(tabs[idx + 1]);
                }}
              >
                Next <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>

            {/* Step 10: Save as Draft */}
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs gap-1"
              disabled={saving || cycleWarning.hasCycle}
              title={cycleWarning.hasCycle ? cycleWarning.error : undefined}
              onClick={() => handleSaveAction('draft')}
            >
              Save as Draft
            </Button>

            {/* Step 11: Submit for Approval */}
            <Button
              variant="secondary"
              size="sm"
              className="h-8 text-xs gap-1"
              disabled={saving || cycleWarning.hasCycle}
              title={cycleWarning.hasCycle ? cycleWarning.error : undefined}
              onClick={() => handleSaveAction('submit')}
            >
              Submit for Approval
            </Button>

            {/* Step 12: Approve and Activate (Admin only) */}
            {canApproveSalaryStructure(userRole) && (
              <Button
                size="sm"
                className="h-8 text-xs gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                disabled={saving || cycleWarning.hasCycle}
                title={cycleWarning.hasCycle ? cycleWarning.error : undefined}
                onClick={() => handleSaveAction('activate')}
              >
                <CheckCircle className="h-3.5 w-3.5" />
                Approve & Activate
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>

      <CustomFormulaBuilderDialog
        open={formulaDialogOpen}
        onOpenChange={setFormulaDialogOpen}
        component={editingFormulaComponent}
        onApplyFormula={handleApplyFormula}
        userRole={userRole}
        userEmail={userEmail}
        availableVariables={['BASIC', 'DA', 'HRA', 'CONVEYANCE', 'MEDICAL', 'SPECIAL', 'OTHER_ALLOWANCE', 'GROSS', 'BASIC_DA']}
      />
    </Dialog>
  );
}
