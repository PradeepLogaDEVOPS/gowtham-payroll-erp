'use client';

import React, { useState, useEffect, useMemo } from 'react';
import dynamic from 'next/dynamic';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { Eye, Printer, Search, FileText } from 'lucide-react';
import { formatINR } from '@/lib/salary/calculations';
import { numberToIndianWords } from '@/lib/payroll/calculationService';
import type { ProcessedPayrollEmployeeRow } from '@/lib/payroll/payrollProcessingEngine';
import type { PayslipRecord } from '@/lib/types/domain';
import { PayslipPrintPortal, triggerPayslipPrint } from '@/components/payroll/PayslipPrintSheet';
import { useClients } from '@/lib/hooks/useClients';
import { fetchPayrollProcessShared } from '@/lib/payroll/payrollClientCache';

const PayslipModal = dynamic(
  () => import('@/components/payroll/PayslipModal').then((m) => m.PayslipModal),
  { ssr: false }
);

export function mapRowToPayslip(
  r: ProcessedPayrollEmployeeRow,
  runId: string,
  status: string,
  statusLabel?: string,
  empMeta?: any
): PayslipRecord {
  const mappedStatus: 'draft' | 'finalized' | 'paid' =
    status === 'paid' || statusLabel === 'Paid'
      ? 'paid'
      : ['finalized', 'locked'].includes(status)
        ? 'finalized'
        : 'draft';
  const isDraftPreview = mappedStatus === 'draft';
  return {
    id: `ps_${runId}_${r.employeeId}`,
    payrollRunId: runId,
    payrollPeriod: r.period,
    employeeId: r.employeeId,
    employeeCode: r.employeeCode,
    employeeName: r.employeeName,
    companyId: r.clientId,
    companyName: r.clientName,
    department: r.department,
    designation: r.designation,
    joiningDate: empMeta?.date_of_joining || empMeta?.dateOfJoining || undefined,
    uan: empMeta?.uan || undefined,
    esicNo: empMeta?.esi_number || empMeta?.esiNumber || undefined,
    panNumber: empMeta?.pan || undefined,
    bankName: empMeta?.bank_name || empMeta?.bankName || undefined,
    bankAccountNo: empMeta?.bank_account_no || empMeta?.bankAccountNo || undefined,
    ifscCode: empMeta?.ifsc_code || empMeta?.ifscCode || undefined,
    attendanceSummary: {
      totalDays: 30,
      presentDays: r.presentDays,
      halfDays: r.halfDays,
      paidLeaves: r.paidLeaves ?? 0,
      absentDays: r.absentDays,
      unpaidLeaves: 0,
      holidays: r.holidays,
      weeklyOffs: r.weeklyOffs,
      payableDays: r.payableDays,
      otHours: r.otHours,
    },
    salaryStructureSnapshot: {} as any,
    earnings: [
      { code: 'BASIC', name: 'Earned Basic', fixedAmount: r.earnedBasic, earnedAmount: r.earnedBasic },
      { code: 'DA', name: 'Earned DA', fixedAmount: r.earnedDa, earnedAmount: r.earnedDa },
      { code: 'HRA', name: 'Earned HRA', fixedAmount: r.earnedHra, earnedAmount: r.earnedHra },
      { code: 'VAR_TRANSPORT', name: 'Earned Variable Transport Allowance', fixedAmount: r.actualVariableTransport || 0, earnedAmount: r.earnedVariableTransport || 0 },
      { code: 'WASHING', name: 'Earned Washing Allowance', fixedAmount: r.actualWashingAllowance || 0, earnedAmount: r.earnedWashingAllowance || 0 },
      { code: 'OTHER', name: 'Earned Other Allowance', fixedAmount: r.earnedOtherAllowance, earnedAmount: r.earnedOtherAllowance },
      { code: 'EL', name: 'EL Wages', fixedAmount: r.earnedElWages, earnedAmount: r.earnedElWages },
      { code: 'CONVEYANCE', name: 'Conveyance Allowance', fixedAmount: r.actualConveyance || r.earnedConveyance || 0, earnedAmount: r.earnedConveyance || 0 },
      { code: 'INCENTIVE', name: 'Incentive Earnings', fixedAmount: r.incentiveEarnings, earnedAmount: r.incentiveEarnings },
      { code: 'ATT_BONUS', name: 'Attendance Bonus', fixedAmount: r.attendanceBonus, earnedAmount: r.attendanceBonus },
      { code: 'BONUS', name: 'Bonus 8.33%', fixedAmount: r.bonus833, earnedAmount: r.bonus833 },
    ].filter((x) => x.earnedAmount > 0),
    deductions: [
      { code: 'PF', name: 'Employee PF (12%)', amount: r.empPf, isStatutory: true },
      { code: 'ESI', name: 'Employee ESI (0.75%)', amount: r.empEsi, isStatutory: true },
      { code: 'PT', name: 'Professional Tax', amount: r.professionalTax, isStatutory: true },
      { code: 'CANTEEN', name: 'Canteen', amount: r.canteen },
      { code: 'UNIFORM', name: 'Uniform', amount: r.uniform },
      { code: 'ADVANCE', name: 'Advance', amount: r.advance },
      { code: 'ROOM', name: 'Room', amount: r.room },
      { code: 'LWF', name: 'Employee LWF', amount: r.lwf, isStatutory: true },
    ],
    employerContributions: [
      { code: 'EMPR_PF', name: 'Employer PF (13%)', amount: r.emprPf },
      { code: 'EMPR_ESI', name: 'Employer ESI (3.25%)', amount: r.emprEsi },
      { code: 'EMPR_LWF', name: 'Employer LWF', amount: r.emprLwf },
      { code: 'SVC_CHG', name: 'Service Charge', amount: r.serviceCharge },
      { code: 'EMPR_UNIFORM', name: 'Employer Uniform', amount: r.emprUniform },
    ].filter((x) => x.amount > 0),
    grossSalary: r.actualGross,
    earnedGross: r.totalEarnings,
    totalDeductions: r.totalDeductions,
    netPayable: r.netPay,
    netPayableWords: numberToIndianWords(r.netPay),
    employerCost: r.totalCtc,
    status: mappedStatus,
    statusLabel: statusLabel || status,
    isDraftPreview,
    generatedAt: new Date().toISOString(),
    generatedBy: 'PayrollProcessingEngine',
  };
}

