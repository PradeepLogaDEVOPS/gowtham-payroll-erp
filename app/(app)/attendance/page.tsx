'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  CalendarDays,
  Building2,
  Calendar,
  FileSpreadsheet,
  Download,
  History,
  Users,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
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
import { useAuth } from '@/lib/hooks/useAuth';
import type { AttendanceDashboardKPIs, DailyAttendanceRecord } from '@/lib/types/domain';
import {
  calculateMonthlyAttendance,
  calculateCompanySummaries,
} from '@/lib/attendance/calculations';

import dynamic from 'next/dynamic';
import { AttendanceKPIs } from '@/components/attendance/AttendanceKPIs';
import { DailyAttendanceTable } from '@/components/attendance/DailyAttendanceTable';
import { MonthlyAttendanceTable } from '@/components/attendance/MonthlyAttendanceTable';
import { CompanyAttendanceSummaryView } from '@/components/attendance/CompanyAttendanceSummary';
import { CorrectionHistoryTable } from '@/components/attendance/CorrectionHistoryTable';
import { AttendanceReportsView } from '@/components/attendance/AttendanceReportsView';
import type { KPICategory } from '@/components/attendance/KPIFilteredEmployeesModal';

// Lazy-load heavy dialogs and xlsx modules to keep initial bundle size lean
const AttendanceCorrectionDialog = dynamic(
  () => import('@/components/attendance/AttendanceCorrectionDialog').then((mod) => mod.AttendanceCorrectionDialog),
  { ssr: false }
);
const AttendanceImportDialog = dynamic(
  () => import('@/components/attendance/AttendanceImportDialog').then((mod) => mod.AttendanceImportDialog),
  { ssr: false }
);
const AttendanceExportDialog = dynamic(
  () => import('@/components/attendance/AttendanceExportDialog').then((mod) => mod.AttendanceExportDialog),
  { ssr: false }
);
const KPIFilteredEmployeesModal = dynamic(
  () => import('@/components/attendance/KPIFilteredEmployeesModal').then((mod) => mod.KPIFilteredEmployeesModal),
  { ssr: false }
);

const ATTENDANCE_KPI_CACHE_TTL_MS = 60000;
const attendanceKpiCache = new Map<string, { kpis: AttendanceDashboardKPIs; timestamp: number }>();
const inFlightAttendanceKpi = new Map<string, Promise<AttendanceDashboardKPIs | null>>();

