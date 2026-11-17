'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  CreditCard,
  Building2,
  Calendar,
  Play,
  Lock,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  Printer,
  Eye,
  RefreshCw,
  Clock,
  History,
  TrendingUp,
  FileCheck,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { localStore } from '@/lib/local/store';
import {
  createPayrollRun,
  finalizePayrollRun,
  getAllPayrollRuns,
  getPayslipsForRun,
} from '@/lib/payroll/engine';
import { calculateCentralizedPayroll } from '@/lib/payroll/calculationService';
import { formatINR } from '@/lib/salary/calculations';
import type {
  ClientCompany,
  PayrollRunRecord,
  PayrollEmployeeRecord,
  PayslipRecord,
} from '@/lib/types/domain';

// Lazy load PayslipModal to reduce initial page bundle
const PayslipModal = dynamic(
  () => import('@/components/payroll/PayslipModal').then((m) => m.PayslipModal),
  { ssr: false }
);

export default function PayrollPage() {
  const [companies, setCompanies] = useState<ClientCompany[]>(() => {
    return Object.values(localStore.getCollection('clientCompanies')) as ClientCompany[];
  });
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>(() => {
    const list = Object.values(localStore.getCollection('clientCompanies')) as ClientCompany[];
    return list[0]?.id || '';
  });
  const [period, setPeriod] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });

  const [currentRun, setCurrentRun] = useState<PayrollRunRecord | null>(null);
  const [allRuns, setAllRuns] = useState<PayrollRunRecord[]>(() => {
    return getAllPayrollRuns();
  });
  const [payslips, setPayslips] = useState<PayslipRecord[]>([]);
  const [activeTab, setActiveTab] = useState<string>('current');

  // Selected Payslip for Modal
  const [selectedPayslip, setSelectedPayslip] = useState<PayslipRecord | null>(null);
  const [payslipModalOpen, setPayslipModalOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Table search & pagination state for high-scale payroll runs (3,000+ employees)
  const [recordSearch, setRecordSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const filteredRecords = useMemo(() => {
    if (!currentRun?.records) return [];
    if (!recordSearch.trim()) return currentRun.records;
    const q = recordSearch.toLowerCase().trim();
    return currentRun.records.filter(
      (r) =>
        r.employeeName.toLowerCase().includes(q) ||
        r.employeeCode.toLowerCase().includes(q) ||
        (r.department && r.department.toLowerCase().includes(q)) ||
        (r.designation && r.designation.toLowerCase().includes(q))
    );
  }, [currentRun?.records, recordSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const paginatedRecords = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredRecords.slice(start, start + pageSize);
  }, [filteredRecords, currentPage, pageSize]);

  // Reset page when search or company changes
  useEffect(() => {
    setCurrentPage(1);
  }, [recordSearch, selectedCompanyId, period]);

  // Load companies and runs
  const loadData = useCallback(() => {
    const compCol = localStore.getCollection('clientCompanies');
    const compList = Object.values(compCol) as ClientCompany[];
    setCompanies(compList);

    if (compList.length > 0 && !selectedCompanyId) {
      setSelectedCompanyId(compList[0].id);
    }

    const runs = getAllPayrollRuns();
    setAllRuns(runs);

    // Find run matching current company and period
    const targetComp = selectedCompanyId || (compList[0] ? compList[0].id : '');
    if (targetComp) {
      const match = runs.find((r) => r.companyId === targetComp && r.payrollPeriod === period);
      setCurrentRun(match || null);
      if (match) {
        setPayslips(getPayslipsForRun(match.id));
      } else {
        setPayslips([]);
      }
    }
  }, [selectedCompanyId, period]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Handle Generate / Recalculate
  const handleGeneratePayroll = () => {
    if (!selectedCompanyId) return;
    setLoading(true);
    setActionMessage(null);
    try {
      const newRun = createPayrollRun(selectedCompanyId, period, 'admin@gowtham.local');
      setCurrentRun(newRun);
      const runs = getAllPayrollRuns();
      setAllRuns(runs);
      setActionMessage({
        type: 'success',
        text: `Payroll run generated for ${newRun.companyName} (${period}) with ${newRun.employeeCount} employees.`,
      });
    } catch (err: any) {
      setActionMessage({
        type: 'error',
        text: err?.message || 'Failed to generate payroll.',
      });
    } finally {
      setLoading(false);
    }
  };

  // Handle Finalize & Lock
  const handleFinalize = () => {
    if (!currentRun) return;
    setLoading(true);
    setActionMessage(null);
    try {
      const { run: finalized, payslips: generated } = finalizePayrollRun(
        currentRun.id,
        'admin@gowtham.local'
      );
      setCurrentRun(finalized);
      setPayslips(generated);
      setAllRuns(getAllPayrollRuns());
      setActionMessage({
        type: 'success',
        text: `Payroll run finalized and locked successfully. ${generated.length} immutable payslips created.`,
      });
    } catch (err: any) {
      setActionMessage({
        type: 'error',
        text: err?.message || 'Failed to finalize payroll.',
      });
    } finally {
      setLoading(false);
    }
  };

  // View Payslip Handler
  const handleViewPayslip = (record: PayrollEmployeeRecord) => {
    const existing = payslips.find((p) => p.employeeId === record.employeeId);
    if (existing) {
      setSelectedPayslip(existing);
      setPayslipModalOpen(true);
      return;
    }

    // If draft run, construct a live preview payslip using centralized calculation engine
    if (currentRun && record.hasActiveStructure && record.structureSnapshot) {
      const centralRes = calculateCentralizedPayroll({
        companyId: currentRun.companyId,
        employeeId: record.employeeId,
        period: currentRun.payrollPeriod,
        structure: record.structureSnapshot,
        attendance: record.attendance,
      });

      const livePayslip: PayslipRecord = {
        id: `draft_${record.employeeId}`,
        payrollRunId: currentRun.id,
        payrollPeriod: currentRun.payrollPeriod,
        companyId: currentRun.companyId,
        companyName: currentRun.companyName,
        employeeId: record.employeeId,
        employeeCode: record.employeeCode,
        employeeName: record.employeeName,
        designation: record.designation,
        department: record.department,
        attendanceSummary: record.attendance,
        salaryStructureSnapshot: record.structureSnapshot,
        earnings: centralRes.earningsBreakdown.map((e) => ({
          code: e.code,
          name: e.name,
          fixedAmount: e.fixedAmount,
          earnedAmount: e.earnedAmount,
          formula: e.formula,
        })),
        deductions: centralRes.deductionsBreakdown.map((d) => ({
          code: d.code,
          name: d.name,
          amount: d.earnedAmount,
          isStatutory: d.isStatutory,
        })),
        employerContributions: centralRes.employerContributionsBreakdown.map((ec) => ({
          code: ec.code,
          name: ec.name,
          amount: ec.earnedAmount,
        })),
        grossSalary: centralRes.fixedGross,
        earnedGross: centralRes.earnedGross,
        totalDeductions: centralRes.totalDeductions,
        netPayable: centralRes.netPayable,
        netPayableWords: centralRes.netPayableWords,
        employerCost: centralRes.employerCost,
        status: 'draft',
        generatedAt: new Date().toISOString(),
        generatedBy: 'admin@gowtham.local',
      };
      setSelectedPayslip(livePayslip);
      setPayslipModalOpen(true);
    }
  };

  const selectedCompany = useMemo(() => {
    return companies.find((c) => c.id === selectedCompanyId);
  }, [companies, selectedCompanyId]);

  return (
    <div className="space-y-4 p-4 max-w-7xl mx-auto">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
              <CreditCard className="h-6 w-6 text-primary" />
              Payroll Processing Engine
            </h1>
            <Badge variant="outline" className="text-xs">
              Phase 4 • Section 11 Integration
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Process client-wise payroll runs, attendance prorations, statutory deductions, and generate immutable payslips.
          </p>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Company Selector */}
          <div className="w-56">
            <Select
              value={selectedCompanyId}
              onValueChange={(val) => setSelectedCompanyId(val)}
            >
              <SelectTrigger className="h-9 text-xs">
                <Building2 className="h-3.5 w-3.5 mr-1 text-muted-foreground" />
                <SelectValue placeholder="Select Client Company" />
              </SelectTrigger>
              <SelectContent>
                {companies.map((c) => (
                  <SelectItem key={c.id} value={c.id} className="text-xs">
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Period Selector */}
          <div className="w-36">
            <input
              type="month"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className="h-9 w-full px-2.5 text-xs rounded-md border border-input bg-background font-mono"
            />
          </div>

          {/* Action button */}
          <Button
            size="sm"
            onClick={handleGeneratePayroll}
            disabled={!selectedCompanyId || loading}
            className="h-9 text-xs gap-1.5"
          >
            {currentRun ? (
              <>
                <RefreshCw className="h-3.5 w-3.5" /> Re-Calculate
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" /> Process Payroll
              </>
            )}
          </Button>

          {currentRun && currentRun.status === 'draft' && (
            <Button
              size="sm"
              variant="default"
              onClick={handleFinalize}
              disabled={loading || currentRun.errorCount > 0}
              className="h-9 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <Lock className="h-3.5 w-3.5" /> Finalize & Lock Run
            </Button>
          )}

          {currentRun && (
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                const { exportMainPaysheetExcel } = await import('@/lib/excel/salaryExport');
                exportMainPaysheetExcel(currentRun, payslips);
              }}
              className="h-9 text-xs gap-1.5"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" /> Export Main Paysheet
            </Button>
          )}
        </div>
      </div>

      {/* Alert Message */}
      {actionMessage && (
        <div
          className={`p-3 rounded-md text-xs border flex items-center justify-between ${
            actionMessage.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          <span>{actionMessage.text}</span>
          <button
            onClick={() => setActionMessage(null)}
            className="text-xs font-bold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Summary Cards */}
      {currentRun && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <Card className="p-3 bg-card shadow-xs border">
            <div className="text-[11px] text-muted-foreground font-medium">Status & Locking</div>
            <div className="mt-1 flex items-center gap-1.5">
              {currentRun.status === 'finalized' ? (
                <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300">
                  <CheckCircle2 className="h-3 w-3 mr-1" /> Finalized & Locked
                </Badge>
              ) : (
                <Badge variant="outline" className="text-amber-700 border-amber-300 bg-amber-50">
                  <Clock className="h-3 w-3 mr-1" /> Draft (Editable)
                </Badge>
              )}
            </div>
            <div className="text-[10px] text-muted-foreground mt-1">
              {currentRun.employeeCount} active employees
            </div>
          </Card>

          <Card className="p-3 bg-card shadow-xs border">
            <div className="text-[11px] text-muted-foreground font-medium">Earned Gross Pay</div>
            <div className="text-lg font-bold text-blue-700">
              {formatINR(currentRun.totalEarnedGross)}
            </div>
            <div className="text-[10px] text-muted-foreground">
              Fixed: {formatINR(currentRun.totalGross)}
            </div>
          </Card>

          <Card className="p-3 bg-card shadow-xs border">
            <div className="text-[11px] text-muted-foreground font-medium">Total Deductions</div>
            <div className="text-lg font-bold text-rose-600">
              -{formatINR(currentRun.totalDeductions)}
            </div>
            <div className="text-[10px] text-muted-foreground">EPF, ESI, PT & others</div>
          </Card>

          <Card className="p-3 bg-card shadow-xs border bg-emerald-50/40 border-emerald-200">
            <div className="text-[11px] text-emerald-900 font-medium">Net Payable to Staff</div>
            <div className="text-lg font-extrabold text-emerald-700">
              {formatINR(currentRun.totalNetPayable)}
            </div>
            <div className="text-[10px] text-emerald-700">Bank transfer amount</div>
          </Card>

          <Card className="p-3 bg-card shadow-xs border">
            <div className="text-[11px] text-muted-foreground font-medium">Total CTC (Cost to Co)</div>
            <div className="text-lg font-bold text-purple-700">
              {formatINR(currentRun.totalEmployerCost)}
            </div>
            <div className="text-[10px] text-muted-foreground">Gross + Employer PF/ESI</div>
          </Card>
        </div>
      )}

      {/* Main Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <div className="flex items-center justify-between border-b pb-2">
          <TabsList className="h-9">
            <TabsTrigger value="current" className="text-xs">
              Current Run Paysheet ({currentRun?.records.length || 0})
            </TabsTrigger>
            <TabsTrigger value="history" className="text-xs">
              Past Payroll Runs ({allRuns.length})
            </TabsTrigger>
          </TabsList>
        </div>

        {/* TAB 1: CURRENT RUN PAYSHEET */}
        <TabsContent value="current" className="pt-3">
          {!currentRun ? (
            <div className="text-center py-12 border rounded-lg bg-card space-y-3">
              <div className="inline-flex p-3 rounded-full bg-primary/10 text-primary">
                <CreditCard className="h-6 w-6" />
              </div>
              <h3 className="text-sm font-semibold">No Payroll Run for Selected Period</h3>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                No payroll run has been processed for <strong>{selectedCompany?.name}</strong> in period{' '}
                <strong className="font-mono">{period}</strong>.
              </p>
              <Button size="sm" onClick={handleGeneratePayroll} className="text-xs gap-1.5">
                <Play className="h-3.5 w-3.5" /> Start Payroll for {period}
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Warning banner if missing structures */}
              {currentRun.errorCount > 0 && (
                <div className="p-3 rounded-md bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                  <span>
                    <strong>{currentRun.errorCount} employee(s)</strong> have no active salary structure assigned.
                    Their payroll cannot be processed until structures are approved in the Salary Structure module.
                  </span>
                </div>
              )}

              {/* Paysheet Filter & Search Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/20 p-2.5 rounded-lg border">
                <div className="flex items-center gap-2 max-w-sm flex-1">
                  <Input
                    placeholder="Search by name, ID, designation, department..."
                    value={recordSearch}
                    onChange={(e) => setRecordSearch(e.target.value)}
                    className="h-8 text-xs bg-background"
                  />
                  {recordSearch && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setRecordSearch('')}
                      className="h-8 text-xs px-2 text-muted-foreground"
                    >
                      Clear
                    </Button>
                  )}
                </div>

                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span>
                    Showing {filteredRecords.length > 0 ? (currentPage - 1) * pageSize + 1 : 0}-
                    {Math.min(currentPage * pageSize, filteredRecords.length)} of {filteredRecords.length}
                    {filteredRecords.length !== currentRun.records.length && ` (filtered from ${currentRun.records.length})`}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span>Rows:</span>
                    <select
                      value={pageSize}
                      onChange={(e) => {
                        setPageSize(Number(e.target.value));
                        setCurrentPage(1);
                      }}
                      className="h-7 text-xs rounded border bg-background px-1.5"
                    >
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                      <option value={250}>250</option>
                      <option value={500}>500</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Paysheet Table */}
              <div className="border rounded-md overflow-x-auto bg-card">
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow className="bg-muted/50">
                      <TableHead className="w-12">#</TableHead>
                      <TableHead>Employee</TableHead>
                      <TableHead>Designation & Dept</TableHead>
                      <TableHead className="text-center">Attendance Summary</TableHead>
                      <TableHead className="text-right">Fixed Gross</TableHead>
                      <TableHead className="text-right">Earned Gross</TableHead>
                      <TableHead className="text-right">Deductions</TableHead>
                      <TableHead className="text-right">Net Payable</TableHead>
                      <TableHead className="text-center">Status</TableHead>
                      <TableHead className="text-right w-16">Payslip</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedRecords.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={10} className="text-center py-6 text-muted-foreground">
                          {recordSearch ? 'No employee records match the search filter.' : 'No records.'}
                        </TableCell>
                      </TableRow>
                    ) : (
                      paginatedRecords.map((rec, idx) => {
                        const rowNumber = (currentPage - 1) * pageSize + idx + 1;
                        return (
                          <TableRow key={rec.employeeId} className="hover:bg-muted/30">
                            <TableCell className="font-mono text-muted-foreground">{rowNumber}</TableCell>
                            <TableCell>
                              <div className="font-semibold text-foreground">{rec.employeeName}</div>
                              <div className="font-mono text-[11px] text-muted-foreground">
                                {rec.employeeCode}
                              </div>
                            </TableCell>
                            <TableCell>
                              <div>{rec.designation}</div>
                              <div className="text-[11px] text-muted-foreground">{rec.department}</div>
                            </TableCell>
                            <TableCell className="text-center">
                              <div className="inline-flex items-center gap-1 text-[11px]">
                                <span className="font-semibold text-foreground">
                                  {rec.attendance.payableDays}
                                </span>
                                <span className="text-muted-foreground">/ {rec.attendance.totalDays}d</span>
                                {rec.attendance.otHours > 0 && (
                                  <Badge variant="outline" className="text-[10px] text-amber-700 bg-amber-50 ml-1">
                                    +{rec.attendance.otHours}h OT
                                  </Badge>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="text-right text-muted-foreground font-mono">
                              {formatINR(rec.fixedGross)}
                            </TableCell>
                            <TableCell className="text-right font-semibold text-blue-700 dark:text-blue-300 font-mono">
                              {formatINR(rec.earnedGross)}
                            </TableCell>
                            <TableCell className="text-right text-rose-600 dark:text-rose-400 font-mono">
                              -{formatINR(rec.totalDeductions)}
                            </TableCell>
                            <TableCell className="text-right font-extrabold text-emerald-700 dark:text-emerald-300 font-mono">
                              {formatINR(rec.netPayable)}
                            </TableCell>
                            <TableCell className="text-center">
                              {rec.status === 'error' ? (
                                <Badge variant="destructive" className="text-[10px]">
                                  Missing Structure
                                </Badge>
                              ) : (
                                <Badge className="bg-emerald-100 text-emerald-800 text-[10px] border-emerald-300">
                                  Ready
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 text-xs gap-1"
                                disabled={!rec.hasActiveStructure}
                                onClick={() => handleViewPayslip(rec)}
                              >
                                <Eye className="h-3.5 w-3.5" /> View
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>

              {/* Pagination Controls */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-2 border-t text-xs">
                  <div className="text-muted-foreground">
                    Page <span className="font-semibold text-foreground">{currentPage}</span> of{' '}
                    <span className="font-semibold text-foreground">{totalPages}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      disabled={currentPage <= 1}
                      className="h-8 text-xs"
                    >
                      Previous
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      disabled={currentPage >= totalPages}
                      className="h-8 text-xs"
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </TabsContent>

        {/* TAB 2: PAST RUNS HISTORY */}
        <TabsContent value="history" className="pt-3">
          <div className="border rounded-md overflow-x-auto bg-card">
            <Table className="text-xs">
              <TableHeader>
                <TableRow className="bg-muted/50">
                  <TableHead>Period</TableHead>
                  <TableHead>Company</TableHead>
                  <TableHead className="text-center">Employees</TableHead>
                  <TableHead className="text-right">Earned Gross</TableHead>
                  <TableHead className="text-right">Net Payable</TableHead>
                  <TableHead className="text-right">CTC</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-center">Finalized Date</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {allRuns.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                      No payroll runs created yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  allRuns.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-mono font-semibold">{r.payrollPeriod}</TableCell>
                      <TableCell className="font-medium">{r.companyName}</TableCell>
                      <TableCell className="text-center">{r.employeeCount}</TableCell>
                      <TableCell className="text-right font-mono">{formatINR(r.totalEarnedGross)}</TableCell>
                      <TableCell className="text-right font-mono font-bold text-emerald-600">
                        {formatINR(r.totalNetPayable)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-purple-700">
                        {formatINR(r.totalEmployerCost)}
                      </TableCell>
                      <TableCell className="text-center">
                        {r.status === 'finalized' ? (
                          <Badge className="bg-emerald-100 text-emerald-800 text-[10px]">
                            Finalized & Locked
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px]">
                            Draft
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-center text-muted-foreground text-[11px]">
                        {r.finalizedAt ? new Date(r.finalizedAt).toLocaleDateString() : '—'}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => {
                            setSelectedCompanyId(r.companyId);
                            setPeriod(r.payrollPeriod);
                            setActiveTab('current');
                          }}
                        >
                          Load Run
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>

      {/* Individual Payslip Modal */}
      {payslipModalOpen && (
        <PayslipModal
          open={payslipModalOpen}
          onOpenChange={setPayslipModalOpen}
          payslip={selectedPayslip}
        />
      )}
    </div>
  );
}