const EMP_META_CACHE_TTL_MS = 60000;
const empMetaCache = new Map<string, { map: Map<string, any>; timestamp: number }>();
const inFlightEmpMeta = new Map<string, Promise<Map<string, any>>>();

export function PayslipsManager({
  initialCompanyId,
  initialPeriod,
  initialCompanies,
  initialRunInfo,
  initialRows,
  initialApprovals,
  embedded = false,
}: {
  initialCompanyId?: string;
  initialPeriod?: string;
  initialCompanies?: Array<{ id: string; name: string }>;
  initialRunInfo?: any;
  initialRows?: ProcessedPayrollEmployeeRow[];
  initialApprovals?: any[];
  embedded?: boolean;
}) {
  const { clients: sharedClients } = useClients();
  const companies = initialCompanies && initialCompanies.length > 0 ? initialCompanies : sharedClients;
  const [selectedCompanyId, setSelectedCompanyId] = useState(() => initialCompanyId || sharedClients[0]?.id || '');
  const [period, setPeriod] = useState(initialPeriod || '2026-09');
  const [runInfo, setRunInfo] = useState<any>(initialRunInfo ?? null);
  const [approvals, setApprovals] = useState<any[]>(initialApprovals ?? []);
  const [rows, setRows] = useState<ProcessedPayrollEmployeeRow[]>(initialRows ?? []);
  const [empMetaMap, setEmpMetaMap] = useState<Map<string, any>>(() => {
    const cId = initialCompanyId || sharedClients[0]?.id || '';
    const cached = cId ? empMetaCache.get(cId) : null;
    if (cached && Date.now() - cached.timestamp < EMP_META_CACHE_TTL_MS) {
      return cached.map;
    }
    return new Map();
  });
  const [search, setSearch] = useState('');
  const [selectedPayslip, setSelectedPayslip] = useState<PayslipRecord | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [bulkPrinting, setBulkPrinting] = useState(false);

  useEffect(() => {
    const onInvalidate = () => {
      empMetaCache.clear();
      inFlightEmpMeta.clear();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('erp:employees-invalidate', onInvalidate);
      return () => window.removeEventListener('erp:employees-invalidate', onInvalidate);
    }
  }, []);

  useEffect(() => {
    if (!embedded && !selectedCompanyId && companies.length > 0) {
      setSelectedCompanyId(companies[0].id);
    }
  }, [embedded, selectedCompanyId, companies]);

  useEffect(() => {
    if (embedded && initialRunInfo !== undefined) {
      setRunInfo(initialRunInfo);
      setApprovals(initialApprovals ?? []);
      setRows(initialRows ?? []);
    }
  }, [embedded, initialRunInfo, initialRows, initialApprovals]);

  useEffect(() => {
    if (!selectedCompanyId || !period) return;
    let active = true;
    if (!(embedded && initialRunInfo !== undefined)) {
      fetchPayrollProcessShared(selectedCompanyId, period)
        .then((d) => {
          if (!active) return;
          if (d?.existingRun && Array.isArray(d?.existingRows)) {
            setRunInfo(d.existingRun);
            setApprovals(d.approvals || []);
            setRows(d.existingRows);
          } else {
            setRunInfo(null);
            setApprovals([]);
            setRows([]);
          }
        })
        .catch(() => {
          if (!active) return;
          setRunInfo(null);
          setApprovals([]);
          setRows([]);
        });
    }

    const cachedMeta = empMetaCache.get(selectedCompanyId);
    if (cachedMeta && Date.now() - cachedMeta.timestamp < EMP_META_CACHE_TTL_MS) {
      setEmpMetaMap(cachedMeta.map);
      return () => {
        active = false;
      };
    }

    let metaPromise = inFlightEmpMeta.get(selectedCompanyId);
    if (!metaPromise) {
      metaPromise = fetch(`/api/v1/employees?clientId=${encodeURIComponent(selectedCompanyId)}&limit=500`)
        .then(async (r) => {
          if (!r.ok) {
            throw new Error(`Failed to fetch employee metadata (${r.status})`);
          }
          const d = await r.json();
          const list = d?.employees || d?.data || [];
          const map = new Map<string, any>();
          for (const e of list) map.set(e.id, e);
          empMetaCache.set(selectedCompanyId, { map, timestamp: Date.now() });
          return map;
        })
        .catch(() => new Map<string, any>())
        .finally(() => {
          inFlightEmpMeta.delete(selectedCompanyId);
        });
      inFlightEmpMeta.set(selectedCompanyId, metaPromise);
    }

    metaPromise
      .then((map) => {
        if (active) setEmpMetaMap(map);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [selectedCompanyId, period, embedded, initialRunInfo]);

  const actualStatusLabel = useMemo(() => {
    if (!runInfo) return 'Not Started';
    if (runInfo.snapshotMissing || rows.length === 0) {
      return 'Snapshot Missing – Recovery Required';
    }
    return approvals[0]?.to_status || runInfo.status || 'Draft';
  }, [runInfo, rows.length, approvals]);

  const isFinalized = Boolean(
    runInfo &&
      !runInfo.snapshotMissing &&
      rows.length > 0 &&
      (['finalized', 'locked', 'paid'].includes(String(runInfo.status).toLowerCase()) ||
        ['Finalized', 'Locked', 'Paid'].includes(actualStatusLabel))
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) => r.employeeName.toLowerCase().includes(q) || r.employeeCode.toLowerCase().includes(q)
    );
  }, [rows, search]);

  const bulkPayslips = useMemo(() => {
    const targetRows = search.trim() ? filtered : rows;
    return targetRows.map((r) =>
      mapRowToPayslip(r, runInfo?.id || 'run', runInfo?.status || 'draft', actualStatusLabel, empMetaMap.get(r.employeeId))
    );
  }, [search, filtered, rows, runInfo, actualStatusLabel, empMetaMap]);

  const handleBulkPrint = () => {
    if (!isFinalized || bulkPayslips.length === 0) return;
    setBulkPrinting(true);
    triggerPayslipPrint(() => setBulkPrinting(false));
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base text-[#14263F] flex items-center gap-2">
                <FileText className="h-4 w-4" /> Employee Payslips (Immutable Snapshot)
              </CardTitle>
              <p className="text-xs text-slate-500">
                Generated directly from saved payroll run snapshots without recalculating salary.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {!embedded && (
                <>
                  <Select value={selectedCompanyId} onValueChange={setSelectedCompanyId}>
                    <SelectTrigger className="h-8 w-52 text-xs">
                      <SelectValue placeholder="Select Company" />
                    </SelectTrigger>
                    <SelectContent>
                      {companies.map((c) => (
                        <SelectItem key={c.id} value={c.id} className="text-xs">{c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="h-8 w-36 text-xs" />
                </>
              )}
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs gap-1"
                onClick={handleBulkPrint}
                disabled={!isFinalized || bulkPayslips.length === 0}
                title={!isFinalized ? 'Official bulk PDF is enabled only after payroll finalization.' : 'Bulk Print / PDF'}
              >
                <Printer className="h-3.5 w-3.5" /> {isFinalized ? `Bulk Print / PDF (${bulkPayslips.length})` : `Bulk PDF Locked (${actualStatusLabel})`}
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {runInfo && !isFinalized && (
            <div className="p-2.5 rounded border border-amber-200 bg-amber-50 text-amber-900 text-xs">
              <strong>Draft Preview Mode:</strong> Payroll run is currently <strong>{actualStatusLabel}</strong>. Official individual PDF &amp; Bulk PDF generation are locked until the run is <strong>Finalized</strong>. Previews are marked <strong>DRAFT</strong>.
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <div className="relative flex-1 max-w-xs">
              <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-slate-400" />
              <Input placeholder="Search employee..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 pl-8 text-xs" />
            </div>
            {runInfo && (
              <Badge variant="outline" className="text-xs">
                Run Status: {actualStatusLabel} ({rows.length} employees)
              </Badge>
            )}
          </div>

          <div className="border rounded-lg overflow-hidden">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead className="text-xs">ERP ID</TableHead>
                  <TableHead className="text-xs">Employee Name</TableHead>
                  <TableHead className="text-xs">Department</TableHead>
                  <TableHead className="text-xs text-right">Paid Days</TableHead>
                  <TableHead className="text-xs text-right">Total Earnings</TableHead>
                  <TableHead className="text-xs text-right">Total Deductions</TableHead>
                  <TableHead className="text-xs text-right">Net Pay</TableHead>
                  <TableHead className="text-xs text-center">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center text-xs text-slate-500 py-8">
                      No saved payroll snapshot found for {period}. Start & save a payroll run first.
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((r) => (
                    <TableRow key={r.employeeId}>
                      <TableCell className="text-xs font-mono">{r.employeeCode}</TableCell>
                      <TableCell className="text-xs font-medium">{r.employeeName}</TableCell>
                      <TableCell className="text-xs text-slate-500">{r.department}</TableCell>
                      <TableCell className="text-xs text-right font-mono">{r.payableDays}</TableCell>
                      <TableCell className="text-xs text-right font-mono">{formatINR(r.totalEarnings)}</TableCell>
                      <TableCell className="text-xs text-right font-mono text-rose-700">{formatINR(r.totalDeductions)}</TableCell>
                      <TableCell className="text-xs text-right font-mono font-bold text-emerald-700">{formatINR(r.netPay)}</TableCell>
                      <TableCell className="text-xs text-center">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs gap-1"
                          onClick={() => {
                            setSelectedPayslip(
                              mapRowToPayslip(
                                r,
                                runInfo?.id || 'run',
                                runInfo?.status || 'draft',
                                actualStatusLabel,
                                empMetaMap.get(r.employeeId)
                              )
                            );
                            setModalOpen(true);
                          }}
                        >
                          <Eye className="h-3 w-3" /> View / PDF
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <PayslipModal open={modalOpen} onOpenChange={setModalOpen} payslip={selectedPayslip} />
      {bulkPrinting && <PayslipPrintPortal payslips={bulkPayslips} />}
    </div>
  );
}
