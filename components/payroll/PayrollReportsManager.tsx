'use client';

import React, { useMemo, useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FileSpreadsheet, Printer, Search, AlertTriangle, CheckCircle2, Download } from 'lucide-react';
import {
  exportPayrollReportExcel,
  buildCompletePayrollWorkbook,
  type PayrollReportType,
} from '@/lib/excel/payrollExport';
import type { ProcessedPayrollEmployeeRow } from '@/lib/payroll/payrollProcessingEngine';

const REPORTS: Array<{ type: PayrollReportType; title: string; desc: string }> = [
  { type: 'salary_register', title: 'Salary Register', desc: 'Complete monthly salary register from saved snapshot.' },
  { type: 'attendance_register', title: 'Attendance Register', desc: 'Employee-wise scheduled, present, absent, WO, holidays & OT.' },
  { type: 'total_earnings', title: 'Earnings Register', desc: 'All earned salary & additional bonus/incentive components.' },
  { type: 'deductions', title: 'Deduction Register', desc: 'PF, ESI, PT, Canteen, Uniform, Advance, Room, Employee LWF.' },
  { type: 'net_pay', title: 'Net Pay Report', desc: 'Employee-wise net payable breakdown.' },
  { type: 'pf', title: 'PF Report', desc: 'Employee PF 12% and Employer PF 13% challan summary.' },
  { type: 'esi', title: 'ESI Report', desc: 'Employee ESI 0.75% and Employer ESI 3.25% summary.' },
  { type: 'pt', title: 'Professional Tax Report', desc: 'Professional Tax slab deductions.' },
  { type: 'employer_contribution', title: 'Employer Contribution Report', desc: 'Employer PF, ESI, LWF, Service Charge, Uniform.' },
  { type: 'total_ctc', title: 'CTC Report', desc: 'Full client billing & CTC reconciliation.' },
  { type: 'payment', title: 'Bank Transfer Report', desc: 'Bank disbursement ready net pay statement.' },
  { type: 'payroll_register', title: 'Company-wise Payroll Report', desc: 'Complete 39-column register with attendance & CTC.' },
  { type: 'company_summary', title: 'Monthly Payroll Summary', desc: 'Aggregated earnings, deductions, net pay & CTC.' },
];

