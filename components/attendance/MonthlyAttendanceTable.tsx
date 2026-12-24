'use client';

import React, { useState, useMemo } from 'react';
import {
  Search,
  Filter,
  Download,
  Calendar,
  Eye,
  FileSpreadsheet,
  Printer,
  ChevronLeft,
  ChevronRight,
  Building2,
  Users,
  Grid3X3,
  ListFilter,
  CheckCircle2,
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
import dynamic from 'next/dynamic';
import type { MonthlyEmployeeAttendance, AttendanceCode, Employee } from '@/lib/types/domain';
import { ATTENDANCE_STATUSES, getDaysInMonth, getEmployeeMonthEligibility } from '@/lib/attendance/calculations';
import { calculateMonthCalendarMetrics, type MonthCalendarMetrics } from '@/lib/attendance/workCalendarHelper';
import type { SelectedCellDetail } from './DailyAttendanceCellModal';

const DailyAttendanceCellModal = dynamic(
  () => import('./DailyAttendanceCellModal').then((mod) => mod.DailyAttendanceCellModal),
  { ssr: false }
);
const EmployeeDailyDetailModal = dynamic(
  () => import('./EmployeeDailyDetailModal').then((mod) => mod.EmployeeDailyDetailModal),
  { ssr: false }
);

interface MonthlyAttendanceTableProps {
  monthlyData: MonthlyEmployeeAttendance[];
  totalMasterEmployees?: number;
  masterEmployees?: Employee[];
  selectedClientId: string;
  year: number;
  month: number;
  userRole?: string;
  onYearChange?: (year: number) => void;
  onMonthChange?: (month: number) => void;
  onExportMonthly: () => void;
  onExportGrid: () => void;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function MonthlyAttendanceTable({
  monthlyData,
  totalMasterEmployees,
  masterEmployees = [],
  selectedClientId,
  year,
  month,
  userRole,
  onYearChange,
  onMonthChange,
  onExportMonthly,
  onExportGrid,
}: MonthlyAttendanceTableProps) {
  const [search, setSearch] = useState('');
  const [selectedDepartment, setSelectedDepartment] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'summary'>('grid');

  // Pagination state for ultra-fast rendering with 3,000+ employees
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(25);

  // Modals state
  const [detailModalEmployee, setDetailModalEmployee] =
    useState<MonthlyEmployeeAttendance | null>(null);
  const [selectedCellDetail, setSelectedCellDetail] = useState<SelectedCellDetail | null>(null);

  const daysInMonth = useMemo(() => getDaysInMonth(year, month), [year, month]);
  const daysArray = useMemo(() => Array.from({ length: daysInMonth }, (_, i) => i + 1), [daysInMonth]);

  // Dynamic Monthly Calendar Metrics (Calendar Days, Scheduled Weekly Offs, Scheduled Working Days)
  const monthStr = useMemo(() => `${year}-${String(month).padStart(2, '0')}`, [year, month]);
  const fallbackCalendarMetrics = useMemo(() => calculateMonthCalendarMetrics(monthStr, [0]), [monthStr]);
  const [persistedCalendarMetrics, setPersistedCalendarMetrics] = useState<MonthCalendarMetrics | null>(null);
  const calendarMetrics = persistedCalendarMetrics || fallbackCalendarMetrics;

  const [manualSchedInput, setManualSchedInput] = useState<string>('');
  const [savingManualSched, setSavingManualSched] = useState(false);
  const [manualSchedStatus, setManualSchedStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const isSuperAdmin = userRole === 'superAdmin';
  const canEditManualSched = isSuperAdmin && Boolean(selectedClientId) && selectedClientId !== 'all';

  // Load saved company + month calendar configuration whenever company or payroll period changes
  React.useEffect(() => {
    let cancelled = false;
    setManualSchedStatus(null);
    if (!selectedClientId || selectedClientId === 'all') {
      setPersistedCalendarMetrics(null);
      setManualSchedInput(String(fallbackCalendarMetrics.scheduledWorkingDays));
      return;
    }

    fetch(`/api/v1/attendance/calendar?month=${encodeURIComponent(monthStr)}&clientId=${encodeURIComponent(selectedClientId)}`)
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (res.ok && data?.ok && data.metrics) {
          setPersistedCalendarMetrics(data.metrics);
          setManualSchedInput(String(data.metrics.scheduledWorkingDays));
        } else {
          setPersistedCalendarMetrics(null);
          setManualSchedInput(String(fallbackCalendarMetrics.scheduledWorkingDays));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPersistedCalendarMetrics(null);
          setManualSchedInput(String(fallbackCalendarMetrics.scheduledWorkingDays));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [monthStr, selectedClientId, fallbackCalendarMetrics.scheduledWorkingDays]);

  const handleSaveManualScheduledWorkingDays = async (clearToAuto = false) => {
    if (!canEditManualSched) return;
    const maxDays = calendarMetrics.totalCalendarDays;
    let payloadValue: number | null = null;

    if (!clearToAuto) {
      const parsed = Number(manualSchedInput.trim());
      if (!manualSchedInput.trim() || !Number.isFinite(parsed) || parsed < 1 || parsed > maxDays) {
        setManualSchedStatus({
          type: 'error',
          text: `Enter a valid number between 1 and ${maxDays}.`,
        });
        return;
      }
      payloadValue = parsed;
    }

    setSavingManualSched(true);
    setManualSchedStatus(null);
    try {
      const res = await fetch('/api/v1/attendance/calendar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month: monthStr,
          clientId: selectedClientId,
          manualScheduledWorkingDays: payloadValue,
          preserveExistingCalendar: true,
          manualOnly: true,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data.metrics) {
        setManualSchedStatus({
          type: 'error',
          text: data?.error || 'Failed to save Scheduled Working Days.',
        });
        return;
      }
      setPersistedCalendarMetrics(data.metrics);
      setManualSchedInput(String(data.metrics.scheduledWorkingDays));
      setManualSchedStatus({
        type: 'success',
        text: clearToAuto
          ? `Reset to automatic (${data.metrics.scheduledWorkingDays} days).`
          : `Saved (${data.metrics.scheduledWorkingDays} days).`,
      });
    } catch {
      setManualSchedStatus({
        type: 'error',
        text: 'Network error saving Scheduled Working Days.',
      });
    } finally {
      setSavingManualSched(false);
    }
  };

  // Reset pagination when filters change
  React.useEffect(() => {
    setCurrentPage(1);
  }, [search, selectedDepartment, selectedClientId, pageSize]);

  // Extract unique departments for filtering
  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const m of monthlyData) {
      if (m.department) set.add(m.department);
    }
    return Array.from(set).sort();
  }, [monthlyData]);

  // Filtered list strictly respecting company, department, and search
  const filteredData = useMemo(() => {
    return monthlyData.filter((item) => {
      // Company filter
      if (selectedClientId !== 'all' && item.companyId !== selectedClientId) {
        return false;
      }

      // Department filter
      if (selectedDepartment !== 'all' && item.department !== selectedDepartment) {
        return false;
      }

      // Search
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const matchCode = item.employeeCode.toLowerCase().includes(q);
        const matchName = item.employeeName.toLowerCase().includes(q);
        const matchOld = (item.oldCode || '').toLowerCase().includes(q);
        const matchCompany = (item.companyName || '').toLowerCase().includes(q);
        const matchDept = (item.department || '').toLowerCase().includes(q);
        const matchDesig = (item.designation || '').toLowerCase().includes(q);
        if (!matchCode && !matchName && !matchOld && !matchCompany && !matchDept && !matchDesig) {
          return false;
        }
      }

      return true;
    });
  }, [monthlyData, selectedClientId, selectedDepartment, search]);

  const totalPages = Math.max(1, Math.ceil(filteredData.length / pageSize));
  const startIndex = (currentPage - 1) * pageSize;
  const paginatedData = useMemo(() => {
    return filteredData.slice(startIndex, startIndex + pageSize);
  }, [filteredData, startIndex, pageSize]);

  // Daily totals across all filtered employees for each day (1 to daysInMonth)
  const dayColumnTotals = useMemo(() => {
    const presentByDay: number[] = new Array(daysInMonth + 1).fill(0);
    const absentByDay: number[] = new Array(daysInMonth + 1).fill(0);

    for (const row of filteredData) {
      for (let d = 1; d <= daysInMonth; d++) {
        const dayStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const status = row.dailyStatuses[dayStr];
        if (status === 'P' || status === 'HD') {
          presentByDay[d] += status === 'P' ? 1 : 0.5;
        } else if (status === 'A') {
          absentByDay[d] += 1;
        }
      }
    }
    return { presentByDay, absentByDay };
  }, [filteredData, daysInMonth, year, month]);

  // Aggregated totals across all filtered rows
  const totals = useMemo(() => {
    return filteredData.reduce(
      (acc, r) => {
        acc.purePresent += r.purePresentDays ?? r.presentDays;
        acc.present += r.presentDays;
        acc.co += r.compensatoryOffs || 0;
        acc.absent += r.absentDays;
        acc.halfDays += r.halfDays;
        acc.pl += r.paidLeave;
        acc.sl += r.sickLeave;
        acc.cl += r.casualLeave;
        acc.wo += r.weeklyOff;
        acc.ph += r.publicHolidays ?? r.holidays ?? 0;
        acc.nh += r.nationalHolidays || 0;
        acc.fh += r.festivalHolidays || 0;
        acc.chd += r.compensatoryHolidays || 0;
        acc.h += r.holidays;
        acc.lwp += r.leaveWithoutPay;
        acc.payableDays += r.totalPayableDays;
        acc.missing += r.missingDays;
        acc.totalWorkingDays += r.totalWorkingDays ?? (r.presentDays + r.halfDays * 0.5);
        acc.leaveDays += r.leaveDays ?? (r.paidLeave + r.sickLeave + r.casualLeave + r.leaveWithoutPay + (r.generalLeaves || 0));
        acc.workingHours += r.totalWorkingHours || 0;
        acc.regularHours += r.totalRegularHours !== undefined ? r.totalRegularHours : Math.min(r.totalWorkingHours || 0, (r.presentDays + r.halfDays) * 8);
        const empCalcOt = r.totalCalculatedOtHours ?? r.otHours ?? 0;
        const empAppOt =
          r.totalApprovedOtHours && r.totalApprovedOtHours > 0
            ? r.totalApprovedOtHours
            : empCalcOt;
        acc.calcOt += empCalcOt;
        acc.appOt += empAppOt;
        acc.lateArrivals += r.lateArrivals || 0;
        acc.earlyDepartures += r.earlyDepartures || 0;
        return acc;
      },
      {
        purePresent: 0,
        present: 0,
        co: 0,
        absent: 0,
        halfDays: 0,
        pl: 0,
        sl: 0,
        cl: 0,
        wo: 0,
        ph: 0,
        nh: 0,
        fh: 0,
        chd: 0,
        h: 0,
        lwp: 0,
        payableDays: 0,
        missing: 0,
        totalWorkingDays: 0,
        leaveDays: 0,
        workingHours: 0,
        regularHours: 0,
        calcOt: 0,
        appOt: 0,
        lateArrivals: 0,
        earlyDepartures: 0,
      }
    );
  }, [filteredData]);

  const headcountSummary = useMemo(() => {
    let withAttendance = 0;
    let zeroAttendance = 0;
    for (const r of monthlyData) {
      const hasAtt =
        r.presentDays +
          r.absentDays +
          r.halfDays +
          r.weeklyOff +
          r.paidLeave +
          r.sickLeave +
          r.casualLeave +
          r.holidays +
          (r.publicHolidays || 0) +
          r.leaveWithoutPay >
        0;
      if (hasAtt) withAttendance += 1;
      else zeroAttendance += 1;
    }
    const resignedInMonth = masterEmployees.filter(
      (emp) => getEmployeeMonthEligibility(emp, year, month).exitedInMonth
    ).length;
    return {
      totalMaster: totalMasterEmployees ?? monthlyData.length,
      eligibleForMonth: monthlyData.length,
      withAttendance,
      zeroAttendance,
      resignedInMonth,
    };
  }, [monthlyData, masterEmployees, totalMasterEmployees, year, month]);

  // Month navigation handlers
  const handlePrevMonth = () => {
    if (!onMonthChange || !onYearChange) return;
    if (month === 1) {
      onYearChange(year - 1);
      onMonthChange(12);
    } else {
      onMonthChange(month - 1);
    }
  };

  const handleNextMonth = () => {
    if (!onMonthChange || !onYearChange) return;
    if (month === 12) {
      onYearChange(year + 1);
      onMonthChange(1);
    } else {
      onMonthChange(month + 1);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleCellClick = (
    row: MonthlyEmployeeAttendance,
    day: number,
    e: React.MouseEvent
  ) => {
    e.stopPropagation();
    const dayStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const statusCode = row.dailyStatuses[dayStr];
    const record = row.dailyRecords ? row.dailyRecords[dayStr] : null;

    setSelectedCellDetail({
      employeeId: row.employeeId,
      employeeCode: row.employeeCode,
      employeeName: row.employeeName,
      companyName: row.companyName,
      department: row.department,
      designation: row.designation,
      dateStr: dayStr,
      statusCode,
      record,
    });
  };

  const getStatusBadge = (code?: AttendanceCode) => {
    if (!code || code === 'UNMARKED') {
      return (
        <span className="text-slate-300 dark:text-slate-600 font-bold select-none cursor-pointer hover:text-slate-500">
          —
        </span>
      );
    }

    const meta = ATTENDANCE_STATUSES[code];
    let colorStyle = 'text-slate-700 bg-slate-100';

    switch (code) {
      case 'P':
        colorStyle = 'text-emerald-700 bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-400 font-bold';
        break;
      case 'A':
        colorStyle = 'text-rose-700 bg-rose-100 dark:bg-rose-950/60 dark:text-rose-400 font-bold';
        break;
      case 'HD':
        colorStyle = 'text-amber-800 bg-amber-100 dark:bg-amber-950/60 dark:text-amber-400 font-bold';
        break;
      case 'WO':
      case 'CO':
        colorStyle = 'text-blue-700 bg-blue-100 dark:bg-blue-950/60 dark:text-blue-400 font-semibold';
        break;
      case 'PL':
        colorStyle = 'text-indigo-700 bg-indigo-100 dark:bg-indigo-950/60 dark:text-indigo-400 font-semibold';
        break;
      case 'SL':
        colorStyle = 'text-purple-700 bg-purple-100 dark:bg-purple-950/60 dark:text-purple-400 font-semibold';
        break;
      case 'CL':
        colorStyle = 'text-teal-700 bg-teal-100 dark:bg-teal-950/60 dark:text-teal-400 font-semibold';
        break;
      case 'H':
      case 'PH':
      case 'NH':
        colorStyle = 'text-cyan-700 bg-cyan-100 dark:bg-cyan-950/60 dark:text-cyan-400 font-semibold';
        break;
      case 'FH':
        colorStyle = 'text-violet-700 bg-violet-100 dark:bg-violet-950/60 dark:text-violet-400 font-semibold';
        break;
      case 'CHD':
        colorStyle = 'text-sky-700 bg-sky-100 dark:bg-sky-950/60 dark:text-sky-400 font-bold';
        break;
      case 'L':
        colorStyle = 'text-fuchsia-700 bg-fuchsia-100 dark:bg-fuchsia-950/60 dark:text-fuchsia-400 font-semibold';
        break;
      case 'LWP':
        colorStyle = 'text-orange-700 bg-orange-100 dark:bg-orange-950/60 dark:text-orange-400 font-semibold';
        break;
      default:
        break;
    }

    return (
      <span
        className={`inline-flex items-center justify-center w-6 h-6 rounded text-[11px] font-mono transition-transform hover:scale-110 cursor-pointer ${colorStyle}`}
        title={`${meta?.label || code}`}
      >
        {code}
      </span>
    );
  };

  return (
    <div className="space-y-3">
      {/* Search, Filter & Month Navigation Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 shadow-sm flex flex-wrap items-center justify-between gap-3 print:hidden">
        {/* Left: Search & Department */}
        <div className="flex items-center gap-2 flex-1 min-w-[280px]">
          <div className="relative flex-1 max-w-xs">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Search employee, ID, designation..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 text-xs h-9 bg-slate-50 dark:bg-slate-800/50"
            />
          </div>

          <Select value={selectedDepartment} onValueChange={setSelectedDepartment}>
            <SelectTrigger className="w-[140px] text-xs h-9">
              <SelectValue placeholder="Department" />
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

        {/* Center: Month & Year Navigator */}
        {onMonthChange && onYearChange && (
          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
            <Button
              variant="ghost"
              size="sm"
              onClick={handlePrevMonth}
              className="h-7 w-7 p-0 text-slate-600 dark:text-slate-300"
              title="Previous Month"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>

            <Select value={String(month)} onValueChange={(val) => onMonthChange(Number(val))}>
              <SelectTrigger className="h-7 text-xs font-semibold border-0 bg-transparent px-2 w-[110px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MONTH_NAMES.map((name, i) => (
                  <SelectItem key={name} value={String(i + 1)}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={String(year)} onValueChange={(val) => onYearChange(Number(val))}>
              <SelectTrigger className="h-7 text-xs font-semibold border-0 bg-transparent px-2 w-[80px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[2024, 2025, 2026, 2027, 2028].map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              variant="ghost"
              size="sm"
              onClick={handleNextMonth}
              className="h-7 w-7 p-0 text-slate-600 dark:text-slate-300"
              title="Next Month"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        )}

        {/* Right: View Mode Toggle & Action Buttons */}
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-50 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 ${
                viewMode === 'grid'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Grid3X3 className="h-3.5 w-3.5" />
              Dynamic Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode('summary')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 ${
                viewMode === 'summary'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <ListFilter className="h-3.5 w-3.5" />
              Summary Totals
            </button>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={onExportGrid}
            className="text-xs h-9 text-slate-700 dark:text-slate-200"
            title="Download Excel register with Day 01 through Day 31"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5 text-emerald-600" />
            Export Grid (.xlsx)
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handlePrint}
            className="text-xs h-9 text-slate-700 dark:text-slate-200"
            title="Print monthly attendance register"
          >
            <Printer className="h-3.5 w-3.5 mr-1.5 text-blue-600" />
            Print
          </Button>
        </div>
      </div>

      {/* Month-Wise Headcount & Totals Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-xs print:hidden">
        <div className="bg-white border border-slate-200 rounded-lg p-2.5">
          <span className="text-[10px] text-slate-500 block">Master Employees</span>
          <span className="font-bold text-slate-900">{headcountSummary.totalMaster}</span>
        </div>
        <div className="bg-indigo-50/70 border border-indigo-200 rounded-lg p-2.5">
          <span className="text-[10px] text-indigo-700 block">Eligible ({MONTH_NAMES[month - 1]})</span>
          <span className="font-bold text-indigo-900">{headcountSummary.eligibleForMonth}</span>
        </div>
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-2.5">
          <span className="text-[10px] text-emerald-700 block">With Attendance</span>
          <span className="font-bold text-emerald-900">{headcountSummary.withAttendance}</span>
        </div>
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5">
          <span className="text-[10px] text-slate-500 block">Zero Attendance</span>
          <span className="font-bold text-slate-800">{headcountSummary.zeroAttendance}</span>
        </div>
        <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-2.5">
          <span className="text-[10px] text-amber-800 block">Resigned in Month</span>
          <span className="font-bold text-amber-900">{headcountSummary.resignedInMonth}</span>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-2.5">
          <span className="text-[10px] text-slate-500 block">Total Working Days</span>
          <span className="font-bold text-slate-900">{totals.totalWorkingDays.toFixed(1)}</span>
        </div>
        <div className="bg-blue-50/70 border border-blue-200 rounded-lg p-2.5">
          <span className="text-[10px] text-blue-700 block">Total Payable Days</span>
          <span className="font-bold text-blue-900">{totals.payableDays.toFixed(1)}</span>
        </div>
        <div className="bg-orange-50/70 border border-orange-200 rounded-lg p-2.5">
          <span className="text-[10px] text-orange-700 block">Total OT Hours</span>
          <span className="font-bold text-orange-900">{totals.calcOt.toFixed(1)}h</span>
        </div>
      </div>

      {/* Monthly Calculation Reference Bar */}
      <div className="bg-gradient-to-r from-blue-50/90 via-indigo-50/70 to-slate-50 border border-blue-200 dark:border-blue-900/60 dark:from-slate-900 dark:via-blue-950/40 dark:to-slate-900 rounded-xl p-3 shadow-xs print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-indigo-700 dark:text-indigo-400" />
            <span className="text-xs font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wide">
              Monthly Calculation Reference — {MONTH_NAMES[month - 1]} {year}
            </span>
            <Badge variant="outline" className="text-[10px] bg-white/80 dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 border-indigo-200 font-mono">
              Work Calendar
            </Badge>
          </div>

          <div className="flex items-center gap-4 text-xs">
            <div className="flex items-center gap-1.5 bg-white/80 dark:bg-slate-800 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700">
              <span className="text-slate-500 dark:text-slate-400">Calendar Days:</span>
              <strong className="font-mono text-slate-900 dark:text-white font-bold">{calendarMetrics.totalCalendarDays}</strong>
            </div>

            <div className="flex items-center gap-1.5 bg-white/80 dark:bg-slate-800 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700">
              <span className="text-slate-500 dark:text-slate-400">Scheduled Weekly Offs:</span>
              <strong className="font-mono text-blue-700 dark:text-blue-400 font-bold">{calendarMetrics.weeklyOffDays}</strong>
              <span className="text-[10px] text-slate-400">({calendarMetrics.weeklyOffWeekdayNames.join(', ')})</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 bg-indigo-100/80 dark:bg-indigo-950/80 px-2.5 py-1 rounded-md border border-indigo-300 dark:border-indigo-800">
              <span className="text-indigo-950 dark:text-indigo-200 font-medium">Scheduled Working Days:</span>
              {canEditManualSched ? (
                <>
                  <input
                    type="number"
                    min={1}
                    max={calendarMetrics.totalCalendarDays}
                    step={1}
                    aria-label="Scheduled Working Days"
                    value={manualSchedInput}
                    onChange={(e) => {
                      setManualSchedInput(e.target.value);
                      if (manualSchedStatus) setManualSchedStatus(null);
                    }}
                    className="w-16 h-6 px-1.5 rounded border border-indigo-300 bg-white text-indigo-950 font-mono font-black text-sm text-center focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={savingManualSched}
                    onClick={() => handleSaveManualScheduledWorkingDays(false)}
                    className="h-6 px-2 text-[10px] font-semibold bg-[#14263F] text-white hover:bg-[#1b3252]"
                  >
                    {savingManualSched ? 'Saving...' : 'Save'}
                  </Button>
                  {calendarMetrics.isScheduledWorkingDaysManual && (
                    <button
                      type="button"
                      disabled={savingManualSched}
                      onClick={() => handleSaveManualScheduledWorkingDays(true)}
                      className="text-[10px] text-indigo-800 hover:underline font-semibold px-1"
                    >
                      Auto
                    </button>
                  )}
                </>
              ) : (
                <strong className="font-mono text-indigo-900 dark:text-indigo-300 font-black text-sm">
                  {calendarMetrics.scheduledWorkingDays}
                </strong>
              )}
              <Badge
                variant="outline"
                className={`text-[9px] px-1 py-0 ${
                  calendarMetrics.isScheduledWorkingDaysManual
                    ? 'bg-amber-100 text-amber-900 border-amber-300'
                    : 'bg-white text-slate-600 border-slate-200'
                }`}
              >
                {calendarMetrics.isScheduledWorkingDaysManual ? 'Manual' : 'Auto'}
              </Badge>
            </div>
          </div>
        </div>

        <div className="mt-2 pt-2 border-t border-blue-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
          <span>
            {calendarMetrics.isScheduledWorkingDaysManual ? (
              <>
                Manual Override: <code className="font-mono font-bold text-amber-900 dark:text-amber-300">Scheduled Working Days = {calendarMetrics.scheduledWorkingDays} Days</code>{' '}
                <span className="text-[10px] text-slate-500">
                  (Auto was {calendarMetrics.autoScheduledWorkingDays ?? Math.max(0, calendarMetrics.totalCalendarDays - calendarMetrics.weeklyOffDays)}; Weekly Offs remain {calendarMetrics.weeklyOffDays})
                </span>
              </>
            ) : (
              <>
                Formula: <code className="font-mono font-bold text-indigo-900 dark:text-indigo-300">Scheduled Working Days = Calendar Days ({calendarMetrics.totalCalendarDays}) − Configured Weekly Off Days ({calendarMetrics.weeklyOffDays}) = {calendarMetrics.scheduledWorkingDays} Days</code>
              </>
            )}
          </span>
          {manualSchedStatus ? (
            <span className={`text-[10px] font-semibold ${manualSchedStatus.type === 'error' ? 'text-rose-600' : 'text-emerald-700'}`}>
              {manualSchedStatus.text}
            </span>
          ) : (
            <span className="text-[10px] text-slate-500 italic">
              Common monthly reference for salary calculations (Rate Per Day, Inc. Rate/Hr, Earned Basic, DA, EL)
            </span>
          )}
        </div>
      </div>

      {/* Print-Only Header */}
      <div className="hidden print:block mb-4 border-b border-slate-300 pb-2">
        <h2 className="text-xl font-bold text-slate-900">Gowtham Enterprises — Monthly Attendance Register</h2>
        <p className="text-sm text-slate-600">
          Period: {MONTH_NAMES[month - 1]} {year} • Total Employees: {filteredData.length}
        </p>
      </div>

      {/* Attendance Status Code Legend Bar */}
      <div className="bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-600 dark:text-slate-300 print:text-[9px]">
        <span className="font-semibold text-slate-900 dark:text-white">Attendance Codes:</span>
        <span className="flex items-center gap-1">
          <span className="w-4 h-4 rounded bg-emerald-100 text-emerald-700 font-bold flex items-center justify-center text-[10px]">P</span>
          Present
        </span>
        <span className="flex items-center gap-1">
          <span className="w-4 h-4 rounded bg-rose-100 text-rose-700 font-bold flex items-center justify-center text-[10px]">A</span>
          Absent
        </span>
        <span className="flex items-center gap-1">
          <span className="w-4 h-4 rounded bg-amber-100 text-amber-800 font-bold flex items-center justify-center text-[10px]">HD</span>
          Half Day
        </span>
        <span className="flex items-center gap-1">
          <span className="w-4 h-4 rounded bg-blue-100 text-blue-700 font-bold flex items-center justify-center text-[10px]">WO</span>
          Weekly Off
        </span>
        <span className="flex items-center gap-1">
          <span className="w-4 h-4 rounded bg-blue-100 text-blue-700 font-bold flex items-center justify-center text-[10px]">CO</span>
          CO – Compensatory Off
        </span>
        <span className="flex items-center gap-1">
          <span className="w-4 h-4 rounded bg-indigo-100 text-indigo-700 font-bold flex items-center justify-center text-[10px]">PL</span>
          Paid Leave
        </span>
        <span className="flex items-center gap-1">
          <span className="w-4 h-4 rounded bg-purple-100 text-purple-700 font-bold flex items-center justify-center text-[10px]">SL</span>
          Sick Leave
        </span>
        <span className="flex items-center gap-1">
          <span className="w-4 h-4 rounded bg-teal-100 text-teal-700 font-bold flex items-center justify-center text-[10px]">CL</span>
          CL – Casual Leave
        </span>
        <span className="flex items-center gap-1">
          <span className="w-4 h-4 rounded bg-fuchsia-100 text-fuchsia-700 font-bold flex items-center justify-center text-[10px]">L</span>
          General Leave
        </span>
        <span className="flex items-center gap-1">
          <span className="w-4 h-4 rounded bg-cyan-100 text-cyan-700 font-bold flex items-center justify-center text-[10px]">PH</span>
          Public Holiday (1.0 W/D)
        </span>
        <span className="flex items-center gap-1">
          <span className="w-4 h-4 rounded bg-cyan-100 text-cyan-700 font-bold flex items-center justify-center text-[10px]">NH</span>
          National Holiday (1.0)
        </span>
        <span className="flex items-center gap-1">
          <span className="w-4 h-4 rounded bg-violet-100 text-violet-700 font-bold flex items-center justify-center text-[10px]">FH</span>
          Festival Holiday (1.0)
        </span>
        <span className="flex items-center gap-1">
          <span className="w-4 h-4 rounded bg-sky-100 text-sky-700 font-bold flex items-center justify-center text-[10px]">CHD</span>
          Compensatory Holiday (0.5)
        </span>
        <span className="flex items-center gap-1">
          <span className="w-4 h-4 rounded bg-cyan-100 text-cyan-700 font-bold flex items-center justify-center text-[10px]">H</span>
          Holiday
        </span>
        <span className="flex items-center gap-1">
          <span className="w-4 h-4 rounded bg-orange-100 text-orange-700 font-bold flex items-center justify-center text-[10px]">LWP</span>
          Leave Without Pay
        </span>
        <span className="flex items-center gap-1 text-slate-400">
          <span className="font-bold">—</span>
          Unmarked
        </span>
        <span className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-100/80 dark:bg-blue-900/50 text-blue-900 dark:text-blue-200 text-[10px] font-semibold border border-blue-200 dark:border-blue-800">
          Present = P + CO + (HD × 0.5) + (CHD × 0.5) + NH + FH · Payable Days = Present + CL + PH (WO, Absent &amp; LWP Excluded)
        </span>
      </div>

      {/* Main Monthly Attendance Grid / Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto max-w-full">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold">
                {/* Sticky Left Columns */}
                <th className="py-2.5 px-2.5 text-center w-12 sticky left-0 bg-slate-100 dark:bg-slate-800 z-20 border-r border-slate-200 dark:border-slate-700">
                  Sl No
                </th>
                <th className="py-2.5 px-3 w-28 sticky left-12 bg-slate-100 dark:bg-slate-800 z-20 border-r border-slate-200 dark:border-slate-700">
                  Employee ID
                </th>
                <th className="py-2.5 px-3 min-w-[160px] sticky left-40 bg-slate-100 dark:bg-slate-800 z-20 shadow-md border-r border-slate-200 dark:border-slate-700">
                  Employee Name
                </th>
                <th className="py-2.5 px-3 min-w-[110px] border-r border-slate-200 dark:border-slate-700">
                  Department
                </th>
                <th className="py-2.5 px-3 min-w-[120px] border-r border-slate-200 dark:border-slate-700">
                  Designation
                </th>

                {/* Dynamic Day 01 to Day 28/29/30/31 Columns or Summary View Headers */}
                {viewMode === 'grid' ? (
                  <>
                    {daysArray.map((day) => {
                      const dateObj = new Date(year, month - 1, day);
                      const dayName = dateObj.toLocaleDateString('en-US', { weekday: 'narrow' });
                      const isSunday = dateObj.getDay() === 0;

                      return (
                        <th
                          key={day}
                          className={`py-1.5 px-1 text-center min-w-[34px] border-r border-slate-200 dark:border-slate-800 select-none ${
                            isSunday ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 font-bold' : ''
                          }`}
                          title={`${day} ${MONTH_NAMES[month - 1]} ${year} (${dateObj.toLocaleDateString('en-US', { weekday: 'long' })})`}
                        >
                          <span className="block text-[11px] font-mono leading-none">{String(day).padStart(2, '0')}</span>
                          <span className={`block text-[9px] mt-0.5 leading-none ${isSunday ? 'text-blue-600' : 'text-slate-400'}`}>
                            {dayName}
                          </span>
                        </th>
                      );
                    })}

                    {/* Exact columns requested by user matching monthly Excel sheet */}
                    <th className="py-2.5 px-3 text-center font-bold text-indigo-950 dark:text-indigo-200 bg-indigo-50 dark:bg-indigo-950/60 min-w-[75px] border-l border-slate-300 dark:border-slate-600" title="Scheduled Working Days = Calendar Days − Weekly Off Days (Common monthly reference)">
                      Sched. W.Days
                    </th>
                    <th className="py-2.5 px-3 text-center font-bold text-slate-900 dark:text-white bg-slate-200 dark:bg-slate-700 min-w-[75px]" title="Actual Working Days (W.D.) = Present + (0.5 × Half Days) + Public Holidays">
                      Actual W.D.
                    </th>
                    <th className="py-2.5 px-2 text-center text-emerald-700 dark:text-emerald-400 min-w-[38px] font-bold" title="Present (P = 1.0)">
                      P
                    </th>
                    <th className="py-2.5 px-2 text-center text-blue-700 dark:text-blue-400 min-w-[38px] font-bold" title="Compensatory Off (CO = 1.0)">
                      CO
                    </th>
                    <th className="py-2.5 px-2 text-center text-teal-700 dark:text-teal-400 min-w-[38px] font-bold" title="Casual Leave (CL)">
                      CL
                    </th>
                    <th className="py-2.5 px-2 text-center text-blue-700 dark:text-blue-400 min-w-[38px] font-bold" title="Weekly Off (WO)">
                      WO
                    </th>
                    <th className="py-2.5 px-2 text-center text-rose-700 dark:text-rose-400 min-w-[38px] font-bold" title="Absent Days (A)">
                      A
                    </th>
                    <th className="py-2.5 px-2 text-center text-amber-700 dark:text-amber-400 min-w-[38px] font-bold" title="Half Days (HD = 0.5)">
                      HD
                    </th>
                    <th className="py-2.5 px-2 text-center text-cyan-700 dark:text-cyan-400 min-w-[38px] font-bold" title="Public Holidays (PH)">
                      PH
                    </th>
                    <th className="py-2.5 px-2 text-center text-cyan-700 dark:text-cyan-400 min-w-[38px] font-bold" title="National Holidays (NH = 1.0)">
                      NH
                    </th>
                    <th className="py-2.5 px-2 text-center text-violet-700 dark:text-violet-400 min-w-[38px] font-bold" title="Festival Holidays (FH = 1.0)">
                      FH
                    </th>
                    <th className="py-2.5 px-2 text-center text-sky-700 dark:text-sky-400 min-w-[38px] font-bold" title="Compensatory Holidays (CHD = 0.5)">
                      CHD
                    </th>
                    <th className="py-2.5 px-2 text-center text-purple-700 dark:text-purple-400 min-w-[48px] font-bold" title="Leaves (PL+SL+CL+LWP+L)">
                      Leaves
                    </th>
                    <th className="py-2.5 px-3 text-center font-bold text-amber-700 dark:text-amber-400 bg-amber-100/60 dark:bg-amber-950/40 min-w-[75px]" title="Overtime Hours (OT Hours)">
                      OT Hours
                    </th>
                    <th className="py-2.5 px-3 text-center font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30 min-w-[70px]" title="Present Days = P + CO + (HD × 0.5) + (CHD × 0.5) + NH + FH">
                      Present Days
                    </th>
                    <th className="py-2.5 px-3 text-center font-bold text-slate-900 dark:text-white bg-slate-200 dark:bg-slate-700 min-w-[70px]" title="Payable Days (Weekly Off, Absent & LWP Excluded)">
                      Payable Days
                    </th>
                  </>
                ) : (
                  <>
                    <th className="py-2.5 px-2 text-center font-bold text-slate-900 dark:text-white min-w-[70px]" title="Total Working Days">
                      Work Days
                    </th>
                    <th className="py-2.5 px-2 text-center text-emerald-700 dark:text-emerald-400 font-bold min-w-[48px]" title="Present Days">
                      Present
                    </th>
                    <th className="py-2.5 px-2 text-center text-rose-700 dark:text-rose-400 font-bold min-w-[48px]" title="Absent Days">
                      Absent
                    </th>
                    <th className="py-2.5 px-2 text-center text-amber-700 dark:text-amber-400 font-bold min-w-[48px]" title="Half Days">
                      Half Day
                    </th>
                    <th className="py-2.5 px-2 text-center text-purple-700 dark:text-purple-400 font-bold min-w-[54px]" title="Leave Days (PL+SL+CL+LWP)">
                      Leaves
                    </th>
                    <th className="py-2.5 px-2 text-center text-blue-700 dark:text-blue-400 font-bold min-w-[48px]" title="Weekly Off Days">
                      WO
                    </th>
                    <th className="py-2.5 px-2 text-center text-cyan-700 dark:text-cyan-400 font-bold min-w-[48px]" title="Holiday Days">
                      Holidays
                    </th>
                    <th className="py-2.5 px-2 text-center font-mono font-bold text-slate-900 dark:text-white min-w-[65px]" title="Total Working Hours">
                      Work Hrs
                    </th>
                    <th className="py-2.5 px-2 text-center font-mono text-slate-700 dark:text-slate-300 font-bold min-w-[65px]" title="Total Regular Hours">
                      Regular
                    </th>
                    <th className="py-2.5 px-2 text-center font-mono text-amber-600 font-bold min-w-[60px]" title="Total Calculated OT Hours">
                      Calc OT
                    </th>
                    <th className="py-2.5 px-2 text-center font-mono text-indigo-600 font-bold min-w-[60px]" title="Total Approved OT Hours">
                      Appr OT
                    </th>
                    <th className="py-2.5 px-2 text-center text-slate-600 dark:text-slate-400 font-bold min-w-[48px]" title="Late Arrivals (>09:15 AM)">
                      Late
                    </th>
                    <th className="py-2.5 px-2 text-center text-slate-600 dark:text-slate-400 font-bold min-w-[54px]" title="Early Departures (<17:45 PM)">
                      Early Dep
                    </th>
                    <th className="py-2.5 px-3 text-center font-bold text-slate-900 dark:text-white bg-slate-200 dark:bg-slate-700 min-w-[70px]" title="Payable Days = Present + (HD × 0.5) + PH (Weekly Off, Absent & LWP Excluded)">
                      Payable
                    </th>
                  </>
                )}
                <th className="py-2.5 px-2 text-center min-w-[50px] print:hidden">Action</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredData.length === 0 ? (
                <tr>
                  <td colSpan={viewMode === 'grid' ? daysInMonth + 17 : 17} className="py-12 text-center text-slate-400">
                    <Users className="h-8 w-8 mx-auto mb-2 opacity-40" />
                    No monthly attendance records match the selected company or filters.
                  </td>
                </tr>
              ) : (
                paginatedData.map((row, idx) => (
                  <tr
                    key={row.employeeId}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    {/* Sticky Left: Sl No */}
                    <td className="py-2 px-2 text-center font-mono text-slate-400 sticky left-0 bg-white dark:bg-slate-900 z-10 border-r border-slate-100 dark:border-slate-800">
                      {startIndex + idx + 1}
                    </td>

                    {/* Sticky Left: Employee ID */}
                    <td className="py-2 px-3 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap sticky left-12 bg-white dark:bg-slate-900 z-10 border-r border-slate-100 dark:border-slate-800">
                      {row.employeeCode}
                    </td>

                    {/* Sticky Left: Employee Name */}
                    <td
                      className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap sticky left-40 bg-white dark:bg-slate-900 z-10 shadow-sm border-r border-slate-100 dark:border-slate-800 cursor-pointer hover:text-blue-600"
                      onClick={() => setDetailModalEmployee(row)}
                      title="Click to view employee monthly breakdown"
                    >
                      {row.employeeName}
                    </td>

                    {/* Department */}
                    <td className="py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap border-r border-slate-100 dark:border-slate-800">
                      {row.department}
                    </td>

                    {/* Designation */}
                    <td className="py-2 px-3 text-slate-500 whitespace-nowrap border-r border-slate-100 dark:border-slate-800">
                      {row.designation}
                    </td>

                    {/* Day 01 through Day 31 Cells or Summary Totals */}
                    {viewMode === 'grid' ? (
                      <>
                        {daysArray.map((day) => {
                          const dayStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                          const code = row.dailyStatuses[dayStr];
                          const dateObj = new Date(year, month - 1, day);
                          const isSunday = dateObj.getDay() === 0;

                          return (
                            <td
                              key={day}
                              onClick={(e) => handleCellClick(row, day, e)}
                              className={`p-1 text-center border-r border-slate-100 dark:border-slate-800/60 ${
                                isSunday && !code ? 'bg-blue-50/20 dark:bg-blue-950/20' : ''
                              }`}
                            >
                              {getStatusBadge(code)}
                            </td>
                          );
                        })}

                        {/* Exact summary columns requested by user: Sched. W.Days, Actual W.D., P, WO, A, HD, PH, Leaves, OT Hours, Payable Days */}
                        <td className="py-2 px-3 text-center font-bold font-mono text-indigo-900 dark:text-indigo-200 bg-indigo-50/50 dark:bg-indigo-950/30 border-l border-slate-200 dark:border-slate-700" title="Scheduled Working Days (Common monthly reference)">
                          {calendarMetrics.scheduledWorkingDays}
                        </td>
                        <td className="py-2 px-3 text-center font-bold font-mono text-slate-900 dark:text-white bg-slate-100 dark:bg-slate-800" title="Actual Working Days (W.D.)">
                          {row.totalWorkingDays ?? (row.presentDays + (row.publicHolidays || 0) + row.halfDays * 0.5)}
                        </td>
                        <td className="py-2 px-2 text-center font-bold text-emerald-600 font-mono">
                          {row.purePresentDays ?? row.presentDays}
                        </td>
                        <td className="py-2 px-2 text-center text-blue-700 font-mono">
                          {row.compensatoryOffs || 0}
                        </td>
                        <td className="py-2 px-2 text-center text-teal-700 font-mono">
                          {row.casualLeave || 0}
                        </td>
                        <td className="py-2 px-2 text-center text-blue-600 font-mono">
                          {row.weeklyOff}
                        </td>
                        <td className="py-2 px-2 text-center font-bold text-rose-600 font-mono">
                          {row.absentDays}
                        </td>
                        <td className="py-2 px-2 text-center font-medium text-amber-600 font-mono">
                          {row.halfDays}
                        </td>
                        <td className="py-2 px-2 text-center text-cyan-600 font-mono font-medium" title="Public Holidays (PH)">
                          {(row.publicHolidays !== undefined && row.publicHolidays > 0)
                            ? row.publicHolidays
                            : (row.holidays || 0)}
                        </td>
                        <td className="py-2 px-2 text-center text-cyan-700 font-mono">
                          {row.nationalHolidays || 0}
                        </td>
                        <td className="py-2 px-2 text-center text-violet-700 font-mono">
                          {row.festivalHolidays || 0}
                        </td>
                        <td className="py-2 px-2 text-center text-sky-700 font-mono">
                          {row.compensatoryHolidays || 0}
                        </td>
                        <td className="py-2 px-2 text-center text-purple-600 font-mono">
                          {row.leaveDays ?? (row.paidLeave + row.sickLeave + row.casualLeave + row.leaveWithoutPay + (row.generalLeaves || 0))}
                        </td>
                        <td className="py-2 px-3 text-center font-bold font-mono text-amber-600 bg-amber-50/50 dark:bg-amber-950/20">
                          {Math.round(
                            ((row.totalApprovedOtHours && row.totalApprovedOtHours > 0)
                              ? row.totalApprovedOtHours
                              : (row.totalCalculatedOtHours || row.otHours || 0)) * 10
                          ) / 10}
                        </td>
                        <td className="py-2 px-3 text-center font-bold font-mono text-emerald-700 dark:text-emerald-300 bg-emerald-50/40 dark:bg-emerald-950/20">
                          {row.presentDays}
                        </td>
                        <td
                          className="py-2 px-3 text-center font-bold font-mono text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-800/80 cursor-help"
                          title={`Payable Days: ${row.totalPayableDays} Days\n• Present Days: ${row.presentDays} (CO: ${row.compensatoryOffs || 0}, HD: ${row.halfDays}, CHD: ${row.compensatoryHolidays || 0}, NH: ${row.nationalHolidays || 0}, FH: ${row.festivalHolidays || 0})\n• CL: ${row.casualLeave || 0} · PH: ${row.publicHolidays || 0}\n(Weekly Off: ${row.weeklyOff} & Absent: ${row.absentDays} excluded)`}
                        >
                          {row.totalPayableDays}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="py-2 px-2 text-center font-mono font-medium text-slate-800 dark:text-slate-200">
                          {row.totalWorkingDays ?? (row.presentDays + row.halfDays * 0.5)}
                        </td>
                        <td className="py-2 px-2 text-center font-bold text-emerald-600 font-mono">
                          {row.presentDays}
                        </td>
                        <td className="py-2 px-2 text-center font-bold text-rose-600 font-mono">
                          {row.absentDays}
                        </td>
                        <td className="py-2 px-2 text-center font-medium text-amber-600 font-mono">
                          {row.halfDays}
                        </td>
                        <td className="py-2 px-2 text-center font-medium text-purple-600 font-mono">
                          {row.leaveDays ?? (row.paidLeave + row.sickLeave + row.casualLeave + row.leaveWithoutPay + (row.generalLeaves || 0))}
                        </td>
                        <td className="py-2 px-2 text-center text-blue-600 font-mono">
                          {row.weeklyOff}
                        </td>
                        <td className="py-2 px-2 text-center text-cyan-600 font-mono font-medium" title="Public Holidays (PH)">
                          {(row.publicHolidays !== undefined && row.publicHolidays > 0)
                            ? row.publicHolidays
                            : (row.holidays || 0)}
                        </td>
                        <td className="py-2 px-2 text-center font-mono font-bold text-slate-800 dark:text-slate-200">
                          {row.totalWorkingHours || 0}h
                        </td>
                        <td className="py-2 px-2 text-center font-mono text-slate-600 dark:text-slate-400">
                          {row.totalRegularHours !== undefined ? row.totalRegularHours : Math.min(row.totalWorkingHours || 0, (row.presentDays + row.halfDays) * 8)}h
                        </td>
                        <td className="py-2 px-2 text-center font-mono font-bold text-amber-600">
                          {row.totalCalculatedOtHours ?? row.otHours ?? 0}h
                        </td>
                        <td className="py-2 px-2 text-center font-mono font-bold text-indigo-600">
                          {(row.totalApprovedOtHours && row.totalApprovedOtHours > 0)
                            ? row.totalApprovedOtHours
                            : (row.totalCalculatedOtHours || row.otHours || 0)}h
                        </td>
                        <td className="py-2 px-2 text-center font-mono text-slate-500">
                          {row.lateArrivals || 0}
                        </td>
                        <td className="py-2 px-2 text-center font-mono text-slate-500">
                          {row.earlyDepartures || 0}
                        </td>
                        <td
                          className="py-2 px-3 text-center font-bold font-mono text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-800/80 cursor-help"
                          title={`Payable Days: ${row.totalPayableDays} Days\n• Present (P+CO+CL+0.5×HD): ${row.presentDays} (CO: ${row.compensatoryOffs || 0}, CL: ${row.casualLeave || 0}, HD: ${row.halfDays})\n• Public Holiday (PH): ${row.publicHolidays || 0}\nFormula: ${row.presentDays} + ${row.publicHolidays || 0} = ${row.totalPayableDays} Days\n(Weekly Off: ${row.weeklyOff} & Absent: ${row.absentDays} excluded)`}
                        >
                          {row.totalPayableDays}
                        </td>
                      </>
                    )}

                    <td className="py-2 px-2 text-center print:hidden">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs text-blue-600 hover:text-blue-700 hover:bg-blue-50 p-1"
                        onClick={() => setDetailModalEmployee(row)}
                        title="View monthly employee breakdown"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>

            {/* Aggregated Totals Row */}
            {filteredData.length > 0 && (
              <tfoot>
                <tr className="bg-slate-100 dark:bg-slate-800 font-bold border-t-2 border-slate-300 dark:border-slate-600 text-slate-900 dark:text-white text-xs">
                  <td colSpan={3} className="py-2.5 px-3 sticky left-0 bg-slate-100 dark:bg-slate-800 z-20 shadow-md">
                    TOTALS ({filteredData.length} Employees)
                  </td>
                  <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700"></td>
                  <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-700"></td>

                  {viewMode === 'grid' ? (
                    <>
                      {/* Day-by-day present totals */}
                      {daysArray.map((day) => (
                        <td
                          key={day}
                          className="py-1 px-0.5 text-center font-mono text-[10px] text-emerald-700 dark:text-emerald-400 border-r border-slate-200 dark:border-slate-700"
                          title={`Present on Day ${day}: ${dayColumnTotals.presentByDay[day]}`}
                        >
                          {dayColumnTotals.presentByDay[day] > 0 ? dayColumnTotals.presentByDay[day] : '—'}
                        </td>
                      ))}

                      {/* Scheduled Working Days (Common monthly reference) */}
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-indigo-900 dark:text-indigo-200 bg-indigo-50 dark:bg-indigo-950/60" title="Scheduled Working Days">
                        {calendarMetrics.scheduledWorkingDays}
                      </td>
                      {/* Actual Working Days */}
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-900 dark:text-white bg-slate-200 dark:bg-slate-700">
                        {Math.round(totals.totalWorkingDays * 10) / 10}
                      </td>
                      <td className="py-2.5 px-2 text-center text-emerald-600 font-mono">{totals.purePresent}</td>
                      <td className="py-2.5 px-2 text-center text-blue-700 font-mono">{totals.co}</td>
                      <td className="py-2.5 px-2 text-center text-teal-700 font-mono">{totals.cl}</td>
                      <td className="py-2.5 px-2 text-center text-blue-600 font-mono">{totals.wo}</td>
                      <td className="py-2.5 px-2 text-center text-rose-600 font-mono">{totals.absent}</td>
                      <td className="py-2.5 px-2 text-center text-amber-600 font-mono">{totals.halfDays}</td>
                      <td className="py-2.5 px-2 text-center text-cyan-600 font-mono">{totals.ph}</td>
                      <td className="py-2.5 px-2 text-center text-cyan-700 font-mono">{totals.nh}</td>
                      <td className="py-2.5 px-2 text-center text-violet-700 font-mono">{totals.fh}</td>
                      <td className="py-2.5 px-2 text-center text-sky-700 font-mono">{totals.chd}</td>
                      <td className="py-2.5 px-2 text-center text-purple-600 font-mono">{totals.leaveDays}</td>
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-amber-600 bg-amber-100/60 dark:bg-amber-950/40">
                        {Math.round(totals.appOt * 10) / 10}h
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30">
                        {Math.round(totals.present * 10) / 10}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono bg-slate-200 dark:bg-slate-700">
                        {Math.round(totals.payableDays * 10) / 10}
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="py-2.5 px-2 text-center font-mono">{Math.round(totals.totalWorkingDays * 10) / 10}</td>
                      <td className="py-2.5 px-2 text-center text-emerald-600 font-mono">{totals.present}</td>
                      <td className="py-2.5 px-2 text-center text-rose-600 font-mono">{totals.absent}</td>
                      <td className="py-2.5 px-2 text-center text-amber-600 font-mono">{totals.halfDays}</td>
                      <td className="py-2.5 px-2 text-center text-purple-600 font-mono">{totals.leaveDays}</td>
                      <td className="py-2.5 px-2 text-center text-blue-600 font-mono">{totals.wo}</td>
                      <td className="py-2.5 px-2 text-center text-cyan-600 font-mono">{totals.h}</td>
                      <td className="py-2.5 px-2 text-center font-mono text-slate-900 dark:text-white">{Math.round(totals.workingHours * 10) / 10}h</td>
                      <td className="py-2.5 px-2 text-center font-mono text-slate-700 dark:text-slate-300">{Math.round(totals.regularHours * 10) / 10}h</td>
                      <td className="py-2.5 px-2 text-center font-mono text-amber-600">{Math.round(totals.calcOt * 10) / 10}h</td>
                      <td className="py-2.5 px-2 text-center font-mono text-indigo-600">{Math.round(totals.appOt * 10) / 10}h</td>
                      <td className="py-2.5 px-2 text-center font-mono text-slate-500">{totals.lateArrivals}</td>
                      <td className="py-2.5 px-2 text-center font-mono text-slate-500">{totals.earlyDepartures}</td>
                      <td className="py-2.5 px-3 text-center font-mono bg-slate-200 dark:bg-slate-700">
                        {Math.round(totals.payableDays * 10) / 10}
                      </td>
                    </>
                  )}
                  <td className="py-2.5 px-2 text-center print:hidden"></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* Pagination Bar */}
        {filteredData.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 print:hidden">
            <div className="flex items-center gap-2">
              <span>
                Showing <strong className="text-slate-800 dark:text-slate-200">{startIndex + 1}</strong> to{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {Math.min(startIndex + pageSize, filteredData.length)}
                </strong>{' '}
                of <strong className="text-slate-800 dark:text-slate-200">{filteredData.length}</strong> employees
              </span>
              <span className="text-slate-300 dark:text-slate-700">|</span>
              <div className="flex items-center gap-1.5">
                <span>Rows per page:</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="h-7 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 text-slate-700 dark:text-slate-200"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={500}>500</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
              >
                <ChevronLeft className="h-3.5 w-3.5 mr-1" />
                Previous
              </Button>
              <span className="px-2 font-medium text-slate-700 dark:text-slate-300">
                Page {currentPage} of {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages}
              >
                Next
                <ChevronRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Date Cell Daily Attendance Dialog */}
      {Boolean(selectedCellDetail) && (
        <DailyAttendanceCellModal
          cellDetail={selectedCellDetail}
          open={Boolean(selectedCellDetail)}
          onOpenChange={(open) => !open && setSelectedCellDetail(null)}
        />
      )}

      {/* Employee Full Monthly Detail Modal */}
      {Boolean(detailModalEmployee) && (
        <EmployeeDailyDetailModal
          employeeMonthly={detailModalEmployee}
          open={Boolean(detailModalEmployee)}
          onOpenChange={(open) => !open && setDetailModalEmployee(null)}
        />
      )}
    </div>
  );
}
