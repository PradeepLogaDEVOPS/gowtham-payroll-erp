'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import {
  Play,
  RefreshCw,
  CheckCircle2,
  Send,
  ShieldCheck,
  Lock,
  Banknote,
  AlertTriangle,
  Search,
  Users,
  IndianRupee,
  FileText,
  History,
  Receipt,
  MinusCircle,
  BarChart3,
  LayoutDashboard,
  ClipboardCheck,
  Eye,
  XCircle,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { formatINR } from '@/lib/salary/calculations';
import { getVisibleComponentCodesFromRows } from '@/lib/salary/dynamicComponents';
import type { ProcessedPayrollEmployeeRow } from '@/lib/payroll/payrollProcessingEngine';
import { useClients } from '@/lib/hooks/useClients';
import {
  fetchPayrollProcessShared,
  invalidatePayrollProcessCache,
  invalidatePayrollDeductionsCache,
} from '@/lib/payroll/payrollClientCache';

const TabLoadingFallback = () => (
  <div className="py-12 text-center text-sm text-slate-500">Loading module...</div>
);

const DeductionsManager = dynamic(
  () => import('@/components/payroll/DeductionsManager').then((m) => m.DeductionsManager),
  { ssr: false, loading: TabLoadingFallback }
);
const PayslipsManager = dynamic(
  () => import('@/components/payroll/PayslipsManager').then((m) => m.PayslipsManager),
  { ssr: false, loading: TabLoadingFallback }
);
const PayrollReportsManager = dynamic(
  () => import('@/components/payroll/PayrollReportsManager').then((m) => m.PayrollReportsManager),
  { ssr: false, loading: TabLoadingFallback }
);

type TabId =
  | 'dashboard'
  | 'paysheet'
  | 'past_runs'
  | 'approvals'
  | 'payslips'
  | 'deductions'
  | 'reports';

const MONTHS = [
  { value: '01', label: 'January' },
  { value: '02', label: 'February' },
  { value: '03', label: 'March' },
  { value: '04', label: 'April' },
  { value: '05', label: 'May' },
  { value: '06', label: 'June' },
  { value: '07', label: 'July' },
  { value: '08', label: 'August' },
  { value: '09', label: 'September' },
  { value: '10', label: 'October' },
  { value: '11', label: 'November' },
  { value: '12', label: 'December' },
];

const YEARS = ['2024', '2025', '2026', '2027'];

const TABS: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Payroll Dashboard', icon: LayoutDashboard },
  { id: 'deductions', label: 'Deductions', icon: MinusCircle },
  { id: 'paysheet', label: 'Current Run Paysheet', icon: FileText },
  { id: 'approvals', label: 'Payroll Approvals', icon: ClipboardCheck },
  { id: 'payslips', label: 'Payslips', icon: Receipt },
  { id: 'reports', label: 'Payroll Reports', icon: BarChart3 },
  { id: 'past_runs', label: 'Past Payroll Runs', icon: History },
];

