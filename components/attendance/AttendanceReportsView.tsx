'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  FileText,
  Printer,
  Download,
  Filter,
  Building2,
  Calendar,
  Users,
  Search,
  CheckCircle2,
  UserX,
  Clock,
  CalendarOff,
  AlertCircle,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import type {
  Employee,
  DailyAttendanceRecord,
  ClientCompany,
  AttendanceCode,
} from '@/lib/types/domain';
import { ATTENDANCE_STATUSES } from '@/lib/attendance/calculations';

export type AttendanceReportType =
  | 'dailyCompany'
  | 'allCompaniesDaily'
  | 'presentEmployees'
  | 'absentEmployees'
  | 'leaveEmployees'
  | 'halfDayEmployees'
  | 'overtimeEmployees'
  | 'unmarkedEmployees'
  | 'employeeHistory';

interface AttendanceReportsViewProps {
  clients: ClientCompany[];
  employees: Employee[];
  dailyRecords: DailyAttendanceRecord[];
  loading?: boolean;
  initialCompanyId?: string;
  initialDate?: string;
  onCompanyChange?: (companyId: string) => void;
  onDateChange?: (date: string) => void;
}

export function AttendanceReportsView({
  clients,
  employees,
  dailyRecords,
  loading = false,
  initialCompanyId = 'all',
  initialDate = '2026-11-01',
  onCompanyChange,
  onDateChange,
}: AttendanceReportsViewProps) {
  const { toast } = useToast();

  const [reportType, setReportType] = useState<AttendanceReportType>('dailyCompany');
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>(initialCompanyId);
  const [selectedDate, setSelectedDate] = useState<string>(initialDate);
  const [selectedDept, setSelectedDept] = useState<string>('all');
  const [searchEmp, setSearchEmp] = useState<string>('');

  useEffect(() => {
    onCompanyChange?.(selectedCompanyId);
  }, [selectedCompanyId, onCompanyChange]);

  useEffect(() => {
    onDateChange?.(selectedDate);
  }, [selectedDate, onDateChange]);

  // Collect distinct departments
  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const e of employees) {
      if (e.department) set.add(e.department);
    }
    return Array.from(set).sort();
  }, [employees]);

  // Selected client object
  const selectedClient = useMemo(() => {
    return clients.find((c) => c.id === selectedCompanyId) || null;
  }, [clients, selectedCompanyId]);

  // Filtered attendance records / employees according to report type and filters
  const reportData = useMemo(() => {
    // Base employee set
    let empList = employees;
    if (selectedCompanyId !== 'all') {
      empList = empList.filter((e) => e.currentClientId === selectedCompanyId);
    }
    if (selectedDept !== 'all') {
      empList = empList.filter((e) => e.department === selectedDept);
    }
    if (searchEmp.trim()) {
      const q = searchEmp.toLowerCase();
      empList = empList.filter(
        (e) =>
          e.name.toLowerCase().includes(q) ||
          (e.employeeCode || '').toLowerCase().includes(q) ||
          (e.oldCode || '').toLowerCase().includes(q)
      );
    }

    const empIdSet = new Set(empList.map((e) => e.id));

    // Attendance records for date
    let records = dailyRecords.filter((r) => r.date === selectedDate && empIdSet.has(r.employeeId));

    if (reportType === 'dailyCompany') {
      return { kind: 'records' as const, items: records };
    }
    if (reportType === 'allCompaniesDaily') {
      // Across all companies
      const allRecs = dailyRecords.filter((r) => r.date === selectedDate);
      return { kind: 'records' as const, items: allRecs };
    }
    if (reportType === 'presentEmployees') {
      return { kind: 'records' as const, items: records.filter((r) => r.status === 'P') };
    }
    if (reportType === 'absentEmployees') {
      return { kind: 'records' as const, items: records.filter((r) => r.status === 'A') };
    }
    if (reportType === 'halfDayEmployees') {
      return { kind: 'records' as const, items: records.filter((r) => r.status === 'HD') };
    }
    if (reportType === 'leaveEmployees') {
      return {
        kind: 'records' as const,
        items: records.filter((r) => ['PL', 'SL', 'CL', 'LWP', 'L'].includes(r.status)),
      };
    }
    if (reportType === 'overtimeEmployees') {
      return { kind: 'records' as const, items: records.filter((r) => (r.otHours || 0) > 0) };
    }
    if (reportType === 'unmarkedEmployees') {
      // Find active eligible employees with no record or status 'UNMARKED' on selectedDate
      const recordedEmpIds = new Set(
        dailyRecords
          .filter((r) => r.date === selectedDate && r.status !== 'UNMARKED')
          .map((r) => r.employeeId)
      );
      const unmarkedEmps = empList.filter(
        (e) => e.status === 'active' && !recordedEmpIds.has(e.id)
      );
      return { kind: 'unmarked' as const, items: unmarkedEmps };
    }
    if (reportType === 'employeeHistory') {
      // If employee search matched, return all historical records for matching employees
      const histRecs = dailyRecords.filter((r) => empIdSet.has(r.employeeId));
      histRecs.sort((a, b) => b.date.localeCompare(a.date));
      return { kind: 'records' as const, items: histRecs };
    }

    return { kind: 'records' as const, items: records };
  }, [employees, dailyRecords, selectedCompanyId, selectedDate, selectedDept, searchEmp, reportType]);

  // Export to Excel handler
  const handleExportExcel = async () => {
    try {
      const {
        exportDailyAttendanceExcel,
        exportPresentReportExcel,
        exportAbsentReportExcel,
        exportLeaveReportExcel,
        exportHalfDayReportExcel,
        exportOvertimeReportExcel,
        exportUnmarkedReportExcel,
      } = await import('@/lib/excel/attendanceExport');

      let blob: Blob;
      let filename = `Gowtham_${reportType}_${selectedDate}.xlsx`;

      if (reportData.kind === 'unmarked') {
        blob = await exportUnmarkedReportExcel(
          reportData.items,
          selectedDate,
          selectedClient?.name || 'All Companies'
        );
        filename = `Gowtham_Unmarked_Employees_${selectedDate}.xlsx`;
      } else {
        const records = reportData.items;
        switch (reportType) {
          case 'presentEmployees':
            blob = await exportPresentReportExcel(records, selectedDate);
            filename = `Gowtham_Present_Report_${selectedDate}.xlsx`;
            break;
          case 'absentEmployees':
            blob = await exportAbsentReportExcel(records, selectedDate);
            filename = `Gowtham_Absent_Report_${selectedDate}.xlsx`;
            break;
          case 'halfDayEmployees':
            blob = await exportHalfDayReportExcel(records, selectedDate);
            filename = `Gowtham_HalfDay_Report_${selectedDate}.xlsx`;
            break;
          case 'leaveEmployees':
            blob = await exportLeaveReportExcel(records, selectedDate);
            filename = `Gowtham_Leave_Report_${selectedDate}.xlsx`;
            break;
          case 'overtimeEmployees':
            blob = await exportOvertimeReportExcel(records, selectedDate);
            filename = `Gowtham_Overtime_Report_${selectedDate}.xlsx`;
            break;
          default:
            blob = await exportDailyAttendanceExcel(
              records,
              selectedDate,
              selectedClient?.name || 'All Companies'
            );
            filename = `Gowtham_Attendance_Report_${selectedDate}.xlsx`;
            break;
        }
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      toast({
        title: 'Report Exported',
        description: `Exported ${filename} successfully.`,
      });
    } catch (err) {
      toast({
        title: 'Export Failed',
        description: err instanceof Error ? err.message : 'Could not generate report',
        variant: 'destructive',
      });
    }
  };

  // Print Report Handler
  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-4">
      {/* Control & Filter Panel (hidden during print) */}
      <div className="print:hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 border border-purple-200 dark:border-purple-800">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Daily Attendance Reports & Statements
              </h2>
              <p className="text-xs text-slate-500">
                Filter by date, client company, department or individual employee. Print or export directly.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handlePrint}
              className="text-xs h-9 text-slate-700 dark:text-slate-200 border-slate-300"
            >
              <Printer className="h-3.5 w-3.5 mr-1.5 text-blue-600" />
              Print Report
            </Button>

            <Button
              size="sm"
              onClick={handleExportExcel}
              className="text-xs h-9 bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
            >
              <Download className="h-3.5 w-3.5 mr-1.5" />
              Export to Excel
            </Button>
          </div>
        </div>

        {/* Filter Controls Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
          {/* 1. Report Type */}
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
              <FileText className="h-3 w-3 text-slate-400" />
              Report Type
            </label>
            <Select value={reportType} onValueChange={(val) => setReportType(val as AttendanceReportType)}>
              <SelectTrigger className="text-xs h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="dailyCompany">Daily Company Attendance Report</SelectItem>
                <SelectItem value="allCompaniesDaily">All Companies Daily Attendance Report</SelectItem>
                <SelectItem value="presentEmployees">Present Employees Report</SelectItem>
                <SelectItem value="absentEmployees">Absent Employees Report</SelectItem>
                <SelectItem value="halfDayEmployees">Half Day Employees Report</SelectItem>
                <SelectItem value="leaveEmployees">Leave Employees Report</SelectItem>
                <SelectItem value="overtimeEmployees">Overtime (OT) Report</SelectItem>
                <SelectItem value="unmarkedEmployees">Unmarked Employees Report</SelectItem>
                <SelectItem value="employeeHistory">Employee Attendance History</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* 2. Company Selector */}
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
              <Building2 className="h-3 w-3 text-slate-400" />
              Client Company
            </label>
            <Select value={selectedCompanyId} onValueChange={setSelectedCompanyId}>
              <SelectTrigger className="text-xs h-9">
                <SelectValue placeholder="All Companies" />
              </SelectTrigger>
              <SelectContent className="max-h-60">
                <SelectItem value="all">All Companies (~80 Clients)</SelectItem>
                {clients.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* 3. Date Selector */}
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
              <Calendar className="h-3 w-3 text-slate-400" />
              Report Date
            </label>
            <Input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="text-xs h-9 font-mono"
            />
          </div>

          {/* 4. Department Filter */}
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
              <Filter className="h-3 w-3 text-slate-400" />
              Department
            </label>
            <Select value={selectedDept} onValueChange={setSelectedDept}>
              <SelectTrigger className="text-xs h-9">
                <SelectValue placeholder="All Departments" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Departments</SelectItem>
                {departments.map((d) => (
                  <SelectItem key={d} value={d}>
                    {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* 5. Employee Search */}
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
              <Search className="h-3 w-3 text-slate-400" />
              Search Employee
            </label>
            <div className="relative">
              <Input
                placeholder="ID, Name or Code..."
                value={searchEmp}
                onChange={(e) => setSearchEmp(e.target.value)}
                className="text-xs h-9 pr-6"
              />
              {searchEmp && (
                <button
                  type="button"
                  onClick={() => setSearchEmp('')}
                  className="absolute right-2 top-2.5 text-slate-400 hover:text-slate-600"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Printable Report Document Container */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-sm print:border-none print:shadow-none print:p-0">
        {/* Print Header */}
        <div className="border-b border-slate-200 dark:border-slate-700 pb-4 mb-4">
          <div className="flex items-start justify-between">
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white uppercase tracking-tight">
                Gowtham Enterprises
              </h1>
              <p className="text-xs text-slate-500">
                Manpower Supply & Facility Management Payroll ERP
              </p>
              <div className="mt-2 text-sm font-semibold text-blue-700 dark:text-blue-400">
                {reportType === 'dailyCompany' && 'Daily Company Attendance Report'}
                {reportType === 'allCompaniesDaily' && 'All Companies Daily Attendance Report'}
                {reportType === 'presentEmployees' && 'Present Employees Report'}
                {reportType === 'absentEmployees' && 'Absent Employees Report'}
                {reportType === 'halfDayEmployees' && 'Half Day Employees Report'}
                {reportType === 'leaveEmployees' && 'Approved Leave Employees Report'}
                {reportType === 'overtimeEmployees' && 'Overtime (OT) Duty Report'}
                {reportType === 'unmarkedEmployees' && 'Pending / Unmarked Employees Report'}
                {reportType === 'employeeHistory' && 'Employee Attendance History Statement'}
              </div>
            </div>

            <div className="text-right text-xs text-slate-600 dark:text-slate-400 space-y-1">
              <div>
                <strong>Client:</strong> {selectedClient ? selectedClient.name : 'Consolidated (All Clients)'}
              </div>
              <div>
                <strong>Date:</strong> {selectedDate}
              </div>
              <div>
                <strong>Records Count:</strong> {loading && dailyRecords.length === 0 ? '…' : reportData.items.length}
              </div>
              <div className="text-[10px] text-slate-400">
                Generated: {new Date().toLocaleString('en-IN')}
              </div>
            </div>
          </div>
        </div>

        {/* Data Table */}
        <div className="overflow-x-auto">
          {reportData.kind === 'unmarked' ? (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800 border-y border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold">
                  <th className="py-2.5 px-3 w-10 text-center">Sl</th>
                  <th className="py-2.5 px-3">Employee ID</th>
                  <th className="py-2.5 px-3">Old Code</th>
                  <th className="py-2.5 px-3">Employee Name</th>
                  <th className="py-2.5 px-3">Company Name</th>
                  <th className="py-2.5 px-3">Department</th>
                  <th className="py-2.5 px-3">Designation</th>
                  <th className="py-2.5 px-3">Location</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {reportData.items.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-slate-400">
                      No unmarked employees found for {selectedDate}. All eligible personnel recorded!
                    </td>
                  </tr>
                ) : (
                  reportData.items.map((emp, idx) => (
                    <tr key={emp.id} className="hover:bg-slate-50/50">
                      <td className="py-2 px-3 text-center text-slate-400 font-mono">{idx + 1}</td>
                      <td className="py-2 px-3 font-mono font-medium text-slate-900 dark:text-slate-100">
                        {emp.employeeCode}
                      </td>
                      <td className="py-2 px-3 text-slate-500 font-mono">{emp.oldCode || '-'}</td>
                      <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">{emp.name}</td>
                      <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{emp.currentClientName}</td>
                      <td className="py-2 px-3 text-slate-500">{emp.department}</td>
                      <td className="py-2 px-3 text-slate-500">{emp.designation}</td>
                      <td className="py-2 px-3 text-slate-500">{emp.workLocation || '-'}</td>
                      <td className="py-2 px-3 text-center">
                        <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-700 border-amber-300">
                          UNMARKED
                        </Badge>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800 border-y border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold">
                  <th className="py-2.5 px-3 w-10 text-center">Sl</th>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Employee ID</th>
                  <th className="py-2.5 px-3">Old Code</th>
                  <th className="py-2.5 px-3">Employee Name</th>
                  <th className="py-2.5 px-3">Company Name</th>
                  <th className="py-2.5 px-3">Dept / Desig</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                  <th className="py-2.5 px-3 text-center">In Time</th>
                  <th className="py-2.5 px-3 text-center">Out Time</th>
                  <th className="py-2.5 px-3 text-center">Hrs</th>
                  <th className="py-2.5 px-3 text-center">OT</th>
                  <th className="py-2.5 px-3">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {reportData.items.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="py-8 text-center text-slate-400">
                      No records matching selected report criteria.
                    </td>
                  </tr>
                ) : (
                  reportData.items.map((r, idx) => {
                    const statusMeta = ATTENDANCE_STATUSES[r.status] || ATTENDANCE_STATUSES.P;
                    return (
                      <tr key={r.id} className="hover:bg-slate-50/50">
                        <td className="py-2 px-3 text-center text-slate-400 font-mono">{idx + 1}</td>
                        <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {r.date}
                        </td>
                        <td className="py-2 px-3 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {r.employeeCode}
                        </td>
                        <td className="py-2 px-3 text-slate-500 font-mono whitespace-nowrap">{r.oldCode || '-'}</td>
                        <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {r.employeeName}
                        </td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300 max-w-[160px] truncate">
                          {r.companyName}
                        </td>
                        <td className="py-2 px-3 text-slate-500 whitespace-nowrap">
                          {r.department} / {r.designation}
                        </td>
                        <td className="py-2 px-3 text-center whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold border ${statusMeta.borderClass} ${statusMeta.bgClass} ${statusMeta.colorClass}`}
                          >
                            {statusMeta.code} - {statusMeta.label}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-center font-mono">{r.inTime || '-'}</td>
                        <td className="py-2 px-3 text-center font-mono">
                          {r.outTime || '-'}
                          {r.isNextDay && <span className="ml-1 text-[10px] text-blue-600 font-bold">+1d</span>}
                        </td>
                        <td className="py-2 px-3 text-center font-mono font-semibold">{r.workingHours}h</td>
                        <td className="py-2 px-3 text-center font-mono font-semibold text-indigo-600">
                          {r.otHours > 0 ? `${r.otHours}h` : '-'}
                        </td>
                        <td className="py-2 px-3 text-slate-500 max-w-[160px] truncate">{r.remarks || '-'}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Report Footer */}
        <div className="mt-8 pt-4 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs text-slate-500">
          <div>
            Showing <strong>{reportData.items.length}</strong> records • Confirmed for payroll processing
          </div>
          <div className="flex items-center gap-8">
            <div className="text-center">
              <div className="border-b border-slate-400 w-32 mb-1"></div>
              <span>Prepared by HR</span>
            </div>
            <div className="text-center">
              <div className="border-b border-slate-400 w-32 mb-1"></div>
              <span>Authorized Signature</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
