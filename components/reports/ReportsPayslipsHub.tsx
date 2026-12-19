'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Building2,
  Calendar,
  CheckSquare,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  History,
  Printer,
  Search,
  ShieldAlert,
  Square,
  UserCheck,
  Users,
} from 'lucide-react';
import type { ClientCompany, Employee, PayslipRecord } from '@/lib/types/domain';
import type { ProcessedPayrollEmployeeRow } from '@/lib/payroll/payrollProcessingEngine';
import { formatINR } from '@/lib/salary/calculations';
import { mapRowToPayslip } from '@/components/payroll/PayslipsManager';
import { PayslipModal } from '@/components/payroll/PayslipModal';
import { PayslipPrintPortal, triggerPayslipPrint } from '@/components/payroll/PayslipPrintSheet';
import {
  buildCompletePayrollWorkbook,
  exportPayrollReportExcel,
  type PayrollReportType,
} from '@/lib/excel/payrollExport';

interface FinalizedRun {
  id: string;
  client_id: string | null;
  client_name?: string;
  payroll_period: string;
  period?: string;
  status: string;
  employee_count: number;
  total_earned_gross_paise: number;
  total_deductions_paise: number;
  total_net_payable_paise: number;
  total_employer_cost_paise: number;
  finalized_at?: string | null;
}

interface EmployeeSalaryHistoryRow {
  id: string;
  payroll_run_id: string;
  employee_id: string;
  employee_name: string;
  employee_code: string;
  period: string;
  run_status: string;
  run_client_id: string | null;
  client_name: string | null;
  finalized_at: string | null;
  present_days: number;
  absent_days: number;
  half_days: number;
  weekly_offs: number;
  holidays: number;
  paid_leaves: number;
  payable_days: number;
  ot_hours: number;
  fixed_gross_paise: number;
  earned_gross_paise: number;
  total_deductions_paise: number;
  net_payable_paise: number;
  employer_cost_paise: number;
  snapshot_json?: string;
}

const FINALIZED_STATUSES = new Set(['finalized', 'locked', 'paid']);

let cachedFinalizedRuns: { runs: FinalizedRun[]; timestamp: number } | null = null;
let inFlightFinalizedRunsPromise: Promise<FinalizedRun[]> | null = null;
const RUNS_CACHE_TTL_MS = 60000;

