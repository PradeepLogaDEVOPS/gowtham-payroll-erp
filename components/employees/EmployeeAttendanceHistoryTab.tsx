'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Calendar,
  CalendarDays,
  Clock,
  Download,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Coffee,
  Sun,
  Building2,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import { showEmployeeSuccessToast } from '@/components/employees/employeeToast';
import type { Employee, DailyAttendanceRecord, AttendanceCode } from '@/lib/types/domain';
import { exportIndividualEmployeeAttendanceExcel } from '@/lib/excel/attendanceExport';
import { calculatePresentDays, calculatePayableDays } from '@/lib/attendance/calculations';

interface EmployeeAttendanceHistoryTabProps {
  employeeId: string;
  employee: Employee;
}

interface AttendanceRecordItem {
  id: string;
  date: string;
  status: AttendanceCode;
  inTime?: string | null;
  outTime?: string | null;
  workingHours: number;
  otHours: number;
  remarks?: string | null;
}

export function EmployeeAttendanceHistoryTab({
  employeeId,
  employee,
}: EmployeeAttendanceHistoryTabProps) {
  const { toast } = useToast();
  const [selectedMonth, setSelectedMonth] = useState<string>('2026-11');
  const [records, setRecords] = useState<AttendanceRecordItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [downloading, setDownloading] = useState<boolean>(false);

  const fetchAttendance = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/attendance?employeeId=${encodeURIComponent(employeeId)}&month=${encodeURIComponent(selectedMonth)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.ok && Array.isArray(data.records)) {
          const mapped: AttendanceRecordItem[] = data.records.map((r: any) => ({
            id: r.id,
            date: r.date,
            status: r.status,
            inTime: r.in_time,
            outTime: r.out_time,
            workingHours: r.working_hours || 0,
            otHours: r.ot_hours || 0,
            remarks: r.remarks,
          }));
          setRecords(mapped);
          return;
        }
      }
      setRecords([]);
    } catch {
      setRecords([]);
    } finally {
      setLoading(false);
    }
  }, [employeeId, selectedMonth]);

  useEffect(() => {
    fetchAttendance();
  }, [fetchAttendance]);

  // Summary counts
  const summary = useMemo(() => {
    const [yStr, mStr] = selectedMonth.split('-');
    const year = parseInt(yStr, 10);
    const month = parseInt(mStr, 10);
    const daysInMonth = new Date(year, month, 0).getDate();

    let purePresentDays = 0;
    let compensatoryOffs = 0;
    let casualLeaves = 0;
    let absentDays = 0;
    let halfDays = 0;
    let leaveDays = 0;
    let weeklyOffs = 0;
    let holidays = 0;
    let nationalHolidays = 0;
    let festivalHolidays = 0;
    let compensatoryHolidays = 0;
    let totalWorkingHours = 0;
    let totalOvertimeHours = 0;

    for (const r of records) {
      totalWorkingHours += r.workingHours || 0;
      totalOvertimeHours += r.otHours || 0;

      switch (r.status) {
        case 'P':
          purePresentDays++;
          break;
        case 'CO':
          compensatoryOffs++;
          break;
        case 'CL':
          casualLeaves++;
          leaveDays++;
          break;
        case 'A':
          absentDays++;
          break;
        case 'HD':
          halfDays++;
          break;
        case 'PL':
        case 'SL':
        case 'LWP':
        case 'L':
          leaveDays++;
          break;
        case 'WO':
          weeklyOffs++;
          break;
        case 'H':
        case 'PH':
          holidays++;
          break;
        case 'NH':
          nationalHolidays++;
          break;
        case 'FH':
          festivalHolidays++;
          break;
        case 'CHD':
          compensatoryHolidays++;
          break;
      }
    }

    const presentDays = calculatePresentDays({
      presentDays: purePresentDays,
      compensatoryOffs,
      casualLeaves,
      halfDays,
      compensatoryHolidays,
      nationalHolidays,
      festivalHolidays,
    });

    // FINAL PAYABLE DAYS BUSINESS RULE: Present Days + PH (WO, Absent & LWP excluded)
    const totalPayableDays = calculatePayableDays({
      presentDays: purePresentDays,
      compensatoryOffs,
      casualLeaves,
      publicHolidays: holidays,
      nationalHolidays,
      festivalHolidays,
      compensatoryHolidays,
      halfDays,
    });

    return {
      daysInMonth,
      presentDays,
      absentDays,
      halfDays,
      leaveDays,
      weeklyOffs,
      holidays,
      totalPayableDays: Math.round(totalPayableDays * 10) / 10,
      totalWorkingHours: Math.round(totalWorkingHours * 10) / 10,
      totalOvertimeHours: Math.round(totalOvertimeHours * 10) / 10,
    };
  }, [records, selectedMonth]);

  const handleExport = async () => {
    setDownloading(true);
    try {
      const domainRecords: DailyAttendanceRecord[] = records.map((r) => ({
        id: r.id,
        employeeId: employee.id,
        employeeCode: employee.employeeCode || employee.employeeId || '',
        employeeName: employee.name,
        companyId: employee.currentClientId || '',
        companyName: employee.currentClientName || '',
        department: employee.department || '',
        designation: employee.designation || '',
        date: r.date,
        status: r.status,
        inTime: r.inTime || undefined,
        outTime: r.outTime || undefined,
        workingHours: r.workingHours,
        otHours: r.otHours,
        remarks: r.remarks || undefined,
        createdAt: '' as any,
        updatedAt: '' as any,
        createdBy: 'system',
        updatedBy: 'system',
      }));

      const blob = await exportIndividualEmployeeAttendanceExcel(
        {
          employeeCode: employee.employeeCode || employee.employeeId || '',
          name: employee.name,
          currentClientName: employee.currentClientName,
          department: employee.department,
          designation: employee.designation,
        },
        domainRecords,
        selectedMonth
      );

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Attendance_${employee.employeeCode || employee.id}_${selectedMonth}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      showEmployeeSuccessToast({
        title: 'Export Complete',
        description: `Exported attendance register for ${employee.name}.`,
      });
    } catch (err) {
      toast({
        title: 'Export Failed',
        description: err instanceof Error ? err.message : 'Failed to export.',
        variant: 'destructive',
      });
    } finally {
      setDownloading(false);
    }
  };

  const getStatusBadge = (status: AttendanceCode) => {
    switch (status) {
      case 'P':
        return <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300">Present (P)</Badge>;
      case 'A':
        return <Badge className="bg-rose-100 text-rose-800 border-rose-300">Absent (A)</Badge>;
      case 'HD':
        return <Badge className="bg-amber-100 text-amber-800 border-amber-300">Half Day (HD)</Badge>;
      case 'WO':
        return <Badge className="bg-blue-100 text-blue-800 border-blue-300">Weekly Off (WO)</Badge>;
      case 'PL':
      case 'SL':
      case 'CL':
        return <Badge className="bg-purple-100 text-purple-800 border-purple-300">Leave ({status})</Badge>;
      case 'H':
      case 'PH':
      case 'NH':
        return <Badge className="bg-cyan-100 text-cyan-800 border-cyan-300">Holiday ({status})</Badge>;
      case 'LWP':
        return <Badge className="bg-slate-200 text-slate-800 border-slate-300">LWP</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  return (
    <div className="space-y-4">
      {/* Month Filter & Export Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 text-blue-600">
            <CalendarDays className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Employee Attendance History
            </h3>
            <p className="text-xs text-slate-500">
              Daily check-ins, shift hours, overtime, and monthly payable calculations
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="w-40">
            <Select value={selectedMonth} onValueChange={setSelectedMonth}>
              <SelectTrigger className="h-8 text-xs font-mono">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="2026-11">November 2026</SelectItem>
                <SelectItem value="2026-10">October 2026</SelectItem>
                <SelectItem value="2026-09">September 2026</SelectItem>
                <SelectItem value="2026-08">August 2026</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <Button
            size="sm"
            variant="outline"
            onClick={handleExport}
            disabled={downloading}
            className="h-8 text-xs text-emerald-700 border-emerald-300 hover:bg-emerald-50"
          >
            <Download className="h-3.5 w-3.5 mr-1 text-emerald-600" />
            Export Excel
          </Button>
        </div>
      </div>

      {/* Monthly Summary KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
        <Card className="p-3 bg-slate-50 dark:bg-slate-800/40 border-slate-200">
          <p className="text-[11px] font-medium text-slate-500">Calendar Days</p>
          <p className="text-lg font-bold text-slate-900 dark:text-white">{summary.daysInMonth}</p>
        </Card>

        <Card className="p-3 bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200">
          <p className="text-[11px] font-medium text-emerald-700">Present Days</p>
          <p className="text-lg font-bold text-emerald-900 dark:text-emerald-300">{summary.presentDays}</p>
        </Card>

        <Card className="p-3 bg-amber-50 dark:bg-amber-950/20 border-amber-200">
          <p className="text-[11px] font-medium text-amber-700">Half Days</p>
          <p className="text-lg font-bold text-amber-900 dark:text-amber-300">{summary.halfDays}</p>
        </Card>

        <Card className="p-3 bg-rose-50 dark:bg-rose-950/20 border-rose-200">
          <p className="text-[11px] font-medium text-rose-700">Absent Days</p>
          <p className="text-lg font-bold text-rose-900 dark:text-rose-300">{summary.absentDays}</p>
        </Card>

        <Card className="p-3 bg-purple-50 dark:bg-purple-950/20 border-purple-200">
          <p className="text-[11px] font-medium text-purple-700">Leaves</p>
          <p className="text-lg font-bold text-purple-900 dark:text-purple-300">{summary.leaveDays}</p>
        </Card>

        <Card className="p-3 bg-blue-50 dark:bg-blue-950/20 border-blue-200">
          <p className="text-[11px] font-medium text-blue-700">Weekly Offs</p>
          <p className="text-lg font-bold text-blue-900 dark:text-blue-300">{summary.weeklyOffs}</p>
        </Card>

        <Card className="p-3 bg-indigo-50 dark:bg-indigo-950/20 border-indigo-200">
          <p className="text-[11px] font-medium text-indigo-700">Payable Days</p>
          <p className="text-lg font-bold text-indigo-900 dark:text-indigo-300">{summary.totalPayableDays}</p>
        </Card>

        <Card className="p-3 bg-slate-50 dark:bg-slate-800/40 border-slate-200">
          <p className="text-[11px] font-medium text-slate-500">Work / OT Hrs</p>
          <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
            {summary.totalWorkingHours}h / {summary.totalOvertimeHours}h
          </p>
        </Card>
      </div>

      {/* Attendance Log Table */}
      <Card>
        <CardHeader className="py-3 px-4 border-b border-slate-100 dark:border-slate-800 flex flex-row items-center justify-between">
          <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Daily Attendance Records ({records.length} logged)
          </CardTitle>
          <Badge variant="outline" className="text-xs">
            {selectedMonth}
          </Badge>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="py-12 text-center text-xs text-slate-400">Loading attendance records...</div>
          ) : records.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              No attendance records recorded for this employee in {selectedMonth}.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500 font-semibold border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3">Check-in</th>
                    <th className="py-2 px-3">Check-out</th>
                    <th className="py-2 px-3">Work Hours</th>
                    <th className="py-2 px-3">OT Hours</th>
                    <th className="py-2 px-3">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {records.map((r) => (
                    <tr key={r.id || r.date} className="hover:bg-slate-50/50">
                      <td className="py-2.5 px-3 font-mono font-medium">{r.date}</td>
                      <td className="py-2.5 px-3">{getStatusBadge(r.status)}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{r.inTime || '—'}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-600">{r.outTime || '—'}</td>
                      <td className="py-2.5 px-3 font-mono font-medium">{r.workingHours > 0 ? `${r.workingHours}h` : '—'}</td>
                      <td className="py-2.5 px-3 font-mono">{r.otHours > 0 ? <span className="text-teal-600 font-semibold">+{r.otHours}h</span> : '—'}</td>
                      <td className="py-2.5 px-3 text-slate-500 max-w-[200px] truncate">{r.remarks || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