function getStatusBadgeClass(status: string): string {
  const s = status.toLowerCase();
  if (s.includes('paid') || s.includes('finalized') || s.includes('approved')) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (s.includes('lock')) {
    return 'bg-slate-800 text-white border-slate-900';
  }
  if (s.includes('review') || s.includes('submitted')) {
    return 'bg-blue-50 text-blue-700 border-blue-200';
  }
  if (s.includes('validation') || s.includes('cancel')) {
    return 'bg-red-50 text-red-700 border-red-200';
  }
  if (s.includes('draft')) {
    return 'bg-amber-50 text-amber-700 border-amber-200';
  }
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

interface ValidationDetailItem {
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

function inferAffectedField(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('salary structure')) return 'Salary Structure';
  if (m.includes('attendance')) return 'Monthly Attendance';
  if (m.includes('payroll configuration') || m.includes('company')) return 'Payroll Config';
  if (m.includes('deduction')) return 'Deductions';
  if (m.includes('net pay')) return 'Net Pay';
  if (m.includes('duplicate')) return 'Employee Record';
  if (m.includes('earning')) return 'Monthly Earnings';
  return 'Payroll Eligibility';
}

function getValidationDetails(row: ProcessedPayrollEmployeeRow): ValidationDetailItem[] {
  const items: ValidationDetailItem[] = [];
  const seen = new Set<string>();
  const isBlocked = row.validationStatus === 'Blocked';

  for (const msg of row.validationMessages || []) {
    if (!msg || seen.has(msg)) continue;
    seen.add(msg);
    items.push({
      field: inferAffectedField(msg),
      message: msg,
      severity: isBlocked ? 'error' : 'warning',
    });
  }

  for (const reason of row.pendingDeductionReasons || []) {
    if (!reason || seen.has(reason)) continue;
    seen.add(reason);
    items.push({
      field: 'Deductions',
      message: reason,
      severity: 'warning',
    });
  }

  if (isBlocked && items.length === 0) {
    items.push({
      field: 'Payroll Eligibility',
      message: 'Employee is blocked from payroll processing.',
      severity: 'error',
    });
  }

  return items;
}

export default function PayrollProcessingPage() {
  const [activeTab, setActiveTab] = useState<TabId>('dashboard');
  const { clients: companies } = useClients();
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>('');
  const [month, setMonth] = useState<string>('09');
  const [year, setYear] = useState<string>('2026');
  const period = `${year}-${month}`;

  const [loading, setLoading] = useState<boolean>(false);
  const [acting, setActing] = useState<boolean>(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [validationErrorsDetail, setValidationErrorsDetail] = useState<
    Array<{
      employeeId: string;
      employeeCode: string;
      employeeName: string;
      validationStatus: string;
      messages: string[];
    }>
  >([]);

  const [previewRows, setPreviewRows] = useState<ProcessedPayrollEmployeeRow[]>([]);
  const [previewSummary, setPreviewSummary] = useState<any>(null);
  const [existingRun, setExistingRun] = useState<any>(null);
  const [existingRows, setExistingRows] = useState<ProcessedPayrollEmployeeRow[]>([]);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [pastRuns, setPastRuns] = useState<any[]>([]);
  const [config, setConfig] = useState<any>(null);

  // Paysheet filters & pagination
  const [paysheetStage, setPaysheetStage] = useState<'all' | 'attendance' | 'earnings' | 'validation' | 'reconciliation'>('all');
  const [expandedValidationIds, setExpandedValidationIds] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');
  const [validationFilter, setValidationFilter] = useState<'all' | 'Ready' | 'Warning' | 'Blocked'>('all');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  // Past runs filter & snapshot modal
  const [pastStatusFilter, setPastStatusFilter] = useState('all');
  const [pastSearch, setPastSearch] = useState('');
  const [snapshotModalOpen, setSnapshotModalOpen] = useState(false);
  const [snapshotData, setSnapshotData] = useState<{ run: any; rows: ProcessedPayrollEmployeeRow[]; approvals: any[] } | null>(null);

  // Employee breakdown modal
  const [selectedEmpRow, setSelectedEmpRow] = useState<ProcessedPayrollEmployeeRow | null>(null);
  const [empModalOpen, setEmpModalOpen] = useState(false);

  // Quick manual deduction edit inside modal
  const [dedUniform, setDedUniform] = useState('0');
  const [dedAdvance, setDedAdvance] = useState('0');
  const [dedRoom, setDedRoom] = useState('0');
  const [dedLwf, setDedLwf] = useState('0');
  const [dedReason, setDedReason] = useState('');
  const [savingDed, setSavingDed] = useState(false);

  // Approval remarks
  const [remarks, setRemarks] = useState('');

  useEffect(() => {
    if (companies.length > 0 && !selectedCompanyId) {
      const paharpur = companies.find((c: any) => String(c.name || '').toLowerCase().includes('paharpur'));
      setSelectedCompanyId(paharpur ? paharpur.id : companies[0].id);
    }
  }, [companies, selectedCompanyId]);

  const loadPayrollData = useCallback(async (force = false) => {
    if (!selectedCompanyId) return;
    setLoading(true);
    try {
      const data = await fetchPayrollProcessShared(selectedCompanyId, period, {
        includeRuns: true,
        force,
      });
      setPreviewRows(data.rows || []);
      setPreviewSummary(data.summary || null);
      setExistingRun(data.existingRun || null);
      setExistingRows(data.existingRows || []);
      setApprovals(data.approvals || []);
      setPastRuns(data.runs || []);
      setConfig(data.config || null);
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Network error loading payroll' });
    } finally {
      setLoading(false);
    }
  }, [selectedCompanyId, period]);

  const handleRefreshPayroll = useCallback(async () => {
    invalidatePayrollProcessCache(selectedCompanyId, period);
    await loadPayrollData(true);
  }, [selectedCompanyId, period, loadPayrollData]);

  useEffect(() => {
    loadPayrollData();
    setPage(1);
  }, [loadPayrollData]);

  const activeRows = useMemo<ProcessedPayrollEmployeeRow[]>(() => {
    return existingRun && existingRows.length > 0 ? existingRows : previewRows;
  }, [existingRun, existingRows, previewRows]);

  const displayStatus = useMemo(() => {
    if (!existingRun) return 'Not Started (Preview)';
    if (existingRun.snapshotMissing || existingRows.length === 0) {
      return 'Snapshot Missing – Recovery Required';
    }
    const latestApproval = approvals[0]?.to_status;
    if (latestApproval) return latestApproval;
    return existingRun.status;
  }, [existingRun, existingRows.length, approvals]);

  const totals = useMemo(() => {
    return activeRows.reduce(
      (acc, r) => {
        acc.totalEmployees += 1;
        if (r.validationStatus === 'Ready') acc.ready += 1;
        else if (r.validationStatus === 'Warning') acc.warnings += 1;
        else {
          acc.blocked += 1;
          const reason = (r.validationMessages || []).join(' ');
          if (reason.includes('Salary Structure Missing')) acc.salaryStructureMissing += 1;
          else if (reason.includes('Attendance Missing')) acc.attendanceMissing += 1;
          else acc.otherBlocked += 1;
          return acc; // Do NOT include blocked rows in financial totals
        }
        acc.eligible += 1;
        acc.totalEarnings += r.totalEarnings || 0;
        acc.totalDeductions += r.totalDeductions || 0;
        acc.totalNetPay += r.netPay || 0;
        acc.totalEmployerContribution += (r.emprPf || 0) + (r.emprEsi || 0) + (r.emprLwf || 0);
        acc.totalServiceCharge += r.serviceCharge || 0;
        acc.totalCtc += r.totalCtc || 0;
        acc.empPf += r.empPf || 0;
        acc.empEsi += r.empEsi || 0;
        acc.pt += r.professionalTax || 0;
        acc.canteen += r.canteen || 0;
        acc.manualDed += (r.uniform || 0) + (r.advance || 0) + (r.room || 0) + (r.lwf || 0);
        return acc;
      },
      {
        totalEmployees: 0,
        eligible: 0,
        ready: 0,
        warnings: 0,
        blocked: 0,
        salaryStructureMissing: 0,
        attendanceMissing: 0,
        otherBlocked: 0,
        totalEarnings: 0,
        totalDeductions: 0,
        totalNetPay: 0,
        totalEmployerContribution: 0,
        totalServiceCharge: 0,
        totalCtc: 0,
        empPf: 0,
        empEsi: 0,
        pt: 0,
        canteen: 0,
        manualDed: 0,
      }
    );
  }, [activeRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeRows.filter((r) => {
      if (validationFilter !== 'all' && r.validationStatus !== validationFilter) return false;
      if (!q) return true;
      return (
        r.employeeName.toLowerCase().includes(q) ||
        r.employeeCode.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q) ||
        r.designation.toLowerCase().includes(q)
      );
    });
  }, [activeRows, search, validationFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const pagedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, page]);

  const filteredPastRuns = useMemo(() => {
    const q = pastSearch.trim().toLowerCase();
    return pastRuns.filter((r) => {
      if (pastStatusFilter !== 'all' && String(r.status).toLowerCase() !== pastStatusFilter.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      return (
        String(r.client_name || r.company_name || r.client_id || '').toLowerCase().includes(q) ||
        String(r.payroll_period || '').toLowerCase().includes(q) ||
        String(r.id || '').toLowerCase().includes(q)
      );
    });
  }, [pastRuns, pastStatusFilter, pastSearch]);

  const selectedCompanyName = useMemo(() => {
    return companies.find((c) => c.id === selectedCompanyId)?.name || 'Company';
  }, [companies, selectedCompanyId]);

  const handleStartOrRecalculate = async (allowRecalculate: boolean) => {
    if (!selectedCompanyId) return;
    setActing(true);
    setBanner(null);
    try {
      const res = await fetch('/api/v1/payroll/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: selectedCompanyId, period, allowRecalculate }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: 'error', text: data?.error || 'Failed to process payroll' });
      } else {
        setBanner({
          type: 'success',
          text: allowRecalculate
            ? `Draft payroll recalculated for ${selectedCompanyName} (${period}).`
            : `Payroll run started in Draft status for ${selectedCompanyName} (${period}).`,
        });
        await handleRefreshPayroll();
      }
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Error processing payroll' });
    } finally {
      setActing(false);
    }
  };

  const handleTransition = async (
    action: 'validate' | 'submit' | 'approve' | 'reject' | 'finalize' | 'lock' | 'mark_paid' | 'cancel'
  ) => {
    if (!existingRun?.id) return;
    setActing(true);
    setBanner(null);
    if (action !== 'validate') {
      setValidationErrorsDetail([]);
    }
    try {
      const res = await fetch('/api/v1/payroll/process', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runId: existingRun.id, action, remarks }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: 'error', text: data?.error || `Failed to ${action} payroll` });
      } else if (action === 'validate') {
        let vSummary = data.validationSummary;
        if (!vSummary && data.run?.validation_summary_json) {
          try {
            vSummary = JSON.parse(data.run.validation_summary_json);
          } catch {}
        }
        const resolvedStatus = data.toStatus || data.run?.workflowStage || 'Validation Required';
        const passed =
          data.validationPassed === true ||
          (resolvedStatus === 'Validated' && (!vSummary || vSummary.valid !== false));

        if (!passed) {
          const empErrs = Array.isArray(vSummary?.employeeErrors) ? vSummary.employeeErrors : [];
          setValidationErrorsDetail(empErrs);
          const firstErr =
            vSummary?.errors?.[0] ||
            (empErrs.length > 0
              ? `${empErrs.length} employee(s) failed validation.`
              : 'Payroll validation failed.');
          setBanner({
            type: 'error',
            text: `Validation Failed (${resolvedStatus}): ${firstErr}`,
          });
        } else {
          setValidationErrorsDetail([]);
          setBanner({
            type: 'success',
            text: `Payroll validated successfully (${resolvedStatus}).`,
          });
        }
        await handleRefreshPayroll();
      } else {
        const resolvedStatus = data.toStatus || data.run?.workflowStage || action;
        setBanner({
          type: 'success',
          text: `Payroll run transitioned to "${resolvedStatus}".`,
        });
        setRemarks('');
        await handleRefreshPayroll();
      }
    } catch (e: any) {
      setBanner({ type: 'error', text: e?.message || 'Transition failed' });
    } finally {
      setActing(false);
    }
  };

  const handleViewPastSnapshot = async (runId: string) => {
    try {
      const res = await fetch(`/api/v1/payroll/process?runId=${encodeURIComponent(runId)}`);
      const data = await res.json();
      const runObj = data.existingRun || data.run;
      if (res.ok && runObj) {
        setSnapshotData({
          run: runObj,
          rows: data.existingRows || data.rows || [],
          approvals: data.approvals || [],
        });
        setSnapshotModalOpen(true);
      } else {
        setBanner({ type: 'error', text: data?.error || 'Could not load payroll snapshot' });
      }
    } catch {
      setBanner({ type: 'error', text: 'Could not load payroll snapshot' });
    }
  };

  const openEmployeeModal = (row: ProcessedPayrollEmployeeRow) => {
    setSelectedEmpRow(row);
    setDedUniform(String(row.uniform || 0));
    setDedAdvance(String(row.advance || 0));
    setDedRoom(String(row.room || 0));
    setDedLwf(String(row.lwf || 0));
    setDedReason('');
    setEmpModalOpen(true);
  };

  const handleSaveEmployeeDeduction = async () => {
    if (!selectedEmpRow) return;
    setSavingDed(true);
    try {
      const res = await fetch('/api/v1/payroll/deductions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: selectedEmpRow.employeeId,
          clientId: selectedCompanyId,
          period,
          uniform: Number(dedUniform) || 0,
          advance: Number(dedAdvance) || 0,
          room: Number(dedRoom) || 0,
          lwf: Number(dedLwf) || 0,
          employerLwf: selectedEmpRow.emprLwf || 0,
          reason: dedReason || 'Updated from Paysheet Breakdown',
          approvalStatus: 'approved',
        }),
      });
      if (res.ok) {
        invalidatePayrollDeductionsCache();
        setBanner({ type: 'success', text: `Manual deductions updated for ${selectedEmpRow.employeeName}.` });
        setEmpModalOpen(false);
        await handleRefreshPayroll();
      } else {
        const d = await res.json();
        setBanner({ type: 'error', text: d?.error || 'Failed to save deduction' });
      }
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Failed to save deduction' });
    } finally {
      setSavingDed(false);
    }
  };

  const runStatus = existingRun?.status || '';
  const isDraftEditable =
    !existingRun ||
    ['draft', 'validationRequired'].includes(runStatus) &&
      !['Submitted for Approval', 'Approved', 'Finalized', 'Locked', 'Paid'].includes(displayStatus) ||
    ['draft', 'Validation Required', 'Rejected', 'Validated'].includes(displayStatus);

  const deductionStats = useMemo(() => {
    const totalEmployees = activeRows.length;
    const earningsCompleted = activeRows.filter((r) => r.earningsComplete !== false).length;
    const deductionsCompleted = activeRows.filter((r) => r.deductionsComplete === true).length;
    const pendingConfirmations = activeRows.filter(
      (r) =>
        r.earningsComplete !== false &&
        (r.deductionStatuses
          ? r.deductionStatuses.uniform === 'Pending Confirmation'
          : r.deductionsComplete !== true)
    ).length;
    const validationErrors = activeRows.filter((r) => r.validationStatus === 'Blocked').length;
    const netPayReady = activeRows.filter(
      (r) => r.earningsComplete !== false && r.deductionsComplete === true && r.validationStatus !== 'Blocked'
    ).length;
    return {
      totalEmployees,
      earningsCompleted,
      deductionsCompleted,
      pendingConfirmations,
      validationErrors,
      netPayReady,
    };
  }, [activeRows]);

  const workflowSteps = useMemo(() => {
    const stage = displayStatus;
    const stepIdx =
      !existingRun
        ? deductionStats.earningsCompleted > 0
          ? deductionStats.pendingConfirmations === 0
            ? 3
            : 2
          : 1
        : stage === 'Finalized' || stage === 'Locked' || stage === 'Paid'
          ? 6
          : stage === 'Approved'
            ? 5
            : stage === 'Submitted for Approval'
              ? 4
              : stage === 'Validated'
                ? 4
                : 3;

    const labels = [
      'Attendance',
      'Earnings',
      'Deductions',
      'Validation',
      'Approval',
      'Finalization',
      'Payslips',
    ];

    return labels.map((label, idx) => ({
      label,
      state: idx < stepIdx ? 'done' : idx === stepIdx ? 'active' : 'pending',
    }));
  }, [existingRun, displayStatus, deductionStats]);

  const nextActionHint = useMemo(() => {
    if (!existingRun) return 'Next: Click "Start Payroll" to create a Draft run.';
    if (existingRun.snapshotMissing || existingRows.length === 0) {
      return `Snapshot Missing – Recovery Required: Run header expects ${existingRun.expectedEmployeeCount || existingRun.employee_count || 0} employees, but ${existingRows.length} saved employee snapshots were found. Finalization and official payslips are locked.`;
    }
    if (deductionStats.pendingConfirmations > 0 && ['draft', 'Validation Required', 'Rejected'].includes(displayStatus)) {
      return `Blocked from Validation: ${deductionStats.pendingConfirmations} employee(s) require manual deduction entry or explicit zero confirmation in Deductions tab.`;
    }
    if (['draft', 'Validation Required', 'Rejected'].includes(displayStatus)) {
      const targetCount = existingRun.employee_count || activeRows.length;
      return `Next: Click "Validate Payroll" to verify all ${targetCount} employees and aggregate totals.`;
    }
    if (displayStatus === 'Validated') return 'Next: Click "Submit for Approval" to send to Finance/Admin.';
    if (displayStatus === 'Submitted for Approval') return 'Next: Authorized approver must "Approve" or "Reject" in Payroll Approvals.';
    if (displayStatus === 'Approved') return 'Next: Click "Finalize Payroll" to lock the immutable snapshot and enable official Payslips.';
    if (['Finalized', 'Locked', 'Paid'].includes(displayStatus)) return 'Payroll finalized. Official individual and bulk PDF payslips are enabled.';
    return `Current stage: ${displayStatus}`;
  }, [existingRun, displayStatus, deductionStats]);

  return (
    <div className="p-4 max-w-7xl mx-auto space-y-4">
      {/* Header */}
      <div className="bg-slate-900 text-white rounded-xl p-5 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-wider text-slate-300 font-medium">
            Gowtham Enterprises • Payroll Processing Engine
          </div>
          <h1 className="text-2xl font-bold tracking-tight mt-0.5">Enterprise Payroll Management</h1>
          <p className="text-xs text-slate-300 mt-1">
            Single Source of Truth integrated with Salary Structures, Monthly Attendance & Statutory Rules
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge className={`border px-3 py-1 text-xs font-semibold ${getStatusBadgeClass(displayStatus)}`}>
            Status: {displayStatus}
          </Badge>
          <Badge variant="outline" className="border-slate-600 text-slate-200 px-3 py-1 text-xs">
            Period: {period}
          </Badge>
        </div>
      </div>

      {/* Snapshot Missing Recovery Banner */}
      {existingRun && (existingRun.snapshotMissing || existingRows.length === 0) && (
        <div className="p-3.5 rounded-lg border border-red-300 bg-red-50 text-red-900 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
          <div>
            <div className="font-bold">Snapshot Missing – Recovery Required</div>
            <div>
              Payroll run <span className="font-mono">{existingRun.id}</span> expects{' '}
              <strong>{existingRun.expectedEmployeeCount || existingRun.employee_count || 0}</strong> employees, but{' '}
              <strong>{existingRows.length}</strong> saved employee snapshots exist in <span className="font-mono">payroll_employee_details</span>.
              Finalization and official payslips are locked until snapshots are recovered.
            </div>
          </div>
        </div>
      )}

      {/* Control Panel */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 block mb-1">Client Company</label>
              <Select value={selectedCompanyId} onValueChange={setSelectedCompanyId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select Client Company" />
                </SelectTrigger>
                <SelectContent>
                  {companies.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 block mb-1">Payroll Month</label>
              <Select value={month} onValueChange={setMonth}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MONTHS.map((m) => (
                    <SelectItem key={m.value} value={m.value}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 block mb-1">Payroll Year</label>
              <Select value={year} onValueChange={setYear}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {YEARS.map((y) => (
                    <SelectItem key={y} value={y}>
                      {y}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end gap-2">
              <Button variant="outline" className="w-full" onClick={handleRefreshPayroll} disabled={loading}>
                <RefreshCw className={`w-4 h-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
            </div>
          </div>

          {/* 7-Step Workflow Progress Indicator */}
          <div className="pt-2 border-t border-slate-100 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {workflowSteps.map((s, i) => (
                <React.Fragment key={s.label}>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                      s.state === 'done'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : s.state === 'active'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-400 border-slate-200'
                    }`}
                  >
                    {i + 1}. {s.label}
                  </span>
                  {i < workflowSteps.length - 1 && <span className="text-slate-300 text-xs">→</span>}
                </React.Fragment>
              ))}
            </div>
            <p className="text-xs text-slate-600">{nextActionHint}</p>
          </div>

          {/* Workflow Action Buttons (Strictly State-Gated) */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
            {!existingRun && (
              <Button
                className="bg-slate-900 hover:bg-slate-800 text-white"
                onClick={() => handleStartOrRecalculate(false)}
                disabled={acting || loading || previewRows.length === 0}
              >
                <Play className="w-4 h-4 mr-1.5" />
                Start Payroll
              </Button>
            )}
            {existingRun && isDraftEditable && (
              <Button
                variant="outline"
                onClick={() => handleStartOrRecalculate(true)}
                disabled={acting || loading}
              >
                <RefreshCw className="w-4 h-4 mr-1.5" />
                Recalculate Draft
              </Button>
            )}
            {existingRun && ['draft', 'Validation Required', 'Rejected', 'Validated'].includes(displayStatus) && (
              <Button
                variant="outline"
                onClick={() => handleTransition('validate')}
                disabled={acting}
              >
                <CheckCircle2 className="w-4 h-4 mr-1.5 text-emerald-600" />
                Validate Payroll
              </Button>
            )}
            {existingRun && displayStatus === 'Validated' && (
              <Button
                className="bg-blue-700 hover:bg-blue-800 text-white"
                onClick={() => handleTransition('submit')}
                disabled={acting || deductionStats.pendingConfirmations > 0 || deductionStats.validationErrors > 0}
              >
                <Send className="w-4 h-4 mr-1.5" />
                Submit for Approval
              </Button>
            )}
            {existingRun && displayStatus === 'Submitted for Approval' && (
              <>
                <Button
                  className="bg-emerald-700 hover:bg-emerald-800 text-white"
                  onClick={() => handleTransition('approve')}
                  disabled={acting}
                >
                  <ShieldCheck className="w-4 h-4 mr-1.5" />
                  Approve
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => handleTransition('reject')}
                  disabled={acting || !remarks.trim()}
                  title={!remarks.trim() ? 'Enter rejection remarks in Approvals tab first' : 'Reject back to Draft'}
                >
                  <XCircle className="w-4 h-4 mr-1.5" />
                  Reject
                </Button>
              </>
            )}
            {existingRun && displayStatus === 'Approved' && (
              <Button
                className="bg-slate-900 hover:bg-slate-800 text-white"
                onClick={() => handleTransition('finalize')}
                disabled={acting || deductionStats.pendingConfirmations > 0 || deductionStats.validationErrors > 0}
              >
                <CheckCircle2 className="w-4 h-4 mr-1.5" />
                Finalize Payroll
              </Button>
            )}
            {existingRun && displayStatus === 'Finalized' && (
              <Button
                variant="outline"
                onClick={() => handleTransition('lock')}
                disabled={acting}
              >
                <Lock className="w-4 h-4 mr-1.5" />
                Lock Payroll
              </Button>
            )}
            {existingRun && ['Finalized', 'Locked'].includes(displayStatus) && (
              <Button
                className="bg-emerald-700 hover:bg-emerald-800 text-white"
                onClick={() => handleTransition('mark_paid')}
                disabled={acting}
              >
                <Banknote className="w-4 h-4 mr-1.5" />
                Mark Paid
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {banner && (
        <div
          className={`p-3 rounded-lg border text-sm flex items-center gap-2 ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {banner.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          <span>{banner.text}</span>
        </div>
      )}

      {validationErrorsDetail.length > 0 && (
        <div className="p-3.5 rounded-lg border border-red-200 bg-red-50/70 text-xs text-red-900 space-y-2">
          <div className="flex items-center justify-between">
            <strong className="font-semibold">
              Employee-Level Validation Blockers ({validationErrorsDetail.length})
            </strong>
            <button
              type="button"
              className="underline text-[11px]"
              onClick={() => setValidationErrorsDetail([])}
            >
              Dismiss
            </button>
          </div>
          <div className="max-h-48 overflow-y-auto space-y-1">
            {validationErrorsDetail.map((item) => (
              <div key={item.employeeId} className="bg-white/80 rounded px-2.5 py-1.5 border border-red-100">
                <span className="font-mono font-semibold">{item.employeeCode}</span> —{' '}
                <span className="font-medium">{item.employeeName}</span>{' '}
                <span className="text-red-700">({item.validationStatus}):</span>{' '}
                <span>{item.messages.join(' ')}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 7-Tab Navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                active
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: PAYROLL DASHBOARD */}
      {activeTab === 'dashboard' && (
        <div className="space-y-4">
          {/* Smart 3-Question Guided Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <Card className="border-slate-200">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-[#14263F]">1. Current Payroll Status</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Company &amp; Period</span>
                  <span className="font-semibold text-slate-900">{selectedCompanyName} • {period}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Employees</span>
                  <span className="font-semibold">{deductionStats.totalEmployees}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Workflow Stage</span>
                  <Badge className={`border text-[11px] ${getStatusBadgeClass(displayStatus)}`}>{displayStatus}</Badge>
                </div>
              </CardContent>
            </Card>

            <Card className="border-slate-200">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-[#14263F]">2. What Work Is Pending?</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs">
                {deductionStats.validationErrors > 0 && (
                  <button type="button" onClick={() => { setActiveTab('paysheet'); setPaysheetStage('validation'); }} className="w-full text-left text-rose-700 hover:underline font-medium">
                    • {deductionStats.validationErrors} employee(s) blocked (missing attendance/salary) → Open Validation
                  </button>
                )}
                {deductionStats.pendingConfirmations > 0 && (
                  <button type="button" onClick={() => setActiveTab('deductions')} className="w-full text-left text-amber-800 hover:underline font-medium">
                    • {deductionStats.pendingConfirmations} employee(s) need manual deduction or zero confirmation → Open Deductions
                  </button>
                )}
                {deductionStats.validationErrors === 0 && deductionStats.pendingConfirmations === 0 && (
                  <div className="text-emerald-700 font-medium">
                    ✓ All attendance, earnings, and deductions are complete for {deductionStats.totalEmployees} employees.
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="border-slate-900 bg-slate-900 text-white">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm text-white">3. Next Action</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                <p className="text-slate-200">{nextActionHint}</p>
                {deductionStats.pendingConfirmations > 0 ? (
                  <Button size="sm" className="bg-white text-slate-900 hover:bg-slate-100 h-8 text-xs font-semibold" onClick={() => setActiveTab('deductions')}>
                    Open Deductions →
                  </Button>
                ) : ['Finalized', 'Locked', 'Paid'].includes(displayStatus) ? (
                  <Button size="sm" className="bg-emerald-500 text-white hover:bg-emerald-600 h-8 text-xs font-semibold" onClick={() => setActiveTab('payslips')}>
                    Open Official Payslips →
                  </Button>
                ) : ['Submitted for Approval', 'Approved'].includes(displayStatus) ? (
                  <Button size="sm" className="bg-white text-slate-900 hover:bg-slate-100 h-8 text-xs font-semibold" onClick={() => setActiveTab('approvals')}>
                    Open Payroll Approvals →
                  </Button>
                ) : (
                  <Button size="sm" className="bg-white text-slate-900 hover:bg-slate-100 h-8 text-xs font-semibold" onClick={() => setActiveTab('paysheet')}>
                    Open Current Run Paysheet →
                  </Button>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Deduction Completion Dashboard */}
          <Card className="border-slate-200">
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-sm text-[#14263F]">Deduction &amp; Validation Readiness</CardTitle>
                <Badge
                  variant="outline"
                  className={
                    deductionStats.pendingConfirmations === 0 && deductionStats.validationErrors === 0
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 text-xs'
                      : 'bg-amber-50 text-amber-800 border-amber-200 text-xs'
                  }
                >
                  {deductionStats.pendingConfirmations === 0 && deductionStats.validationErrors === 0
                    ? 'All Deductions Confirmed'
                    : `${deductionStats.pendingConfirmations} Pending Confirmation`}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5 pt-0">
              <div className="p-2.5 rounded border bg-slate-50">
                <div className="text-[11px] text-slate-500">Attendance Completed</div>
                <div className="text-lg font-bold text-slate-900">
                  {previewSummary?.withValidAttendance ?? deductionStats.earningsCompleted}/{deductionStats.totalEmployees}
                </div>
              </div>
              <div className="p-2.5 rounded border bg-slate-50">
                <div className="text-[11px] text-slate-500">Earnings Completed</div>
                <div className="text-lg font-bold text-slate-900">
                  {deductionStats.earningsCompleted}/{deductionStats.totalEmployees}
                </div>
              </div>
              <div className="p-2.5 rounded border bg-slate-50">
                <div className="text-[11px] text-slate-500">Deductions Completed</div>
                <div className="text-lg font-bold text-emerald-700">
                  {deductionStats.deductionsCompleted}/{deductionStats.totalEmployees}
                </div>
              </div>
              <div className="p-2.5 rounded border bg-amber-50/70 border-amber-200">
                <div className="text-[11px] text-amber-800">Pending Confirmations</div>
                <div className="text-lg font-bold text-amber-900">{deductionStats.pendingConfirmations}</div>
              </div>
              <div className="p-2.5 rounded border bg-rose-50/70 border-rose-200">
                <div className="text-[11px] text-rose-800">Validation Errors</div>
                <div className="text-lg font-bold text-rose-900">{deductionStats.validationErrors}</div>
              </div>
              <div className="p-2.5 rounded border bg-emerald-50/70 border-emerald-200">
                <div className="text-[11px] text-emerald-800">Net Pay Ready</div>
                <div className="text-lg font-bold text-emerald-900">
                  {deductionStats.netPayReady}/{deductionStats.totalEmployees}
                </div>
              </div>
            </CardContent>
            <div className="px-6 pb-4 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setActiveTab('paysheet')}>Go to Current Run Paysheet →</Button>
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setActiveTab('deductions')}>Go to Deductions →</Button>
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setActiveTab('approvals')}>Go to Payroll Approvals →</Button>
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setActiveTab('payslips')}>Go to Payslips →</Button>
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setActiveTab('reports')}>Go to Reports →</Button>
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setActiveTab('past_runs')}>View Past Runs →</Button>
            </div>
          </Card>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Total Employees</span>
                  <Users className="w-4 h-4 text-slate-400" />
                </div>
                <div className="text-2xl font-bold text-slate-900 mt-1">{totals.totalEmployees}</div>
                <div className="text-xs text-slate-500 mt-1">
                  Ready: <span className="text-emerald-700 font-medium">{totals.ready}</span> • Warnings:{' '}
                  <span className="text-amber-700 font-medium">{totals.warnings}</span> • Blocked:{' '}
                  <span className="text-red-700 font-medium">{totals.blocked}</span>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Total Earnings</span>
                  <IndianRupee className="w-4 h-4 text-slate-400" />
                </div>
                <div className="text-2xl font-bold text-slate-900 mt-1">
                  {loading && activeRows.length === 0 ? (
                    <span className="inline-block h-7 w-28 rounded bg-slate-200 animate-pulse" />
                  ) : (
                    formatINR(totals.totalEarnings)
                  )}
                </div>
                <div className="text-xs text-slate-500 mt-1">From Salary Structures Ledger</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Total Deductions</span>
                  <MinusCircle className="w-4 h-4 text-slate-400" />
                </div>
                <div className="text-2xl font-bold text-red-700 mt-1">
                  {loading && activeRows.length === 0 ? (
                    <span className="inline-block h-7 w-28 rounded bg-slate-200 animate-pulse" />
                  ) : (
                    formatINR(totals.totalDeductions)
                  )}
                </div>
                <div className="text-xs text-slate-500 mt-1">PF + ESI + PT + Canteen + Manual</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Total Net Pay</span>
                  <Banknote className="w-4 h-4 text-emerald-600" />
                </div>
                <div className="text-2xl font-bold text-emerald-700 mt-1">
                  {loading && activeRows.length === 0 ? (
                    <span className="inline-block h-7 w-28 rounded bg-slate-200 animate-pulse" />
                  ) : (
                    formatINR(totals.totalNetPay)
                  )}
                </div>
                <div className="text-xs text-slate-500 mt-1">Disbursement Payable</div>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-slate-800">Billing & Total CTC</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600">Total Earnings</span>
                  <span className="font-medium">{formatINR(totals.totalEarnings)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Employer Statutory (PF/ESI/LWF)</span>
                  <span className="font-medium">{formatINR(totals.totalEmployerContribution)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Service Charge ({config?.service_charge_percent ?? 10}%)</span>
                  <span className="font-medium">{formatINR(totals.totalServiceCharge)}</span>
                </div>
                <div className="flex justify-between pt-2 border-t font-bold text-slate-900">
                  <span>Total CTC</span>
                  <span>{formatINR(totals.totalCtc)}</span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-slate-800">Deductions Breakdown</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600">Employee PF (12%)</span>
                  <span className="font-medium">{formatINR(totals.empPf)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Employee ESI (0.75%)</span>
                  <span className="font-medium">{formatINR(totals.empEsi)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Professional Tax (PT)</span>
                  <span className="font-medium">{formatINR(totals.pt)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Canteen + Manual (Adv/Unif/Room/LWF)</span>
                  <span className="font-medium">{formatINR(totals.canteen + totals.manualDed)}</span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-slate-800">Payroll Eligibility &amp; Run Status</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600">With Salary Structure</span>
                  <span className="font-medium">{previewSummary?.withSalaryStructure ?? totals.eligible}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">With Valid Attendance</span>
                  <span className="font-medium">{previewSummary?.withValidAttendance ?? totals.eligible}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Eligible for Payroll</span>
                  <span className="font-semibold text-emerald-700">{totals.eligible}</span>
                </div>
                <div className="flex justify-between text-xs text-red-700">
                  <span>Blocked: Salary Structure Missing</span>
                  <span className="font-semibold">{totals.salaryStructureMissing}</span>
                </div>
                {totals.attendanceMissing > 0 && (
                  <div className="flex justify-between text-xs text-red-700">
                    <span>Blocked: Attendance Missing</span>
                    <span className="font-semibold">{totals.attendanceMissing}</span>
                  </div>
                )}
                <div className="flex justify-between pt-1 border-t">
                  <span className="text-slate-600">Workflow Status</span>
                  <Badge className={`border text-xs ${getStatusBadgeClass(displayStatus)}`}>{displayStatus}</Badge>
                </div>
                <div className="pt-2">
                  <Button variant="outline" size="sm" className="w-full" onClick={() => setActiveTab('paysheet')}>
                    Open Current Run Paysheet
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 2: CURRENT RUN PAYSHEET */}
      {activeTab === 'paysheet' && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <CardTitle className="text-base">
                  Current Run Paysheet — {selectedCompanyName} ({period})
                </CardTitle>
                <p className="text-xs text-slate-500 mt-0.5">
                  Click any employee row to view complete calculation breakdown. Sub-stages read from the single payroll snapshot.
                </p>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {[
                    { id: 'all', label: 'Full Paysheet' },
                    { id: 'attendance', label: 'A. Attendance' },
                    { id: 'earnings', label: 'B. Earnings' },
                    { id: 'validation', label: 'C. Validation' },
                    { id: 'reconciliation', label: 'D. Reconciliation' },
                  ].map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setPaysheetStage(st.id as any);
                        setPage(1);
                      }}
                      className={`px-2.5 py-1 rounded text-xs font-medium border ${
                        paysheetStage === st.id
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-56">
                  <Search className="w-4 h-4 absolute left-2.5 top-2.5 text-slate-400" />
                  <Input
                    className="pl-8 h-9 text-xs"
                    placeholder="Search code, name, dept..."
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                  />
                </div>
                <Select
                  value={validationFilter}
                  onValueChange={(v: any) => {
                    setValidationFilter(v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="w-36 h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status ({activeRows.length})</SelectItem>
                    <SelectItem value="Ready">Ready ({totals.ready})</SelectItem>
                    <SelectItem value="Warning">Warning ({totals.warnings})</SelectItem>
                    <SelectItem value="Blocked">Blocked ({totals.blocked})</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {paysheetStage === 'reconciliation' ? (
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded border bg-slate-50">
                  <div className="text-slate-500">Employee Count Reconciliation</div>
                  <div className="text-base font-bold mt-1">
                    {activeRows.length} rows {existingRun ? `vs ${existingRun.employee_count} saved` : '(Preview)'}
                  </div>
                </div>
                <div className="p-3 rounded border bg-slate-50">
                  <div className="text-slate-500">Earnings Reconciliation</div>
                  <div className="text-base font-bold mt-1">
                    {formatINR(totals.totalEarnings)}
                    {existingRun ? ` (Saved: ${formatINR((existingRun.total_earned_gross_paise || 0) / 100)})` : ''}
                  </div>
                </div>
                <div className="p-3 rounded border bg-slate-50">
                  <div className="text-slate-500">Deductions Reconciliation</div>
                  <div className="text-base font-bold text-red-700 mt-1">
                    {formatINR(totals.totalDeductions)}
                    {existingRun ? ` (Saved: ${formatINR((existingRun.total_deductions_paise || 0) / 100)})` : ''}
                  </div>
                </div>
                <div className="p-3 rounded border bg-slate-50">
                  <div className="text-slate-500">Net Pay Reconciliation</div>
                  <div className="text-base font-bold text-emerald-700 mt-1">
                    {formatINR(totals.totalNetPay)}
                    {existingRun ? ` (Saved: ${formatINR((existingRun.total_net_payable_paise || 0) / 100)})` : ''}
                  </div>
                </div>
              </div>
            ) : paysheetStage === 'validation' ? (
              <div className="space-y-3 p-4">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 rounded border bg-slate-50">
                    <div className="text-slate-500">Total Employees</div>
                    <div className="text-lg font-bold text-slate-900 mt-0.5">{totals.totalEmployees}</div>
                  </div>
                  <div className="p-3 rounded border border-emerald-200 bg-emerald-50/70">
                    <div className="text-emerald-700">Ready</div>
                    <div className="text-lg font-bold text-emerald-900 mt-0.5">{totals.ready}</div>
                  </div>
                  <div className="p-3 rounded border border-amber-200 bg-amber-50/70">
                    <div className="text-amber-700">Warning</div>
                    <div className="text-lg font-bold text-amber-900 mt-0.5">{totals.warnings}</div>
                  </div>
                  <div className="p-3 rounded border border-red-200 bg-red-50/70">
                    <div className="text-red-700">Blocked</div>
                    <div className="text-lg font-bold text-red-900 mt-0.5">{totals.blocked}</div>
                  </div>
                </div>

                {totals.blocked > 0 && (
                  <div className="p-3 rounded border border-red-200 bg-red-50 text-red-800 text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
                    <span>
                      {totals.blocked === totals.totalEmployees
                        ? `All ${totals.blocked} employees are Blocked.`
                        : `${totals.blocked} of ${totals.totalEmployees} employees are Blocked.`}{' '}
                      Click any blocked row to expand detailed validation errors and affected fields.
                    </span>
                  </div>
                )}

                <div className="overflow-x-auto border rounded-md">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-slate-50 text-xs">
                        <TableHead className="w-9"></TableHead>
                        <TableHead>Code</TableHead>
                        <TableHead>Employee</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Affected Field</TableHead>
                        <TableHead>Validation Error / Message</TableHead>
                        <TableHead className="text-right">Details</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pagedRows.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={7} className="text-center py-8 text-sm text-slate-500">
                            {loading ? 'Loading validation results...' : 'No employee validation records found for this filter.'}
                          </TableCell>
                        </TableRow>
                      ) : (
                        pagedRows.map((r) => {
                          const details = getValidationDetails(r);
                          const isExpanded = !!expandedValidationIds[r.employeeId];
                          const canExpand = details.length > 0 || r.validationStatus !== 'Ready';
                          const affectedFields = Array.from(new Set(details.map((d) => d.field)));
                          const primaryMessage =
                            details.length > 0
                              ? details[0].message
                              : r.validationStatus === 'Ready'
                                ? 'All required payroll validations passed.'
                                : 'Validation check pending.';

                          return (
                            <React.Fragment key={r.employeeId}>
                              <TableRow
                                className={`text-xs ${canExpand ? 'cursor-pointer hover:bg-slate-50' : ''} ${
                                  r.validationStatus === 'Blocked' ? 'bg-red-50/30' : ''
                                }`}
                                onClick={() => {
                                  if (!canExpand) return;
                                  setExpandedValidationIds((prev) => ({
                                    ...prev,
                                    [r.employeeId]: !prev[r.employeeId],
                                  }));
                                }}
                              >
                                <TableCell className="w-9 text-center">
                                  {canExpand ? (
                                    <button
                                      type="button"
                                      aria-label={isExpanded ? 'Collapse validation details' : 'Expand validation details'}
                                      className="p-0.5 rounded hover:bg-slate-200 text-slate-600"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setExpandedValidationIds((prev) => ({
                                          ...prev,
                                          [r.employeeId]: !prev[r.employeeId],
                                        }));
                                      }}
                                    >
                                      {isExpanded ? (
                                        <ChevronDown className="w-4 h-4" />
                                      ) : (
                                        <ChevronRight className="w-4 h-4" />
                                      )}
                                    </button>
                                  ) : null}
                                </TableCell>
                                <TableCell className="font-mono font-medium">{r.employeeCode}</TableCell>
                                <TableCell>
                                  <div className="font-medium text-slate-900">{r.employeeName}</div>
                                  <div className="text-[11px] text-slate-500">{r.designation || '—'}</div>
                                </TableCell>
                                <TableCell>
                                  <Badge
                                    variant="outline"
                                    className={
                                      r.validationStatus === 'Ready'
                                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                        : r.validationStatus === 'Warning'
                                          ? 'border-amber-200 bg-amber-50 text-amber-700'
                                          : 'border-red-200 bg-red-50 text-red-700'
                                    }
                                  >
                                    {r.validationStatus}
                                  </Badge>
                                </TableCell>
                                <TableCell className="text-slate-700">
                                  {affectedFields.length > 0 ? (
                                    <div className="flex flex-wrap gap-1">
                                      {affectedFields.map((field) => (
                                        <span
                                          key={field}
                                          className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-medium text-slate-700"
                                        >
                                          {field}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-[11px] text-emerald-700">All Required Fields</span>
                                  )}
                                </TableCell>
                                <TableCell className={r.validationStatus === 'Blocked' ? 'text-red-700 font-medium' : 'text-slate-700'}>
                                  {primaryMessage}
                                  {details.length > 1 && (
                                    <span className="ml-1.5 text-[11px] text-slate-500">
                                      (+{details.length - 1} more)
                                    </span>
                                  )}
                                </TableCell>
                                <TableCell className="text-right">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 px-2 text-xs"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openEmployeeModal(r);
                                    }}
                                  >
                                    <Eye className="w-3.5 h-3.5 mr-1" />
                                    Breakdown
                                  </Button>
                                </TableCell>
                              </TableRow>
                              {isExpanded && (
                                <TableRow className="bg-slate-50/80 text-xs">
                                  <TableCell colSpan={7} className="p-3 pl-11 border-b">
                                    <div className="space-y-2">
                                      <div className="font-semibold text-slate-800">
                                        Detailed Validation Errors — {r.employeeCode} ({r.employeeName})
                                      </div>
                                      <ul className="space-y-1.5">
                                        {details.map((d, idx) => (
                                          <li
                                            key={`${d.field}-${idx}`}
                                            className={`flex items-start gap-2 p-2 rounded border ${
                                              d.severity === 'error'
                                                ? 'bg-red-50 border-red-200 text-red-800'
                                                : 'bg-amber-50 border-amber-200 text-amber-800'
                                            }`}
                                          >
                                            <span className="font-semibold shrink-0">[{d.field}]</span>
                                            <span>{d.message}</span>
                                          </li>
                                        ))}
                                      </ul>
                                      <div className="flex flex-wrap gap-4 pt-1 text-[11px] text-slate-600">
                                        <span>
                                          Salary Structure:{' '}
                                          <strong className={r.structureId ? 'text-emerald-700' : 'text-red-700'}>
                                            {r.structureId ? 'Assigned' : 'Missing'}
                                          </strong>
                                        </span>
                                        <span>
                                          Payable Days: <strong>{r.payableDays}</strong>
                                        </span>
                                        <span>
                                          Earnings:{' '}
                                          <strong className={r.earningsComplete ? 'text-emerald-700' : 'text-amber-700'}>
                                            {r.earningsComplete ? 'Complete' : 'Incomplete'}
                                          </strong>
                                        </span>
                                        <span>
                                          Deductions:{' '}
                                          <strong className={r.deductionsComplete ? 'text-emerald-700' : 'text-amber-700'}>
                                            {r.deductionsComplete ? 'Complete' : 'Pending'}
                                          </strong>
                                        </span>
                                      </div>
                                    </div>
                                  </TableCell>
                                </TableRow>
                              )}
                            </React.Fragment>
                          );
                        })
                      )}
                    </TableBody>
                  </Table>
                </div>
              </div>
            ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50 text-xs">
                    <TableHead>Code</TableHead>
                    <TableHead>Employee</TableHead>
                    <TableHead className="text-right">Paid Days</TableHead>
                    <TableHead className="text-right">Basic+DA</TableHead>
                    {filteredRows.some((r) => (r.configuredComponents && r.configuredComponents.includes('hra')) || r.earnedHra > 0) && (
                      <TableHead className="text-right">HRA</TableHead>
                    )}
                    {filteredRows.some((r) => (r.configuredComponents && r.configuredComponents.includes('variable_transport')) || (r.earnedVariableTransport || 0) > 0) && (
                      <TableHead className="text-right">Var. Transport</TableHead>
                    )}
                    {filteredRows.some((r) => (r.configuredComponents && r.configuredComponents.includes('washing_allowance')) || (r.earnedWashingAllowance || 0) > 0) && (
                      <TableHead className="text-right">Washing</TableHead>
                    )}
                    {filteredRows.some((r) => (r.configuredComponents && r.configuredComponents.includes('other_allowance')) || r.earnedOtherAllowance > 0) && (
                      <TableHead className="text-right">Other</TableHead>
                    )}
                    {filteredRows.some((r) => (r.configuredComponents && r.configuredComponents.includes('el_wages')) || r.earnedElWages > 0) && (
                      <TableHead className="text-right">EL</TableHead>
                    )}
                    {filteredRows.some((r) => (r.configuredComponents && r.configuredComponents.includes('conveyance')) || (r.actualConveyance || 0) > 0 || (r.earnedConveyance || 0) > 0) && (
                      <>
                        <TableHead className="text-right">Act. Conv.</TableHead>
                        <TableHead className="text-right">Earn. Conv.</TableHead>
                      </>
                    )}
                    <TableHead className="text-right">Incentive</TableHead>
                    <TableHead className="text-right">Att Bonus</TableHead>
                    <TableHead className="text-right">Bonus 8.33%</TableHead>
                    <TableHead className="text-right font-semibold">Total Earnings</TableHead>
                    <TableHead className="text-right">PF</TableHead>
                    <TableHead className="text-right">ESI</TableHead>
                    <TableHead className="text-right">PT</TableHead>
                    <TableHead className="text-right">Other Ded</TableHead>
                    <TableHead className="text-right font-semibold">Total Ded</TableHead>
                    <TableHead className="text-right font-semibold">Net Pay</TableHead>
                    <TableHead className="text-right font-semibold">Total CTC</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagedRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={20} className="text-center py-8 text-sm text-slate-500">
                        {loading ? 'Loading payroll paysheet...' : 'No employee payroll records found for this filter.'}
                      </TableCell>
                    </TableRow>
                  ) : (
                    pagedRows.map((r) => {
                      const otherDed = (r.canteen || 0) + (r.uniform || 0) + (r.advance || 0) + (r.room || 0) + (r.lwf || 0);
                      const hasCfg = (code: string, val: number) =>
                        r.configuredComponents ? r.configuredComponents.includes(code) : val > 0;
                      const showHraCol = filteredRows.some((x) => (x.configuredComponents && x.configuredComponents.includes('hra')) || x.earnedHra > 0);
                      const showVarTransCol = filteredRows.some((x) => (x.configuredComponents && x.configuredComponents.includes('variable_transport')) || (x.earnedVariableTransport || 0) > 0);
                      const showWashingCol = filteredRows.some((x) => (x.configuredComponents && x.configuredComponents.includes('washing_allowance')) || (x.earnedWashingAllowance || 0) > 0);
                      const showOtherCol = filteredRows.some((x) => (x.configuredComponents && x.configuredComponents.includes('other_allowance')) || x.earnedOtherAllowance > 0);
                      const showElCol = filteredRows.some((x) => (x.configuredComponents && x.configuredComponents.includes('el_wages')) || x.earnedElWages > 0);
                      const showConvCol = filteredRows.some((x) => (x.configuredComponents && x.configuredComponents.includes('conveyance')) || (x.actualConveyance || 0) > 0 || (x.earnedConveyance || 0) > 0);
                      return (
                        <TableRow
                          key={r.employeeId}
                          className="cursor-pointer hover:bg-slate-50 text-xs"
                          onClick={() => openEmployeeModal(r)}
                        >
                          <TableCell className="font-mono">{r.employeeCode}</TableCell>
                          <TableCell>
                            <div className="font-medium text-slate-900">{r.employeeName}</div>
                            <div className="text-[11px] text-slate-500">{r.designation}</div>
                          </TableCell>
                          <TableCell className="text-right">{r.payableDays}</TableCell>
                          <TableCell className="text-right">{formatINR(r.earnedBasicPlusDa)}</TableCell>
                          {showHraCol && (
                            <TableCell className="text-right">{hasCfg('hra', r.earnedHra) ? formatINR(r.earnedHra) : '—'}</TableCell>
                          )}
                          {showVarTransCol && (
                            <TableCell className="text-right">{hasCfg('variable_transport', r.earnedVariableTransport || 0) ? formatINR(r.earnedVariableTransport || 0) : '—'}</TableCell>
                          )}
                          {showWashingCol && (
                            <TableCell className="text-right">{hasCfg('washing_allowance', r.earnedWashingAllowance || 0) ? formatINR(r.earnedWashingAllowance || 0) : '—'}</TableCell>
                          )}
                          {showOtherCol && (
                            <TableCell className="text-right">{hasCfg('other_allowance', r.earnedOtherAllowance) ? formatINR(r.earnedOtherAllowance) : '—'}</TableCell>
                          )}
                          {showElCol && (
                            <TableCell className="text-right">{hasCfg('el_wages', r.earnedElWages) ? formatINR(r.earnedElWages) : '—'}</TableCell>
                          )}
                          {showConvCol && (
                            <>
                              <TableCell className="text-right text-slate-500">{hasCfg('conveyance', r.actualConveyance || 0) ? formatINR(r.actualConveyance || 0) : '—'}</TableCell>
                              <TableCell className="text-right">{hasCfg('conveyance', r.earnedConveyance || 0) ? formatINR(r.earnedConveyance || 0) : '—'}</TableCell>
                            </>
                          )}
                          <TableCell className="text-right">{formatINR(r.incentiveEarnings)}</TableCell>
                          <TableCell className="text-right">{formatINR(r.attendanceBonus)}</TableCell>
                          <TableCell className="text-right">{formatINR(r.bonus833)}</TableCell>
                          <TableCell className="text-right font-semibold text-slate-900">{formatINR(r.totalEarnings)}</TableCell>
                          <TableCell className="text-right">{formatINR(r.empPf)}</TableCell>
                          <TableCell className="text-right">{formatINR(r.empEsi)}</TableCell>
                          <TableCell className="text-right">{formatINR(r.professionalTax)}</TableCell>
                          <TableCell className="text-right">{formatINR(otherDed)}</TableCell>
                          <TableCell className="text-right font-semibold text-red-700">{formatINR(r.totalDeductions)}</TableCell>
                          <TableCell className="text-right font-semibold text-emerald-700">{formatINR(r.netPay)}</TableCell>
                          <TableCell className="text-right font-semibold">{formatINR(r.totalCtc)}</TableCell>
                          <TableCell>
                            <Badge
                              variant="outline"
                              className={
                                r.validationStatus === 'Ready'
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                  : r.validationStatus === 'Warning'
                                    ? 'border-amber-200 bg-amber-50 text-amber-700'
                                    : 'border-red-200 bg-red-50 text-red-700'
                              }
                            >
                              {r.validationStatus === 'Blocked' && r.validationMessages?.length
                                ? r.validationMessages[0]
                                : r.validationStatus}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                  {activeRows.length > 0 && (
                    <TableRow className="bg-slate-100 font-bold text-xs border-t-2 border-slate-300">
                      <TableCell colSpan={11} className="text-slate-900">
                        GRAND TOTAL (Eligible Only: {totals.eligible} / {totals.totalEmployees} employees)
                      </TableCell>
                      <TableCell className="text-right text-slate-900">{formatINR(totals.totalEarnings)}</TableCell>
                      <TableCell className="text-right">{formatINR(totals.empPf)}</TableCell>
                      <TableCell className="text-right">{formatINR(totals.empEsi)}</TableCell>
                      <TableCell className="text-right">{formatINR(totals.pt)}</TableCell>
                      <TableCell className="text-right">{formatINR(totals.canteen + totals.manualDed)}</TableCell>
                      <TableCell className="text-right text-red-700">{formatINR(totals.totalDeductions)}</TableCell>
                      <TableCell className="text-right text-emerald-700">{formatINR(totals.totalNetPay)}</TableCell>
                      <TableCell className="text-right text-slate-900">{formatINR(totals.totalCtc)}</TableCell>
                      <TableCell>
                        <span className="text-[11px] font-medium text-slate-600">{totals.blocked} Blocked</span>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
            )}
            {/* Pagination */}
            <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100 text-xs text-slate-600">
              <span>
                Showing {filteredRows.length === 0 ? 0 : (page - 1) * pageSize + 1}–
                {Math.min(page * pageSize, filteredRows.length)} of {filteredRows.length} employees
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <span>
                  Page {page} / {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* TAB 3: PAST PAYROLL RUNS */}
      {activeTab === 'past_runs' && (
        <Card>
          <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <CardTitle className="text-base">Past Payroll Runs</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-56">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
                <Input
                  placeholder="Search company, month, year..."
                  value={pastSearch}
                  onChange={(e) => setPastSearch(e.target.value)}
                  className="h-9 pl-8 text-xs"
                />
              </div>
              <Select value={pastStatusFilter} onValueChange={setPastStatusFilter}>
              <SelectTrigger className="w-44 h-9 text-xs">
                <SelectValue placeholder="Filter by status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="draft">Draft</SelectItem>
                <SelectItem value="readyForReview">Ready for Review</SelectItem>
                <SelectItem value="finalized">Finalized</SelectItem>
                <SelectItem value="locked">Locked</SelectItem>
                <SelectItem value="cancelled">Cancelled</SelectItem>
              </SelectContent>
            </Select>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50 text-xs">
                  <TableHead>Run ID</TableHead>
                  <TableHead>Company</TableHead>
                  <TableHead>Period</TableHead>
                  <TableHead className="text-right">Employees</TableHead>
                  <TableHead className="text-right">Total Earnings</TableHead>
                  <TableHead className="text-right">Total Deductions</TableHead>
                  <TableHead className="text-right">Total Net Pay</TableHead>
                  <TableHead>Created / Submitted / Approved / Finalized</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Snapshot</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredPastRuns.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={10} className="text-center py-8 text-sm text-slate-500">
                      No payroll runs found. Start a payroll run from the Control Panel above.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredPastRuns.map((run) => (
                    <TableRow key={run.id} className="text-xs">
                      <TableCell className="font-mono">{run.id}</TableCell>
                      <TableCell className="font-medium">{run.client_name || run.company_name || run.client_id}</TableCell>
                      <TableCell>{run.payroll_period}</TableCell>
                      <TableCell className="text-right">{run.employee_count}</TableCell>
                      <TableCell className="text-right">{formatINR((run.total_earned_gross_paise || 0) / 100)}</TableCell>
                      <TableCell className="text-right">{formatINR((run.total_deductions_paise || 0) / 100)}</TableCell>
                      <TableCell className="text-right font-semibold text-emerald-700">{formatINR((run.total_net_payable_paise || 0) / 100)}</TableCell>
                      <TableCell className="text-[11px] text-slate-600">
                        <div>Created: {run.created_at ? new Date(run.created_at).toLocaleDateString() : '—'}</div>
                        <div>Submitted: {run.submitted_at_ts || run.submitted_at ? new Date(run.submitted_at_ts || run.submitted_at).toLocaleDateString() : '—'}</div>
                        <div>Approved: {run.approved_at ? new Date(run.approved_at).toLocaleDateString() : '—'}</div>
                        <div>Finalized: {run.finalized_at ? new Date(run.finalized_at).toLocaleDateString() : '—'}</div>
                      </TableCell>
                      <TableCell>
                        <Badge className={`border text-xs ${getStatusBadgeClass(run.workflow_stage || run.status)}`}>{run.workflow_stage || run.status}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="outline" size="sm" onClick={() => handleViewPastSnapshot(run.id)}>
                          <Eye className="w-3.5 h-3.5 mr-1" />
                          View
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* TAB 4: PAYROLL APPROVALS */}
      {activeTab === 'approvals' && (
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Approval Workflow Controls — {selectedCompanyName} ({period})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {!existingRun ? (
                <p className="text-sm text-slate-500">
                  No persisted payroll run exists for {period}. Click &ldquo;Start Payroll&rdquo; in the Control Panel to create a Draft run.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 rounded-lg bg-slate-50 border text-xs">
                    <div>
                      <div className="text-slate-500">Total Employees</div>
                      <div className="font-bold text-slate-900">{deductionStats.totalEmployees}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">Total Earnings</div>
                      <div className="font-bold text-slate-900">{formatINR(totals.totalEarnings)}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">Total Deductions</div>
                      <div className="font-bold text-red-700">{formatINR(totals.totalDeductions)}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">Net Payable</div>
                      <div className="font-bold text-emerald-700">{formatINR(totals.totalNetPay)}</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    <span>Current Status:</span>
                    <Badge className={`border ${getStatusBadgeClass(displayStatus)}`}>{displayStatus}</Badge>
                    <span className="text-xs text-slate-500 font-mono">Run ID: {existingRun.id}</span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      placeholder="Optional approval / rejection / lock remarks..."
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {['draft', 'Validation Required', 'Rejected', 'Validated'].includes(displayStatus) && (
                      <Button variant="outline" onClick={() => handleTransition('validate')} disabled={acting}>
                        <CheckCircle2 className="w-4 h-4 mr-1.5" /> Validate
                      </Button>
                    )}
                    {displayStatus === 'Validated' && (
                      <Button
                        className="bg-blue-700 text-white"
                        onClick={() => handleTransition('submit')}
                        disabled={acting || deductionStats.pendingConfirmations > 0 || deductionStats.validationErrors > 0}
                      >
                        <Send className="w-4 h-4 mr-1.5" /> Submit for Approval
                      </Button>
                    )}
                    {displayStatus === 'Submitted for Approval' && (
                      <>
                        <Button className="bg-emerald-700 text-white" onClick={() => handleTransition('approve')} disabled={acting}>
                          <ShieldCheck className="w-4 h-4 mr-1.5" /> Approve
                        </Button>
                        <Button
                          variant="destructive"
                          onClick={() => handleTransition('reject')}
                          disabled={acting || !remarks.trim()}
                          title={!remarks.trim() ? 'Enter rejection remarks above' : 'Reject'}
                        >
                          <XCircle className="w-4 h-4 mr-1.5" /> Reject
                        </Button>
                      </>
                    )}
                    {displayStatus === 'Approved' && (
                      <Button
                        className="bg-slate-900 text-white"
                        onClick={() => handleTransition('finalize')}
                        disabled={acting || deductionStats.pendingConfirmations > 0 || deductionStats.validationErrors > 0}
                      >
                        <CheckCircle2 className="w-4 h-4 mr-1.5" /> Finalize
                      </Button>
                    )}
                    {displayStatus === 'Finalized' && (
                      <Button variant="outline" onClick={() => handleTransition('lock')} disabled={acting}>
                        <Lock className="w-4 h-4 mr-1.5" /> Lock
                      </Button>
                    )}
                    {['Finalized', 'Locked'].includes(displayStatus) && (
                      <Button className="bg-emerald-700 text-white" onClick={() => handleTransition('mark_paid')} disabled={acting}>
                        <Banknote className="w-4 h-4 mr-1.5" /> Mark Paid
                      </Button>
                    )}
                    {['draft', 'Validation Required', 'Rejected', 'Validated', 'Submitted for Approval'].includes(displayStatus) && (
                      <Button variant="destructive" onClick={() => handleTransition('cancel')} disabled={acting}>
                        <XCircle className="w-4 h-4 mr-1.5" /> Cancel Run
                      </Button>
                    )}
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Approval Audit Trail</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50 text-xs">
                    <TableHead>Timestamp</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>From Status</TableHead>
                    <TableHead>To Status</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Remarks</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {approvals.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-6 text-sm text-slate-500">
                        No approval events recorded for this run yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    approvals.map((a) => (
                      <TableRow key={a.id} className="text-xs">
                        <TableCell>{a.performed_at ? new Date(a.performed_at).toLocaleString() : '—'}</TableCell>
                        <TableCell className="font-semibold uppercase">{a.action}</TableCell>
                        <TableCell>{a.from_status || '—'}</TableCell>
                        <TableCell>
                          <Badge className={`border text-xs ${getStatusBadgeClass(a.to_status)}`}>{a.to_status}</Badge>
                        </TableCell>
                        <TableCell>{a.performed_by || '—'}</TableCell>
                        <TableCell>{a.actor_role || 'Authorized'}</TableCell>
                        <TableCell>{a.remarks || '-'}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 5: PAYSLIPS */}
      {activeTab === 'payslips' && (
        <PayslipsManager
          key={`ps_${selectedCompanyId}_${period}`}
          initialCompanyId={selectedCompanyId}
          initialPeriod={period}
          initialCompanies={companies}
          initialRunInfo={existingRun}
          initialRows={existingRows}
          initialApprovals={approvals}
          embedded
        />
      )}

      {/* TAB 3: DEDUCTIONS */}
      {activeTab === 'deductions' && (
        <DeductionsManager
          key={`ded_${selectedCompanyId}_${period}`}
          initialCompanyId={selectedCompanyId}
          initialPeriod={period}
          rows={activeRows}
          runStatus={displayStatus}
          embedded
          onDeductionSaved={handleRefreshPayroll}
        />
      )}

      {/* TAB 6: PAYROLL REPORTS */}
      {activeTab === 'reports' && (
        <PayrollReportsManager
          rows={activeRows}
          companyName={selectedCompanyName}
          period={period}
          runStatus={displayStatus}
          clientId={selectedCompanyId}
          clients={companies}
        />
      )}

      {/* Employee Calculation Breakdown Modal */}
      <Dialog open={empModalOpen} onOpenChange={setEmpModalOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {selectedEmpRow?.employeeName} ({selectedEmpRow?.employeeCode})
            </DialogTitle>
            <DialogDescription>
              {selectedEmpRow?.department} • {selectedEmpRow?.designation} • Period {selectedEmpRow?.period}
            </DialogDescription>
          </DialogHeader>
          {selectedEmpRow && (
            <div className="space-y-4 text-xs">
              {selectedEmpRow.validationStatus === 'Blocked' && (
                <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-800 font-medium flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Blocked: {selectedEmpRow.validationMessages.join(' • ') || 'Ineligible for payroll'}</span>
                </div>
              )}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 bg-slate-50 p-3 rounded-lg border">
                <div>
                  <div className="text-slate-500">Scheduled</div>
                  <div className="font-bold">{selectedEmpRow.scheduledWorkingDays}</div>
                </div>
                <div>
                  <div className="text-slate-500">Present</div>
                  <div className="font-bold">{selectedEmpRow.presentDays}</div>
                </div>
                <div>
                  <div className="text-slate-500">Absent</div>
                  <div className="font-bold">{selectedEmpRow.absentDays}</div>
                </div>
                <div>
                  <div className="text-slate-500">WO + Hol</div>
                  <div className="font-bold">{selectedEmpRow.weeklyOffs + selectedEmpRow.holidays}</div>
                </div>
                <div>
                  <div className="text-slate-500">Total Paid Days</div>
                  <div className="font-bold text-slate-900">{selectedEmpRow.payableDays}</div>
                </div>
                <div>
                  <div className="text-slate-500">Incentive Hrs</div>
                  <div className="font-bold">{selectedEmpRow.otHours}</div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border rounded-lg p-3 space-y-1.5">
                  <div className="font-semibold text-slate-900 border-b pb-1">Earned Salary (Single Source of Truth)</div>
                  {(() => {
                    const vis = new Set(getVisibleComponentCodesFromRows([selectedEmpRow]));
                    return (
                      <>
                        {vis.has('basic') && <div className="flex justify-between"><span>Earned Basic</span><span>{formatINR(selectedEmpRow.earnedBasic)}</span></div>}
                        {vis.has('da') && <div className="flex justify-between"><span>Earned DA</span><span>{formatINR(selectedEmpRow.earnedDa)}</span></div>}
                        {vis.has('hra') && <div className="flex justify-between"><span>Earned HRA</span><span>{formatINR(selectedEmpRow.earnedHra)}</span></div>}
                        {vis.has('variable_transport') && (
                          <>
                            <div className="flex justify-between text-slate-600"><span>Actual Variable Transport (Master)</span><span>{formatINR(selectedEmpRow.actualVariableTransport || 0)}</span></div>
                            <div className="flex justify-between"><span>Earned Variable Transport Allowance</span><span>{formatINR(selectedEmpRow.earnedVariableTransport || 0)}</span></div>
                          </>
                        )}
                        {vis.has('washing_allowance') && (
                          <>
                            <div className="flex justify-between text-slate-600"><span>Actual Washing Allowance (Master)</span><span>{formatINR(selectedEmpRow.actualWashingAllowance || 0)}</span></div>
                            <div className="flex justify-between"><span>Earned Washing Allowance</span><span>{formatINR(selectedEmpRow.earnedWashingAllowance || 0)}</span></div>
                          </>
                        )}
                        {vis.has('other_allowance') && <div className="flex justify-between"><span>Earned Other Allowance</span><span>{formatINR(selectedEmpRow.earnedOtherAllowance)}</span></div>}
                        {vis.has('el_wages') && <div className="flex justify-between"><span>Earned EL Wages</span><span>{formatINR(selectedEmpRow.earnedElWages)}</span></div>}
                        {vis.has('conveyance') && (
                          <>
                            <div className="flex justify-between text-slate-600"><span>Actual Conveyance (Master)</span><span>{formatINR(selectedEmpRow.actualConveyance || 0)}</span></div>
                            <div className="flex justify-between"><span>Earned Conveyance</span><span>{formatINR(selectedEmpRow.earnedConveyance || 0)}</span></div>
                          </>
                        )}
                      </>
                    );
                  })()}
                  <div className="flex justify-between"><span>Incentive Earnings</span><span>{formatINR(selectedEmpRow.incentiveEarnings)}</span></div>
                  <div className="flex justify-between"><span>Attendance Bonus</span><span>{formatINR(selectedEmpRow.attendanceBonus)}</span></div>
                  <div className="flex justify-between"><span>Bonus 8.33%</span><span>{formatINR(selectedEmpRow.bonus833)}</span></div>
                  <div className="flex justify-between font-bold border-t pt-1 text-slate-900">
                    <span>Total Earnings</span><span>{formatINR(selectedEmpRow.totalEarnings)}</span>
                  </div>
                </div>

                <div className="border rounded-lg p-3 space-y-1.5">
                  <div className="font-semibold text-slate-900 border-b pb-1">Deductions & Employer Cost</div>
                  <div className="flex justify-between"><span>Employee PF (12%)</span><span>{formatINR(selectedEmpRow.empPf)}</span></div>
                  <div className="flex justify-between"><span>Employee ESI (0.75%)</span><span>{formatINR(selectedEmpRow.empEsi)}</span></div>
                  <div className="flex justify-between"><span>Professional Tax</span><span>{formatINR(selectedEmpRow.professionalTax)}</span></div>
                  <div className="flex justify-between"><span>Canteen</span><span>{formatINR(selectedEmpRow.canteen)}</span></div>
                  <div className="flex justify-between">
                    <span>Manual (Unif/Adv/Room/LWF)</span>
                    <span>{formatINR(selectedEmpRow.uniform + selectedEmpRow.advance + selectedEmpRow.room + selectedEmpRow.lwf)}</span>
                  </div>
                  <div className="flex justify-between font-bold border-t pt-1 text-red-700">
                    <span>Total Deductions</span><span>{formatINR(selectedEmpRow.totalDeductions)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-emerald-700">
                    <span>Net Pay</span><span>{formatINR(selectedEmpRow.netPay)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 pt-1 border-t">
                    <span>Employer PF+ESI+LWF</span><span>{formatINR(selectedEmpRow.employerTotal)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Service Charge</span><span>{formatINR(selectedEmpRow.serviceCharge)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-slate-900">
                    <span>Total CTC</span><span>{formatINR(selectedEmpRow.totalCtc)}</span>
                  </div>
                </div>
              </div>

              {isDraftEditable && (
                <div className="border rounded-lg p-3 bg-slate-50 space-y-2">
                  <div className="font-semibold text-slate-900">Quick Edit Manual Deductions</div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div>
                      <label className="text-[11px] text-slate-600">Uniform</label>
                      <Input type="number" value={dedUniform} onChange={(e) => setDedUniform(e.target.value)} className="h-8 text-xs" />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-600">Advance</label>
                      <Input type="number" value={dedAdvance} onChange={(e) => setDedAdvance(e.target.value)} className="h-8 text-xs" />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-600">Room</label>
                      <Input type="number" value={dedRoom} onChange={(e) => setDedRoom(e.target.value)} className="h-8 text-xs" />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-600">Emp LWF</label>
                      <Input type="number" value={dedLwf} onChange={(e) => setDedLwf(e.target.value)} className="h-8 text-xs" />
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Input
                      placeholder="Reason for deduction update..."
                      value={dedReason}
                      onChange={(e) => setDedReason(e.target.value)}
                      className="h-8 text-xs"
                    />
                    <Button size="sm" onClick={handleSaveEmployeeDeduction} disabled={savingDed}>
                      {savingDed ? 'Saving...' : 'Save Deduction'}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Past Run Read-Only Snapshot Modal */}
      <Dialog open={snapshotModalOpen} onOpenChange={setSnapshotModalOpen}>
        <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Payroll Snapshot — {snapshotData?.run?.id}</DialogTitle>
            <DialogDescription>
              {snapshotData?.run?.client_name || snapshotData?.run?.company_name} • {snapshotData?.run?.payroll_period} • Status: {snapshotData?.run?.status}
            </DialogDescription>
          </DialogHeader>
          {snapshotData && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-4 gap-2 bg-slate-50 p-3 rounded border">
                <div>Employees: <strong>{snapshotData.run.employee_count}</strong></div>
                <div>Total Earnings: <strong>{formatINR(snapshotData.run.total_earned_gross_paise !== undefined ? snapshotData.run.total_earned_gross_paise / 100 : snapshotData.run.total_gross || 0)}</strong></div>
                <div>Total Net Pay: <strong className="text-emerald-700">{formatINR(snapshotData.run.total_net_payable_paise !== undefined ? snapshotData.run.total_net_payable_paise / 100 : snapshotData.run.total_net || 0)}</strong></div>
                <div>Total CTC: <strong>{formatINR(snapshotData.run.total_employer_cost_paise !== undefined ? snapshotData.run.total_employer_cost_paise / 100 : snapshotData.run.total_employer_cost || 0)}</strong></div>
              </div>
              <div className="max-h-96 overflow-y-auto border rounded">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50 text-xs">
                      <TableHead>Code</TableHead>
                      <TableHead>Employee</TableHead>
                      <TableHead className="text-right">Paid Days</TableHead>
                      <TableHead className="text-right">Earnings</TableHead>
                      <TableHead className="text-right">Deductions</TableHead>
                      <TableHead className="text-right">Net Pay</TableHead>
                      <TableHead className="text-right">Total CTC</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {snapshotData.rows.map((r) => (
                      <TableRow key={r.employeeId} className="text-xs">
                        <TableCell>{r.employeeCode}</TableCell>
                        <TableCell>{r.employeeName}</TableCell>
                        <TableCell className="text-right">{r.payableDays}</TableCell>
                        <TableCell className="text-right">{formatINR(r.totalEarnings)}</TableCell>
                        <TableCell className="text-right">{formatINR(r.totalDeductions)}</TableCell>
                        <TableCell className="text-right font-semibold text-emerald-700">{formatINR(r.netPay)}</TableCell>
                        <TableCell className="text-right">{formatINR(r.totalCtc)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