const MONTH_OPTIONS = [
  { value: 'all', label: 'All Months' },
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

function formatPeriodLabel(period: string): string {
  const [yr, mo] = String(period || '').split('-');
  const mObj = MONTH_OPTIONS.find((m) => m.value === mo);
  if (!yr || !mObj || mObj.value === 'all') return period;
  return `${mObj.label} ${yr}`;
}

function historyRowToProcessedRow(
  h: EmployeeSalaryHistoryRow,
  clientName: string,
  empMeta?: Employee
): ProcessedPayrollEmployeeRow {
  if (h.snapshot_json) {
    try {
      const parsed = JSON.parse(h.snapshot_json) as ProcessedPayrollEmployeeRow;
      if (parsed && parsed.employeeId) {
        return {
          ...parsed,
          clientName: parsed.clientName || clientName,
          period: parsed.period || h.period,
        };
      }
    } catch {
      // Fall back to column summary below
    }
  }
  const p = (paise: number) => Math.round(Number(paise || 0)) / 100;
  return {
    employeeId: h.employee_id,
    employeeCode: h.employee_code || empMeta?.employeeCode || '',
    employeeName: h.employee_name || empMeta?.name || '',
    clientId: h.run_client_id || empMeta?.currentClientId || '',
    clientName,
    department: empMeta?.department || '',
    designation: empMeta?.designation || '',
    structureId: null,
    period: h.period,
    scheduledWorkingDays: 26,
    presentDays: Number(h.present_days || 0),
    absentDays: Number(h.absent_days || 0),
    halfDays: Number(h.half_days || 0),
    weeklyOffs: Number(h.weekly_offs || 0),
    holidays: Number(h.holidays || 0),
    paidLeaves: Number(h.paid_leaves || 0),
    payableDays: Number(h.payable_days || 0),
    otHours: Number(h.ot_hours || 0),
    actualGross: p(h.fixed_gross_paise),
    earnedBasic: p(h.earned_gross_paise),
    earnedDa: 0,
    earnedBasicPlusDa: p(h.earned_gross_paise),
    earnedHra: 0,
    earnedOtherAllowance: 0,
    earnedElWages: 0,
    earnedConveyance: 0,
    incentiveEarnings: 0,
    attendanceBonus: 0,
    bonus833: 0,
    totalEarnings: p(h.earned_gross_paise),
    empPf: 0,
    empEsi: 0,
    professionalTax: 0,
    canteen: 0,
    uniform: 0,
    advance: 0,
    room: 0,
    lwf: 0,
    totalDeductions: p(h.total_deductions_paise),
    netPay: p(h.net_payable_paise),
    emprPf: 0,
    emprEsi: 0,
    emprLwf: 0,
    serviceCharge: 0,
    emprUniform: 0,
    employerTotal: 0,
    totalCtc: p(h.employer_cost_paise),
  } as ProcessedPayrollEmployeeRow;
}

export function ReportsPayslipsHub({
  clients,
  employees,
}: {
  clients: ClientCompany[];
  employees: Employee[];
}) {
  const [activeSubTab, setActiveSubTab] = useState('payslip-history');

  // Shared Finalized Runs list (loaded once, read-only)
  const [runs, setRuns] = useState<FinalizedRun[]>([]);
  const [runsLoading, setRunsLoading] = useState(true);
  const [runsError, setRunsError] = useState<string | null>(null);

  // Filters
  const [selectedClientId, setSelectedClientId] = useState<string>('all');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [empSearch, setEmpSearch] = useState<string>('');

  // Selected run snapshot for Payslip History & Registers
  const [selectedRunId, setSelectedRunId] = useState<string>('');
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [snapshotRun, setSnapshotRun] = useState<FinalizedRun | null>(null);
  const [snapshotRows, setSnapshotRows] = useState<ProcessedPayrollEmployeeRow[]>([]);
  const [snapshotApprovals, setSnapshotApprovals] = useState<any[]>([]);
  const [snapshotBankMap, setSnapshotBankMap] = useState<Record<string, string>>({});
  const [snapshotError, setSnapshotError] = useState<string | null>(null);

  // Selection for Bulk Payslip PDF
  const [selectedEmpIds, setSelectedEmpIds] = useState<Set<string>>(new Set());
  const [modalPayslip, setModalPayslip] = useState<PayslipRecord | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [bulkPrintingList, setBulkPrintingList] = useState<PayslipRecord[]>([]);

  // Employee Salary History state
  const [historyClientId, setHistoryClientId] = useState<string>('all');
  const [historyEmployeeId, setHistoryEmployeeId] = useState<string>('');
  const [historyRows, setHistoryRows] = useState<EmployeeSalaryHistoryRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  // Complete Workbook feedback
  const [wbDownloading, setWbDownloading] = useState(false);
  const [wbMessage, setWbMessage] = useState<string | null>(null);
  const [wbError, setWbError] = useState<string | null>(null);

  const clientMap = useMemo(() => {
    const m = new Map<string, ClientCompany>();
    for (const c of clients) m.set(c.id, c);
    return m;
  }, [clients]);

  const employeeMap = useMemo(() => {
    const m = new Map<string, Employee>();
    for (const e of employees) m.set(e.id, e);
    return m;
  }, [employees]);

  // Fetch all runs and filter to finalized/locked/paid only (deduplicated across Strict Mode mounts)
  useEffect(() => {
    let active = true;
    if (cachedFinalizedRuns && Date.now() - cachedFinalizedRuns.timestamp < RUNS_CACHE_TTL_MS) {
      setRuns(cachedFinalizedRuns.runs);
      if (cachedFinalizedRuns.runs.length > 0) {
        setSelectedRunId((prev) => prev || cachedFinalizedRuns!.runs[0].id);
      }
      setRunsLoading(false);
      return;
    }

    setRunsLoading(true);
    setRunsError(null);
    if (!inFlightFinalizedRunsPromise) {
      inFlightFinalizedRunsPromise = fetch('/api/v1/payroll/runs', { cache: 'no-store' })
        .then((res) => res.json())
        .then((data) => {
          if (!data?.ok) {
            throw new Error(data?.error || 'Failed to load payroll runs.');
          }
          const finalized = ((data.runs || []) as FinalizedRun[]).filter((r) =>
            FINALIZED_STATUSES.has(String(r.status || '').toLowerCase())
          );
          cachedFinalizedRuns = { runs: finalized, timestamp: Date.now() };
          return finalized;
        })
        .finally(() => {
          inFlightFinalizedRunsPromise = null;
        });
    }

    inFlightFinalizedRunsPromise
      .then((finalized) => {
        if (!active) return;
        setRuns(finalized);
        if (finalized.length > 0) {
          setSelectedRunId((prev) => prev || finalized[0].id);
        }
      })
      .catch((err) => {
        if (active) setRunsError(err?.message || 'Network error loading runs.');
      })
      .finally(() => {
        if (active) setRunsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const availableYears = useMemo(() => {
    const yrs = new Set<string>();
    for (const r of runs) {
      const y = String(r.payroll_period || r.period || '').split('-')[0];
      if (y) yrs.add(y);
    }
    return Array.from(yrs).sort((a, b) => b.localeCompare(a));
  }, [runs]);

  const filteredRuns = useMemo(() => {
    return runs.filter((r) => {
      if (selectedClientId !== 'all' && r.client_id !== selectedClientId) return false;
      const [yr, mo] = String(r.payroll_period || r.period || '').split('-');
      if (selectedYear !== 'all' && yr !== selectedYear) return false;
      if (selectedMonth !== 'all' && mo !== selectedMonth) return false;
      return true;
    });
  }, [runs, selectedClientId, selectedYear, selectedMonth]);

  // Keep selectedRunId synchronized with filteredRuns
  useEffect(() => {
    if (filteredRuns.length === 0) {
      setSelectedRunId('');
      setSnapshotRun(null);
      setSnapshotRows([]);
      return;
    }
    if (!filteredRuns.some((r) => r.id === selectedRunId)) {
      setSelectedRunId(filteredRuns[0].id);
    }
  }, [filteredRuns, selectedRunId]);

  // Fetch immutable snapshot rows whenever selectedRunId changes
  useEffect(() => {
    if (!selectedRunId) return;
    let active = true;
    setSnapshotLoading(true);
    setSnapshotError(null);
    setSelectedEmpIds(new Set());
    fetch(`/api/v1/payroll/process?runId=${encodeURIComponent(selectedRunId)}`, {
      cache: 'no-store',
    })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (!data?.ok) {
          setSnapshotError(data?.error || 'Failed to load payroll snapshot.');
          setSnapshotRun(null);
          setSnapshotRows([]);
          return;
        }
        setSnapshotRun(data.run || null);
        setSnapshotRows(data.rows || []);
        setSnapshotApprovals(data.approvals || []);
        setSnapshotBankMap(data.bankAccountsByEmployeeId || {});
      })
      .catch((err) => {
        if (active) setSnapshotError(err?.message || 'Error loading snapshot.');
      })
      .finally(() => {
        if (active) setSnapshotLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedRunId]);

  const filteredSnapshotRows = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return snapshotRows;
    return snapshotRows.filter(
      (r) =>
        r.employeeName.toLowerCase().includes(q) ||
        r.employeeCode.toLowerCase().includes(q) ||
        (r.department || '').toLowerCase().includes(q)
    );
  }, [snapshotRows, empSearch]);

  const selectedRunCompanyName = useMemo(() => {
    if (!snapshotRun?.client_id) return snapshotRows[0]?.clientName || 'Company';
    return clientMap.get(snapshotRun.client_id)?.name || snapshotRows[0]?.clientName || snapshotRun.client_id;
  }, [snapshotRun, clientMap, snapshotRows]);

  const statusLabel = useMemo(() => {
    if (!snapshotRun) return 'Finalized';
    const raw = snapshotApprovals[0]?.to_status || snapshotRun.status || 'finalized';
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }, [snapshotRun, snapshotApprovals]);

  // Employee Salary History dropdown & fetch
  const historyEmployeesList = useMemo(() => {
    const list =
      historyClientId === 'all'
        ? employees
        : employees.filter((e) => e.currentClientId === historyClientId);
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [employees, historyClientId]);

  useEffect(() => {
    if (historyEmployeesList.length > 0 && !historyEmployeesList.some((e) => e.id === historyEmployeeId)) {
      setHistoryEmployeeId(historyEmployeesList[0].id);
    } else if (historyEmployeesList.length === 0) {
      setHistoryEmployeeId('');
    }
  }, [historyEmployeesList, historyEmployeeId]);

  useEffect(() => {
    if (!historyEmployeeId) {
      setHistoryRows([]);
      return;
    }
    let active = true;
    setHistoryLoading(true);
    setHistoryError(null);
    const qs = new URLSearchParams({ employeeId: historyEmployeeId });
    if (historyClientId !== 'all') qs.set('clientId', historyClientId);
    fetch(`/api/v1/payroll/runs?${qs.toString()}`, { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (!data?.ok) {
          setHistoryError(data?.error || 'Failed to load employee salary history.');
          setHistoryRows([]);
          return;
        }
        setHistoryRows(data.history || []);
      })
      .catch((err) => {
        if (active) setHistoryError(err?.message || 'Network error loading history.');
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [historyEmployeeId, historyClientId]);

  // Handlers
  const openPayslip = useCallback(
    (row: ProcessedPayrollEmployeeRow, runId: string, runStatus: string, runStatusLabel: string) => {
      const empMeta = employeeMap.get(row.employeeId);
      const record = mapRowToPayslip(row, runId, runStatus, runStatusLabel, empMeta);
      setModalPayslip(record);
      setModalOpen(true);
    },
    [employeeMap]
  );

  const toggleEmpSelection = (empId: string) => {
    setSelectedEmpIds((prev) => {
      const next = new Set(prev);
      if (next.has(empId)) next.delete(empId);
      else next.add(empId);
      return next;
    });
  };

  const toggleAllSelection = () => {
    if (selectedEmpIds.size === filteredSnapshotRows.length) {
      setSelectedEmpIds(new Set());
    } else {
      setSelectedEmpIds(new Set(filteredSnapshotRows.map((r) => r.employeeId)));
    }
  };

  const handleBulkPdfDownload = () => {
    if (!snapshotRun || filteredSnapshotRows.length === 0) return;
    const targetRows =
      selectedEmpIds.size > 0
        ? filteredSnapshotRows.filter((r) => selectedEmpIds.has(r.employeeId))
        : filteredSnapshotRows;
    if (targetRows.length === 0) return;
    const records = targetRows.map((r) =>
      mapRowToPayslip(r, snapshotRun.id, snapshotRun.status, statusLabel, employeeMap.get(r.employeeId))
    );
    setBulkPrintingList(records);
    triggerPayslipPrint(() => setBulkPrintingList([]));
  };

  const handleSinglePdfDownload = (row: ProcessedPayrollEmployeeRow, runId: string, runStatus: string, label: string) => {
    const rec = mapRowToPayslip(row, runId, runStatus, label, employeeMap.get(row.employeeId));
    setBulkPrintingList([rec]);
    triggerPayslipPrint(() => setBulkPrintingList([]));
  };

  const handleExcelDownload = async (type: PayrollReportType) => {
    if (!snapshotRun || filteredSnapshotRows.length === 0) return;
    const runPeriod = snapshotRun.payroll_period || snapshotRun.period || '';
    const blob = await exportPayrollReportExcel({
      type,
      rows: filteredSnapshotRows,
      companyName: selectedRunCompanyName,
      period: runPeriod,
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedRunCompanyName.replace(/[^a-zA-Z0-9_-]/g, '_')}_${type}_${runPeriod}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCompleteWorkbook = async () => {
    if (!snapshotRun || snapshotRows.length === 0) return;
    const runPeriod = snapshotRun.payroll_period || snapshotRun.period || '';
    setWbDownloading(true);
    setWbMessage(null);
    setWbError(null);
    try {
      const enrichedRows = snapshotRows.map((r) => ({
        ...r,
        bankAccountNo: snapshotBankMap[r.employeeId] || '',
      }));
      const result = await buildCompletePayrollWorkbook({
        rows: enrichedRows,
        run: snapshotRun,
        companyName: selectedRunCompanyName,
        period: runPeriod,
        includeBankAccount: enrichedRows.some((r: any) => Boolean(r.bankAccountNo)),
      });
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.fileName;
      a.click();
      URL.revokeObjectURL(url);
      setWbMessage(
        `Downloaded ${result.fileName} (${result.reconciliation.employeeCount} employees, 8 sheets, snapshot-reconciled).`
      );
    } catch (err: any) {
      setWbError(err?.message || 'Failed to generate Complete Payroll Workbook.');
    } finally {
      setWbDownloading(false);
    }
  };

  // Register totals
  const registerTotals = useMemo(() => {
    const sum = (fn: (r: ProcessedPayrollEmployeeRow) => number) =>
      Math.round(filteredSnapshotRows.reduce((s, r) => s + Number(fn(r) || 0), 0) * 100) / 100;
    return {
      basicDa: sum((r) => r.earnedBasicPlusDa),
      otherEarn: sum((r) => r.earnedHra + r.earnedOtherAllowance + (r.earnedVariableTransport || 0) + (r.earnedWashingAllowance || 0)),
      el: sum((r) => r.earnedElWages),
      conveyance: sum((r) => r.earnedConveyance || 0),
      incentive: sum((r) => r.incentiveEarnings),
      attBonus: sum((r) => r.attendanceBonus),
      gross: sum((r) => r.totalEarnings),
      empPf: sum((r) => r.empPf),
      empEsi: sum((r) => r.empEsi),
      pt: sum((r) => r.professionalTax),
      lwf: sum((r) => r.lwf),
      otherDed: sum((r) => r.canteen + r.uniform + r.advance + r.room + r.lwf),
      otherNonStatDed: sum((r) => r.canteen + r.uniform + r.advance + r.room),
      totalDed: sum((r) => r.totalDeductions),
      netPay: sum((r) => r.netPay),
      emprPf: sum((r) => r.emprPf),
      emprEsi: sum((r) => r.emprEsi),
      emprLwf: sum((r) => r.emprLwf),
      svcCharge: sum((r) => r.serviceCharge),
      emprUniform: sum((r) => r.emprUniform),
      emprTotal: sum((r) => r.employerTotal),
      totalCtc: sum((r) => r.totalCtc),
    };
  }, [filteredSnapshotRows]);

  const sharedFilterBar = (
    <div className="flex flex-wrap items-end gap-3 p-3.5 rounded-lg border border-slate-200 bg-white shadow-sm">
      <div className="space-y-1 min-w-[190px]">
        <label className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
          <Building2 className="h-3 w-3" /> Company
        </label>
        <Select value={selectedClientId} onValueChange={setSelectedClientId}>
          <SelectTrigger className="h-8 text-xs">
            <SelectValue placeholder="All Companies" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all" className="text-xs">All Companies</SelectItem>
            {clients.map((c) => (
              <SelectItem key={c.id} value={c.id} className="text-xs">
                {c.name} ({c.code})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1 min-w-[110px]">
        <label className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
          <Calendar className="h-3 w-3" /> Year
        </label>
        <Select value={selectedYear} onValueChange={setSelectedYear}>
          <SelectTrigger className="h-8 text-xs">
            <SelectValue placeholder="All Years" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all" className="text-xs">All Years</SelectItem>
            {availableYears.map((y) => (
              <SelectItem key={y} value={y} className="text-xs">{y}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1 min-w-[130px]">
        <label className="text-[11px] font-semibold text-slate-600">Month</label>
        <Select value={selectedMonth} onValueChange={setSelectedMonth}>
          <SelectTrigger className="h-8 text-xs">
            <SelectValue placeholder="All Months" />
          </SelectTrigger>
          <SelectContent>
            {MONTH_OPTIONS.map((m) => (
              <SelectItem key={m.value} value={m.value} className="text-xs">{m.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1 min-w-[230px]">
        <label className="text-[11px] font-semibold text-slate-600">Finalized Payroll Run</label>
        <Select value={selectedRunId} onValueChange={setSelectedRunId} disabled={filteredRuns.length === 0}>
          <SelectTrigger className="h-8 text-xs">
            <SelectValue placeholder={filteredRuns.length === 0 ? 'No finalized runs' : 'Select Run'} />
          </SelectTrigger>
          <SelectContent>
            {filteredRuns.map((r) => {
              const cName = r.client_name || (r.client_id ? clientMap.get(r.client_id)?.name || r.client_id : 'All');
              const pStr = r.payroll_period || r.period || '';
              return (
                <SelectItem key={r.id} value={r.id} className="text-xs">
                  {cName} • {pStr} ({r.status})
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1 flex-1 min-w-[200px]">
        <label className="text-[11px] font-semibold text-slate-600">Search Employee</label>
        <div className="relative">
          <Search className="h-3.5 w-3.5 absolute left-2.5 top-2 text-slate-400" />
          <Input
            value={empSearch}
            onChange={(e) => setEmpSearch(e.target.value)}
            placeholder="Code, name, or department..."
            className="h-8 pl-8 text-xs"
          />
        </div>
      </div>

      {snapshotRun && (
        <div className="flex items-center gap-2 pb-0.5">
          <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[11px]">
            Immutable Snapshot • {statusLabel}
          </Badge>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5">
        <div>
          <h2 className="text-sm font-semibold text-[#14263F]">
            Historical Payslips &amp; Statutory Payroll Reports
          </h2>
          <p className="text-xs text-slate-500">
            Read-only reporting from finalized, locked, and paid payroll snapshots. Never recalculates salary.
          </p>
        </div>
        <Badge variant="outline" className="bg-white text-slate-700 border-slate-300 text-xs">
          {runsLoading ? 'Loading runs...' : `${runs.length} Finalized Snapshot(s)`}
        </Badge>
      </div>

      {runsError && (
        <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
          {runsError}
        </div>
      )}

      <Tabs value={activeSubTab} onValueChange={setActiveSubTab} className="space-y-4">
        <TabsList className="bg-white border border-slate-200 p-1 h-auto flex flex-wrap gap-1 justify-start">
          <TabsTrigger value="payslip-history" className="text-xs px-3 py-1.5 gap-1.5">
            <FileText className="h-3.5 w-3.5" /> Payslip History
          </TabsTrigger>
          <TabsTrigger value="employee-history" className="text-xs px-3 py-1.5 gap-1.5">
            <History className="h-3.5 w-3.5" /> Employee Salary History
          </TabsTrigger>
          <TabsTrigger value="salary-register" className="text-xs px-3 py-1.5 gap-1.5">
            <FileSpreadsheet className="h-3.5 w-3.5" /> Monthly Salary Register
          </TabsTrigger>
          <TabsTrigger value="company-summary" className="text-xs px-3 py-1.5 gap-1.5">
            <Building2 className="h-3.5 w-3.5" /> Company-wise Summary
          </TabsTrigger>
          <TabsTrigger value="deduction-register" className="text-xs px-3 py-1.5 gap-1.5">
            <ShieldAlert className="h-3.5 w-3.5" /> Deduction &amp; Statutory
          </TabsTrigger>
          <TabsTrigger value="attendance-payroll" className="text-xs px-3 py-1.5 gap-1.5">
            <UserCheck className="h-3.5 w-3.5" /> Attendance &amp; Payroll Register
          </TabsTrigger>
        </TabsList>

        {/* 1. PAYSLIP HISTORY */}
        <TabsContent value="payslip-history" className="space-y-4 m-0">
          {sharedFilterBar}
          <Card>
            <CardHeader className="pb-2 flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm text-[#14263F]">
                  Payslip History {snapshotRun ? `— ${selectedRunCompanyName} (${formatPeriodLabel(snapshotRun.payroll_period || snapshotRun.period || '')})` : ''}
                </CardTitle>
                <p className="text-xs text-slate-500">
                  View or download individual and bulk employee payslips from finalized snapshots. Employer contributions are excluded.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1.5"
                  onClick={handleBulkPdfDownload}
                  disabled={!snapshotRun || filteredSnapshotRows.length === 0}
                >
                  <Printer className="h-3.5 w-3.5" />
                  {selectedEmpIds.size > 0
                    ? `Download Selected PDF (${selectedEmpIds.size})`
                    : `Bulk Download PDF (${filteredSnapshotRows.length})`}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {snapshotLoading ? (
                <div className="p-6 text-center text-xs text-slate-500">Loading finalized snapshot...</div>
              ) : snapshotError ? (
                <div className="p-4 text-xs text-red-600">{snapshotError}</div>
              ) : filteredSnapshotRows.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No finalized payslip records match the current filters.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[520px]">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-y sticky top-0 z-10">
                      <tr className="text-left text-slate-600">
                        <th className="py-2.5 px-3 w-8">
                          <button
                            type="button"
                            onClick={toggleAllSelection}
                            className="text-slate-500 hover:text-slate-900"
                            title="Select / Deselect All"
                          >
                            {selectedEmpIds.size === filteredSnapshotRows.length && filteredSnapshotRows.length > 0 ? (
                              <CheckSquare className="h-4 w-4 text-[#14263F]" />
                            ) : (
                              <Square className="h-4 w-4" />
                            )}
                          </button>
                        </th>
                        <th className="py-2.5 px-3">Emp Code</th>
                        <th className="py-2.5 px-3">Employee Name</th>
                        <th className="py-2.5 px-3">Company</th>
                        <th className="py-2.5 px-3">Period</th>
                        <th className="py-2.5 px-3 text-right">Net Payable</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredSnapshotRows.map((r) => {
                        const checked = selectedEmpIds.has(r.employeeId);
                        return (
                          <tr key={r.employeeId} className="hover:bg-slate-50/70">
                            <td className="py-2 px-3">
                              <button
                                type="button"
                                onClick={() => toggleEmpSelection(r.employeeId)}
                                className="text-slate-500 hover:text-slate-900"
                              >
                                {checked ? (
                                  <CheckSquare className="h-4 w-4 text-[#14263F]" />
                                ) : (
                                  <Square className="h-4 w-4" />
                                )}
                              </button>
                            </td>
                            <td className="py-2 px-3 font-mono text-slate-700">{r.employeeCode}</td>
                            <td className="py-2 px-3 font-medium text-slate-900">{r.employeeName}</td>
                            <td className="py-2 px-3 text-slate-600">{r.clientName || selectedRunCompanyName}</td>
                            <td className="py-2 px-3 text-slate-600">{r.period}</td>
                            <td className="py-2 px-3 text-right font-semibold text-emerald-700">
                              {formatINR(r.netPay)}
                            </td>
                            <td className="py-2 px-3">
                              <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]">
                                {statusLabel}
                              </Badge>
                            </td>
                            <td className="py-2 px-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2 text-[11px] gap-1"
                                  onClick={() => openPayslip(r, snapshotRun!.id, snapshotRun!.status, statusLabel)}
                                >
                                  <Eye className="h-3 w-3" /> View
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  className="h-7 px-2 text-[11px] gap-1"
                                  onClick={() =>
                                    handleSinglePdfDownload(r, snapshotRun!.id, snapshotRun!.status, statusLabel)
                                  }
                                >
                                  <Download className="h-3 w-3" /> PDF
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 2. EMPLOYEE SALARY HISTORY */}
        <TabsContent value="employee-history" className="space-y-4 m-0">
          <div className="flex flex-wrap items-end gap-3 p-3.5 rounded-lg border border-slate-200 bg-white shadow-sm">
            <div className="space-y-1 min-w-[210px]">
              <label className="text-[11px] font-semibold text-slate-600">Company</label>
              <Select value={historyClientId} onValueChange={setHistoryClientId}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder="All Companies" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs">All Companies</SelectItem>
                  {clients.map((c) => (
                    <SelectItem key={c.id} value={c.id} className="text-xs">
                      {c.name} ({c.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1 min-w-[280px] flex-1">
              <label className="text-[11px] font-semibold text-slate-600">Employee</label>
              <Select
                value={historyEmployeeId}
                onValueChange={setHistoryEmployeeId}
                disabled={historyEmployeesList.length === 0}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder="Select Employee" />
                </SelectTrigger>
                <SelectContent>
                  {historyEmployeesList.map((e) => (
                    <SelectItem key={e.id} value={e.id} className="text-xs">
                      {e.employeeCode} — {e.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-[#14263F]">
                Employee Salary History
              </CardTitle>
              <p className="text-xs text-slate-500">
                Finalized monthly salary records for the selected employee across payroll periods.
              </p>
            </CardHeader>
            <CardContent className="p-0">
              {historyLoading ? (
                <div className="p-6 text-center text-xs text-slate-500">Loading employee salary history...</div>
              ) : historyError ? (
                <div className="p-4 text-xs text-red-600">{historyError}</div>
              ) : historyRows.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No finalized payroll snapshots found for this employee.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-y">
                      <tr className="text-left text-slate-600">
                        <th className="py-2.5 px-3">Payroll Period</th>
                        <th className="py-2.5 px-3">Company</th>
                        <th className="py-2.5 px-3 text-right">Payable Days</th>
                        <th className="py-2.5 px-3 text-right">Gross Earnings</th>
                        <th className="py-2.5 px-3 text-right">Employee Deductions</th>
                        <th className="py-2.5 px-3 text-right">Net Payable</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right">Payslip</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {historyRows.map((h) => {
                        const empMeta = employeeMap.get(h.employee_id);
                        const cName =
                          (h.run_client_id && clientMap.get(h.run_client_id)?.name) ||
                          (empMeta?.currentClientId && clientMap.get(empMeta.currentClientId)?.name) ||
                          'Company';
                        const processed = historyRowToProcessedRow(h, cName, empMeta);
                        const lbl = h.run_status.charAt(0).toUpperCase() + h.run_status.slice(1);
                        return (
                          <tr key={h.id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-3 font-medium text-slate-900">
                              {formatPeriodLabel(h.period)} ({h.period})
                            </td>
                            <td className="py-2.5 px-3 text-slate-600">{cName}</td>
                            <td className="py-2.5 px-3 text-right">{h.payable_days}</td>
                            <td className="py-2.5 px-3 text-right font-medium">
                              {formatINR(processed.totalEarnings)}
                            </td>
                            <td className="py-2.5 px-3 text-right text-rose-700">
                              {formatINR(processed.totalDeductions)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-semibold text-emerald-700">
                              {formatINR(processed.netPay)}
                            </td>
                            <td className="py-2.5 px-3">
                              <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]">
                                {lbl}
                              </Badge>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2 text-[11px] gap-1"
                                  onClick={() => openPayslip(processed, h.payroll_run_id, h.run_status, lbl)}
                                >
                                  <Eye className="h-3 w-3" /> View
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  className="h-7 px-2 text-[11px] gap-1"
                                  onClick={() =>
                                    handleSinglePdfDownload(processed, h.payroll_run_id, h.run_status, lbl)
                                  }
                                >
                                  <Download className="h-3 w-3" /> PDF
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 3. MONTHLY SALARY REGISTER */}
        <TabsContent value="salary-register" className="space-y-4 m-0">
          {sharedFilterBar}
          <Card>
            <CardHeader className="pb-2 flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm text-[#14263F]">
                  Monthly Salary Register {snapshotRun ? `— ${selectedRunCompanyName} (${snapshotRun.payroll_period || snapshotRun.period || ''})` : ''}
                </CardTitle>
                <p className="text-xs text-slate-500">
                  Employee-wise earnings, statutory deductions, other deductions, and net payable from finalized snapshot.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1.5"
                  onClick={() => handleExcelDownload('salary_register')}
                  disabled={!snapshotRun || filteredSnapshotRows.length === 0}
                >
                  <Download className="h-3.5 w-3.5" /> Export Excel
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1.5"
                  onClick={() => window.print()}
                  disabled={!snapshotRun || filteredSnapshotRows.length === 0}
                >
                  <Printer className="h-3.5 w-3.5" /> Print / PDF
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {filteredSnapshotRows.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">No finalized salary register records.</div>
              ) : (
                <div className="overflow-x-auto max-h-[540px]">
                  <table className="w-full text-[11px] whitespace-nowrap">
                    <thead className="bg-slate-50 border-y sticky top-0 z-10">
                      <tr className="text-left text-slate-600">
                        <th className="py-2 px-2.5">Code</th>
                        <th className="py-2 px-2.5">Name</th>
                        <th className="py-2 px-2.5">Department</th>
                        <th className="py-2 px-2.5">Designation</th>
                        <th className="py-2 px-2.5 text-right">Basic+DA</th>
                        <th className="py-2 px-2.5 text-right">Other Earn</th>
                        <th className="py-2 px-2.5 text-right">EL</th>
                        <th className="py-2 px-2.5 text-right">Conv.</th>
                        <th className="py-2 px-2.5 text-right">Incentive</th>
                        <th className="py-2 px-2.5 text-right">Att Bonus</th>
                        <th className="py-2 px-2.5 text-right font-semibold">Gross Earn</th>
                        <th className="py-2 px-2.5 text-right">Emp PF</th>
                        <th className="py-2 px-2.5 text-right">Emp ESI</th>
                        <th className="py-2 px-2.5 text-right">PT</th>
                        <th className="py-2 px-2.5 text-right">Other Ded</th>
                        <th className="py-2 px-2.5 text-right font-semibold">Total Ded</th>
                        <th className="py-2 px-2.5 text-right font-semibold text-emerald-700">Net Payable</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredSnapshotRows.map((r) => {
                        const otherEarn = r.earnedHra + r.earnedOtherAllowance + (r.earnedVariableTransport || 0) + (r.earnedWashingAllowance || 0);
                        const otherDed = r.canteen + r.uniform + r.advance + r.room + r.lwf;
                        return (
                          <tr key={r.employeeId} className="hover:bg-slate-50/70">
                            <td className="py-1.5 px-2.5 font-mono">{r.employeeCode}</td>
                            <td className="py-1.5 px-2.5 font-medium">{r.employeeName}</td>
                            <td className="py-1.5 px-2.5 text-slate-600">{r.department}</td>
                            <td className="py-1.5 px-2.5 text-slate-600">{r.designation}</td>
                            <td className="py-1.5 px-2.5 text-right">{formatINR(r.earnedBasicPlusDa)}</td>
                            <td className="py-1.5 px-2.5 text-right">{formatINR(otherEarn)}</td>
                            <td className="py-1.5 px-2.5 text-right">{formatINR(r.earnedElWages)}</td>
                            <td className="py-1.5 px-2.5 text-right">{formatINR(r.earnedConveyance || 0)}</td>
                            <td className="py-1.5 px-2.5 text-right">{formatINR(r.incentiveEarnings)}</td>
                            <td className="py-1.5 px-2.5 text-right">{formatINR(r.attendanceBonus)}</td>
                            <td className="py-1.5 px-2.5 text-right font-semibold">{formatINR(r.totalEarnings)}</td>
                            <td className="py-1.5 px-2.5 text-right">{formatINR(r.empPf)}</td>
                            <td className="py-1.5 px-2.5 text-right">{formatINR(r.empEsi)}</td>
                            <td className="py-1.5 px-2.5 text-right">{formatINR(r.professionalTax)}</td>
                            <td className="py-1.5 px-2.5 text-right">{formatINR(otherDed)}</td>
                            <td className="py-1.5 px-2.5 text-right font-semibold text-rose-700">{formatINR(r.totalDeductions)}</td>
                            <td className="py-1.5 px-2.5 text-right font-semibold text-emerald-700">{formatINR(r.netPay)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-slate-100 border-t-2 font-semibold text-slate-900">
                      <tr>
                        <td className="py-2 px-2.5" colSpan={4}>TOTAL ({filteredSnapshotRows.length} employees)</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.basicDa)}</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.otherEarn)}</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.el)}</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.conveyance)}</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.incentive)}</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.attBonus)}</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.gross)}</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.empPf)}</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.empEsi)}</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.pt)}</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.otherDed)}</td>
                        <td className="py-2 px-2.5 text-right text-rose-700">{formatINR(registerTotals.totalDed)}</td>
                        <td className="py-2 px-2.5 text-right text-emerald-700">{formatINR(registerTotals.netPay)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 4. COMPANY-WISE PAYROLL SUMMARY */}
        <TabsContent value="company-summary" className="space-y-4 m-0">
          {sharedFilterBar}
          <Card>
            <CardHeader className="pb-2 flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm text-[#14263F]">Company-wise Payroll Summary</CardTitle>
                <p className="text-xs text-slate-500">
                  Finalized payroll run totals per company and period.
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs gap-1.5"
                onClick={() => handleExcelDownload('company_summary')}
                disabled={!snapshotRun || filteredSnapshotRows.length === 0}
              >
                <Download className="h-3.5 w-3.5" /> Export Selected Run Excel
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {filteredRuns.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">No finalized runs match filters.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-y">
                      <tr className="text-left text-slate-600">
                        <th className="py-2.5 px-3">Company</th>
                        <th className="py-2.5 px-3">Period</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right">Eligible Employees</th>
                        <th className="py-2.5 px-3 text-right">Total Gross Earnings</th>
                        <th className="py-2.5 px-3 text-right">Total Employee Deductions</th>
                        <th className="py-2.5 px-3 text-right">Total Net Payable</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredRuns.map((r) => {
                        const cName = r.client_name || (r.client_id ? clientMap.get(r.client_id)?.name || r.client_id : 'Company');
                        const pStr = r.payroll_period || r.period || '';
                        return (
                          <tr key={r.id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-3 font-medium text-slate-900">{cName}</td>
                            <td className="py-2.5 px-3">{formatPeriodLabel(pStr)} ({pStr})</td>
                            <td className="py-2.5 px-3">
                              <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] capitalize">
                                {r.status}
                              </Badge>
                            </td>
                            <td className="py-2.5 px-3 text-right font-medium">{r.employee_count}</td>
                            <td className="py-2.5 px-3 text-right">{formatINR(r.total_earned_gross_paise / 100)}</td>
                            <td className="py-2.5 px-3 text-right text-rose-700">{formatINR(r.total_deductions_paise / 100)}</td>
                            <td className="py-2.5 px-3 text-right font-semibold text-emerald-700">
                              {formatINR(r.total_net_payable_paise / 100)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Separate Internal-Only Employer Cost Section */}
          <Card className="border-amber-200 bg-amber-50/30">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-[#14263F] flex items-center gap-2">
                <Users className="h-4 w-4 text-amber-700" />
                Internal Employer Cost &amp; Contributions (Not Shown on Employee Payslips)
              </CardTitle>
              <p className="text-xs text-slate-600">
                Employer-side statutory contributions and total employer cost for selected run:{' '}
                <strong>{selectedRunCompanyName}</strong> ({snapshotRun?.payroll_period || snapshotRun?.period || '—'}).
              </p>
            </CardHeader>
            <CardContent>
              {!snapshotRun ? (
                <p className="text-xs text-slate-500">Select a finalized run above to view employer cost breakdown.</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                  <div className="p-2.5 bg-white rounded border border-amber-200/70">
                    <div className="text-[11px] text-slate-500">Employer PF (13%)</div>
                    <div className="text-sm font-semibold text-slate-900">{formatINR(registerTotals.emprPf)}</div>
                  </div>
                  <div className="p-2.5 bg-white rounded border border-amber-200/70">
                    <div className="text-[11px] text-slate-500">Employer ESI (3.25%)</div>
                    <div className="text-sm font-semibold text-slate-900">{formatINR(registerTotals.emprEsi)}</div>
                  </div>
                  <div className="p-2.5 bg-white rounded border border-amber-200/70">
                    <div className="text-[11px] text-slate-500">Employer LWF</div>
                    <div className="text-sm font-semibold text-slate-900">{formatINR(registerTotals.emprLwf)}</div>
                  </div>
                  <div className="p-2.5 bg-white rounded border border-amber-200/70">
                    <div className="text-[11px] text-slate-500">Service Charge</div>
                    <div className="text-sm font-semibold text-slate-900">{formatINR(registerTotals.svcCharge)}</div>
                  </div>
                  <div className="p-2.5 bg-white rounded border border-amber-200/70">
                    <div className="text-[11px] text-slate-500">Employer Uniform</div>
                    <div className="text-sm font-semibold text-slate-900">{formatINR(registerTotals.emprUniform)}</div>
                  </div>
                  <div className="p-2.5 bg-white rounded border border-amber-200/70">
                    <div className="text-[11px] text-slate-500">Total Employer Contrib</div>
                    <div className="text-sm font-semibold text-amber-800">{formatINR(registerTotals.emprTotal)}</div>
                  </div>
                  <div className="p-2.5 bg-white rounded border border-amber-300">
                    <div className="text-[11px] text-slate-600 font-medium">Total Employer Cost (CTC)</div>
                    <div className="text-sm font-bold text-[#14263F]">{formatINR(registerTotals.totalCtc)}</div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 5. DEDUCTION & STATUTORY REGISTER */}
        <TabsContent value="deduction-register" className="space-y-4 m-0">
          {sharedFilterBar}
          <Card>
            <CardHeader className="pb-2 flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm text-[#14263F]">
                  Deduction &amp; Statutory Register
                </CardTitle>
                <p className="text-xs text-slate-500">
                  Separates employee-side deductions (PF, ESI, PT, LWF, Other) from internal employer-side contributions.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button size="sm" variant="outline" className="h-7 text-[11px] gap-1" onClick={() => handleExcelDownload('deductions')} disabled={!snapshotRun || filteredSnapshotRows.length === 0}>
                  <Download className="h-3 w-3" /> Deductions Excel
                </Button>
                <Button size="sm" variant="outline" className="h-7 text-[11px] gap-1" onClick={() => handleExcelDownload('pf')} disabled={!snapshotRun || filteredSnapshotRows.length === 0}>
                  <Download className="h-3 w-3" /> PF
                </Button>
                <Button size="sm" variant="outline" className="h-7 text-[11px] gap-1" onClick={() => handleExcelDownload('esi')} disabled={!snapshotRun || filteredSnapshotRows.length === 0}>
                  <Download className="h-3 w-3" /> ESI
                </Button>
                <Button size="sm" variant="outline" className="h-7 text-[11px] gap-1" onClick={() => handleExcelDownload('pt')} disabled={!snapshotRun || filteredSnapshotRows.length === 0}>
                  <Download className="h-3 w-3" /> PT
                </Button>
                <Button size="sm" variant="outline" className="h-7 text-[11px] gap-1" onClick={() => handleExcelDownload('employer_contribution')} disabled={!snapshotRun || filteredSnapshotRows.length === 0}>
                  <Download className="h-3 w-3" /> Employer Cost
                </Button>
                <Button size="sm" variant="outline" className="h-7 text-[11px] gap-1" onClick={() => window.print()} disabled={!snapshotRun || filteredSnapshotRows.length === 0}>
                  <Printer className="h-3 w-3" /> Print / PDF
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {filteredSnapshotRows.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">No statutory records found.</div>
              ) : (
                <div className="overflow-x-auto max-h-[540px]">
                  <table className="w-full text-[11px] whitespace-nowrap">
                    <thead className="bg-slate-50 border-y sticky top-0 z-10">
                      <tr className="text-left text-slate-600">
                        <th className="py-2 px-2.5" rowSpan={2}>Code</th>
                        <th className="py-2 px-2.5" rowSpan={2}>Employee</th>
                        <th className="py-1 px-2.5 text-center bg-rose-50/70 text-rose-800 border-x" colSpan={6}>
                          Employee Deductions
                        </th>
                        <th className="py-1 px-2.5 text-center bg-amber-50/70 text-amber-900" colSpan={5}>
                          Employer Contributions (Internal)
                        </th>
                      </tr>
                      <tr className="text-right text-slate-600">
                        <th className="py-1.5 px-2.5 bg-rose-50/40 border-l">Emp PF</th>
                        <th className="py-1.5 px-2.5 bg-rose-50/40">Emp ESI</th>
                        <th className="py-1.5 px-2.5 bg-rose-50/40">PT</th>
                        <th className="py-1.5 px-2.5 bg-rose-50/40">LWF</th>
                        <th className="py-1.5 px-2.5 bg-rose-50/40">Other</th>
                        <th className="py-1.5 px-2.5 bg-rose-50/40 font-semibold border-r">Total Emp Ded</th>
                        <th className="py-1.5 px-2.5 bg-amber-50/40">Empr PF</th>
                        <th className="py-1.5 px-2.5 bg-amber-50/40">Empr ESI</th>
                        <th className="py-1.5 px-2.5 bg-amber-50/40">Empr LWF</th>
                        <th className="py-1.5 px-2.5 bg-amber-50/40">Svc/Uniform</th>
                        <th className="py-1.5 px-2.5 bg-amber-50/40 font-semibold">Total Empr Cost</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredSnapshotRows.map((r) => {
                        const otherEmp = r.canteen + r.uniform + r.advance + r.room;
                        const otherEmpr = r.serviceCharge + r.emprUniform;
                        return (
                          <tr key={r.employeeId} className="hover:bg-slate-50/70">
                            <td className="py-1.5 px-2.5 font-mono">{r.employeeCode}</td>
                            <td className="py-1.5 px-2.5 font-medium">{r.employeeName}</td>
                            <td className="py-1.5 px-2.5 text-right border-l">{formatINR(r.empPf)}</td>
                            <td className="py-1.5 px-2.5 text-right">{formatINR(r.empEsi)}</td>
                            <td className="py-1.5 px-2.5 text-right">{formatINR(r.professionalTax)}</td>
                            <td className="py-1.5 px-2.5 text-right">{formatINR(r.lwf)}</td>
                            <td className="py-1.5 px-2.5 text-right">{formatINR(otherEmp)}</td>
                            <td className="py-1.5 px-2.5 text-right font-semibold text-rose-700 border-r">{formatINR(r.totalDeductions)}</td>
                            <td className="py-1.5 px-2.5 text-right">{formatINR(r.emprPf)}</td>
                            <td className="py-1.5 px-2.5 text-right">{formatINR(r.emprEsi)}</td>
                            <td className="py-1.5 px-2.5 text-right">{formatINR(r.emprLwf)}</td>
                            <td className="py-1.5 px-2.5 text-right">{formatINR(otherEmpr)}</td>
                            <td className="py-1.5 px-2.5 text-right font-semibold text-amber-900">{formatINR(r.totalCtc)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-slate-100 border-t-2 font-semibold text-slate-900">
                      <tr>
                        <td className="py-2 px-2.5" colSpan={2}>TOTAL</td>
                        <td className="py-2 px-2.5 text-right border-l">{formatINR(registerTotals.empPf)}</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.empEsi)}</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.pt)}</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.lwf)}</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.otherNonStatDed)}</td>
                        <td className="py-2 px-2.5 text-right text-rose-700 border-r">{formatINR(registerTotals.totalDed)}</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.emprPf)}</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.emprEsi)}</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.emprLwf)}</td>
                        <td className="py-2 px-2.5 text-right">{formatINR(registerTotals.svcCharge + registerTotals.emprUniform)}</td>
                        <td className="py-2 px-2.5 text-right text-amber-900">{formatINR(registerTotals.totalCtc)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 6. ATTENDANCE & PAYROLL REGISTER */}
        <TabsContent value="attendance-payroll" className="space-y-4 m-0">
          {sharedFilterBar}

          <Card className="border-emerald-200 bg-emerald-50/40 shadow-sm">
            <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#14263F] flex items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                  Complete Payroll Workbook (8-Sheet Reconciled Snapshot)
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Exports the full attendance, earnings, employee deductions, net pay, and employer cost workbook directly from the finalized snapshot.
                </p>
                {wbMessage && <p className="text-xs text-emerald-700 font-medium mt-1">{wbMessage}</p>}
                {wbError && <p className="text-xs text-red-600 font-medium mt-1">{wbError}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1.5 bg-white"
                  onClick={() => handleExcelDownload('attendance_register')}
                  disabled={!snapshotRun || filteredSnapshotRows.length === 0}
                >
                  <Download className="h-3.5 w-3.5" /> Attendance Register
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1.5 bg-white"
                  onClick={() => handleExcelDownload('payroll_register')}
                  disabled={!snapshotRun || filteredSnapshotRows.length === 0}
                >
                  <Download className="h-3.5 w-3.5" /> Payroll Register
                </Button>
                <Button
                  size="sm"
                  className="h-8 text-xs gap-1.5 bg-[#14263F] hover:bg-[#1d3557] text-white"
                  onClick={handleCompleteWorkbook}
                  disabled={!snapshotRun || snapshotRows.length === 0 || wbDownloading}
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  {wbDownloading ? 'Generating...' : 'Download Complete Workbook'}
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-[#14263F]">
                Attendance &amp; Payroll Register {snapshotRun ? `— ${selectedRunCompanyName} (${snapshotRun.payroll_period || snapshotRun.period || ''})` : ''}
              </CardTitle>
              <p className="text-xs text-slate-500">
                Exact attendance counts (Present, Half Day, Absent, Weekly Off, Holidays, Payable Days, OT Hours) and finalized payroll figures.
              </p>
            </CardHeader>
            <CardContent className="p-0">
              {filteredSnapshotRows.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">No attendance &amp; payroll records found.</div>
              ) : (
                <div className="overflow-x-auto max-h-[520px]">
                  <table className="w-full text-[11px] whitespace-nowrap">
                    <thead className="bg-slate-50 border-y sticky top-0 z-10">
                      <tr className="text-left text-slate-600">
                        <th className="py-2 px-2.5">Code</th>
                        <th className="py-2 px-2.5">Employee</th>
                        <th className="py-2 px-2.5 text-right">Sched W/D</th>
                        <th className="py-2 px-2.5 text-right">Present</th>
                        <th className="py-2 px-2.5 text-right">Half Day</th>
                        <th className="py-2 px-2.5 text-right">Absent</th>
                        <th className="py-2 px-2.5 text-right">WO</th>
                        <th className="py-2 px-2.5 text-right">Holidays</th>
                        <th className="py-2 px-2.5 text-right">Paid Leave</th>
                        <th className="py-2 px-2.5 text-right font-semibold">Payable Days</th>
                        <th className="py-2 px-2.5 text-right">OT Hrs</th>
                        <th className="py-2 px-2.5 text-right">Gross Earn</th>
                        <th className="py-2 px-2.5 text-right">Total Ded</th>
                        <th className="py-2 px-2.5 text-right font-semibold text-emerald-700">Net Pay</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredSnapshotRows.map((r) => (
                        <tr key={r.employeeId} className="hover:bg-slate-50/70">
                          <td className="py-1.5 px-2.5 font-mono">{r.employeeCode}</td>
                          <td className="py-1.5 px-2.5 font-medium">{r.employeeName}</td>
                          <td className="py-1.5 px-2.5 text-right">{r.scheduledWorkingDays}</td>
                          <td className="py-1.5 px-2.5 text-right">{r.presentDays}</td>
                          <td className="py-1.5 px-2.5 text-right">{r.halfDays}</td>
                          <td className="py-1.5 px-2.5 text-right">{r.absentDays}</td>
                          <td className="py-1.5 px-2.5 text-right">{r.weeklyOffs}</td>
                          <td className="py-1.5 px-2.5 text-right">{r.holidays}</td>
                          <td className="py-1.5 px-2.5 text-right">{Number(r.paidLeaves || 0)}</td>
                          <td className="py-1.5 px-2.5 text-right font-semibold">{r.payableDays}</td>
                          <td className="py-1.5 px-2.5 text-right">{r.otHours}</td>
                          <td className="py-1.5 px-2.5 text-right">{formatINR(r.totalEarnings)}</td>
                          <td className="py-1.5 px-2.5 text-right text-rose-700">{formatINR(r.totalDeductions)}</td>
                          <td className="py-1.5 px-2.5 text-right font-semibold text-emerald-700">{formatINR(r.netPay)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Reuse existing PayslipModal & PayslipPrintPortal */}
      <PayslipModal open={modalOpen} onOpenChange={setModalOpen} payslip={modalPayslip} />
      <PayslipPrintPortal payslips={bulkPrintingList} />
    </div>
  );
}
