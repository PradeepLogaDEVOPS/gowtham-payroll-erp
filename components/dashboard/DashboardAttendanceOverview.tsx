'use client';

import React, { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Users,
  UserCheck,
  UserX,
  Clock,
  CalendarOff,
  AlertCircle,
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  ArrowUpRight,
  TrendingUp,
  Percent,
  CheckCircle2,
  FileSpreadsheet,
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
import { useClients } from '@/lib/hooks/useClients';
import { useEmployees } from '@/lib/hooks/useEmployees';
import { useAttendance } from '@/lib/hooks/useAttendance';
import {
  calculateMonthlyAttendance,
  calculateCompanySummaries,
  type MonthlyAttendanceOverviewKPIs,
} from '@/lib/attendance/calculations';
import dynamic from 'next/dynamic';
import type { KPICategory } from '@/components/attendance/KPIFilteredEmployeesModal';
import { toast } from '@/components/ui/use-toast';

import type { AttendanceOverviewStats } from '@/lib/dashboard/cache';

const KPIFilteredEmployeesModal = dynamic(
  () => import('@/components/attendance/KPIFilteredEmployeesModal').then((mod) => mod.KPIFilteredEmployeesModal),
  { ssr: false }
);

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export interface DashboardAttendanceOverviewProps {
  selectedCompanyId?: string;
  selectedYear?: number;
  selectedMonth?: number;
  attendanceStats?: AttendanceOverviewStats;
  onCompanyChange?: (companyId: string) => void;
  onMonthChange?: (month: number) => void;
  onYearChange?: (year: number) => void;
}

export function DashboardAttendanceOverview({
  selectedCompanyId: propCompanyId,
  selectedYear: propYear,
  selectedMonth: propMonth,
  attendanceStats,
  onCompanyChange,
  onMonthChange,
  onYearChange,
}: DashboardAttendanceOverviewProps = {}) {
  const router = useRouter();
  const { clients } = useClients();
  const { employees, loading: empLoading } = useEmployees({ status: 'all', pageSize: 1000 });
  const { dailyRecords, loading: attLoading } = useAttendance();

  // Selected Month & Year (defaults to November 2026 or current date)
  const [internalYear, setInternalYear] = useState<number>(2026);
  const [internalMonth, setInternalMonth] = useState<number>(11);
  const [internalCompanyId, setInternalCompanyId] = useState<string>('all');

  const selectedYear = propYear !== undefined ? propYear : internalYear;
  const selectedMonth = propMonth !== undefined ? propMonth : internalMonth;
  const selectedCompanyId = propCompanyId !== undefined ? propCompanyId : internalCompanyId;

  // Interactive KPI Modal State
  const [kpiModalCategory, setKpiModalCategory] = useState<KPICategory | null>(null);
  const [kpiModalTitle, setKpiModalTitle] = useState<string>('');

  // 1. Calculate strictly company-isolated employees
  const scopedEmployees = useMemo(() => {
    if (selectedCompanyId === 'all') return employees;
    return employees.filter((e) => e.currentClientId === selectedCompanyId);
  }, [employees, selectedCompanyId]);

  // 2. Calculate Monthly Employee Attendance records from actual saved DB records
  const monthlyData = useMemo(() => {
    return calculateMonthlyAttendance(
      scopedEmployees,
      dailyRecords,
      selectedYear,
      selectedMonth
    );
  }, [scopedEmployees, dailyRecords, selectedYear, selectedMonth]);

  // 3. Server-aggregated Monthly Attendance Overview KPIs (scales to 10,000+ employees; cleared on filter change)
  const [serverOverviewKpis, setServerOverviewKpis] = useState<MonthlyAttendanceOverviewKPIs | null>(null);
  const overviewPeriod = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;

  useEffect(() => {
    if (attendanceStats) return;
    const controller = new AbortController();
    setServerOverviewKpis(null);
    const params = new URLSearchParams({
      view: 'overview',
      month: overviewPeriod,
    });
    if (selectedCompanyId && selectedCompanyId !== 'all') {
      params.set('clientId', selectedCompanyId);
    }
    fetch(`/api/v1/attendance/summary?${params.toString()}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!controller.signal.aborted && data?.ok && data.overviewKpis) {
          setServerOverviewKpis(data.overviewKpis);
        }
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') {
          console.error('Failed to fetch overview KPIs:', err);
        }
      });
    return () => controller.abort();
  }, [attendanceStats, overviewPeriod, selectedCompanyId]);

  const overviewKPIs = useMemo(() => {
    if (attendanceStats) {
      return attendanceStats;
    }
    if (serverOverviewKpis) {
      return serverOverviewKpis;
    }
    return {
      year: selectedYear,
      month: selectedMonth,
      period: overviewPeriod,
      totalActiveEmployees: 0,
      totalEligibleEmployees: 0,
      employeesWithAttendance: 0,
      employeesWithZeroAttendance: 0,
      totalCompanies: selectedCompanyId !== 'all' ? 1 : 0,
      presentDays: 0,
      absentDays: 0,
      halfDays: 0,
      weeklyOffDays: 0,
      paidLeaveDays: 0,
      sickLeaveDays: 0,
      casualLeaveDays: 0,
      holidayDays: 0,
      leaveWithoutPayDays: 0,
      totalLeaveDays: 0,
      unmarkedDays: 0,
      totalWorkingDays: 0,
      totalPayableDays: 0,
      totalOtHours: 0,
      attendancePercentage: 0,
      employeesWithPresent: 0,
      employeesWithAbsent: 0,
      employeesWithHalfDay: 0,
      employeesWithWeeklyOff: 0,
      employeesWithPaidLeave: 0,
      employeesWithSickLeave: 0,
      employeesWithCasualLeave: 0,
      employeesWithHoliday: 0,
      employeesWithLwp: 0,
      employeesWithUnmarked: 0,
    };
  }, [attendanceStats, serverOverviewKpis, selectedYear, selectedMonth, overviewPeriod, selectedCompanyId]);

  // 4. Calculate Company-wise Attendance Summaries
  const companySummaries = useMemo(() => {
    return calculateCompanySummaries(clients, monthlyData);
  }, [clients, monthlyData]);

  // Handlers for month navigation
  const handlePrevMonth = () => {
    let nextMonth = selectedMonth - 1;
    let nextYear = selectedYear;
    if (nextMonth < 1) {
      nextMonth = 12;
      nextYear -= 1;
    }
    setInternalMonth(nextMonth);
    setInternalYear(nextYear);
    onMonthChange?.(nextMonth);
    onYearChange?.(nextYear);
  };

  const handleNextMonth = () => {
    let nextMonth = selectedMonth + 1;
    let nextYear = selectedYear;
    if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    setInternalMonth(nextMonth);
    setInternalYear(nextYear);
    onMonthChange?.(nextMonth);
    onYearChange?.(nextYear);
  };

  const handleCompanySelect = (cid: string) => {
    setInternalCompanyId(cid);
    onCompanyChange?.(cid);
  };

  const handleMonthSelect = (m: number) => {
    setInternalMonth(m);
    onMonthChange?.(m);
  };

  const handleYearSelect = (y: number) => {
    setInternalYear(y);
    onYearChange?.(y);
  };

  // Open KPI Filtered Modal
  const openKPICategory = (cat: KPICategory, title: string) => {
    setKpiModalCategory(cat);
    setKpiModalTitle(title);
  };

  // Export handlers
  const handleExportSummary = async () => {
    try {
      const { exportMonthlyAttendanceExcel } = await import('@/lib/excel/attendanceExport');
      const blob = await exportMonthlyAttendanceExcel(
        monthlyData,
        `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`,
        selectedCompanyId === 'all' ? 'All Companies' : clients.find((c) => c.id === selectedCompanyId)?.name
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Attendance_Summary_${selectedYear}_${selectedMonth}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast({ title: 'Export Successful', description: 'Attendance summary Excel downloaded.' });
    } catch {
      toast({ variant: 'destructive', title: 'Export Failed', description: 'Could not export Excel.' });
    }
  };

  const handleExportGrid = async () => {
    try {
      const { exportEmployeeDetailedGridExcel } = await import('@/lib/excel/attendanceExport');
      const blob = await exportEmployeeDetailedGridExcel(monthlyData, selectedYear, selectedMonth);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Monthly_Register_Grid_${selectedYear}_${selectedMonth}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast({ title: 'Export Successful', description: '31-Day Attendance Register Excel downloaded.' });
    } catch {
      toast({ variant: 'destructive', title: 'Export Failed', description: 'Could not export Excel.' });
    }
  };

  const monthLabel = `${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}`;

  // 12 Exact KPI Cards required in Section 1
  const kpiCards = [
    {
      key: 'active',
      title: 'Total Active Employees',
      value: overviewKPIs.totalActiveEmployees,
      subtext: `${overviewKPIs.totalEligibleEmployees} total active`,
      icon: Users,
      color: 'text-indigo-600 dark:text-indigo-400',
      bgColor: 'bg-indigo-50 dark:bg-indigo-950/40',
      borderColor: 'border-indigo-200 dark:border-indigo-900',
      category: 'active' as KPICategory,
    },
    {
      key: 'present',
      title: 'Present Employees',
      value: overviewKPIs.presentDays,
      subtext: `${overviewKPIs.employeesWithPresent} employees present`,
      icon: UserCheck,
      color: 'text-emerald-600 dark:text-emerald-400',
      bgColor: 'bg-emerald-50 dark:bg-emerald-950/40',
      borderColor: 'border-emerald-200 dark:border-emerald-900',
      category: 'present' as KPICategory,
    },
    {
      key: 'absent',
      title: 'Absent Employees',
      value: overviewKPIs.absentDays,
      subtext: `${overviewKPIs.employeesWithAbsent} employees absent`,
      icon: UserX,
      color: 'text-rose-600 dark:text-rose-400',
      bgColor: 'bg-rose-50 dark:bg-rose-950/40',
      borderColor: 'border-rose-200 dark:border-rose-900',
      category: 'absent' as KPICategory,
    },
    {
      key: 'halfDay',
      title: 'Half Day Employees',
      value: overviewKPIs.halfDays,
      subtext: `${overviewKPIs.employeesWithHalfDay} employees (0.5d)`,
      icon: Clock,
      color: 'text-amber-600 dark:text-amber-400',
      bgColor: 'bg-amber-50 dark:bg-amber-950/40',
      borderColor: 'border-amber-200 dark:border-amber-900',
      category: 'halfDay' as KPICategory,
    },
    {
      key: 'weeklyOff',
      title: 'Weekly Off',
      value: overviewKPIs.weeklyOffDays,
      subtext: `${overviewKPIs.employeesWithWeeklyOff} employees on off`,
      icon: CalendarOff,
      color: 'text-blue-600 dark:text-blue-400',
      bgColor: 'bg-blue-50 dark:bg-blue-950/40',
      borderColor: 'border-blue-200 dark:border-blue-900',
      category: 'weeklyOff' as KPICategory,
    },
    {
      key: 'paidLeave',
      title: 'Paid Leave',
      value: overviewKPIs.paidLeaveDays,
      subtext: `${overviewKPIs.employeesWithPaidLeave} employees (PL)`,
      icon: CheckCircle2,
      color: 'text-indigo-600 dark:text-indigo-400',
      bgColor: 'bg-indigo-50 dark:bg-indigo-950/40',
      borderColor: 'border-indigo-200 dark:border-indigo-900',
      category: 'paidLeave' as KPICategory,
    },
    {
      key: 'sickLeave',
      title: 'Sick Leave',
      value: overviewKPIs.sickLeaveDays,
      subtext: `${overviewKPIs.employeesWithSickLeave} employees (SL)`,
      icon: CalendarOff,
      color: 'text-purple-600 dark:text-purple-400',
      bgColor: 'bg-purple-50 dark:bg-purple-950/40',
      borderColor: 'border-purple-200 dark:border-purple-900',
      category: 'sickLeave' as KPICategory,
    },
    {
      key: 'casualLeave',
      title: 'Casual Leave',
      value: overviewKPIs.casualLeaveDays,
      subtext: `${overviewKPIs.employeesWithCasualLeave} employees (CL)`,
      icon: CalendarOff,
      color: 'text-teal-600 dark:text-teal-400',
      bgColor: 'bg-teal-50 dark:bg-teal-950/40',
      borderColor: 'border-teal-200 dark:border-teal-900',
      category: 'casualLeave' as KPICategory,
    },
    {
      key: 'holiday',
      title: 'Holiday',
      value: overviewKPIs.holidayDays,
      subtext: `${overviewKPIs.employeesWithHoliday} employees on holiday`,
      icon: Calendar,
      color: 'text-cyan-600 dark:text-cyan-400',
      bgColor: 'bg-cyan-50 dark:bg-cyan-950/40',
      borderColor: 'border-cyan-200 dark:border-cyan-900',
      category: 'holiday' as KPICategory,
    },
    {
      key: 'lwp',
      title: 'Leave Without Pay',
      value: overviewKPIs.leaveWithoutPayDays,
      subtext: `${overviewKPIs.employeesWithLwp} employees (LWP)`,
      icon: AlertCircle,
      color: 'text-orange-600 dark:text-orange-400',
      bgColor: 'bg-orange-50 dark:bg-orange-950/40',
      borderColor: 'border-orange-200 dark:border-orange-900',
      category: 'lwp' as KPICategory,
    },
    {
      key: 'unmarked',
      title: 'Attendance Not Marked',
      value: overviewKPIs.unmarkedDays,
      subtext: overviewKPIs.unmarkedDays > 0 ? `${overviewKPIs.employeesWithUnmarked} emps pending` : 'All marked',
      icon: AlertCircle,
      color: overviewKPIs.unmarkedDays > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-500',
      bgColor: overviewKPIs.unmarkedDays > 0 ? 'bg-amber-100/70 dark:bg-amber-950/60' : 'bg-slate-100 dark:bg-slate-800',
      borderColor: overviewKPIs.unmarkedDays > 0 ? 'border-amber-300 dark:border-amber-800' : 'border-slate-200 dark:border-slate-700',
      category: 'unmarked' as KPICategory,
    },
    {
      key: 'percentage',
      title: 'Attendance Percentage',
      value: `${overviewKPIs.attendancePercentage}%`,
      subtext: `${Math.round(overviewKPIs.totalPayableDays)} payable days`,
      icon: TrendingUp,
      color: overviewKPIs.attendancePercentage >= 90 ? 'text-emerald-600' : 'text-amber-600',
      bgColor: overviewKPIs.attendancePercentage >= 90 ? 'bg-emerald-50 dark:bg-emerald-950/40' : 'bg-amber-50 dark:bg-amber-950/40',
      borderColor: overviewKPIs.attendancePercentage >= 90 ? 'border-emerald-200' : 'border-amber-200',
      category: 'compliance' as KPICategory,
    },
  ];

  return (
    <div className="space-y-4">
      {/* Attendance Header & Filter Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Building2 className="h-5 w-5 text-blue-600" />
            Monthly Attendance Management Overview
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time monthly attendance metrics calculated from actual saved records for {monthLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Company Filter Dropdown */}
          <Select value={selectedCompanyId} onValueChange={handleCompanySelect}>
            <SelectTrigger className="w-[180px] h-8 text-xs bg-slate-50 dark:bg-slate-800">
              <SelectValue placeholder="All Companies" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Companies</SelectItem>
              {clients.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Month & Year Navigator */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg">
            <Button
              variant="ghost"
              size="sm"
              onClick={handlePrevMonth}
              className="h-7 w-7 p-0 text-slate-600 dark:text-slate-300"
              title="Previous Month"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>

            <Select value={String(selectedMonth)} onValueChange={(val) => handleMonthSelect(Number(val))}>
              <SelectTrigger className="h-7 text-xs font-semibold border-0 bg-transparent px-2 w-[105px]">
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

            <Select value={String(selectedYear)} onValueChange={(val) => handleYearSelect(Number(val))}>
              <SelectTrigger className="h-7 text-xs font-semibold border-0 bg-transparent px-2 w-[75px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[2024, 2025, 2026, 2027, 2028, 2029, 2030].map((y) => (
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

          {/* Quick link to Attendance Register */}
          <Button asChild size="sm" className="h-8 text-xs bg-blue-600 hover:bg-blue-700 text-white">
            <Link href="/attendance">
              Open Attendance Module
              <ArrowUpRight className="h-3.5 w-3.5 ml-1" />
            </Link>
          </Button>
        </div>
      </div>

      {/* 1. Dashboard Attendance Overview: 12 Live KPI Cards (Section 1) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
        {kpiCards.map((c) => {
          const Icon = c.icon;
          return (
            <Card
              key={c.key}
              onClick={() => openKPICategory(c.category, c.title)}
              className={`border ${c.borderColor} shadow-xs hover:shadow-md transition-all cursor-pointer hover:border-blue-400 group`}
            >
              <CardContent className="p-3 flex flex-col justify-between h-full">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate pr-1">
                    {c.title}
                  </span>
                  <div className={`p-1 rounded-md ${c.bgColor} shrink-0 group-hover:scale-110 transition-transform`}>
                    <Icon className={`h-3.5 w-3.5 ${c.color}`} />
                  </div>
                </div>
                <div className="mt-1.5">
                  <div className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                    {c.value}
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5 flex items-center justify-between">
                    <span>{c.subtext}</span>
                    <span className="text-blue-500 opacity-0 group-hover:opacity-100 transition-opacity">View →</span>
                  </p>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* 2. Company-wise Attendance Summary Table (Section 2) */}
      <Card className="border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <CardHeader className="p-4 pb-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Building2 className="h-4 w-4 text-blue-600" />
                Company-wise Attendance Summary
              </CardTitle>
              <p className="text-xs text-slate-500 mt-0.5">
                Attendance compliance and employee deployment for {monthLabel} ({companySummaries.length} Companies)
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportGrid}
                className="h-8 text-xs text-slate-700 dark:text-slate-200"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5 text-emerald-600" />
                Export 31-Day Grid
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportSummary}
                className="h-8 text-xs text-slate-700 dark:text-slate-200"
              >
                <Download className="h-3.5 w-3.5 mr-1.5 text-blue-600" />
                Export Summary
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100/70 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                  <th className="py-2.5 px-3">Company Name</th>
                  <th className="py-2.5 px-3 text-center">Total Active Employees</th>
                  <th className="py-2.5 px-3 text-center text-emerald-700 dark:text-emerald-400">Present</th>
                  <th className="py-2.5 px-3 text-center text-rose-700 dark:text-rose-400">Absent</th>
                  <th className="py-2.5 px-3 text-center text-amber-700 dark:text-amber-400">Half Day</th>
                  <th className="py-2.5 px-3 text-center text-purple-700 dark:text-purple-400">Leave</th>
                  <th className="py-2.5 px-3 text-center text-blue-700 dark:text-blue-400">Weekly Off</th>
                  <th className="py-2.5 px-3 text-center">Attendance %</th>
                  <th className="py-2.5 px-3 text-right">Drill-Down</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {companySummaries.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-slate-400">
                      <Building2 className="h-7 w-7 mx-auto mb-1.5 opacity-40" />
                      No client companies registered yet. Add companies from the Clients module.
                    </td>
                  </tr>
                ) : (
                  companySummaries.map((comp) => {
                    return (
                      <tr
                        key={comp.companyId}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                        onClick={() => router.push(`/attendance`)}
                      >
                        <td className="py-2.5 px-3">
                          <span className="font-bold text-slate-900 dark:text-slate-100 block">
                            {comp.companyName}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">{comp.companyCode}</span>
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-slate-800 dark:text-slate-200">
                          <Badge variant="outline" className="font-mono text-xs">
                            {comp.activeEmployees}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-emerald-600 font-mono">
                          {comp.totalPresentDays}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-rose-600 font-mono">
                          {comp.totalAbsentDays}
                        </td>
                        <td className="py-2.5 px-3 text-center font-medium text-amber-600 font-mono">
                          {comp.totalHalfDays}
                        </td>
                        <td className="py-2.5 px-3 text-center font-medium text-purple-600 font-mono">
                          {comp.totalLeaveDays}
                        </td>
                        <td className="py-2.5 px-3 text-center font-medium text-blue-600 font-mono">
                          {comp.totalWeeklyOffDays ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <div className="flex items-center justify-center gap-2">
                            <span className="font-mono font-bold text-xs">{comp.averageAttendanceRate}%</span>
                            <div className="w-16 bg-slate-100 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden hidden sm:block">
                              <div
                                className={`h-full rounded-full ${
                                  comp.averageAttendanceRate >= 90
                                    ? 'bg-emerald-500'
                                    : comp.averageAttendanceRate >= 75
                                    ? 'bg-amber-500'
                                    : 'bg-rose-500'
                                }`}
                                style={{ width: `${Math.min(100, comp.averageAttendanceRate)}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                            onClick={(e) => {
                              e.stopPropagation();
                              router.push('/attendance');
                            }}
                          >
                            Details
                            <ArrowUpRight className="h-3 w-3 ml-1" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Interactive KPI Filtered Employees Modal (Section 5) */}
      {Boolean(kpiModalCategory) && (
        <KPIFilteredEmployeesModal
          category={kpiModalCategory}
          categoryTitle={kpiModalTitle}
          monthlyData={monthlyData}
          monthName={MONTH_NAMES[selectedMonth - 1]}
          year={selectedYear}
          open={Boolean(kpiModalCategory)}
          onOpenChange={(open) => !open && setKpiModalCategory(null)}
          onSelectEmployee={() => router.push('/attendance')}
        />
      )}
    </div>
  );
}