export function PayrollReportsManager({
  rows,
  companyName,
  period,
  runStatus = 'Draft',
  clientId = '',
  clients = [],
}: {
  rows: ProcessedPayrollEmployeeRow[];
  companyName: string;
  period: string;
  runStatus?: string;
  clientId?: string;
  clients?: Array<{ id: string; name: string; code: string }>;
}) {
  const [empSearch, setEmpSearch] = useState('');
  const [wbClientId, setWbClientId] = useState(clientId);
  const [wbYear, setWbYear] = useState(() => (period ? period.split('-')[0] : '2026'));
  const [wbMonth, setWbMonth] = useState(() => (period ? period.split('-')[1] : '09'));
  const [wbLoading, setWbLoading] = useState(false);
  const [wbError, setWbError] = useState<string | null>(null);
  const [wbStatusMsg, setWbStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (clientId) setWbClientId(clientId);
  }, [clientId]);

  useEffect(() => {
    if (period && period.includes('-')) {
      const [y, m] = period.split('-');
      setWbYear(y);
      setWbMonth(m);
    }
  }, [period]);

  const wbPeriod = `${wbYear}-${wbMonth}`;
  const wbCompanyName = useMemo(() => {
    const matched = clients.find((c) => c.id === wbClientId);
    return matched?.name || companyName;
  }, [clients, wbClientId, companyName]);

  const handleDownloadCompleteWorkbook = async () => {
    setWbLoading(true);
    setWbError(null);
    setWbStatusMsg(null);
    try {
      const targetClientId = wbClientId || clientId;
      if (!targetClientId || targetClientId === 'all') {
        throw new Error('Please select a specific client company for Complete Payroll Workbook export.');
      }
      const res = await fetch(
        `/api/v1/payroll/process?clientId=${encodeURIComponent(targetClientId)}&period=${encodeURIComponent(wbPeriod)}&includeRuns=true`
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || `Failed to load saved payroll snapshot (${res.status}).`);
      }
      const existingRun = data.existingRun || data.snapshot?.run;
      const existingRows = data.existingRows || data.snapshot?.rows || [];
      if (!existingRun) {
        throw new Error(`No saved payroll run found for ${wbCompanyName} (${wbPeriod}).`);
      }
      if (existingRows.length !== Number(existingRun.employee_count) || existingRows.length === 0) {
        throw new Error(
          `Snapshot Missing: Expected ${existingRun.employee_count} saved snapshots, found ${existingRows.length}. Recover snapshots before exporting.`
        );
      }
      const result = await buildCompletePayrollWorkbook({
        rows: existingRows,
        run: existingRun,
        companyName: wbCompanyName,
        period: wbPeriod,
        includeBankAccount: existingRows.some((r: any) => r.bankAccountNo !== undefined),
      });
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.fileName;
      a.click();
      URL.revokeObjectURL(url);
      setWbStatusMsg(
        `Downloaded ${result.fileName} (${result.reconciliation.employeeCount} employees, 8 sheets, reconciled).`
      );
    } catch (err: any) {
      setWbError(err?.message || 'Failed to generate Complete Payroll Workbook.');
    } finally {
      setWbLoading(false);
    }
  };

  const filteredRows = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.employeeName.toLowerCase().includes(q) ||
        r.employeeCode.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q)
    );
  }, [rows, empSearch]);

  const isFinalized = ['Finalized', 'Locked', 'Paid', 'finalized', 'locked'].includes(runStatus);

  const handleExport = async (type: PayrollReportType) => {
    try {
      const blob = await exportPayrollReportExcel({ type, rows: filteredRows, companyName, period });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Payroll_${type}_${period}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Failed to export payroll report:', err);
    }
  };

  const handlePrintPdf = (title: string) => {
    const win = window.open('', '_blank', 'width=1100,height=800');
    if (!win) {
      window.print();
      return;
    }
    const fmt = (n: number) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;
    const bodyRows = filteredRows
      .map(
        (r, idx) =>
          `<tr>
            <td>${idx + 1}</td>
            <td>${r.employeeCode}</td>
            <td>${r.employeeName}</td>
            <td>${r.department}</td>
            <td class="num">${r.payableDays}</td>
            <td class="num">${fmt(r.totalEarnings)}</td>
            <td class="num">${fmt(r.empPf)}</td>
            <td class="num">${fmt(r.empEsi)}</td>
            <td class="num">${fmt(r.professionalTax)}</td>
            <td class="num">${fmt(r.totalDeductions)}</td>
            <td class="num"><strong>${fmt(r.netPay)}</strong></td>
          </tr>`
      )
      .join('');
    win.document.write(`<!doctype html><html><head><title>${title} - ${companyName} (${period})</title>
      <style>
        body { font-family: Arial, sans-serif; padding: 20px; color: #14263F; }
        h2 { margin: 0 0 4px 0; font-size: 16px; }
        p { margin: 0 0 12px 0; font-size: 12px; color: #475569; }
        table { width: 100%; border-collapse: collapse; font-size: 11px; }
        th, td { border: 1px solid #CBD5E1; padding: 5px 6px; text-align: left; }
        th { background: #F1F5F9; font-weight: 600; }
        .num { text-align: right; font-variant-numeric: tabular-nums; }
      </style></head><body>
      <h2>Gowtham Enterprises — ${title}</h2>
      <p>${companyName} • Period: ${period} • Employees: ${filteredRows.length} • Source: ${isFinalized ? 'Finalized Snapshot' : runStatus}</p>
      <table><thead><tr>
        <th>#</th><th>Code</th><th>Employee</th><th>Department</th><th class="num">Pay Days</th>
        <th class="num">Gross</th><th class="num">PF</th><th class="num">ESI</th>
        <th class="num">PT</th><th class="num">Total Ded</th><th class="num">Net Pay</th>
      </tr></thead><tbody>${bodyRows}</tbody></table>
      </body></html>`);
    win.document.close();
    win.focus();
    win.print();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg border bg-white">
        <div className="flex items-center gap-2">
          <Badge variant="outline" className={isFinalized ? 'bg-emerald-50 text-emerald-700 border-emerald-200 text-xs' : 'bg-amber-50 text-amber-800 border-amber-200 text-xs'}>
            Report Source: {isFinalized ? 'Finalized Immutable Snapshot' : `Draft Snapshot (${runStatus})`}
          </Badge>
          <span className="text-xs text-slate-500">
            {companyName} • {period} • {filteredRows.length} employee(s)
          </span>
        </div>
        <div className="relative w-64">
          <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-slate-400" />
          <Input
            placeholder="Filter reports by ERP ID or name..."
            value={empSearch}
            onChange={(e) => setEmpSearch(e.target.value)}
            className="h-8 pl-8 text-xs"
          />
        </div>
      </div>

      <Card className="border-emerald-200 bg-emerald-50/40 shadow-sm">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base text-[#14263F] flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                Complete Payroll Workbook
              </CardTitle>
              <p className="text-xs text-slate-600 mt-0.5">
                Download all employee-wise payroll information in one Excel workbook.
              </p>
            </div>
            <Badge variant="outline" className="bg-white text-emerald-800 border-emerald-300 text-[11px]">
              8-Sheet Authoritative Snapshot Export
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 pt-1">
          <div className="flex flex-wrap items-end gap-2">
            {clients.length > 0 && (
              <div className="space-y-1 min-w-[200px]">
                <label className="text-[11px] font-semibold text-slate-600">Company</label>
                <Select value={wbClientId} onValueChange={setWbClientId}>
                  <SelectTrigger className="h-8 text-xs bg-white">
                    <SelectValue placeholder="Select company" />
                  </SelectTrigger>
                  <SelectContent>
                    {clients.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1 w-[130px]">
              <label className="text-[11px] font-semibold text-slate-600">Month</label>
              <Select value={wbMonth} onValueChange={setWbMonth}>
                <SelectTrigger className="h-8 text-xs bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[
                    ['01', 'January'], ['02', 'February'], ['03', 'March'], ['04', 'April'],
                    ['05', 'May'], ['06', 'June'], ['07', 'July'], ['08', 'August'],
                    ['09', 'September'], ['10', 'October'], ['11', 'November'], ['12', 'December'],
                  ].map(([val, label]) => (
                    <SelectItem key={val} value={val}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1 w-[95px]">
              <label className="text-[11px] font-semibold text-slate-600">Year</label>
              <Select value={wbYear} onValueChange={setWbYear}>
                <SelectTrigger className="h-8 text-xs bg-white font-mono">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="2025">2025</SelectItem>
                  <SelectItem value="2026">2026</SelectItem>
                  <SelectItem value="2027">2027</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button
              size="sm"
              className="h-8 text-xs gap-1.5 bg-[#14263F] hover:bg-[#1e3a5f] text-white"
              disabled={wbLoading || (!wbClientId && rows.length === 0)}
              onClick={handleDownloadCompleteWorkbook}
            >
              <Download className="h-3.5 w-3.5" />
              {wbLoading ? 'Generating Workbook...' : 'Download Complete Excel'}
            </Button>
          </div>
          {wbError && (
            <div className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{wbError}</span>
            </div>
          )}
          {wbStatusMsg && (
            <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-white px-3 py-2 text-xs text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{wbStatusMsg}</span>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {REPORTS.map((rep) => (
          <Card key={rep.type} className="border-slate-200">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-[#14263F]">{rep.title}</CardTitle>
              <p className="text-xs text-slate-500">{rep.desc}</p>
            </CardHeader>
            <CardContent className="flex items-center gap-2 pt-0">
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs gap-1.5 flex-1"
                disabled={filteredRows.length === 0}
                onClick={() => handleExport(rep.type)}
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" /> Excel
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs gap-1.5"
                disabled={filteredRows.length === 0}
                onClick={() => handlePrintPdf(rep.title)}
              >
                <Printer className="h-3.5 w-3.5" /> PDF
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
