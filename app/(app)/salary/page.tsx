'use client';

import React, { useState, useMemo } from 'react';
import {
  IndianRupee,
  Plus,
  Users,
  Settings2,
  FileSpreadsheet,
  Building2,
  Layers,
  Clock,
  AlertCircle,
  FileText,
  CalendarDays,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';

import dynamic from 'next/dynamic';
import { useSalaryStructure } from '@/lib/hooks/useSalaryStructure';
import { SalaryDashboardKPIs } from '@/components/salary/SalaryDashboardKPIs';
import { SalaryStructureTable } from '@/components/salary/SalaryStructureTable';
import { SalaryStructurePreviewCard } from '@/components/salary/SalaryStructurePreviewCard';
import { SalaryReportsView } from '@/components/salary/SalaryReportsView';

// Dynamic lazy imports for heavy modals and dialogs
const SalaryStructureFormDialog = dynamic(
  () => import('@/components/salary/SalaryStructureFormDialog').then((m) => m.SalaryStructureFormDialog),
  { ssr: false }
);
const SalaryRevisionDialog = dynamic(
  () => import('@/components/salary/SalaryRevisionDialog').then((m) => m.SalaryRevisionDialog),
  { ssr: false }
);
const SalaryRevisionHistoryModal = dynamic(
  () => import('@/components/salary/SalaryRevisionHistoryModal').then((m) => m.SalaryRevisionHistoryModal),
  { ssr: false }
);
const BulkSalaryAssignDialog = dynamic(
  () => import('@/components/salary/BulkSalaryAssignDialog').then((m) => m.BulkSalaryAssignDialog),
  { ssr: false }
);
const CompanyPolicyModal = dynamic(
  () => import('@/components/salary/CompanyPolicyModal').then((m) => m.CompanyPolicyModal),
  { ssr: false }
);
const AttendanceSalaryLinkModal = dynamic(
  () => import('@/components/salary/AttendanceSalaryLinkModal').then((m) => m.AttendanceSalaryLinkModal),
  { ssr: false }
);

import type {
  SalaryStructureRecord,
  Employee,
  UserRole,
} from '@/lib/types/domain';
import { formatINR } from '@/lib/salary/calculations';
import { canApproveSalaryStructure, canManageSalaryStructure } from '@/lib/auth/roles';

export default function SalaryPage() {
  const {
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
    deleteStructure,
    getPolicyForCompany,
    getKPIs,
  } = useSalaryStructure();

  // Active filters
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>('all');
  const [activeMainTab, setActiveMainTab] = useState<string>('all');
  const [kpiFilter, setKpiFilter] = useState<string | undefined>(undefined);

  // Dialog states
  const [formDialogOpen, setFormDialogOpen] = useState(false);
  const [editingStructure, setEditingStructure] = useState<SalaryStructureRecord | null>(null);

  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewingStructure, setPreviewingStructure] = useState<SalaryStructureRecord | null>(null);

  const [revisionDialogOpen, setRevisionDialogOpen] = useState(false);
  const [revisingStructure, setRevisingStructure] = useState<SalaryStructureRecord | null>(null);

  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyEmployeeId, setHistoryEmployeeId] = useState<string | undefined>(undefined);

  const [bulkDialogOpen, setBulkDialogOpen] = useState(false);
  const [policyModalOpen, setPolicyModalOpen] = useState(false);

  const [attLinkModalOpen, setAttLinkModalOpen] = useState(false);
  const [attLinkStructure, setAttLinkStructure] = useState<SalaryStructureRecord | null>(null);

  // User role for local demo is superAdmin (can be swapped as needed)
  const userRole: UserRole = 'superAdmin';
  const userEmail = 'admin@gowtham.local';

  // Live KPIs
  const kpis = useMemo(() => {
    return getKPIs(selectedCompanyId);
  }, [getKPIs, selectedCompanyId]);

  // Selected company object
  const currentCompany = useMemo(() => {
    if (!selectedCompanyId || selectedCompanyId === 'all') return null;
    return companies.find((c) => c.id === selectedCompanyId) || null;
  }, [companies, selectedCompanyId]);

  // KPI Card click handler
  const handleKpiClick = (filterKey: string) => {
    setKpiFilter(filterKey);
    if (filterKey === 'without_structure') {
      setActiveMainTab('without_structure');
    } else if (filterKey === 'pending_approvals') {
      setActiveMainTab('pending');
    } else {
      setActiveMainTab('all');
    }
  };

  // Handlers for Table actions
  const handleView = (s: SalaryStructureRecord) => {
    setPreviewingStructure(s);
    setPreviewModalOpen(true);
  };

  const handleEdit = (s: SalaryStructureRecord) => {
    setEditingStructure(s);
    setFormDialogOpen(true);
  };

  const handleRevise = (s: SalaryStructureRecord) => {
    setRevisingStructure(s);
    setRevisionDialogOpen(true);
  };

  const handleViewHistory = (empId: string) => {
    setHistoryEmployeeId(empId);
    setHistoryModalOpen(true);
  };

  const handleAttendanceLink = (s: SalaryStructureRecord) => {
    setAttLinkStructure(s);
    setAttLinkModalOpen(true);
  };

  // Save handler for 12-Step creation form
  const handleSaveStructure = async (
    data: Omit<SalaryStructureRecord, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy' | 'version'>,
    mode: 'draft' | 'submit' | 'activate'
  ) => {
    if (editingStructure) {
      await updateStructure(editingStructure.id, data, userEmail, userRole);
      if (mode === 'submit') {
        await submitForApproval(editingStructure.id, userEmail, userRole);
      } else if (mode === 'activate') {
        await approveAndActivateStructure(editingStructure.id, userEmail, userRole);
      }
    } else {
      const newId = await createStructure(
        { ...data, status: mode === 'activate' ? 'active' : mode === 'submit' ? 'pending_approval' : 'draft' },
        userEmail,
        userRole
      );
      if (mode === 'submit') {
        await submitForApproval(newId, userEmail, userRole);
      } else if (mode === 'activate') {
        await approveAndActivateStructure(newId, userEmail, userRole);
      }
    }
  };

  // Revision confirm
  const handleConfirmRevision = async (
    structureId: string,
    revisionData: {
      newGrossSalary: number;
      effectiveDate: string;
      revisionReason: string;
    }
  ) => {
    await createRevision(structureId, revisionData, userEmail, userRole);
  };

  // Bulk assignment confirm
  const handleBulkAssign = async (
    templateStructure: SalaryStructureRecord,
    employeeIds: string[],
    companyId: string
  ) => {
    return await bulkAssignSalaryTemplate(
      templateStructure,
      employeeIds,
      companyId,
      userEmail,
      userRole
    );
  };

  // Unconfigured employees list
  const activeStructureEmpIds = useMemo(() => {
    return new Set(
      structures
        .filter((s) => s.status === 'active' && (selectedCompanyId === 'all' || s.companyId === selectedCompanyId))
        .map((s) => s.employeeId)
    );
  }, [structures, selectedCompanyId]);

  const unconfiguredEmployees = useMemo(() => {
    return employees.filter((e) => {
      if (e.status !== 'active') return false;
      if (selectedCompanyId !== 'all' && e.currentClientId !== selectedCompanyId) return false;
      return !activeStructureEmpIds.has(e.id);
    });
  }, [employees, selectedCompanyId, activeStructureEmpIds]);

  // Pending approval structures
  const pendingStructures = useMemo(() => {
    return structures.filter((s) => {
      if (s.status !== 'pending_approval') return false;
      if (selectedCompanyId !== 'all' && s.companyId !== selectedCompanyId) return false;
      return true;
    });
  }, [structures, selectedCompanyId]);

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-[1600px] mx-auto">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-primary/10 text-primary">
              <IndianRupee className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                Salary Structure Management
              </h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                Company-wise salary definitions, earnings, statutory deductions, employer CTC, revisions & approvals.
              </p>
            </div>
          </div>
        </div>

        {/* Global Actions & Company Selector */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Company Selector (Strict Isolation) */}
          <div className="w-56">
            <Select value={selectedCompanyId} onValueChange={(val) => setSelectedCompanyId(val)}>
              <SelectTrigger className="h-9 text-xs">
                <Building2 className="h-3.5 w-3.5 mr-1.5 text-muted-foreground" />
                <SelectValue placeholder="All Companies" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Client Companies</SelectItem>
                {companies.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* New Salary Structure Button */}
          <Button
            size="sm"
            className="h-9 text-xs gap-1.5 font-medium shadow-xs"
            onClick={() => {
              setEditingStructure(null);
              setFormDialogOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            New Salary Structure
          </Button>

          {/* Bulk Assign Button */}
          {canManageSalaryStructure(userRole) && (
            <Button
              size="sm"
              variant="outline"
              className="h-9 text-xs gap-1.5"
              onClick={() => setBulkDialogOpen(true)}
            >
              <Users className="h-4 w-4" />
              Bulk Assign
            </Button>
          )}

          {/* Company Policies Button */}
          <Button
            size="sm"
            variant="outline"
            className="h-9 text-xs gap-1.5"
            onClick={() => setPolicyModalOpen(true)}
          >
            <Settings2 className="h-4 w-4" />
            Policies
          </Button>

          {/* Export Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" className="h-9 text-xs gap-1.5 border-emerald-600 text-emerald-700">
                <FileSpreadsheet className="h-4 w-4" />
                Export
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="text-xs">
              <DropdownMenuLabel>Export Excel Reports</DropdownMenuLabel>
              <DropdownMenuItem
                onClick={async () => {
                  const { exportCompanyWiseSalaryExcel } = await import('@/lib/excel/salaryExport');
                  exportCompanyWiseSalaryExcel(
                    structures.filter((s) => s.status === 'active'),
                    currentCompany?.name || 'All Companies'
                  );
                }}
              >
                Active Salary Structures (.xlsx)
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={async () => {
                  const { exportEmployeeSalaryReportExcel } = await import('@/lib/excel/salaryExport');
                  exportEmployeeSalaryReportExcel(
                    structures.filter((s) => s.status === 'active')
                  );
                }}
              >
                Employee Salary Breakdown (.xlsx)
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={async () => {
                  const { exportEmployeesWithoutSalaryExcel } = await import('@/lib/excel/salaryExport');
                  exportEmployeesWithoutSalaryExcel(unconfiguredEmployees);
                }}
              >
                Employees Without Structure (.xlsx)
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={async () => {
                  const { exportSalaryRevisionHistoryExcel } = await import('@/lib/excel/salaryExport');
                  exportSalaryRevisionHistoryExcel(revisions);
                }}
              >
                Salary Revision History (.xlsx)
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={async () => {
                  const { exportEmployerContributionSummaryExcel } = await import('@/lib/excel/salaryExport');
                  exportEmployerContributionSummaryExcel(
                    structures.filter((s) => s.status === 'active')
                  );
                }}
              >
                Employer Contribution Summary (.xlsx)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* KPI Cards (Section 2) */}
      <SalaryDashboardKPIs
        kpis={kpis}
        activeFilter={kpiFilter}
        onFilterClick={handleKpiClick}
      />

      {/* Main Content Tabs */}
      <Tabs value={activeMainTab} onValueChange={(val) => setActiveMainTab(val)}>
        <div className="flex items-center justify-between border-b pb-2">
          <TabsList className="h-9">
            <TabsTrigger value="all" className="text-xs">
              All Salary Structures ({structures.length})
            </TabsTrigger>
            <TabsTrigger value="without_structure" className="text-xs">
              Without Structure ({unconfiguredEmployees.length})
            </TabsTrigger>
            <TabsTrigger value="pending" className="text-xs">
              Pending Approval ({pendingStructures.length})
            </TabsTrigger>
            <TabsTrigger value="reports" className="text-xs">
              Reports & Analytics
            </TabsTrigger>
          </TabsList>

          {currentCompany && (
            <Badge variant="secondary" className="text-xs font-normal">
              Showing Company: <strong>{currentCompany.name}</strong>
            </Badge>
          )}
        </div>

        {/* TAB 1: ALL STRUCTURES */}
        <TabsContent value="all" className="pt-3">
          <SalaryStructureTable
            structures={structures}
            onView={handleView}
            onEdit={handleEdit}
            onRevise={handleRevise}
            onSubmitForApproval={(id) => submitForApproval(id, userEmail, userRole)}
            onApprove={(id) => approveAndActivateStructure(id, userEmail, userRole)}
            onReject={(id, reason) => rejectStructure(id, reason, userEmail, userRole)}
            onActivate={(id) => activateStructure(id, userEmail, userRole)}
            onDeactivate={(id) => deactivateStructure(id, userEmail, userRole)}
            onViewHistory={handleViewHistory}
            onDelete={(id) => deleteStructure(id, userEmail, userRole)}
            userRole={userRole}
            selectedCompanyId={selectedCompanyId}
          />
        </TabsContent>

        {/* TAB 2: WITHOUT STRUCTURE */}
        <TabsContent value="without_structure" className="pt-3">
          <Card>
            <CardContent className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold text-foreground">
                    Active Employees Without Configured Salary Structure
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    These employees cannot be processed in payroll until an approved salary structure is assigned.
                  </p>
                </div>
                {canManageSalaryStructure(userRole) && unconfiguredEmployees.length > 0 && (
                  <Button
                    size="sm"
                    className="h-8 text-xs gap-1"
                    onClick={() => setBulkDialogOpen(true)}
                  >
                    <Users className="h-3.5 w-3.5" /> Bulk Assign to All
                  </Button>
                )}
              </div>

              <div className="border rounded-md overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 border-b text-muted-foreground">
                    <tr>
                      <th className="p-2 text-left font-medium w-10">#</th>
                      <th className="p-2 text-left font-medium">Employee ID</th>
                      <th className="p-2 text-left font-medium">Employee Name</th>
                      <th className="p-2 text-left font-medium">Company Name</th>
                      <th className="p-2 text-left font-medium">Department</th>
                      <th className="p-2 text-left font-medium">Designation</th>
                      <th className="p-2 text-left font-medium">Joining Date</th>
                      <th className="p-2 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {unconfiguredEmployees.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="text-center py-6 text-muted-foreground">
                          All active employees have an active salary structure assigned.
                        </td>
                      </tr>
                    ) : (
                      unconfiguredEmployees.map((emp, idx) => (
                        <tr key={emp.id} className="hover:bg-muted/30">
                          <td className="p-2 font-mono text-muted-foreground">{idx + 1}</td>
                          <td className="p-2 font-mono font-medium">{emp.employeeCode}</td>
                          <td className="p-2 font-semibold text-foreground">{emp.employeeName || emp.name}</td>
                          <td className="p-2">{emp.currentClientName || '-'}</td>
                          <td className="p-2">{emp.department || '-'}</td>
                          <td className="p-2">{emp.designation || '-'}</td>
                          <td className="p-2">{emp.joiningDate || emp.dateOfJoining || '-'}</td>
                          <td className="p-2 text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs"
                              onClick={() => {
                                setEditingStructure(null);
                                setSelectedCompanyId(emp.currentClientId);
                                setFormDialogOpen(true);
                              }}
                            >
                              Setup Salary
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: PENDING APPROVALS */}
        <TabsContent value="pending" className="pt-3">
          <Card>
            <CardContent className="p-4 space-y-3">
              <div>
                <h3 className="text-xs font-bold text-foreground">
                  Pending Salary Structure Approvals
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  Draft salary structures submitted by HR staff awaiting Admin or Super Admin verification and activation.
                </p>
              </div>

              <div className="border rounded-md overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 border-b text-muted-foreground">
                    <tr>
                      <th className="p-2 text-left font-medium w-10">#</th>
                      <th className="p-2 text-left font-medium">Employee</th>
                      <th className="p-2 text-left font-medium">Company</th>
                      <th className="p-2 text-left font-medium">Designation</th>
                      <th className="p-2 text-right font-medium">Gross Salary</th>
                      <th className="p-2 text-right font-medium">Net Take-Home</th>
                      <th className="p-2 text-right font-medium">Employer CTC</th>
                      <th className="p-2 text-left font-medium">Submitted By</th>
                      <th className="p-2 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {pendingStructures.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="text-center py-6 text-muted-foreground">
                          No salary structures are currently pending approval.
                        </td>
                      </tr>
                    ) : (
                      pendingStructures.map((s, idx) => (
                        <tr key={s.id} className="hover:bg-muted/30">
                          <td className="p-2 font-mono text-muted-foreground">{idx + 1}</td>
                          <td className="p-2 font-semibold">
                            {s.employeeName} ({s.employeeCode})
                          </td>
                          <td className="p-2">{s.companyName}</td>
                          <td className="p-2">{s.designation}</td>
                          <td className="p-2 text-right font-semibold text-blue-700">
                            {formatINR(s.grossSalary)}
                          </td>
                          <td className="p-2 text-right font-semibold text-emerald-700">
                            {formatINR(s.estimatedNetSalary)}
                          </td>
                          <td className="p-2 text-right font-semibold text-purple-700">
                            {formatINR(s.employerCost)}
                          </td>
                          <td className="p-2">{s.submittedBy || 'HR Staff'}</td>
                          <td className="p-2 text-right flex items-center justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs"
                              onClick={() => handleView(s)}
                            >
                              Review
                            </Button>
                            {canApproveSalaryStructure(userRole) && (
                              <Button
                                size="sm"
                                className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                                onClick={() => approveAndActivateStructure(s.id, userEmail, userRole)}
                              >
                                Approve & Activate
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 4: REPORTS & ANALYTICS */}
        <TabsContent value="reports" className="pt-3">
          <SalaryReportsView
            structures={structures}
            revisions={revisions}
            employees={employees}
            companies={companies}
            selectedCompanyId={selectedCompanyId}
          />
        </TabsContent>
      </Tabs>

      {/* 12-Step Form Dialog */}
      {formDialogOpen && (
        <SalaryStructureFormDialog
          open={formDialogOpen}
          onOpenChange={setFormDialogOpen}
          companies={companies}
          employees={employees}
          existingStructures={structures}
          initialStructure={editingStructure}
          onSave={handleSaveStructure}
          userRole={userRole}
          userEmail={userEmail}
          defaultCompanyId={selectedCompanyId !== 'all' ? selectedCompanyId : undefined}
        />
      )}

      {/* Standalone Preview Modal */}
      {previewingStructure && (
        <Dialog open={previewModalOpen} onOpenChange={setPreviewModalOpen}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="text-base font-bold flex items-center gap-2">
                <FileText className="h-5 w-5 text-primary" />
                Salary Structure Details: {previewingStructure.employeeName}
              </DialogTitle>
            </DialogHeader>

            <SalaryStructurePreviewCard
              employeeDetails={{
                employeeCode: previewingStructure.employeeCode,
                employeeName: previewingStructure.employeeName,
                companyName: previewingStructure.companyName,
                department: previewingStructure.department,
                designation: previewingStructure.designation,
              }}
              salaryType={previewingStructure.salaryType}
              effectiveDate={previewingStructure.effectiveFrom}
              earnings={previewingStructure.earnings}
              deductions={previewingStructure.deductions}
              employerContributions={previewingStructure.employerContributions}
              grossSalary={previewingStructure.grossSalary}
              totalDeductions={previewingStructure.totalDeductions}
              estimatedNetSalary={previewingStructure.estimatedNetSalary}
              employerCost={previewingStructure.employerCost}
            />

            <DialogFooter className="gap-2">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => {
                  setPreviewModalOpen(false);
                  handleAttendanceLink(previewingStructure);
                }}
              >
                <CalendarDays className="h-4 w-4" />
                Check Attendance Impact
              </Button>
              <Button size="sm" onClick={() => setPreviewModalOpen(false)}>
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Revision Dialog */}
      {revisionDialogOpen && (
        <SalaryRevisionDialog
          open={revisionDialogOpen}
          onOpenChange={setRevisionDialogOpen}
          structure={revisingStructure}
          onConfirmRevision={handleConfirmRevision}
        />
      )}

      {/* Revision History Modal */}
      {historyModalOpen && (
        <SalaryRevisionHistoryModal
          open={historyModalOpen}
          onOpenChange={setHistoryModalOpen}
          revisions={revisions}
          allStructures={structures}
          employeeId={historyEmployeeId}
        />
      )}

      {/* Bulk Assignment Dialog */}
      {bulkDialogOpen && (
        <BulkSalaryAssignDialog
          open={bulkDialogOpen}
          onOpenChange={setBulkDialogOpen}
          companies={companies}
          employees={employees}
          existingStructures={structures}
          templates={templates}
          onAssignBulk={handleBulkAssign}
          defaultCompanyId={selectedCompanyId !== 'all' ? selectedCompanyId : undefined}
          userRole={userRole}
        />
      )}

      {/* Company Policy Modal */}
      {policyModalOpen && (
        <CompanyPolicyModal
          open={policyModalOpen}
          onOpenChange={setPolicyModalOpen}
          companies={companies}
          selectedCompanyId={selectedCompanyId}
          getPolicyForCompany={getPolicyForCompany}
          onSavePolicy={async (pol) => saveCompanyPolicy(pol, userEmail)}
        />
      )}

      {/* Attendance Salary Link Modal */}
      {attLinkModalOpen && (
        <AttendanceSalaryLinkModal
          open={attLinkModalOpen}
          onOpenChange={setAttLinkModalOpen}
          structure={attLinkStructure}
          policy={attLinkStructure ? getPolicyForCompany(attLinkStructure.companyId) : getPolicyForCompany('all')}
          dailyAttendanceRecords={attendanceRecords}
        />
      )}
    </div>
  );
}