export default function AttendancePage() {
  const { user, userDoc } = useAuth();
  const { clients, loading: clientsLoading } = useClients();

  // Filter State: Company selection is mandatory for attendance workflow (defaults to first client if available)
  const [selectedClientId, setSelectedClientId] = useState<string>(() => {
    return clients[0]?.id || 'all';
  });
  const now = new Date();
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  });
  const [selectedYear, setSelectedYear] = useState<number>(() => now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(() => now.getMonth() + 1);

  // Active Tab
  const [activeTab, setActiveTab] = useState<'daily' | 'reports' | 'monthly' | 'companies' | 'corrections'>('daily');

  // Modals state
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isCorrectionOpen, setIsCorrectionOpen] = useState(false);
  const [correctionTargetRecord, setCorrectionTargetRecord] =
    useState<DailyAttendanceRecord | null>(null);

  // KPI filtered list modal state
  const [kpiModalCategory, setKpiModalCategory] = useState<KPICategory | null>(null);
  const [kpiModalTitle, setKpiModalTitle] = useState<string>('');

  // Defer full-month attendance fetch until Monthly/Reports/Companies/Corrections tab or modal needs it;
  // Daily tab only requires records for the selected date.
  const isMonthlyNeeded =
    activeTab === 'monthly' ||
    activeTab === 'reports' ||
    activeTab === 'companies' ||
    activeTab === 'corrections' ||
    Boolean(kpiModalCategory) ||
    isExportOpen ||
    isImportOpen;

  const hasAutoSelectedClientRef = useRef(false);
  const effectiveClientId =
    selectedClientId !== 'all'
      ? selectedClientId
      : !hasAutoSelectedClientRef.current && clients[0]?.id
        ? clients[0].id
        : 'all';
  const waitingForClients =
    !hasAutoSelectedClientRef.current && selectedClientId === 'all' && clientsLoading;
  const attendanceFilterMonth = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
  const { employees, loading: empLoading } = useEmployees({
    clientId: effectiveClientId !== 'all' ? effectiveClientId : undefined,
    status: 'all',
    pageSize: 500,
    fields: 'summary',
    enabled: !waitingForClients,
  });
  const {
    dailyRecords,
    corrections,
    loading: attLoading,
    saveDailyRecord,
    deleteDailyRecord,
    bulkSaveDailyRecords,
    correctAttendance,
    bulkImportRows,
  } = useAttendance({
    clientId: effectiveClientId !== 'all' ? effectiveClientId : undefined,
    date: isMonthlyNeeded ? undefined : selectedDate,
    month: isMonthlyNeeded ? attendanceFilterMonth : undefined,
    enabled: !waitingForClients,
  });

  // Auto-select first client once on initial load if currently 'all'
  useEffect(() => {
    if (!hasAutoSelectedClientRef.current && clients.length > 0 && selectedClientId === 'all') {
      hasAutoSelectedClientRef.current = true;
      setSelectedClientId(clients[0].id);
    }
  }, [clients, selectedClientId]);

  // Month names for label
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  // Selected client company object
  const selectedClient = useMemo(() => {
    return clients.find((c) => c.id === effectiveClientId) ?? null;
  }, [clients, effectiveClientId]);

  // Strictly company-isolated employees (Never mix employees from different companies)
  const companyEmployees = useMemo(() => {
    if (!effectiveClientId || effectiveClientId === 'all') return employees;
    return employees.filter((e) => e.currentClientId === effectiveClientId);
  }, [employees, effectiveClientId]);

  // Server-aggregated Dashboard KPIs (scales to 10,000+ employees; cached per filter with 30s TTL)
  const kpiCacheKey = `${effectiveClientId}|${selectedDate}|${attendanceFilterMonth}`;
  const [serverDashboardKpis, setServerDashboardKpis] = useState<AttendanceDashboardKPIs | null>(() => {
    const cached = attendanceKpiCache.get(kpiCacheKey);
    if (cached && Date.now() - cached.timestamp < ATTENDANCE_KPI_CACHE_TTL_MS) {
      return cached.kpis;
    }
    return null;
  });
  useEffect(() => {
    const onInvalidate = () => {
      attendanceKpiCache.clear();
      inFlightAttendanceKpi.clear();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('erp:dashboard-invalidate', onInvalidate);
      return () => window.removeEventListener('erp:dashboard-invalidate', onInvalidate);
    }
  }, []);
  useEffect(() => {
    if (waitingForClients) return;

    const cached = attendanceKpiCache.get(kpiCacheKey);
    if (cached && Date.now() - cached.timestamp < ATTENDANCE_KPI_CACHE_TTL_MS) {
      setServerDashboardKpis(cached.kpis);
      return;
    }

    const controller = new AbortController();
    setServerDashboardKpis(null);

    let fetchPromise = inFlightAttendanceKpi.get(kpiCacheKey);
    if (!fetchPromise) {
      const params = new URLSearchParams({
        view: 'dashboard',
        date: selectedDate,
        month: attendanceFilterMonth,
      });
      if (effectiveClientId && effectiveClientId !== 'all') {
        params.set('clientId', effectiveClientId);
      }
      fetchPromise = fetch(`/api/v1/attendance/summary?${params.toString()}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.ok && data.dashboardStats) {
            const s = data.dashboardStats;
            const kpis: AttendanceDashboardKPIs = {
              totalCompanies: Number(s.totalCompanies ?? (effectiveClientId !== 'all' ? 1 : clients.length)),
              totalActiveEmployees: Number(s.totalActiveEmployees || 0),
              presentToday: Number(s.presentToday || 0),
              absentToday: Number(s.absentToday || 0),
              halfDayToday: Number(s.halfDayToday || 0),
              onLeaveToday: Number(s.onLeaveToday || 0),
              weeklyOffToday: Number(s.weeklyOffToday || 0),
              unmarkedToday: Number(s.unmarkedToday || 0),
              weeklyAttendanceRate: Number(s.weeklyAttendanceRate || 0),
              weeklyPresentDays: Number(s.weeklyPresentDays || 0),
              weeklyTotalDays: Number(s.weeklyTotalDays || 0),
              monthlyAttendanceRate: Number(s.monthlyAttendanceRate || 0),
              monthlyTotalWorkdays: Number(s.monthlyTotalWorkdays || 0),
              monthlyPayableDays: Number(s.monthlySummary?.totalPayableDays || 0),
            };
            attendanceKpiCache.set(kpiCacheKey, { kpis, timestamp: Date.now() });
            return kpis;
          }
          return null;
        })
        .finally(() => {
          inFlightAttendanceKpi.delete(kpiCacheKey);
        });
      inFlightAttendanceKpi.set(kpiCacheKey, fetchPromise);
    }

    fetchPromise
      .then((kpis) => {
        if (!controller.signal.aborted && kpis) {
          setServerDashboardKpis(kpis);
        }
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') {
          console.error('Failed to fetch attendance dashboard KPIs:', err);
        }
      });
    return () => controller.abort();
  }, [waitingForClients, kpiCacheKey, effectiveClientId, selectedDate, attendanceFilterMonth, clients.length]);

  const dashboardKPIs: AttendanceDashboardKPIs = useMemo(() => {
    if (serverDashboardKpis) return serverDashboardKpis;
    return {
      totalCompanies: effectiveClientId !== 'all' ? 1 : clients.length,
      totalActiveEmployees: 0,
      presentToday: 0,
      absentToday: 0,
      halfDayToday: 0,
      onLeaveToday: 0,
      weeklyOffToday: 0,
      unmarkedToday: 0,
      weeklyAttendanceRate: 0,
      weeklyPresentDays: 0,
      weeklyTotalDays: 0,
      monthlyAttendanceRate: 0,
      monthlyTotalWorkdays: 0,
      monthlyPayableDays: 0,
    };
  }, [serverDashboardKpis, effectiveClientId, clients.length]);

  // Compute Monthly Attendance Aggregations lazily (only when viewing monthly/reports/companies or modals)
  const monthlyData = useMemo(() => {
    if (!isMonthlyNeeded) return [];
    return calculateMonthlyAttendance(
      companyEmployees,
      dailyRecords,
      selectedYear,
      selectedMonth
    );
  }, [isMonthlyNeeded, companyEmployees, dailyRecords, selectedYear, selectedMonth]);

  // Compute Company-wise Attendance Aggregations lazily
  const companySummaries = useMemo(() => {
    if (activeTab !== 'companies') return [];
    return calculateCompanySummaries(clients, monthlyData);
  }, [activeTab, clients, monthlyData]);

  // Handlers for dialog actions
  const handleOpenCorrection = (record: DailyAttendanceRecord) => {
    setCorrectionTargetRecord(record);
    setIsCorrectionOpen(true);
  };

  const handleCreateNewCorrection = () => {
    setCorrectionTargetRecord(null);
    setIsCorrectionOpen(true);
  };

  const periodLabel = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
  const clientFilterLabel = selectedClient ? selectedClient.name : 'All Companies';

  return (
    <div className="space-y-4">
      {/* Module Header & Global Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800">
                <CalendarDays className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-slate-900 dark:text-white leading-tight">
                  Attendance & Manpower Registry
                </h1>
                <p className="text-xs text-slate-500">
                  Gowtham Enterprises • Centralized daily attendance, monthly payable days, and Excel integration
                </p>
              </div>
            </div>
          </div>

          {/* Quick Header Action Buttons */}
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setIsImportOpen(true)}
              className="text-xs h-9 text-slate-700 dark:text-slate-200 border-slate-300"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5 text-blue-600" />
              Import Attendance
            </Button>

            <Button
              size="sm"
              variant="outline"
              onClick={() => setIsExportOpen(true)}
              className="text-xs h-9 text-slate-700 dark:text-slate-200 border-slate-300"
            >
              <Download className="h-3.5 w-3.5 mr-1.5 text-emerald-600" />
              Export Reports
            </Button>

            <Button
              size="sm"
              onClick={handleCreateNewCorrection}
              className="text-xs h-9 bg-amber-600 hover:bg-amber-700 text-white"
            >
              <History className="h-3.5 w-3.5 mr-1.5" />
              Record Correction
            </Button>
          </div>
        </div>

        {/* Global Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          {/* Company Filter */}
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
              <Building2 className="h-3 w-3 text-slate-400" />
              Client Company
            </label>
            <Select value={effectiveClientId} onValueChange={setSelectedClientId}>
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

          {/* Attendance Date (Daily) */}
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
              <Calendar className="h-3 w-3 text-slate-400" />
              Attendance Date
            </label>
            <Input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="text-xs h-9 font-mono"
            />
          </div>

          {/* Attendance Month */}
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
              <CalendarDays className="h-3 w-3 text-slate-400" />
              Monthly Period
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <Select
                value={String(selectedMonth)}
                onValueChange={(val) => setSelectedMonth(parseInt(val, 10))}
              >
                <SelectTrigger className="text-xs h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {monthNames.map((name, idx) => (
                    <SelectItem key={idx + 1} value={String(idx + 1)}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={String(selectedYear)}
                onValueChange={(val) => setSelectedYear(parseInt(val, 10))}
              >
                <SelectTrigger className="text-xs h-9 font-mono">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="2025">2025</SelectItem>
                  <SelectItem value="2026">2026</SelectItem>
                  <SelectItem value="2027">2027</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Filter Status Badge / Reset */}
          <div className="flex items-end gap-2">
            <div className="flex-1 bg-slate-50 dark:bg-slate-800 p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 truncate">
              Filtering: <strong className="text-slate-900 dark:text-white">{selectedClient ? selectedClient.code : 'All'}</strong> • {selectedDate}
            </div>
            {effectiveClientId !== 'all' && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setSelectedClientId('all')}
                className="h-9 px-2 text-xs text-slate-500 hover:text-slate-800"
                title="Reset Company Filter"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Attendance Dashboard KPI Cards */}
      <AttendanceKPIs
        kpis={dashboardKPIs}
        selectedDate={selectedDate}
        monthName={monthNames[selectedMonth - 1]}
        year={selectedYear}
        loading={!serverDashboardKpis}
        onCardClick={(key, title) => {
          const catMap: Record<string, KPICategory> = {
            active: 'active',
            present: 'present',
            absent: 'absent',
            halfDay: 'halfDay',
            leave: 'leave',
            unmarked: 'unmarked',
            companies: 'active',
          };
          setKpiModalCategory(catMap[key] || 'active');
          setKpiModalTitle(title);
        }}
      />

      {/* Main Tabs Navigation */}
      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as any)}
        className="space-y-3"
      >
        <TabsList className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1 rounded-xl shadow-sm h-11 w-full justify-start gap-1 overflow-x-auto">
          <TabsTrigger value="daily" className="text-xs px-4 py-2">
            <Calendar className="h-3.5 w-3.5 mr-1.5" />
            Daily Attendance Entry
          </TabsTrigger>
          <TabsTrigger value="reports" className="text-xs px-4 py-2">
            <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5 text-purple-600" />
            Attendance Reports & Statements
          </TabsTrigger>
          <TabsTrigger value="monthly" className="text-xs px-4 py-2">
            <CalendarDays className="h-3.5 w-3.5 mr-1.5" />
            Monthly Attendance & Payable Days
          </TabsTrigger>
          <TabsTrigger value="companies" className="text-xs px-4 py-2">
            <Building2 className="h-3.5 w-3.5 mr-1.5" />
            Company-wise Summary ({clients.length})
          </TabsTrigger>
          <TabsTrigger value="corrections" className="text-xs px-4 py-2">
            <History className="h-3.5 w-3.5 mr-1.5" />
            Correction History & Audit ({corrections.length})
          </TabsTrigger>
        </TabsList>

        {/* 1. Daily Attendance Tab */}
        <TabsContent value="daily" className="m-0 focus-visible:outline-none">
          <DailyAttendanceTable
            employees={companyEmployees}
            dailyRecords={dailyRecords}
            selectedDate={selectedDate}
            selectedClientId={effectiveClientId}
            clients={clients}
            onSelectClient={setSelectedClientId}
            userRole={userDoc?.role}
            userEmail={user?.email ?? 'admin@gowtham.local'}
            onSaveRecord={saveDailyRecord}
            onDeleteRecord={deleteDailyRecord}
            onBulkSave={bulkSaveDailyRecords}
            onOpenCorrection={handleOpenCorrection}
            onOpenImport={() => setIsImportOpen(true)}
            onExportDaily={() => setIsExportOpen(true)}
          />
        </TabsContent>

        {/* 2. Attendance Reports & Statements Tab */}
        <TabsContent value="reports" className="m-0 focus-visible:outline-none">
          <AttendanceReportsView
            clients={clients}
            employees={employees}
            dailyRecords={dailyRecords}
            initialCompanyId={effectiveClientId}
            initialDate={selectedDate}
          />
        </TabsContent>

        {/* 3. Monthly Attendance Tab */}
        <TabsContent value="monthly" className="m-0 focus-visible:outline-none">
          <MonthlyAttendanceTable
            monthlyData={monthlyData}
            totalMasterEmployees={companyEmployees.length}
            masterEmployees={companyEmployees}
            selectedClientId={effectiveClientId}
            year={selectedYear}
            month={selectedMonth}
            userRole={userDoc?.role}
            onYearChange={setSelectedYear}
            onMonthChange={setSelectedMonth}
            onExportMonthly={() => setIsExportOpen(true)}
            onExportGrid={async () => {
              try {
                const { exportEmployeeDetailedGridExcel } = await import('@/lib/excel/attendanceExport');
                const blob = await exportEmployeeDetailedGridExcel(monthlyData, selectedYear, selectedMonth);
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `Monthly_Register_Grid_${selectedYear}_${selectedMonth}.xlsx`;
                a.click();
                URL.revokeObjectURL(url);
              } catch {
                setIsExportOpen(true);
              }
            }}
          />
        </TabsContent>

        {/* 4. Company-wise Summary Tab */}
        <TabsContent value="companies" className="m-0 focus-visible:outline-none">
          <CompanyAttendanceSummaryView
            summaries={companySummaries}
            period={periodLabel}
            onExportCompanies={() => setIsExportOpen(true)}
            onSelectCompany={(companyId) => {
              setSelectedClientId(companyId);
              setActiveTab('monthly');
            }}
          />
        </TabsContent>

        {/* 5. Correction History Tab */}
        <TabsContent value="corrections" className="m-0 focus-visible:outline-none">
          <CorrectionHistoryTable
            corrections={corrections}
            selectedClientId={effectiveClientId}
          />
        </TabsContent>
      </Tabs>

      {/* KPI Filtered Employees Modal */}
      {Boolean(kpiModalCategory) && (
        <KPIFilteredEmployeesModal
          category={kpiModalCategory}
          categoryTitle={kpiModalTitle}
          monthlyData={monthlyData}
          monthName={monthNames[selectedMonth - 1]}
          year={selectedYear}
          open={Boolean(kpiModalCategory)}
          onOpenChange={(open) => !open && setKpiModalCategory(null)}
        />
      )}

      {/* Import Modal */}
      {isImportOpen && (
        <AttendanceImportDialog
          open={isImportOpen}
          onOpenChange={setIsImportOpen}
          employees={employees}
          dailyRecords={dailyRecords}
          selectedCompanyId={selectedClientId}
          selectedCompanyName={clientFilterLabel}
          selectedDate={selectedDate}
          initialYear={selectedYear}
          initialMonth={selectedMonth}
          onCommitImport={bulkImportRows}
        />
      )}

      {/* Export Modal */}
      {isExportOpen && (
        <AttendanceExportDialog
          open={isExportOpen}
          onOpenChange={setIsExportOpen}
          dailyRecords={dailyRecords}
          monthlyData={monthlyData}
          companySummaries={companySummaries}
          selectedDate={selectedDate}
          year={selectedYear}
          month={selectedMonth}
          selectedClientName={clientFilterLabel}
        />
      )}

      {/* Correction Modal */}
      {isCorrectionOpen && (
        <AttendanceCorrectionDialog
          open={isCorrectionOpen}
          onOpenChange={setIsCorrectionOpen}
          initialRecord={correctionTargetRecord}
          employees={employees}
          dailyRecords={dailyRecords}
          onSaveCorrection={correctAttendance}
          userEmail={user?.email || 'admin@gowtham.local'}
        />
      )}
    </div>
  );
}
