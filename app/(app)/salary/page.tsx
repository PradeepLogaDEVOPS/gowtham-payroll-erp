'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  IndianRupee,
  Plus,
  Building2,
  Users,
  Calendar,
  Download,
  Upload,
  CheckCircle2,
  RefreshCw,
  Eye,
  Edit,
  Save,
  Send,
  Sliders,
  TrendingUp,
  Search,
  AlertTriangle,
  Info,
  ChevronRight,
  Copy,
  Sparkles,
  ArrowRight,
  Printer,
  Filter,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { PageHeader } from '@/components/shared/PageHeader';
import { useAuth } from '@/lib/hooks/useAuth';
import { getCachedClientsSnapshot } from '@/lib/hooks/useClients';
import { formatINR } from '@/lib/salary/calculations';
import {
  getVisibleComponentCodesFromRows,
  getConfiguredComponentCodes,
  getComponentAmountPaise,
} from '@/lib/salary/dynamicComponents';
import { formatOtHours } from '@/lib/utils';
import type { SalaryComponentDefinition } from '@/lib/types/domain';
import type { EmployeeEarningsResult } from '@/lib/salary/earningsEngine';
import { testFormula, evaluateBonusConfig } from '@/lib/salary/formulaEngine';
import {
  recalculateRowEarnings,
  mergeLiveEarningsLedger,
  computeLiveEarningsSummary,
  type EmployeeEarnedGridRow,
} from '@/lib/salary/tabDRecalculator';
import { getComponentFormulaSummary } from '@/lib/salary/visualFormulaHelper';

import dynamic from 'next/dynamic';

const ActualEarningsMasterDialog = dynamic(
  () => import('@/components/salary/ActualEarningsMasterDialog').then((mod) => mod.ActualEarningsMasterDialog),
  { ssr: false }
);
const Phase4RevisionDialog = dynamic(
  () => import('@/components/salary/Phase4RevisionDialog').then((mod) => mod.Phase4RevisionDialog),
  { ssr: false }
);
const ComponentConfigModal = dynamic(
  () => import('@/components/salary/ComponentConfigModal').then((mod) => mod.ComponentConfigModal),
  { ssr: false }
);
const CalculationBreakdownModal = dynamic(
  () => import('@/components/salary/CalculationBreakdownModal').then((mod) => mod.CalculationBreakdownModal),
  { ssr: false }
);
const ActualSalaryMasterImportModal = dynamic(
  () => import('@/components/salary/ActualSalaryMasterImportModal').then((mod) => mod.ActualSalaryMasterImportModal),
  { ssr: false }
);
const WorkCalendarConfigModal = dynamic(
  () => import('@/components/salary/WorkCalendarConfigModal').then((mod) => mod.WorkCalendarConfigModal),
  { ssr: false }
);
import { exportSalaryMasterTemplate } from '@/lib/excel/salaryMasterExcel';
import {
  exportMonthlySalaryInputsTemplate,
  parseMonthlySalaryInputsExcel,
  exportMonthlyEarningsExcel,
  exportSalaryMasterExcel,
} from '@/lib/excel/salaryExport';
import {
  calculateMonthCalendarMetrics,
  MonthCalendarMetrics,
  WEEKDAY_NAMES,
} from '@/lib/attendance/workCalendarHelper';


const SALARY_CACHE_TTL_MS = 60000;

interface CachedSalaryBundle {
  clients: Array<{ id: string; name: string; code: string }>;
  employees: any[];
  structures: any[];
  salaryTotal: number;
  salaryHasMore: boolean;
  serverStructureTotals: {
    count: number;
    basicPaise: number;
    daPaise: number;
    hraPaise: number;
    otherAllowancePaise: number;
    elWagesPaise: number;
    conveyancePaise?: number;
    variableTransportPaise?: number;
    washingAllowancePaise?: number;
    totalActualEarningsPaise: number;
    ratePerDayPaise: number;
    incentiveRatePerHourPaise: number;
  } | null;
  components: SalaryComponentDefinition[];
  revisions: any[];
  earningsResults: EmployeeEarningsResult[];
  earningsSummary: {
    totalActual: number;
    totalEarned: number;
    totalAdditional: number;
    totalEarnings: number;
  };
  gridRows: EmployeeEarnedGridRow[];
  month: string;
  clientId: string;
  weeklyOffKey: string;
  userId: string;
  timestamp: number;
}

let salaryMemoryCache: CachedSalaryBundle | null = null;
let salaryMetadataCache: {
  userId: string;
  clients: Array<{ id: string; name: string; code: string }>;
  employees: any[];
  assignedStructureEmployeeIds: string[];
  timestamp: number;
} | null = null;
let salaryComponentsCache: {
  userId: string;
  components: SalaryComponentDefinition[];
  timestamp: number;
} | null = null;
let inFlightComponentsPromise: Promise<SalaryComponentDefinition[] | null> | null = null;

function invalidateSalaryClientCache() {
  salaryMemoryCache = null;
  salaryMetadataCache = null;
  salaryComponentsCache = null;
  inFlightComponentsPromise = null;
}

function isEmployeeEligibleForPayrollPeriod(
  emp: {
    status?: string | null;
    date_of_joining?: string | null;
    relieving_date?: string | null;
    spot_resignation_date?: string | null;
  },
  period: string
): boolean {
  const status = String(emp.status || 'active').toLowerCase().trim();
  if (status === 'archived' || status === 'inactive') {
    return false;
  }
  const parts = String(period || '').split('-');
  if (parts.length !== 2) return true;
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return true;
  }
  const periodStart = `${parts[0]}-${parts[1]}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const periodEnd = `${parts[0]}-${parts[1]}-${String(lastDay).padStart(2, '0')}`;

  const doj = emp.date_of_joining ? String(emp.date_of_joining).slice(0, 10) : null;
  if (doj && /^\d{4}-\d{2}-\d{2}$/.test(doj) && doj > periodEnd) {
    return false;
  }

  const rawExit = emp.relieving_date || emp.spot_resignation_date || null;
  const exitDate = rawExit ? String(rawExit).slice(0, 10) : null;
  if (exitDate && /^\d{4}-\d{2}-\d{2}$/.test(exitDate) && exitDate < periodStart) {
    return false;
  }

  return true;
}

export default function SalaryPage() {
  const { userDoc } = useAuth();
  const currentUserId = userDoc?.uid || null;

  // Navigation & Tabs
  const [activeTab, setActiveTab] = useState<
    'overview' | 'master' | 'components' | 'monthly_inputs' | 'earned_earnings' | 'revisions'
  >('earned_earnings');
  const [selectedClientId, setSelectedClientId] = useState<string>('all');
  const [selectedDepartment, setSelectedDepartment] = useState<string>('all');
  const [selectedDesignation, setSelectedDesignation] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedMonth, setSelectedMonth] = useState<string>('2026-09');
  const [weeklyOffDays, setWeeklyOffDays] = useState<number[]>([0]); // Default: [0] = Sunday
  const [payrollSalaryDivisor, setPayrollSalaryDivisor] = useState<number | null>(null);
  const [manualScheduledWorkingDays, setManualScheduledWorkingDays] = useState<number | null>(null);
  const [calendarConfigModalOpen, setCalendarConfigModalOpen] = useState(false);

  const weeklyOffKey = weeklyOffDays.join(',');
  const initialCacheValid = Boolean(
    currentUserId &&
    salaryMemoryCache &&
    salaryMemoryCache.userId === currentUserId &&
    Date.now() - salaryMemoryCache.timestamp < SALARY_CACHE_TTL_MS &&
    salaryMemoryCache.month === '2026-09' &&
    salaryMemoryCache.clientId === 'all' &&
    salaryMemoryCache.weeklyOffKey === '0'
  );

  // Data states initialized from memory cache for zero-delay instant paint
  const [clients, setClients] = useState<Array<{ id: string; name: string; code: string }>>(() =>
    initialCacheValid ? salaryMemoryCache!.clients : []
  );
  const [employees, setEmployees] = useState<any[]>(() =>
    initialCacheValid ? salaryMemoryCache!.employees : []
  );
  const [assignedStructureEmployeeIds, setAssignedStructureEmployeeIds] = useState<string[]>(() =>
    currentUserId && salaryMetadataCache && salaryMetadataCache.userId === currentUserId
      ? salaryMetadataCache.assignedStructureEmployeeIds
      : []
  );
  const [structures, setStructures] = useState<any[]>(() =>
    initialCacheValid ? salaryMemoryCache!.structures : []
  );
  const [salaryPage, setSalaryPage] = useState<number>(1);
  const salaryPageSize = 50;
  const [salaryTotal, setSalaryTotal] = useState<number>(() =>
    initialCacheValid ? salaryMemoryCache!.salaryTotal : 0
  );
  const [salaryHasMore, setSalaryHasMore] = useState<boolean>(() =>
    initialCacheValid ? salaryMemoryCache!.salaryHasMore : false
  );
  const [serverStructureTotals, setServerStructureTotals] = useState<{
    count: number;
    basicPaise: number;
    daPaise: number;
    hraPaise: number;
    otherAllowancePaise: number;
    elWagesPaise: number;
    conveyancePaise?: number;
    variableTransportPaise?: number;
    washingAllowancePaise?: number;
    totalActualEarningsPaise: number;
    ratePerDayPaise: number;
    incentiveRatePerHourPaise: number;
  } | null>(() => (initialCacheValid ? salaryMemoryCache!.serverStructureTotals : null));
  const structuresRef = useRef<any[]>(
    initialCacheValid ? salaryMemoryCache!.structures : []
  );
  const [components, setComponents] = useState<Array<SalaryComponentDefinition & {
    policyStatus?: 'global_default' | 'company_custom' | 'inactive';
    ruleMode?: string;
    visualRulesJson?: string | null;
  }>>(() =>
    initialCacheValid ? salaryMemoryCache!.components : []
  );
  const [tabCClientId, setTabCClientId] = useState<string>(() => selectedClientId || 'all');
  const tabCManualSelectionRef = useRef<boolean>(false);
  const componentsRef = useRef<SalaryComponentDefinition[]>(
    initialCacheValid ? salaryMemoryCache!.components : []
  );
  const [revisions, setRevisions] = useState<any[]>(() =>
    initialCacheValid ? salaryMemoryCache!.revisions : []
  );
  const [earningsResults, setEarningsResults] = useState<EmployeeEarningsResult[]>(() =>
    initialCacheValid ? salaryMemoryCache!.earningsResults : []
  );
  const [earningsSummary, setEarningsSummary] = useState<{
    totalActual: number;
    totalEarned: number;
    totalAdditional: number;
    totalEarnings: number;
  }>(() =>
    initialCacheValid
      ? salaryMemoryCache!.earningsSummary
      : {
          totalActual: 0,
          totalEarned: 0,
          totalAdditional: 0,
          totalEarnings: 0,
        }
  );

  const [loading, setLoading] = useState<boolean>(() => !initialCacheValid);
  const [earningsLoading, setEarningsLoading] = useState<boolean>(() => !initialCacheValid);
  const [tabEPage, setTabEPage] = useState<number>(1);
  const [tabEShowAll, setTabEShowAll] = useState<boolean>(false);
  const tabEPageSize = 50;
  const [refreshing, setRefreshing] = useState(false);
  const [savingEarnedInputs, setSavingEarnedInputs] = useState(false);
  const [approvingAll, setApprovingAll] = useState(false);
  const [approveAllSummary, setApproveAllSummary] = useState<{
    totalEligible: number;
    approvedCount: number;
    failedCount: number;
    skippedCount: number;
    failedRecords: Array<{ employeeCode: string; employeeName: string; reason: string }>;
    skippedRecords: Array<{ employeeCode: string; employeeName: string; reason: string }>;
    error?: string;
  } | null>(null);

  // Tab D: Employee-wise grid state for manual earned inputs
  const [gridRows, setGridRows] = useState<EmployeeEarnedGridRow[]>(() =>
    initialCacheValid ? salaryMemoryCache!.gridRows : []
  );

  // Modal dialog states
  const [masterDialogOpen, setMasterDialogOpen] = useState(false);
  const [editingMaster, setEditingMaster] = useState<any | null>(null);
  const [bulkMasterModalOpen, setBulkMasterModalOpen] = useState(false);

  const [revisionDialogOpen, setRevisionDialogOpen] = useState(false);
  const [revisingStructure, setRevisingStructure] = useState<any | null>(null);

  const [configModalOpen, setConfigModalOpen] = useState(false);
  const [configuringComponent, setConfiguringComponent] = useState<SalaryComponentDefinition | null>(null);

  const [breakdownModalOpen, setBreakdownModalOpen] = useState(false);
  const [selectedBreakdownResult, setSelectedBreakdownResult] = useState<EmployeeEarningsResult | null>(null);

  const [fileUploading, setFileUploading] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const handleMonthChange = useCallback((value: string) => {
    if (/^\d{4}-\d{2}$/.test(value)) {
      setSelectedMonth(value);
      setTabEPage(1);
    }
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  // 1. Fetch metadata (clients & employees) — reuses user-scoped cache when valid
  const metadataFetchAbortRef = useRef<AbortController | null>(null);
  const metadataSeqRef = useRef(0);
  const fetchMetadata = useCallback(async (force = false) => {
    if (
      !force &&
      currentUserId &&
      salaryMetadataCache &&
      salaryMetadataCache.userId === currentUserId &&
      Date.now() - salaryMetadataCache.timestamp < SALARY_CACHE_TTL_MS
    ) {
      setClients(salaryMetadataCache.clients);
      setEmployees(salaryMetadataCache.employees);
      setAssignedStructureEmployeeIds(salaryMetadataCache.assignedStructureEmployeeIds);
      return;
    }

    metadataFetchAbortRef.current?.abort();
    const controller = new AbortController();
    metadataFetchAbortRef.current = controller;
    const seq = ++metadataSeqRef.current;

    try {
      const cachedClients = !force ? getCachedClientsSnapshot('all') : null;
      const empFetch = fetch('/api/v1/employees?limit=1000', { signal: controller.signal });
      const clientFetch = cachedClients
        ? Promise.resolve(null)
        : fetch('/api/v1/clients', { signal: controller.signal });
      const structIdsFetch = fetch('/api/v1/salary?status=active&limit=1000', { signal: controller.signal });

      const [empRes, clientRes, structIdsRes] = await Promise.all([empFetch, clientFetch, structIdsFetch]);
      const empData = await empRes.json();
      const clientData = clientRes
        ? await clientRes.json()
        : {
            ok: true,
            clients: cachedClients!.map((c) => ({ id: c.id, name: c.name, code: c.code })),
          };
      const structIdsData = await structIdsRes.json().catch(() => null);

      if (seq !== metadataSeqRef.current) return;
      if (!empRes.ok || !empData?.ok || (clientRes && !clientRes.ok) || !clientData?.ok) {
        return; // Keep failed request retryable without caching
      }

      const clientList: Array<{ id: string; name: string; code: string }> = Array.isArray(clientData.clients)
        ? clientData.clients
        : [];
      const mappedEmployees = Array.isArray(empData.employees)
        ? empData.employees.map((e: any) => {
            const clientId = e.current_client_id || e.currentClientId || '';
            const matchedClient = clientList.find((c) => c.id === clientId);
            const clientName =
              e.current_client_name ||
              e.client_name ||
              e.currentClientName ||
              matchedClient?.name ||
              '';
            return {
              id: e.id,
              employee_code: e.employee_code || e.employeeCode,
              name: e.name,
              current_client_id: clientId,
              client_name: clientName,
              current_client_name: clientName,
              designation: e.designation,
              department: e.department,
              status: e.status,
              date_of_joining: e.date_of_joining || e.dateOfJoining || null,
              relieving_date: e.relieving_date || e.relievingDate || null,
              spot_resignation_date: e.spot_resignation_date || e.spotResignationDate || null,
            };
          })
        : [];

      const activeStructureIds: string[] = Array.isArray(structIdsData?.structures)
        ? Array.from(
            new Set(
              structIdsData.structures
                .map((s: any) => String(s.employee_id || s.employeeId || ''))
                .filter(Boolean)
            )
          )
        : [];

      setClients(clientList);
      setEmployees(mappedEmployees);
      setAssignedStructureEmployeeIds(activeStructureIds);

      if (currentUserId) {
        salaryMetadataCache = {
          userId: currentUserId,
          clients: clientList,
          employees: mappedEmployees,
          assignedStructureEmployeeIds: activeStructureIds,
          timestamp: Date.now(),
        };
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      console.error('Error fetching metadata:', err);
    }
  }, [currentUserId]);

  // 2. Fetch main salary structures (server-side paginated + server-side search)
  const salaryFetchAbortRef = useRef<AbortController | null>(null);
  const salarySeqRef = useRef(0);
  const fetchSalaryStructures = useCallback(async (pageOverride?: number, searchOverride?: string) => {
    salaryFetchAbortRef.current?.abort();
    const controller = new AbortController();
    salaryFetchAbortRef.current = controller;
    const seq = ++salarySeqRef.current;

    try {
      const targetPage = pageOverride ?? salaryPage;
      const offset = Math.max(0, (targetPage - 1) * salaryPageSize);
      const clientParam = selectedClientId !== 'all' ? `&clientId=${encodeURIComponent(selectedClientId)}` : '';
      const activeSearch = (searchOverride ?? searchQuery).trim();
      const searchParam = activeSearch ? `&search=${encodeURIComponent(activeSearch)}` : '';
      const structRes = await fetch(
        `/api/v1/salary?status=active&limit=${salaryPageSize}&offset=${offset}${clientParam}${searchParam}`,
        { signal: controller.signal }
      );
      const structData = await structRes.json();

      if (seq !== salarySeqRef.current) return;
      if (structData?.ok) {
        const list = structData.structures || [];
        structuresRef.current = list;
        setStructures(list);
        setSalaryTotal(Number(structData.total ?? list.length));
        setSalaryHasMore(Boolean(structData.hasMore));
        setServerStructureTotals(structData.totals || null);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      console.error('Error fetching salary structures:', err);
    }
  }, [selectedClientId, salaryPage, salaryPageSize, searchQuery]);

  // 3. Fetch components — reuses user-scoped cache when valid
  const componentsSeqRef = useRef(0);
  const fetchComponents = useCallback(async (force = false, clientScopeOverride?: string) => {
    const scope = clientScopeOverride ?? tabCClientId;
    if (
      !force &&
      scope === 'all' &&
      currentUserId &&
      salaryComponentsCache &&
      salaryComponentsCache.userId === currentUserId &&
      Date.now() - salaryComponentsCache.timestamp < SALARY_CACHE_TTL_MS
    ) {
      componentsRef.current = salaryComponentsCache.components;
      setComponents(salaryComponentsCache.components);
      return;
    }
    const seq = ++componentsSeqRef.current;
    try {
      const url =
        scope && scope !== 'all'
          ? `/api/v1/salary/components?clientId=${encodeURIComponent(scope)}`
          : '/api/v1/salary/components';
      const loadedComponents = await fetch(url).then(async (res) => {
        const data = await res.json();
        if (res.ok && data?.ok && Array.isArray(data.components)) {
          return data.components as SalaryComponentDefinition[];
        }
        return null;
      });
      if (seq !== componentsSeqRef.current) return;
      if (loadedComponents) {
        componentsRef.current = loadedComponents;
        setComponents(loadedComponents);
        if (currentUserId && scope === 'all') {
          salaryComponentsCache = {
            userId: currentUserId,
            components: loadedComponents,
            timestamp: Date.now(),
          };
        }
      }
    } catch (err: any) {
      console.error('Error fetching components:', err);
    }
  }, [currentUserId, tabCClientId]);

  // 4. Fetch revisions (deferred until Revisions tab is opened)
  const revisionsFetchAbortRef = useRef<AbortController | null>(null);
  const revisionsSeqRef = useRef(0);
  const loadedRevisionsKeyRef = useRef<string | null>(
    initialCacheValid && salaryMemoryCache!.revisions.length > 0 ? selectedClientId : null
  );
  const inFlightRevisionsKeyRef = useRef<string | null>(null);
  const fetchRevisions = useCallback(async () => {
    revisionsFetchAbortRef.current?.abort();
    const controller = new AbortController();
    revisionsFetchAbortRef.current = controller;
    const seq = ++revisionsSeqRef.current;
    const targetClientId = selectedClientId;
    inFlightRevisionsKeyRef.current = targetClientId;

    try {
      const clientParam = targetClientId !== 'all' ? `&clientId=${encodeURIComponent(targetClientId)}` : '';
      const res = await fetch(`/api/v1/salary/revisions?limit=50${clientParam}`, { signal: controller.signal });
      const data = await res.json();
      if (seq !== revisionsSeqRef.current) return;
      if (res.ok && data?.ok && Array.isArray(data.revisions)) {
        setRevisions(data.revisions);
        loadedRevisionsKeyRef.current = targetClientId;
      } else {
        loadedRevisionsKeyRef.current = null;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      loadedRevisionsKeyRef.current = null;
      console.error('Error fetching revisions:', err);
    } finally {
      if (inFlightRevisionsKeyRef.current === targetClientId && seq === revisionsSeqRef.current) {
        inFlightRevisionsKeyRef.current = null;
      }
    }
  }, [selectedClientId]);

  // 5. Fetch monthly earnings results (Actual vs Entered Earned; deferred until Earnings/Inputs/Overview tab)
  const earningsFetchAbortRef = useRef<AbortController | null>(null);
  const earningsSeqRef = useRef(0);
  const loadedEarningsKeyRef = useRef<string | null>(
    initialCacheValid ? `${selectedMonth}::${selectedClientId}::${weeklyOffKey}` : null
  );
  const inFlightEarningsKeyRef = useRef<string | null>(null);
  const fetchMonthlyEarnings = useCallback(async () => {
    earningsFetchAbortRef.current?.abort();
    const controller = new AbortController();
    earningsFetchAbortRef.current = controller;
    const seq = ++earningsSeqRef.current;
    const targetKey = `${selectedMonth}::${selectedClientId}::${weeklyOffKey}`;
    inFlightEarningsKeyRef.current = targetKey;
    setEarningsLoading(true);

    try {
      const clientParam = selectedClientId !== 'all' ? `&clientId=${encodeURIComponent(selectedClientId)}` : '';
      const weeklyOffParam = weeklyOffDays.length > 0 ? `&weeklyOffs=${weeklyOffDays.join(',')}` : '';
      const res = await fetch(
        `/api/v1/salary/earnings?month=${encodeURIComponent(selectedMonth)}${clientParam}${weeklyOffParam}&compact=true&includeUnmarked=true`,
        { signal: controller.signal }
      );
      const data = await res.json();
      if (seq !== earningsSeqRef.current) return;
      if (!res.ok || !data?.ok || !Array.isArray(data.results)) {
        loadedEarningsKeyRef.current = null;
        return; // Keep failed request retryable
      }
      loadedEarningsKeyRef.current = targetKey;
      setEarningsResults(data.results);
        if (data.summary) {
          setEarningsSummary(data.summary);
        }
        if (data.calendarMetrics && 'payrollSalaryDivisor' in data.calendarMetrics) {
          setPayrollSalaryDivisor(data.calendarMetrics.payrollSalaryDivisor ?? null);
        }
        if (data.calendarMetrics && 'manualScheduledWorkingDays' in data.calendarMetrics) {
          setManualScheduledWorkingDays(data.calendarMetrics.manualScheduledWorkingDays ?? null);
        }

        // Initialize Tab D editable grid rows with active formula evaluation and dynamic work calendar metrics
        const currentCalMetrics = calculateMonthCalendarMetrics(selectedMonth, weeklyOffDays);
        const activeComponents = componentsRef.current;
        const activeStructures = structuresRef.current;
        const rows: EmployeeEarnedGridRow[] = data.results.map((r: EmployeeEarningsResult) => {
          // Tab B is the source of truth for Rate Per Day and Incentive Rate Per Hour
          const matchedStruct = activeStructures.find(
            (s) => s.employee_id === r.employeeId && (selectedClientId === 'all' || s.client_id === r.clientId)
          );
          const masterRpd = (matchedStruct?.rate_per_day_paise ? matchedStruct.rate_per_day_paise / 100 : 0) || r.ratePerDay || 0;
          const masterIrph = (matchedStruct?.incentive_rate_per_hour_paise ? matchedStruct.incentive_rate_per_hour_paise / 100 : 0) || r.incentiveRatePerHour || 0;

          const row: EmployeeEarnedGridRow = {
            employeeId: r.employeeId,
            employeeCode: r.employeeCode,
            employeeName: r.employeeName,
            designation: r.designation || 'Staff',
            department: r.department || 'Operations',
            clientId: r.clientId,
            clientName: r.clientName,
            totalCalendarDays: currentCalMetrics.totalCalendarDays,
            scheduledWeeklyOffDays: r.scheduledWeeklyOffDays !== undefined ? r.scheduledWeeklyOffDays : currentCalMetrics.weeklyOffDays,
            scheduledWorkingDays: r.scheduledWorkingDays !== undefined ? r.scheduledWorkingDays : currentCalMetrics.scheduledWorkingDays,
            periodDays: r.periodDays || currentCalMetrics.totalCalendarDays,
            workingDays: r.workingDays !== undefined ? r.workingDays : r.applicableWorkingDays,
            presentDays: r.presentDays || 0,
            publicHolidays: r.publicHolidays || 0,
            absentDays: r.absentDays || 0,
            weeklyOffs: r.weeklyOffs || 0,
            halfDays: r.halfDays || 0,
            payableDays: r.payableDays !== undefined ? r.payableDays : r.eligiblePaidDays,
            otHours: r.otHours || 0,
            eligiblePaidDays: r.eligiblePaidDays,
            applicableWorkingDays: r.applicableWorkingDays,
            actualBasic: r.actualBasic,
            actualDa: r.actualDa,
            actualBasicPlusDa: r.actualBasicPlusDa || r.actualBasic + r.actualDa,
            actualHra: r.actualHra,
            actualOther: r.actualOtherAllowance,
            actualEl: r.actualElWages,
            actualConveyance: r.actualConveyance || 0,
            actualVariableTransport: r.actualVariableTransport || 0,
            actualWashingAllowance: r.actualWashingAllowance || 0,
            configuredComponents: r.configuredComponents,
            totalActual: r.totalActualEarnings,
            ratePerDay: masterRpd,
            incentiveRatePerHour: masterIrph,
            incentiveHours: r.otHours !== 0 ? String(r.otHours) : '',
            earnedBasic: r.earnedBasic > 0 ? String(r.earnedBasic) : '',
            earnedDa: r.earnedDa > 0 ? String(r.earnedDa) : '',
            earnedHra: r.earnedHra > 0 ? String(r.earnedHra) : '',
            earnedOther: r.earnedOtherAllowance > 0 ? String(r.earnedOtherAllowance) : '',
            earnedEl: r.earnedElWages > 0 ? String(r.earnedElWages) : '',
            earnedConveyance: (r.earnedConveyance || 0) > 0 ? String(r.earnedConveyance) : '',
            earnedVariableTransport: (r.earnedVariableTransport || 0) > 0 ? String(r.earnedVariableTransport) : '',
            earnedWashingAllowance: (r.earnedWashingAllowance || 0) > 0 ? String(r.earnedWashingAllowance) : '',
            attendanceBonus:
              r.isAttendanceBonusOverridden || r.hasEarnedRecord || r.attendanceBonus > 0
                ? String(r.attendanceBonus ?? 0)
                : '',
            incentive: r.incentiveEarnings !== 0 ? String(r.incentiveEarnings) : '',
            bonus:
              r.isBonusOverridden || r.hasEarnedRecord || r.bonus > 0
                ? String(r.bonus ?? 0)
                : '',
            isBonusAutoCalculated: r.isBonusAutoCalculated !== undefined ? r.isBonusAutoCalculated : true,
            isIncentiveAutoCalculated: r.isIncentiveAutoCalculated !== undefined ? r.isIncentiveAutoCalculated : true,
            isAttendanceBonusAutoCalculated: r.isAttendanceBonusAutoCalculated !== undefined ? r.isAttendanceBonusAutoCalculated : true,
            isOtherAllowanceAutoCalculated: r.isOtherAllowanceAutoCalculated !== undefined ? r.isOtherAllowanceAutoCalculated : true,
            isBonusOverridden: Boolean(r.isBonusOverridden),
            isIncentiveOverridden: Boolean(r.isIncentiveOverridden),
            isAttendanceBonusOverridden: Boolean(r.isAttendanceBonusOverridden),
            isOtherAllowanceOverridden: Boolean(r.isOtherAllowanceOverridden),
            formulaVersions: r.formulaVersions,
            calculationDetails: r.calculationDetails,
            status: r.status,
            remarks: r.remarks || '',
            isModified: false,
            hasRecord: r.hasEarnedRecord,
            hasStructure: r.hasStructure,
            hasAttendance: r.hasAttendance,
            warnings: r.warnings || [],
          };

          return row;
        });
        setGridRows(rows);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      loadedEarningsKeyRef.current = null;
      console.error('Error fetching monthly earnings:', err);
    } finally {
      if (inFlightEarningsKeyRef.current === targetKey && seq === earningsSeqRef.current) {
        inFlightEarningsKeyRef.current = null;
      }
      if (seq === earningsSeqRef.current) {
        setEarningsLoading(false);
      }
    }
  }, [selectedMonth, selectedClientId, weeklyOffDays, weeklyOffKey]);

  useEffect(() => {
    if (components.length > 0) {
      componentsRef.current = components;
    }
  }, [components]);

  const needsEarnings =
    activeTab === 'earned_earnings' ||
    activeTab === 'monthly_inputs' ||
    activeTab === 'overview' ||
    activeTab === 'master';
  const needsRevisions = activeTab === 'revisions';
  const needsEarningsRef = useRef(needsEarnings);
  needsEarningsRef.current = needsEarnings;
  const needsRevisionsRef = useRef(needsRevisions);
  needsRevisionsRef.current = needsRevisions;

  // Refresh all active data (guarded by sequence so filter switches supersede previous runs;
  // unblock shell loading as soon as fast structure/metadata endpoints resolve)
  const refreshSeqRef = useRef(0);
  const refreshAll = useCallback(async (force = false, pageOverride?: number) => {
    if (force) {
      invalidateSalaryClientCache();
      loadedEarningsKeyRef.current = null;
      loadedRevisionsKeyRef.current = null;
    }
    const seq = ++refreshSeqRef.current;
    setRefreshing(true);
    const fastPromise = Promise.all([
      fetchMetadata(force),
      fetchSalaryStructures(pageOverride),
      fetchComponents(force),
    ]).finally(() => {
      if (seq === refreshSeqRef.current) {
        setLoading(false);
      }
    });
    try {
      const deferredTasks: Promise<void>[] = [];
      if (force || needsEarningsRef.current) {
        deferredTasks.push(fetchMonthlyEarnings());
      }
      if (force || needsRevisionsRef.current) {
        deferredTasks.push(fetchRevisions());
      }
      await Promise.all([fastPromise, ...deferredTasks]);
    } finally {
      if (seq === refreshSeqRef.current) {
        setRefreshing(false);
        setLoading(false);
      }
    }
  }, [fetchMetadata, fetchSalaryStructures, fetchComponents, fetchMonthlyEarnings, fetchRevisions]);

  // Clear user-scoped caches if authenticated user changes or signs out
  const prevUserIdRef = useRef<string | null>(currentUserId);
  useEffect(() => {
    if (prevUserIdRef.current !== currentUserId) {
      prevUserIdRef.current = currentUserId;
      invalidateSalaryClientCache();
      loadedEarningsKeyRef.current = null;
      loadedRevisionsKeyRef.current = null;
      inFlightEarningsKeyRef.current = null;
      inFlightRevisionsKeyRef.current = null;
    }
  }, [currentUserId]);

  // Sync bundle to user-scoped memory cache for instantaneous back-navigation
  useEffect(() => {
    if (currentUserId && structures.length > 0 && (earningsResults.length > 0 || !needsEarningsRef.current)) {
      salaryMemoryCache = {
        clients,
        employees,
        structures,
        salaryTotal,
        salaryHasMore,
        serverStructureTotals,
        components,
        revisions,
        earningsResults,
        earningsSummary,
        gridRows,
        month: selectedMonth,
        clientId: selectedClientId,
        weeklyOffKey,
        userId: currentUserId,
        timestamp: Date.now(),
      };
    }
  }, [currentUserId, clients, employees, structures, salaryTotal, salaryHasMore, serverStructureTotals, components, revisions, earningsResults, earningsSummary, gridRows, selectedMonth, selectedClientId, weeklyOffKey]);

  const lastFetchedFilterKeyRef = useRef<string | null>(
    initialCacheValid ? `${selectedMonth}::${selectedClientId}::${weeklyOffKey}` : null
  );

  useEffect(() => {
    if (!currentUserId) return;
    const filterKey = `${selectedMonth}::${selectedClientId}::${weeklyOffKey}`;
    if (lastFetchedFilterKeyRef.current === filterKey) {
      return;
    }
    const prevKey = lastFetchedFilterKeyRef.current;
    lastFetchedFilterKeyRef.current = filterKey;
    if (prevKey !== null) {
      // Clear stale previous-company / previous-month records and totals immediately while loading
      structuresRef.current = [];
      setStructures([]);
      setSalaryTotal(0);
      setSalaryHasMore(false);
      setServerStructureTotals(null);
      setEarningsResults([]);
      setGridRows([]);
      loadedEarningsKeyRef.current = null;
      if (prevKey.split('::')[1] !== selectedClientId) {
        setRevisions([]);
        loadedRevisionsKeyRef.current = null;
        tabCManualSelectionRef.current = false;
        setTabCClientId(selectedClientId || 'all');
        fetchComponents(true, selectedClientId || 'all');
      }
      setSalaryPage(1);
      setLoading(true);
    }
    refreshAll(false, prevKey !== null ? 1 : undefined);
  }, [currentUserId, selectedMonth, selectedClientId, weeklyOffKey, refreshAll]);

  // Lazy-fetch earnings or revisions only when their tab becomes active and key is not yet loaded or in flight
  useEffect(() => {
    if (!currentUserId) return;
    const filterKey = `${selectedMonth}::${selectedClientId}::${weeklyOffKey}`;
    if (
      needsEarnings &&
      loadedEarningsKeyRef.current !== filterKey &&
      inFlightEarningsKeyRef.current !== filterKey
    ) {
      fetchMonthlyEarnings();
    }
    if (
      needsRevisions &&
      loadedRevisionsKeyRef.current !== selectedClientId &&
      inFlightRevisionsKeyRef.current !== selectedClientId
    ) {
      fetchRevisions();
    }
  }, [currentUserId, needsEarnings, needsRevisions, selectedMonth, selectedClientId, weeklyOffKey, fetchMonthlyEarnings, fetchRevisions]);

  const fetchSalaryStructuresRef = useRef(fetchSalaryStructures);
  fetchSalaryStructuresRef.current = fetchSalaryStructures;
  const lastSearchedQueryRef = useRef(searchQuery);
  useEffect(() => {
    if (lastSearchedQueryRef.current === searchQuery) return;
    lastSearchedQueryRef.current = searchQuery;
    const delay = searchQuery.trim() ? 200 : 0;
    const timer = setTimeout(() => {
      setSalaryPage(1);
      fetchSalaryStructuresRef.current(1, searchQuery);
    }, delay);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Unique departments and designations from employees and results
  const availableDepartments = useMemo(() => {
    const depts = new Set<string>();
    employees.forEach((e) => {
      if (e.department && e.department.trim()) depts.add(e.department.trim());
    });
    earningsResults.forEach((r) => {
      if (r.department && r.department.trim()) depts.add(r.department.trim());
    });
    return Array.from(depts).sort();
  }, [employees, earningsResults]);

  const availableDesignations = useMemo(() => {
    const desigs = new Set<string>();
    employees.forEach((e) => {
      if (e.designation && e.designation.trim()) desigs.add(e.designation.trim());
    });
    earningsResults.forEach((r) => {
      if (r.designation && r.designation.trim()) desigs.add(r.designation.trim());
    });
    return Array.from(desigs).sort();
  }, [employees, earningsResults]);

  type TabBSortField =
    | 'sNo'
    | 'employeeCode'
    | 'employeeName'
    | 'designation'
    | 'basic'
    | 'da'
    | 'basicPlusDa'
    | 'totalActual'
    | 'ratePerDay'
    | 'incentiveRatePerHour'
    | 'payDays';

  const [tabBSortField, setTabBSortField] = useState<TabBSortField>('employeeCode');
  const [tabBSortOrder, setTabBSortOrder] = useState<'asc' | 'desc'>('asc');

  const earningsMap = useMemo(() => {
    const map = new Map<string, EmployeeEarningsResult>();
    for (const r of earningsResults) {
      if (r.employeeId) map.set(r.employeeId, r);
      if (r.employeeCode) map.set(String(r.employeeCode).toUpperCase().trim(), r);
    }
    return map;
  }, [earningsResults]);

  const handleTabBSort = (field: TabBSortField) => {
    if (tabBSortField === field) {
      setTabBSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setTabBSortField(field);
      setTabBSortOrder('asc');
    }
  };

  // Filtered and sorted structures for Tab B
  const filteredStructures = useMemo(() => {
    const list = structures.filter((s) => {
      if (selectedClientId !== 'all' && s.client_id && s.client_id !== selectedClientId) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const code = (s.employee_code || s.employeeCode || '').toLowerCase();
        const name = (s.employee_name || s.employeeName || '').toLowerCase();
        const desig = (s.designation || '').toLowerCase();
        if (!code.includes(q) && !name.includes(q) && !desig.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      const rA = earningsMap.get(a.employee_id || a.employeeId) || earningsMap.get(String(a.employee_code || '').toUpperCase().trim());
      const rB = earningsMap.get(b.employee_id || b.employeeId) || earningsMap.get(String(b.employee_code || '').toUpperCase().trim());

      let valA: any = 0;
      let valB: any = 0;

      switch (tabBSortField) {
        case 'employeeCode':
          valA = (a.employee_code || a.employeeCode || '').toUpperCase();
          valB = (b.employee_code || b.employeeCode || '').toUpperCase();
          break;
        case 'employeeName':
          valA = (a.employee_name || a.employeeName || '').toLowerCase();
          valB = (b.employee_name || b.employeeName || '').toLowerCase();
          break;
        case 'designation':
          valA = (a.designation || rA?.designation || '').toLowerCase();
          valB = (b.designation || rB?.designation || '').toLowerCase();
          break;
        case 'basic':
          valA = a.basic_paise ? a.basic_paise / 100 : (Number(a.basic) || Number(rA?.actualBasic) || 0);
          valB = b.basic_paise ? b.basic_paise / 100 : (Number(b.basic) || Number(rB?.actualBasic) || 0);
          break;
        case 'da':
          valA = a.da_paise ? a.da_paise / 100 : (Number(a.da) || Number(rA?.actualDa) || 0);
          valB = b.da_paise ? b.da_paise / 100 : (Number(b.da) || Number(rB?.actualDa) || 0);
          break;
        case 'basicPlusDa': {
          const bA = a.basic_paise ? a.basic_paise / 100 : (Number(a.basic) || Number(rA?.actualBasic) || 0);
          const dA = a.da_paise ? a.da_paise / 100 : (Number(a.da) || Number(rA?.actualDa) || 0);
          const bB = b.basic_paise ? b.basic_paise / 100 : (Number(b.basic) || Number(rB?.actualBasic) || 0);
          const dB = b.da_paise ? b.da_paise / 100 : (Number(b.da) || Number(rB?.actualDa) || 0);
          valA = bA + dA;
          valB = bB + dB;
          break;
        }
        case 'totalActual':
          valA = a.total_actual_earnings_paise ? a.total_actual_earnings_paise / 100 : (Number(a.totalActualEarnings) || Number(rA?.totalActualEarnings) || 0);
          valB = b.total_actual_earnings_paise ? b.total_actual_earnings_paise / 100 : (Number(b.totalActualEarnings) || Number(rB?.totalActualEarnings) || 0);
          break;
        case 'ratePerDay':
          valA = a.rate_per_day_paise ? a.rate_per_day_paise / 100 : (Number(a.ratePerDay) || Number(rA?.ratePerDay) || 0);
          valB = b.rate_per_day_paise ? b.rate_per_day_paise / 100 : (Number(b.ratePerDay) || Number(rB?.ratePerDay) || 0);
          break;
        case 'incentiveRatePerHour':
          valA = a.incentive_rate_per_hour_paise ? a.incentive_rate_per_hour_paise / 100 : (Number(a.incentiveRatePerHour) || Number(rA?.incentiveRatePerHour) || 0);
          valB = b.incentive_rate_per_hour_paise ? b.incentive_rate_per_hour_paise / 100 : (Number(b.incentiveRatePerHour) || Number(rB?.incentiveRatePerHour) || 0);
          break;
        case 'payDays':
          valA = rA?.payableDays !== undefined ? rA.payableDays : (rA?.eligiblePaidDays ?? 0);
          valB = rB?.payableDays !== undefined ? rB.payableDays : (rB?.eligiblePaidDays ?? 0);
          break;
        default:
          valA = (a.employee_code || '').toUpperCase();
          valB = (b.employee_code || '').toUpperCase();
      }

      if (valA < valB) return tabBSortOrder === 'asc' ? -1 : 1;
      if (valA > valB) return tabBSortOrder === 'asc' ? 1 : -1;
      return 0;
    });
  }, [structures, searchQuery, selectedClientId, tabBSortField, tabBSortOrder, earningsMap]);

  useEffect(() => {
    setSalaryPage(1);
  }, [selectedClientId, searchQuery]);

  // Totals for Tab B table and export (company-wide via server totals + full earningsResults)
  const tabBTotals = useMemo(() => {
    if (serverStructureTotals) {
      const r2 = (n: number) => Math.round(n * 100) / 100;
      const basic = r2(serverStructureTotals.basicPaise / 100);
      const da = r2(serverStructureTotals.daPaise / 100);
      const hra = r2(serverStructureTotals.hraPaise / 100);
      const other = r2(serverStructureTotals.otherAllowancePaise / 100);
      const el = r2(serverStructureTotals.elWagesPaise / 100);
      const conveyance = r2(((serverStructureTotals as any).conveyancePaise || 0) / 100);
      const variableTransport = r2(((serverStructureTotals as any).variableTransportPaise || 0) / 100);
      const washingAllowance = r2(((serverStructureTotals as any).washingAllowancePaise || 0) / 100);
      const totalActual = r2(serverStructureTotals.totalActualEarningsPaise / 100);
      const ratePerDay = r2(serverStructureTotals.ratePerDayPaise / 100);
      const incentiveRatePerHour = r2(serverStructureTotals.incentiveRatePerHourPaise / 100);

      const q = searchQuery.toLowerCase().trim();
      let p = 0, ph = 0, a = 0, wo = 0, hd = 0, payDays = 0;
      for (const r of earningsResults) {
        if (selectedClientId !== 'all' && r.clientId !== selectedClientId) continue;
        if (q) {
          const code = (r.employeeCode || '').toLowerCase();
          const name = (r.employeeName || '').toLowerCase();
          const desig = (r.designation || '').toLowerCase();
          if (!code.includes(q) && !name.includes(q) && !desig.includes(q)) continue;
        }
        p += r.presentDays || 0;
        ph += r.publicHolidays || 0;
        a += r.absentDays || 0;
        wo += r.weeklyOffs || 0;
        hd += r.halfDays || 0;
        payDays += r.payableDays !== undefined ? r.payableDays : (r.eligiblePaidDays || 0);
      }

      return {
        count: serverStructureTotals.count,
        basic,
        da,
        basicPlusDa: r2(basic + da),
        hra,
        other,
        el,
        conveyance,
        variableTransport,
        washingAllowance,
        totalActual,
        ratePerDay,
        incentiveRatePerHour,
        p: r2(p),
        ph: r2(ph),
        a: r2(a),
        wo: r2(wo),
        hd: r2(hd),
        payDays: r2(payDays),
      };
    }

    let basic = 0;
    let da = 0;
    let basicPlusDa = 0;
    let hra = 0;
    let other = 0;
    let el = 0;
    let conveyance = 0;
    let variableTransport = 0;
    let washingAllowance = 0;
    let totalActual = 0;
    let ratePerDay = 0;
    let incentiveRatePerHour = 0;
    let p = 0;
    let ph = 0;
    let a = 0;
    let wo = 0;
    let hd = 0;
    let payDays = 0;

    for (const s of filteredStructures) {
      const r = earningsMap.get(s.employee_id) || earningsMap.get(String(s.employee_code || '').toUpperCase().trim());

      const b = s.basic_paise ? s.basic_paise / 100 : (Number(s.basic) || Number(r?.actualBasic) || 0);
      const d = s.da_paise ? s.da_paise / 100 : (Number(s.da) || Number(r?.actualDa) || 0);
      const h = s.hra_paise ? s.hra_paise / 100 : (Number(s.hra) || Number(r?.actualHra) || 0);
      const o = s.other_allowance_paise ? s.other_allowance_paise / 100 : (Number(s.otherAllowance) || Number(s.other) || Number(r?.actualOtherAllowance) || 0);
      const e = s.el_wages_paise ? s.el_wages_paise / 100 : (Number(s.elWages) || Number(s.el) || Number(r?.actualElWages) || 0);
      const c = s.conveyance_paise ? s.conveyance_paise / 100 : (Number(s.conveyance) || Number(r?.actualConveyance) || 0);
      const vt = s.variable_transport_paise ? s.variable_transport_paise / 100 : (getComponentAmountPaise(s, 'variable_transport') / 100 || Number(r?.actualVariableTransport) || 0);
      const wa = s.washing_allowance_paise ? s.washing_allowance_paise / 100 : (getComponentAmountPaise(s, 'washing_allowance') / 100 || Number(r?.actualWashingAllowance) || 0);
      const t = s.total_actual_earnings_paise ? s.total_actual_earnings_paise / 100 : (b + d + h + vt + wa + o + e + c);
      const rpd = s.rate_per_day_paise ? s.rate_per_day_paise / 100 : (Number(s.ratePerDay) || Number(r?.ratePerDay) || 0);
      const irph = s.incentive_rate_per_hour_paise ? s.incentive_rate_per_hour_paise / 100 : (Number(s.incentiveRatePerHour) || Number(r?.incentiveRatePerHour) || 0);

      basic += b;
      da += d;
      basicPlusDa += (b + d);
      hra += h;
      other += o;
      el += e;
      conveyance += c;
      variableTransport += vt;
      washingAllowance += wa;
      totalActual += t;
      ratePerDay += rpd;
      incentiveRatePerHour += irph;

      if (r) {
        p += r.presentDays || 0;
        ph += r.publicHolidays || 0;
        a += r.absentDays || 0;
        wo += r.weeklyOffs || 0;
        hd += r.halfDays || 0;
        payDays += (r.payableDays !== undefined ? r.payableDays : (r.eligiblePaidDays || 0));
      }
    }

    return {
      count: filteredStructures.length,
      basic: Math.round(basic * 100) / 100,
      da: Math.round(da * 100) / 100,
      basicPlusDa: Math.round(basicPlusDa * 100) / 100,
      hra: Math.round(hra * 100) / 100,
      other: Math.round(other * 100) / 100,
      el: Math.round(el * 100) / 100,
      conveyance: Math.round(conveyance * 100) / 100,
      variableTransport: Math.round(variableTransport * 100) / 100,
      washingAllowance: Math.round(washingAllowance * 100) / 100,
      totalActual: Math.round(totalActual * 100) / 100,
      ratePerDay: Math.round(ratePerDay * 100) / 100,
      incentiveRatePerHour: Math.round(incentiveRatePerHour * 100) / 100,
      p: Math.round(p * 100) / 100,
      ph: Math.round(ph * 100) / 100,
      a: Math.round(a * 100) / 100,
      wo: Math.round(wo * 100) / 100,
      hd: Math.round(hd * 100) / 100,
      payDays: Math.round(payDays * 100) / 100,
    };
  }, [filteredStructures, earningsMap, serverStructureTotals, searchQuery, earningsResults, selectedClientId]);

  const handleExportSalaryMasterExcel = async () => {
    try {
      const currentClient = clients.find((c) => c.id === selectedClientId);
      const clientName = currentClient ? currentClient.name : (selectedClientId === 'all' ? 'Consolidated (All Clients)' : 'Paharpur Cooling Towers Limited');
      const clientParam = selectedClientId !== 'all' ? `&clientId=${encodeURIComponent(selectedClientId)}` : '';
      let exportStructures = filteredStructures;
      if (salaryTotal > filteredStructures.length || salaryPage > 1 || searchQuery.trim()) {
        const searchParam = searchQuery.trim() ? `&search=${encodeURIComponent(searchQuery.trim())}` : '';
        const EXPORT_PAGE_SIZE = 5000;
        const collected: any[] = [];
        const seenIds = new Set<string>();
        let offset = 0;
        let hasMore = true;
        while (hasMore) {
          const res = await fetch(`/api/v1/salary?status=active&limit=${EXPORT_PAGE_SIZE}&offset=${offset}${clientParam}${searchParam}`);
          const data = await res.json();
          if (!data?.ok || !Array.isArray(data.structures)) break;
          for (const s of data.structures) {
            const key = String(s.id || s.employee_id);
            if (!seenIds.has(key)) {
              seenIds.add(key);
              collected.push(s);
            }
          }
          hasMore = Boolean(data.hasMore) && data.structures.length > 0;
          offset += data.structures.length;
        }
        exportStructures = collected;
      }
      await exportSalaryMasterExcel({
        structures: exportStructures,
        earningsResults,
        month: selectedMonth,
        clientName,
      });
      showToast(`Exported ${exportStructures.length} Employee Salary Master record(s) to Excel successfully`);
    } catch (err: any) {
      showToast(err.message || 'Failed to export Excel');
    }
  };

  const handlePrintSalaryMaster = () => {
    window.print();
  };

  const formatPeriodMonthDisplay = (monthStr: string) => {
    if (!monthStr) return 'All Periods';
    const parts = monthStr.split('-');
    if (parts.length >= 2) {
      const year = parseInt(parts[0], 10);
      const monthNum = parseInt(parts[1], 10);
      const months = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December',
      ];
      if (monthNum >= 1 && monthNum <= 12) {
        return `${months[monthNum - 1]} ${year}`;
      }
    }
    return monthStr;
  };

  // Active Client & Structures lookup for Bulk Excel Import & Template Export
  const paharpurClient = useMemo(() => {
    if (selectedClientId && selectedClientId !== 'all') {
      return clients.find((c) => c.id === selectedClientId) || clients[0];
    }
    return clients[0];
  }, [clients, selectedClientId]);

  const paharpurClientId = useMemo(() => {
    return paharpurClient?.id || '';
  }, [paharpurClient]);

  const existingStructuresMap = useMemo(() => {
    const map = new Map<string, any>();
    for (const s of structures) {
      if (s.employee_id) map.set(s.employee_id, s);
      if (s.employee_code) map.set(s.employee_code, s);
    }
    return map;
  }, [structures]);

  const handleDownloadMasterTemplate = async () => {
    if (!paharpurClientId) {
      showToast('Please create or select a client company before downloading the Salary Master template.');
      return;
    }
    try {
      const clientEmps = employees.filter(
        (e) => e.current_client_id === paharpurClientId || e.client_id === paharpurClientId
      );
      await exportSalaryMasterTemplate(
        clientEmps,
        paharpurClient?.name || 'Client',
        existingStructuresMap
      );
      showToast(`Downloaded ${paharpurClient?.name || 'Client'} Actual Salary Master Excel Template`);
    } catch (err: any) {
      showToast(err.message || 'Failed to download template');
    }
  };

  // Filtered Tab D grid rows (supports search, client, department, designation, status)
  const filteredGridRows = useMemo(() => {
    return gridRows.filter((r) => {
      if (selectedClientId !== 'all' && r.clientId && r.clientId !== selectedClientId) {
        const client = clients.find((c) => c.id === selectedClientId);
        if (client && r.clientName !== client.name) return false;
      }
      if (selectedDepartment !== 'all' && r.department !== selectedDepartment) {
        return false;
      }
      if (selectedDesignation !== 'all' && r.designation !== selectedDesignation) {
        return false;
      }
      if (selectedStatus !== 'all' && r.status !== selectedStatus) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const code = (r.employeeCode || '').toLowerCase();
        const name = (r.employeeName || '').toLowerCase();
        const dept = (r.department || '').toLowerCase();
        const desig = (r.designation || '').toLowerCase();
        if (!code.includes(q) && !name.includes(q) && !dept.includes(q) && !desig.includes(q)) return false;
      }
      return true;
    });
  }, [gridRows, selectedClientId, selectedDepartment, selectedDesignation, selectedStatus, searchQuery, clients]);

  // Live real-time totals for Tab D (recalculates immediately on any input change)
  const liveTabDTotals = useMemo(() => {
    let sumBasic = 0;
    let sumDa = 0;
    let sumHra = 0;
    let sumOther = 0;
    let sumEl = 0;
    let sumActualConveyance = 0;
    let sumConveyance = 0;
    let sumActualVariableTransport = 0;
    let sumVariableTransport = 0;
    let sumActualWashingAllowance = 0;
    let sumWashingAllowance = 0;
    let sumAttBonus = 0;
    let sumIncentive = 0;
    let sumBonus = 0;

    for (const r of filteredGridRows) {
      sumBasic += Number(r.earnedBasic) || 0;
      sumDa += Number(r.earnedDa) || 0;
      sumHra += Number(r.earnedHra) || 0;
      sumOther += Number(r.earnedOther) || 0;
      sumEl += Number(r.earnedEl) || 0;
      sumActualConveyance += Number(r.actualConveyance) || 0;
      sumConveyance += Number(r.earnedConveyance) || 0;
      sumActualVariableTransport += Number(r.actualVariableTransport) || 0;
      sumVariableTransport += Number(r.earnedVariableTransport) || 0;
      sumActualWashingAllowance += Number(r.actualWashingAllowance) || 0;
      sumWashingAllowance += Number(r.earnedWashingAllowance) || 0;
      sumAttBonus += Number(r.attendanceBonus) || 0;
      sumIncentive += Number(r.incentive) || 0;
      sumBonus += Number(r.bonus) || 0;
    }

    const sumBasicPlusDa = sumBasic + sumDa; // Reference subtotal only
    const sumEarnedSalary =
      sumBasic +
      sumDa +
      sumHra +
      sumVariableTransport +
      sumWashingAllowance +
      sumOther +
      sumEl +
      sumConveyance;
    const sumAdditional = sumAttBonus + sumIncentive + sumBonus;
    const grandTotal = sumEarnedSalary + sumAdditional; // Basic+DA is NOT added again

    return {
      sumBasic,
      sumDa,
      sumBasicPlusDa,
      sumHra,
      sumOther,
      sumEl,
      sumActualConveyance,
      sumConveyance,
      sumActualVariableTransport,
      sumVariableTransport,
      sumActualWashingAllowance,
      sumWashingAllowance,
      sumAttBonus,
      sumIncentive,
      sumBonus,
      sumEarnedSalary,
      sumAdditional,
      grandTotal,
    };
  }, [filteredGridRows]);

  const tabBVisibleCodes = useMemo(() => {
    const present = new Set<string>();
    for (const s of filteredStructures) {
      const codes: string[] = Array.isArray(s.configured_components)
        ? s.configured_components
        : getConfiguredComponentCodes(s);
      for (const c of codes) present.add(c);
    }
    return present;
  }, [filteredStructures]);

  const tabDVisibleCodes = useMemo(
    () => new Set(getVisibleComponentCodesFromRows(filteredGridRows)),
    [filteredGridRows]
  );

  // Dynamic Month Calendar & Weekly Off Metrics
  const monthCalendarMetrics = useMemo(() => {
    return calculateMonthCalendarMetrics(selectedMonth, {
      policyType: 'weekday_pattern',
      weeklyOffWeekdays: weeklyOffDays,
      payrollSalaryDivisor,
      manualScheduledWorkingDays,
    });
  }, [selectedMonth, weeklyOffDays, payrollSalaryDivisor, manualScheduledWorkingDays]);

  const calendarDaysInPeriod = monthCalendarMetrics.totalCalendarDays;
  const scheduledWeeklyOffDays = monthCalendarMetrics.weeklyOffDays;
  const scheduledWorkingDays = monthCalendarMetrics.scheduledWorkingDays;

  // Automatically update scheduled calendar metrics on grid rows only when values actually differ
  useEffect(() => {
    setGridRows((prevRows) => {
      if (prevRows.length === 0) return prevRows;
      let changed = false;
      const updated = prevRows.map((row) => {
        if (
          row.totalCalendarDays !== monthCalendarMetrics.totalCalendarDays ||
          row.scheduledWeeklyOffDays !== monthCalendarMetrics.weeklyOffDays ||
          row.scheduledWorkingDays !== monthCalendarMetrics.scheduledWorkingDays ||
          row.periodDays !== monthCalendarMetrics.totalCalendarDays ||
          (row as any).payrollSalaryDivisor !== (monthCalendarMetrics.payrollSalaryDivisor ?? null)
        ) {
          changed = true;
          return {
            ...row,
            totalCalendarDays: monthCalendarMetrics.totalCalendarDays,
            scheduledWeeklyOffDays: monthCalendarMetrics.weeklyOffDays,
            scheduledWorkingDays: monthCalendarMetrics.scheduledWorkingDays,
            periodDays: monthCalendarMetrics.totalCalendarDays,
            payrollSalaryDivisor: monthCalendarMetrics.payrollSalaryDivisor ?? null,
          };
        }
        return row;
      });
      return changed ? updated : prevRows;
    });
  }, [monthCalendarMetrics]);

  // Tab E: Live-merged earnings results combining server ledger with unsaved Tab D grid modifications
  const liveEarningsLedger = useMemo(() => {
    return mergeLiveEarningsLedger(earningsResults, gridRows);
  }, [earningsResults, gridRows]);

  // Live summary KPIs matching live ledger
  const liveEarningsSummary = useMemo(() => {
    return computeLiveEarningsSummary(liveEarningsLedger);
  }, [liveEarningsLedger]);

  // Display summary: prefers live edits if any, otherwise server summary
  const displayEarningsSummary = useMemo(() => {
    return liveEarningsSummary.totalActual > 0 ? liveEarningsSummary : earningsSummary;
  }, [liveEarningsSummary, earningsSummary]);

  type TabESortField =
    | 'sNo'
    | 'employeeCode'
    | 'employeeName'
    | 'actualBasic'
    | 'payableDays'
    | 'totalEarnings'
    | 'status';

  const [tabESortField, setTabESortField] = useState<TabESortField>('employeeCode');
  const [tabESortOrder, setTabESortOrder] = useState<'asc' | 'desc'>('asc');

  const handleTabESort = (field: TabESortField) => {
    if (tabESortField === field) {
      setTabESortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setTabESortField(field);
      setTabESortOrder('asc');
    }
  };

  // Filtered and sorted Tab E earnings results
  const filteredEarningsResults = useMemo(() => {
    const list = liveEarningsLedger.filter((r) => {
      if (!r.hasEarnedRecord && !r.hasAttendance) {
        return false;
      }
      if (selectedClientId !== 'all' && r.clientId !== selectedClientId) {
        return false;
      }
      if (selectedDepartment !== 'all' && r.department !== selectedDepartment) {
        return false;
      }
      if (selectedDesignation !== 'all' && r.designation !== selectedDesignation) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const code = (r.employeeCode || '').toLowerCase();
        const name = (r.employeeName || '').toLowerCase();
        const dept = (r.department || '').toLowerCase();
        const desig = (r.designation || '').toLowerCase();
        if (!code.includes(q) && !name.includes(q) && !dept.includes(q) && !desig.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      let valA: any = 0;
      let valB: any = 0;

      switch (tabESortField) {
        case 'employeeCode':
          valA = (a.employeeCode || '').toUpperCase();
          valB = (b.employeeCode || '').toUpperCase();
          break;
        case 'employeeName':
          valA = (a.employeeName || '').toLowerCase();
          valB = (b.employeeName || '').toLowerCase();
          break;
        case 'actualBasic':
          valA = Number(a.actualBasic) || 0;
          valB = Number(b.actualBasic) || 0;
          break;
        case 'payableDays':
          valA = a.payableDays !== undefined ? a.payableDays : (a.eligiblePaidDays ?? 0);
          valB = b.payableDays !== undefined ? b.payableDays : (b.eligiblePaidDays ?? 0);
          break;
        case 'totalEarnings':
          valA = Number(a.totalEarnings) || 0;
          valB = Number(b.totalEarnings) || 0;
          break;
        case 'status':
          valA = (a.status || '').toLowerCase();
          valB = (b.status || '').toLowerCase();
          break;
        default:
          valA = (a.employeeCode || '').toUpperCase();
          valB = (b.employeeCode || '').toUpperCase();
      }

      if (valA < valB) return tabESortOrder === 'asc' ? -1 : 1;
      if (valA > valB) return tabESortOrder === 'asc' ? 1 : -1;
      return 0;
    });
  }, [liveEarningsLedger, selectedClientId, selectedDepartment, selectedDesignation, searchQuery, tabESortField, tabESortOrder]);

  const tabEVisibleCodes = useMemo(
    () => new Set(getVisibleComponentCodesFromRows(filteredEarningsResults)),
    [filteredEarningsResults]
  );

  // Tab D: Handle inline input change with automatic formula recalculation
  const handleGridCellChange = (
    employeeId: string,
    field: keyof EmployeeEarnedGridRow,
    value: string
  ) => {
    setGridRows((prev) =>
      prev.map((r) => {
        if (r.employeeId === employeeId) {
          const updated: EmployeeEarnedGridRow = {
            ...r,
            [field]: value,
            isModified: true,
          };
          if (field === 'bonus') {
            updated.isBonusOverridden = true;
            updated.isBonusAutoCalculated = false;
            return updated;
          } else if (field === 'incentive') {
            updated.isIncentiveOverridden = true;
            updated.isIncentiveAutoCalculated = false;
            return updated;
          } else if (field === 'attendanceBonus') {
            updated.isAttendanceBonusOverridden = true;
            updated.isAttendanceBonusAutoCalculated = false;
            return updated;
          } else if (field === 'earnedOther') {
            updated.isOtherAllowanceOverridden = true;
            updated.isOtherAllowanceAutoCalculated = false;
            return recalculateRowEarnings(updated, components, field);
          }
          return recalculateRowEarnings(updated, components, field);
        }
        return r;
      })
    );
  };

  // Tab D: Reset an overridden field to auto-calculated formula value
  const handleResetToAuto = (
    employeeId: string,
    field: 'bonus' | 'incentive' | 'attendanceBonus' | 'earnedOther'
  ) => {
    setGridRows((prev) =>
      prev.map((r) => {
        if (r.employeeId === employeeId) {
          const updated = recalculateRowEarnings(r, components, undefined, field);
          return {
            ...updated,
            isModified: true,
          };
        }
        return r;
      })
    );
    showToast(`Reset ${field === 'earnedOther' ? 'Earned Other Allowance' : field} to auto-calculated formula value.`);
  };

  // Tab D: Helper to copy Actual Master into Earned fields
  const handleCopyFromMaster = (employeeId: string) => {
    setGridRows((prev) =>
      prev.map((r) => {
        if (r.employeeId === employeeId) {
          const updated: EmployeeEarnedGridRow = {
            ...r,
            earnedBasic: String(r.actualBasic),
            earnedDa: String(r.actualDa),
            earnedHra: String(r.actualHra),
            earnedOther: String(r.actualOther),
            earnedEl: String(r.actualEl),
            isModified: true,
          };
          return recalculateRowEarnings(updated, components);
        }
        return r;
      })
    );
    showToast('Copied actual master salary into earned inputs for editing.');
  };

  // Tab D: Bulk copy from master for all rows
  const handleCopyAllFromMaster = () => {
    setGridRows((prev) =>
      prev.map((r) => {
        const updated: EmployeeEarnedGridRow = {
          ...r,
          earnedBasic: String(r.actualBasic),
          earnedDa: String(r.actualDa),
          earnedHra: String(r.actualHra),
          earnedOther: String(r.actualOther),
          earnedEl: String(r.actualEl),
          isModified: true,
        };
        return recalculateRowEarnings(updated, components);
      })
    );
    showToast('Copied actual master salary into all rows. Adjust and save as Draft or Submit.');
  };

  // Tab D: Auto-calculate additional earnings respecting Tab C configuration & formula engine
  const handleAutoCalculateAdditional = () => {
    setGridRows((prev) =>
      prev.map((r) => {
        const recalculated = recalculateRowEarnings(r, components);
        return {
          ...recalculated,
          isModified: true,
        };
      })
    );
    showToast('Auto-calculated Additional Earnings based on Tab C formula definitions!');
  };

  // Tab D: Server-side Automatic Execution Engine for active formula versions
  const handleAutoExecuteFormulas = async () => {
    try {
      setRefreshing(true);
      const res = await fetch('/api/v1/salary/earnings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'recalculate_formulas',
          month: selectedMonth,
          clientId: selectedClientId !== 'all' ? selectedClientId : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to auto-execute formulas');
      showToast(data.message || 'Formulas executed automatically!');
      salaryMemoryCache = null;
      await fetchMonthlyEarnings();
    } catch (err: any) {
      showToast(err.message || 'Error executing formulas');
    } finally {
      setRefreshing(false);
    }
  };

  // Tab D: Save entries (Save Draft, Submit for Review, or Approve)
  const handleSaveEarnedEntries = async (
    targetStatus: 'draft' | 'submitted' | 'approved',
    targetRow?: EmployeeEarnedGridRow
  ) => {
    const rowsToSave = targetRow ? [targetRow] : gridRows.filter((r) => r.isModified || r.hasRecord);

    if (rowsToSave.length === 0) {
      showToast('No entries to save.');
      return;
    }

    // Validation 1: Negative values check
    const invalidRow = rowsToSave.find((r) => {
      return (
        (r.earnedBasic !== '' && Number(r.earnedBasic) < 0) ||
        (r.earnedDa !== '' && Number(r.earnedDa) < 0) ||
        (r.earnedHra !== '' && Number(r.earnedHra) < 0) ||
        (r.earnedOther !== '' && Number(r.earnedOther) < 0) ||
        (r.earnedEl !== '' && Number(r.earnedEl) < 0) ||
        (r.attendanceBonus !== '' && Number(r.attendanceBonus) < 0) ||
        (r.bonus !== '' && Number(r.bonus) < 0)
      );
    });

    if (invalidRow) {
      showToast(`Validation Error: Negative values are not permitted for employee ${invalidRow.employeeCode}.`);
      return;
    }

    try {
      setSavingEarnedInputs(true);
      const entries = rowsToSave.map((r) => ({
        employeeId: r.employeeId,
        month: selectedMonth,
        clientId: r.clientId,
        earnedBasic: Number(r.earnedBasic) || 0,
        earnedDa: Number(r.earnedDa) || 0,
        earnedHra: Number(r.earnedHra) || 0,
        earnedOtherAllowance: Number(r.earnedOther) || 0,
        earnedElWages: Number(r.earnedEl) || 0,
        earnedConveyance: Number(r.earnedConveyance) || 0,
        earnedVariableTransport: Number(r.earnedVariableTransport) || 0,
        earnedWashingAllowance: Number(r.earnedWashingAllowance) || 0,
        attendanceBonus: Number(r.attendanceBonus) || 0,
        incentive: Number(r.incentive) || 0,
        bonus: Number(r.bonus) || 0,
        incentiveHours: Number(r.incentiveHours) || 0,
        isBonusOverridden: Boolean(r.isBonusOverridden),
        isIncentiveOverridden: Boolean(r.isIncentiveOverridden),
        isAttendanceBonusOverridden: Boolean(r.isAttendanceBonusOverridden),
        isOtherAllowanceOverridden: Boolean(r.isOtherAllowanceOverridden),
        formulaVersions: r.formulaVersions,
        calculationDetails: r.calculationDetails,
        status: targetStatus,
        remarks: r.remarks || undefined,
      }));

      const res = await fetch('/api/v1/salary/earnings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month: selectedMonth,
          clientId: selectedClientId !== 'all' ? selectedClientId : undefined,
          entries,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to save entries');

      const actionText =
        targetStatus === 'approved'
          ? `Approved monthly earnings for ${rowsToSave.length} employees!`
          : targetStatus === 'submitted'
          ? `Submitted monthly earned salary for ${rowsToSave.length} employees for review!`
          : `Saved ${rowsToSave.length} monthly earned records as Draft!`;

      showToast(actionText);
      salaryMemoryCache = null;
      await fetchMonthlyEarnings();
    } catch (err: any) {
      showToast(err.message || 'Error saving monthly earned entries');
    } finally {
      setSavingEarnedInputs(false);
    }
  };

  const canApproveMonthlyEarnings = ['superAdmin', 'admin', 'hrAdmin', 'payrollFinance'].includes(
    userDoc?.role || ''
  );

  const eligibleApproveAllRows = useMemo(
    () =>
      filteredGridRows.filter((r) => {
        const st = String(r.status || '').toLowerCase();
        return r.hasRecord && (st === 'submitted' || st === 'pending');
      }),
    [filteredGridRows]
  );

  // Clear stale Approve All summary when month or company changes
  useEffect(() => {
    setApproveAllSummary(null);
  }, [selectedMonth, selectedClientId]);

  const handleApproveAll = async () => {
    if (approvingAll || savingEarnedInputs) return;
    if (!canApproveMonthlyEarnings) {
      showToast('Permission Denied: Only Super Admin, HR Admin, or Payroll Finance can approve monthly earnings.');
      return;
    }
    if (eligibleApproveAllRows.length === 0) {
      showToast('No eligible submitted or pending monthly earnings records to approve for the selected filter.');
      return;
    }

    try {
      setApprovingAll(true);
      setApproveAllSummary(null);
      const res = await fetch('/api/v1/salary/earnings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'approve_all',
          month: selectedMonth,
          clientId: selectedClientId !== 'all' ? selectedClientId : undefined,
          employeeIds: eligibleApproveAllRows.map((r) => r.employeeId),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        const errMsg = data?.error || 'Failed to bulk-approve monthly earnings.';
        setApproveAllSummary({
          totalEligible: eligibleApproveAllRows.length,
          approvedCount: 0,
          failedCount: eligibleApproveAllRows.length,
          skippedCount: 0,
          failedRecords: [],
          skippedRecords: [],
          error: errMsg,
        });
        showToast(errMsg);
        return;
      }

      setApproveAllSummary({
        totalEligible: Number(data.totalEligible ?? 0),
        approvedCount: Number(data.approvedCount ?? 0),
        failedCount: Number(data.failedCount ?? 0),
        skippedCount: Number(data.skippedCount ?? 0),
        failedRecords: data.failedRecords || [],
        skippedRecords: data.skippedRecords || [],
      });

      if (Number(data.approvedCount ?? 0) > 0) {
        showToast(`Approved ${data.approvedCount} monthly earnings record(s) for ${selectedMonth}.`);
      } else {
        showToast('No eligible submitted/pending records were approved. See summary for details.');
      }

      salaryMemoryCache = null;
      await fetchMonthlyEarnings();
    } catch (err: any) {
      const msg = err?.message || 'Network error while approving monthly earnings.';
      setApproveAllSummary({
        totalEligible: eligibleApproveAllRows.length,
        approvedCount: 0,
        failedCount: eligibleApproveAllRows.length,
        skippedCount: 0,
        failedRecords: [],
        skippedRecords: [],
        error: msg,
      });
      showToast(msg);
    } finally {
      setApprovingAll(false);
    }
  };

  // Excel handlers
  const handleExportMonthlyTemplate = async () => {
    try {
      const templateData = gridRows.map((r) => ({
        employeeCode: r.employeeCode,
        employeeName: r.employeeName,
        clientName: r.clientName,
        department: r.department,
        designation: r.designation,
        periodDays: r.periodDays || 30,
        workingDays: r.workingDays,
        presentDays: r.presentDays,
        publicHolidays: r.publicHolidays,
        absentDays: r.absentDays || 0,
        weeklyOffs: r.weeklyOffs || 0,
        halfDays: r.halfDays || 0,
        payableDays: r.payableDays,
        month: selectedMonth,
        actualBasic: r.actualBasic,
        actualDa: r.actualDa,
        actualBasicPlusDa: r.actualBasic + r.actualDa,
        actualHra: r.actualHra,
        actualOtherAllowance: r.actualOther,
        actualElWages: r.actualEl,
        earnedBasic: r.earnedBasic !== '' ? Number(r.earnedBasic) : r.actualBasic,
        earnedDa: r.earnedDa !== '' ? Number(r.earnedDa) : r.actualDa,
        earnedHra: r.earnedHra !== '' ? Number(r.earnedHra) : r.actualHra,
        earnedOtherAllowance: r.earnedOther !== '' ? Number(r.earnedOther) : r.actualOther,
        earnedElWages: r.earnedEl !== '' ? Number(r.earnedEl) : r.actualEl,
        attendanceBonus: Number(r.attendanceBonus) || 0,
        incentive: Number(r.incentive) || 0,
        bonus: Number(r.bonus) || 0,
        remarks: r.remarks,
      }));

      await exportMonthlySalaryInputsTemplate(templateData, selectedMonth);
      showToast(`Exported monthly earned salary inputs template for ${selectedMonth}`);
    } catch (err: any) {
      showToast('Error exporting Excel template');
    }
  };

  const handleExportEarningsReport = async () => {
    try {
      const clientName = clients.find((c) => c.id === selectedClientId)?.name || 'All_Companies';
      await exportMonthlyEarningsExcel(filteredEarningsResults, selectedMonth, clientName);
      showToast(`Exported monthly earnings ledger for ${selectedMonth}`);
    } catch (err: any) {
      showToast('Error exporting earnings report');
    }
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setFileUploading(true);
      const buffer = await file.arrayBuffer();
      const parsed = await parseMonthlySalaryInputsExcel(buffer);

      if (parsed.length === 0) {
        showToast('No valid rows found in the uploaded Excel.');
        setFileUploading(false);
        return;
      }

      const empMap = new Map<string, string>();
      for (const emp of employees) {
        if (emp.employee_code) {
          empMap.set(emp.employee_code.toLowerCase(), emp.id);
        }
        if (emp.old_code) {
          empMap.set(emp.old_code.toLowerCase(), emp.id);
        }
      }

      const uploadRows = [];
      for (const item of parsed) {
        const empId = empMap.get(item.employeeCode.toLowerCase());
        if (empId) {
          uploadRows.push({
            employeeId: empId,
            month: item.month || selectedMonth,
            earnedBasic: item.earnedBasic,
            earnedDa: item.earnedDa,
            earnedHra: item.earnedHra,
            earnedOtherAllowance: item.earnedOtherAllowance,
            earnedElWages: item.earnedElWages,
            attendanceBonus: item.attendanceBonus,
            incentive: item.incentive,
            bonus: item.bonus,
            status: 'draft' as const,
            remarks: item.remarks || 'Imported via Excel upload',
          });
        }
      }

      if (uploadRows.length === 0) {
        showToast('Could not match employee codes in Excel to system employees.');
        setFileUploading(false);
        return;
      }

      const res = await fetch('/api/v1/salary/earnings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entries: uploadRows, month: selectedMonth }),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Failed to save imported rows');
      }

      showToast(`Successfully imported ${json.savedCount} monthly earned salary records!`);
      salaryMemoryCache = null;
      fetchMonthlyEarnings();
    } catch (err: any) {
      showToast(err?.message || 'Error processing Excel file');
    } finally {
      setFileUploading(false);
      e.target.value = '';
    }
  };

  // Operational metrics for Tab A (period-eligible employees + preserved historical earnings records)
  const {
    totalEmployeesCount,
    completedStructuresCount,
    earnedEntriesCount,
    earnedPendingCount,
  } = useMemo(() => {
    const savedGridIds = new Set(
      gridRows.filter((r) => r.hasRecord && r.status !== 'not_entered').map((r) => r.employeeId)
    );
    const scopedEmployees =
      selectedClientId === 'all'
        ? employees
        : employees.filter((e) => e.current_client_id === selectedClientId);

    const eligibleIdSet = new Set<string>();
    for (const emp of scopedEmployees) {
      if (isEmployeeEligibleForPayrollPeriod(emp, selectedMonth) || savedGridIds.has(emp.id)) {
        eligibleIdSet.add(emp.id);
      }
    }
    for (const savedId of savedGridIds) {
      eligibleIdSet.add(savedId);
    }

    const assignedSet = new Set(assignedStructureEmployeeIds);
    for (const r of gridRows) {
      if (r.hasStructure) {
        assignedSet.add(r.employeeId);
      }
    }
    let completedCount = 0;
    for (const empId of eligibleIdSet) {
      if (assignedSet.has(empId)) completedCount += 1;
    }

    const enteredCount = savedGridIds.size;
    const pendingCount = Math.max(0, eligibleIdSet.size - enteredCount);

    return {
      totalEmployeesCount: eligibleIdSet.size,
      completedStructuresCount: completedCount,
      earnedEntriesCount: enteredCount,
      earnedPendingCount: pendingCount,
    };
  }, [employees, selectedClientId, selectedMonth, gridRows, assignedStructureEmployeeIds]);

  const selectedClientName =
    selectedClientId === 'all'
      ? 'All Client Companies'
      : clients.find((c) => c.id === selectedClientId)?.name || 'Selected Client';

  return (
    <div className="w-full max-w-[1650px] mx-auto p-4 sm:p-6 lg:p-8 space-y-5 min-h-screen overflow-x-hidden">
      {/* Toast Alert */}
      {toastMessage && (
        <div className="fixed top-5 right-5 z-50 bg-[#14263F] text-white px-4 py-3 rounded-xl shadow-xl flex items-center gap-2.5 text-xs animate-in fade-in slide-in-from-top-2 border border-[#C5A46D]/30">
          <CheckCircle2 className="h-4 w-4 text-[#C5A46D]" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Page Header */}
      <PageHeader
        title="Salary Structures & Earnings Management"
        description="Two-layer architecture: Fixed Salary Master (Actual Contractual) and Monthly Manual Earned Salary Input."
        icon={IndianRupee}
        actions={
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full sm:w-auto">
            {/* Company Selector */}
            <div className="w-full sm:w-56 shrink-0">
              <Select value={selectedClientId} onValueChange={(val) => setSelectedClientId(val)}>
                <SelectTrigger className="h-9 text-xs rounded-lg border border-slate-200 bg-white w-full">
                  <Building2 className="h-3.5 w-3.5 mr-1.5 text-slate-500 shrink-0" />
                  <SelectValue placeholder="All Companies" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Client Companies</SelectItem>
                  {clients.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
              {/* Refresh Button */}
              <Button
                variant="outline"
                size="sm"
                disabled={refreshing}
                onClick={() => refreshAll(true)}
                className="h-9 px-3 text-xs font-medium rounded-lg border-slate-200 gap-1.5 bg-white hover:bg-slate-50 text-slate-700 shadow-xs shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-slate-600 ${refreshing ? 'animate-spin' : ''}`} />
                Refresh
              </Button>

              {/* New Salary Structure Button */}
              <Button
                size="sm"
                className="h-9 px-4 text-xs font-semibold rounded-lg shadow-xs gap-1.5 shrink-0 flex-1 sm:flex-initial"
                style={{ background: '#14263F', color: '#FFFFFF' }}
                onClick={() => {
                  setEditingMaster(null);
                  setMasterDialogOpen(true);
                }}
              >
                <Plus className="h-4 w-4 text-[#C5A46D]" />
                New Salary Master
              </Button>
            </div>
          </div>
        }
      />

      {/* Main Navigation Tabs */}
      <Tabs value={activeTab} onValueChange={(val: any) => setActiveTab(val)}>
        <div className="w-full overflow-x-auto pb-1.5 scrollbar-thin scrollbar-thumb-slate-200">
          <TabsList className="w-full min-w-max flex items-center justify-start xl:justify-between h-11 p-1 bg-white border border-slate-200 rounded-xl shadow-xs gap-1">
            <TabsTrigger
              value="overview"
              className="flex-1 min-w-fit h-9 px-3.5 text-xs font-semibold whitespace-nowrap rounded-lg data-[state=active]:bg-[#14263F] data-[state=active]:text-white data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 transition-all"
            >
              Tab A: Salary Overview
            </TabsTrigger>
            <TabsTrigger
              value="master"
              className="flex-1 min-w-fit h-9 px-3.5 text-xs font-semibold whitespace-nowrap rounded-lg data-[state=active]:bg-[#14263F] data-[state=active]:text-white data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 transition-all"
            >
              Tab B: Employee Salary Master ({salaryTotal})
            </TabsTrigger>
            <TabsTrigger
              value="components"
              className="flex-1 min-w-fit h-9 px-3.5 text-xs font-semibold whitespace-nowrap rounded-lg data-[state=active]:bg-[#14263F] data-[state=active]:text-white data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 transition-all"
            >
              Tab C: Salary Components ({components.length})
            </TabsTrigger>
            <TabsTrigger
              value="monthly_inputs"
              className="flex-1 min-w-fit h-9 px-3.5 text-xs font-semibold whitespace-nowrap rounded-lg data-[state=active]:bg-[#14263F] data-[state=active]:text-white data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 transition-all"
            >
              Tab D: Monthly Earnings Inputs
            </TabsTrigger>
            <TabsTrigger
              value="earned_earnings"
              className="flex-1 min-w-fit h-9 px-3.5 text-xs font-semibold whitespace-nowrap rounded-lg data-[state=active]:bg-[#14263F] data-[state=active]:text-white data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 transition-all"
            >
              Tab E: Monthly Earnings Results ({(loading || earningsLoading) && earningsResults.length === 0 ? '…' : filteredEarningsResults.length})
            </TabsTrigger>
            <TabsTrigger
              value="revisions"
              className="flex-1 min-w-fit h-9 px-3.5 text-xs font-semibold whitespace-nowrap rounded-lg data-[state=active]:bg-[#14263F] data-[state=active]:text-white data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 transition-all"
            >
              Tab F: Revision History ({revisions.length})
            </TabsTrigger>
          </TabsList>
        </div>

        {/* ══════════════════════════════════════════════════════════════
            TAB A: SALARY OVERVIEW (CYCLE AWARENESS & METRICS)
        ══════════════════════════════════════════════════════════════ */}
        <TabsContent value="overview" className="pt-4 space-y-5">
          {/* Active Payroll Cycle Banner */}
          <div className="bg-gradient-to-r from-[#14263F] to-[#1e3a5f] rounded-2xl p-5 text-white shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4 border border-[#C5A46D]/30">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Badge className="bg-[#C5A46D] text-[#14263F] text-[10px] font-bold uppercase tracking-wider">
                  Active Payroll Cycle
                </Badge>
                <span className="text-xs text-slate-300 font-mono">
                  {selectedClientName}
                </span>
              </div>
              <h2 className="text-xl font-bold tracking-tight text-white flex items-center gap-2.5">
                <Calendar className="h-5 w-5 text-[#C5A46D]" />
                Payroll Period: <span className="text-[#C5A46D] font-mono">{selectedMonth}</span>
              </h2>
              <p className="text-xs text-slate-300">
                Gowtham Enterprises separates Fixed Salary Master from Monthly Earned Salary. Enter or review monthly earned amounts in Tab D.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="bg-white/10 px-3.5 py-2 rounded-xl backdrop-blur-sm border border-white/10 text-right">
                <span className="text-[10px] text-slate-300 block uppercase tracking-wider">Payroll Month</span>
                <input
                  type="month"
                  className="bg-transparent text-white font-mono text-sm font-bold border-none outline-none cursor-pointer"
                  value={selectedMonth}
                  onChange={(e) => handleMonthChange(e.target.value)}
                />
              </div>

              <Button
                size="sm"
                className="h-10 px-4 text-xs font-semibold rounded-xl gap-2 shadow-sm"
                style={{ background: '#C5A46D', color: '#14263F' }}
                onClick={() => setActiveTab('monthly_inputs')}
              >
                Go to Monthly Inputs <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Operational Metrics Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="rounded-xl border border-slate-200 shadow-sm bg-white">
              <CardContent className="p-4 flex flex-col justify-between">
                <span className="text-[11px] font-semibold text-slate-500">Total Employees</span>
                <div className="flex items-baseline justify-between mt-2">
                  <span className="text-2xl font-black text-[#14263F]">{totalEmployeesCount}</span>
                  <Badge variant="outline" className="text-[10px] bg-slate-50">Active Scope</Badge>
                </div>
                <span className="text-[10px] text-slate-400 mt-1">Employees in selected scope</span>
              </CardContent>
            </Card>

            <Card className="rounded-xl border border-slate-200 shadow-sm bg-white">
              <CardContent className="p-4 flex flex-col justify-between">
                <span className="text-[11px] font-semibold text-slate-500">Salary Structures Completed</span>
                <div className="flex items-baseline justify-between mt-2">
                  <span className="text-2xl font-black text-emerald-600">{completedStructuresCount}</span>
                  <Badge className="text-[9px] bg-emerald-50 text-emerald-700 border-emerald-200">
                    {totalEmployeesCount > 0 ? Math.round((completedStructuresCount / totalEmployeesCount) * 100) : 0}%
                  </Badge>
                </div>
                <span className="text-[10px] text-slate-400 mt-1">Fixed Salary Master assigned</span>
              </CardContent>
            </Card>

            <Card className="rounded-xl border border-slate-200 shadow-sm bg-white">
              <CardContent className="p-4 flex flex-col justify-between">
                <span className="text-[11px] font-semibold text-slate-500">Monthly Inputs Entered</span>
                <div className="flex items-baseline justify-between mt-2">
                  <span className="text-2xl font-black text-purple-700">{earnedEntriesCount}</span>
                  <span className="text-[10px] text-slate-400">of {totalEmployeesCount}</span>
                </div>
                <span className="text-[10px] text-slate-400 mt-1">Earned entries for {selectedMonth}</span>
              </CardContent>
            </Card>

            <Card className="rounded-xl border border-slate-200 shadow-sm bg-white">
              <CardContent className="p-4 flex flex-col justify-between">
                <span className="text-[11px] font-semibold text-slate-500">Monthly Inputs Pending</span>
                <div className="flex items-baseline justify-between mt-2">
                  <span className={`text-2xl font-black ${earnedPendingCount > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
                    {earnedPendingCount}
                  </span>
                  {earnedPendingCount === 0 ? (
                    <Badge className="text-[9px] bg-emerald-50 text-emerald-700 border-emerald-200">All Done</Badge>
                  ) : (
                    <Badge className="text-[9px] bg-amber-50 text-amber-700 border-amber-200">Action Needed</Badge>
                  )}
                </div>
                <span className="text-[10px] text-slate-400 mt-1">Employees awaiting monthly entry</span>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* ══════════════════════════════════════════════════════════════
            TAB B: EMPLOYEE SALARY MASTER (ACTUAL CONTRACTUAL SALARY)
        ══════════════════════════════════════════════════════════════ */}
        <TabsContent value="master" className="pt-4 space-y-4">
          {/* Informative Banner (hidden in print) */}
          <div
            className="p-4 rounded-xl flex items-start gap-3.5 text-xs shadow-sm print:hidden"
            style={{ background: '#F8FAFC', border: '1px solid #CBD5E1' }}
          >
            <Info className="h-4 w-4 shrink-0 text-[#14263F] mt-0.5" />
            <div className="text-slate-700 leading-relaxed">
              <strong className="text-[#14263F] block font-semibold mb-0.5">
                Actual Salary Master (Fixed Baseline)
              </strong>
              These are the permanent, fixed contractual salary rates entered when creating each employee&apos;s structure. They remain unchanged unless an authorized salary revision is created in Tab F. <strong className="text-[#14263F]">These master values are never overwritten by monthly earned salary inputs.</strong>
            </div>
          </div>

          {/* Print-only Document Header */}
          <div className="hidden print:block mb-4 border-b-2 border-[#14263F] pb-3">
            <div className="flex justify-between items-start">
              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                  Gowtham Enterprises &bull; Facility &amp; Manpower Payroll Management
                </div>
                <h1 className="text-xl font-black text-[#14263F] tracking-tight uppercase">
                  Employee Salary Master
                </h1>
                <div className="text-xs font-semibold text-slate-700 mt-0.5">
                  {selectedClientName} &bull; Payroll Period: {formatPeriodMonthDisplay(selectedMonth)}
                </div>
              </div>
              <div className="text-right text-[10px] text-slate-600 space-y-0.5">
                <div>
                  <strong>Generated:</strong>{' '}
                  {new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}{' '}
                  {new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                </div>
                <div>
                  <strong>Active Baseline:</strong> {filteredStructures.length} Employees
                </div>
                <div>
                  <strong>Document Type:</strong> Official Master Register (A4 Landscape)
                </div>
              </div>
            </div>
          </div>

          {/* Search & Actions Bar (hidden in print) */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs print:hidden">
            <div className="relative flex-1 max-w-md w-full">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
              <Input
                type="text"
                placeholder="Search by ERP ID, Employee Name or Designation..."
                className="pl-9 h-9 text-xs border-slate-200 bg-white rounded-lg w-full"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
              <Button
                variant="outline"
                size="sm"
                className="h-9 text-xs font-medium rounded-lg gap-1.5 border-slate-200 text-slate-700 bg-white hover:bg-slate-50 shadow-xs"
                onClick={handleDownloadMasterTemplate}
              >
                <Download className="h-3.5 w-3.5 text-[#14263F]" />
                Download Template
              </Button>

              <Button
                size="sm"
                className="h-9 text-xs font-semibold rounded-lg gap-1.5 shadow-xs"
                style={{ background: '#14263F', color: '#FFFFFF' }}
                onClick={() => setBulkMasterModalOpen(true)}
              >
                <Upload className="h-3.5 w-3.5 text-[#C5A46D]" />
                Import Excel
              </Button>

              <Button
                variant="outline"
                size="sm"
                className="h-9 text-xs font-semibold rounded-lg gap-1.5 border-emerald-300 text-emerald-800 bg-emerald-50/60 hover:bg-emerald-100 shadow-xs"
                onClick={handleExportSalaryMasterExcel}
              >
                <Download className="h-3.5 w-3.5 text-emerald-700" />
                Export Excel
              </Button>

              <Button
                variant="outline"
                size="sm"
                className="h-9 text-xs font-semibold rounded-lg gap-1.5 border-slate-300 text-slate-800 bg-white hover:bg-slate-50 shadow-xs"
                onClick={handlePrintSalaryMaster}
              >
                <Printer className="h-3.5 w-3.5 text-[#14263F]" />
                Print / PDF
              </Button>

              <Button
                variant="outline"
                size="sm"
                className="h-9 text-xs font-semibold rounded-lg gap-1.5 border-slate-300 text-slate-800 bg-white hover:bg-slate-50 shadow-xs"
                onClick={() => {
                  setEditingMaster(null);
                  setMasterDialogOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5 text-[#14263F]" />
                Assign Single
              </Button>
            </div>
          </div>

          {/* Master Salary Table Container */}
          <div className="border rounded-xl overflow-hidden bg-white shadow-sm border-slate-200 print:border-none print:shadow-none print:rounded-none">
            <div className="overflow-x-auto">
              <table className="w-full text-xs print:text-[8pt] border-collapse">
                <thead className="border-b bg-slate-50 border-slate-200 text-slate-600 font-semibold text-[11px] print:text-[8pt] print:bg-slate-100">
                  <tr>
                    {/* 1. S.NO */}
                    <th
                      className="py-2.5 px-2 text-center w-12 cursor-pointer hover:bg-slate-100 transition-colors"
                      onClick={() => handleTabBSort('sNo')}
                      title="Sequential Serial Number (recalculates on filter/sort)"
                    >
                      <div className="flex items-center justify-center gap-1">
                        <span>S.NO</span>
                      </div>
                    </th>

                    {/* 2. ERP ID */}
                    <th
                      className="py-2.5 px-3 text-left cursor-pointer hover:bg-slate-100 transition-colors"
                      onClick={() => handleTabBSort('employeeCode')}
                      title="Permanent ERP Employee ID"
                    >
                      <div className="flex items-center gap-1">
                        <span>ERP ID</span>
                        {tabBSortField === 'employeeCode' &&
                          (tabBSortOrder === 'asc' ? (
                            <ArrowUp className="h-3 w-3 text-slate-700" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-slate-700" />
                          ))}
                      </div>
                    </th>

                    {/* 3. Employee Name */}
                    <th
                      className="py-2.5 px-3 text-left cursor-pointer hover:bg-slate-100 transition-colors"
                      onClick={() => handleTabBSort('employeeName')}
                    >
                      <div className="flex items-center gap-1">
                        <span>Employee Name</span>
                        {tabBSortField === 'employeeName' &&
                          (tabBSortOrder === 'asc' ? (
                            <ArrowUp className="h-3 w-3 text-slate-700" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-slate-700" />
                          ))}
                      </div>
                    </th>

                    {/* 4. Designation */}
                    <th
                      className="py-2.5 px-3 text-left cursor-pointer hover:bg-slate-100 transition-colors"
                      onClick={() => handleTabBSort('designation')}
                    >
                      <div className="flex items-center gap-1">
                        <span>Designation</span>
                        {tabBSortField === 'designation' &&
                          (tabBSortOrder === 'asc' ? (
                            <ArrowUp className="h-3 w-3 text-slate-700" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-slate-700" />
                          ))}
                      </div>
                    </th>

                    {/* 5. Actual Basic */}
                    <th
                      className="py-2.5 px-2.5 text-right cursor-pointer hover:bg-slate-100 transition-colors"
                      onClick={() => handleTabBSort('basic')}
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>Actual Basic (₹)</span>
                        {tabBSortField === 'basic' &&
                          (tabBSortOrder === 'asc' ? (
                            <ArrowUp className="h-3 w-3 text-slate-700" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-slate-700" />
                          ))}
                      </div>
                    </th>

                    {/* 6. Actual DA */}
                    <th
                      className="py-2.5 px-2.5 text-right cursor-pointer hover:bg-slate-100 transition-colors"
                      onClick={() => handleTabBSort('da')}
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>Actual DA (₹)</span>
                        {tabBSortField === 'da' &&
                          (tabBSortOrder === 'asc' ? (
                            <ArrowUp className="h-3 w-3 text-slate-700" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-slate-700" />
                          ))}
                      </div>
                    </th>

                    {/* 7. Basic + DA */}
                    <th
                      className="py-2.5 px-2.5 text-right bg-indigo-50/70 text-indigo-900 font-bold border-x border-indigo-100 cursor-pointer hover:bg-indigo-100/70 transition-colors"
                      onClick={() => handleTabBSort('basicPlusDa')}
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>Basic + DA (₹)</span>
                        {tabBSortField === 'basicPlusDa' &&
                          (tabBSortOrder === 'asc' ? (
                            <ArrowUp className="h-3 w-3 text-indigo-900" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-indigo-900" />
                          ))}
                      </div>
                    </th>

                    {/* 8. Actual HRA */}
                    {tabBVisibleCodes.has('hra') && (
                      <th className="py-2.5 px-2.5 text-right">Actual HRA (₹)</th>
                    )}

                    {/* 8b. Actual Variable Transport */}
                    {tabBVisibleCodes.has('variable_transport') && (
                      <th className="py-2.5 px-2.5 text-right">Actual Var. Transport (₹)</th>
                    )}

                    {/* 8c. Actual Washing Allowance */}
                    {tabBVisibleCodes.has('washing_allowance') && (
                      <th className="py-2.5 px-2.5 text-right">Actual Washing (₹)</th>
                    )}

                    {/* 9. Actual Other Allowance */}
                    {tabBVisibleCodes.has('other_allowance') && (
                      <th className="py-2.5 px-2.5 text-right">Actual Other Allow. (₹)</th>
                    )}

                    {/* 10. Actual EL */}
                    {tabBVisibleCodes.has('el_wages') && (
                      <th className="py-2.5 px-2.5 text-right">Actual EL (₹)</th>
                    )}

                    {/* 10b. Actual Conveyance */}
                    {tabBVisibleCodes.has('conveyance') && (
                      <th className="py-2.5 px-2.5 text-right">Actual Conveyance (₹)</th>
                    )}

                    {/* 11. Total Actual */}
                    <th
                      className="py-2.5 px-2.5 text-right bg-slate-100 font-bold text-[#14263F] cursor-pointer hover:bg-slate-200/80 transition-colors"
                      onClick={() => handleTabBSort('totalActual')}
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>Total Actual (₹)</span>
                        {tabBSortField === 'totalActual' &&
                          (tabBSortOrder === 'asc' ? (
                            <ArrowUp className="h-3 w-3 text-[#14263F]" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-[#14263F]" />
                          ))}
                      </div>
                    </th>

                    {/* 12. Rate Per Day (Reference Only) */}
                    <th
                      className="py-2.5 px-2.5 text-right bg-amber-50/70 font-bold text-amber-950 cursor-pointer hover:bg-amber-100/70 select-none transition-colors border-l border-amber-200"
                      onClick={() => handleTabBSort('ratePerDay')}
                      title="Rate Per Day (Reference field for daily earned calculations - not included in Total Actual)"
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>Rate Per Day (₹)</span>
                        {tabBSortField === 'ratePerDay' &&
                          (tabBSortOrder === 'asc' ? (
                            <ArrowUp className="h-3 w-3 text-amber-900" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-amber-900" />
                          ))}
                      </div>
                    </th>

                    {/* 13. Incentive Rate Per Hour (Reference Only) */}
                    <th
                      className="py-2.5 px-2.5 text-right bg-blue-50/70 font-bold text-blue-950 cursor-pointer hover:bg-blue-100/70 select-none transition-colors border-l border-blue-200"
                      onClick={() => handleTabBSort('incentiveRatePerHour')}
                      title="Incentive Rate Per Hour (Reference field for monthly incentive calculations: (Basic + DA) / 26 / 8 - not included in Total Actual)"
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>Incentive Rate / Hr (₹)</span>
                        {tabBSortField === 'incentiveRatePerHour' &&
                          (tabBSortOrder === 'asc' ? (
                            <ArrowUp className="h-3 w-3 text-blue-900" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-blue-900" />
                          ))}
                      </div>
                    </th>

                    {/* 13. Calendar Days */}
                    <th className="py-2.5 px-1.5 text-center min-w-[48px]" title="Calendar Days in Selected Period">
                      Calendar Days
                    </th>

                    {/* Sched. WO */}
                    <th className="py-2.5 px-1.5 text-center min-w-[48px] bg-slate-100/60 text-slate-700 font-semibold" title="Scheduled Weekly Offs based on work calendar">
                      Sched. WO
                    </th>

                    {/* Sched. W.Days */}
                    <th className="py-2.5 px-1.5 text-center min-w-[55px] bg-indigo-50/60 text-indigo-950 font-bold" title="Scheduled Working Days = Calendar Days − Weekly Off Days">
                      Sched. W.Days
                    </th>

                    {/* 14. Actual Working Days */}
                    <th className="py-2.5 px-1.5 text-center min-w-[48px]" title="Actual Working Days (P + PH + 0.5×HD)">
                      Working Days
                    </th>

                    {/* 14. P */}
                    <th className="py-2.5 px-1 text-center min-w-[34px] text-emerald-800" title="Present Days (P)">
                      P
                    </th>

                    {/* 15. PH */}
                    <th className="py-2.5 px-1 text-center min-w-[34px] text-purple-800" title="Public Holidays (PH)">
                      PH
                    </th>

                    {/* 16. A */}
                    <th className="py-2.5 px-1 text-center min-w-[34px] text-rose-800" title="Absent Days (A)">
                      A
                    </th>

                    {/* 17. WO */}
                    <th className="py-2.5 px-1 text-center min-w-[34px] text-slate-600" title="Weekly Off (WO)">
                      WO
                    </th>

                    {/* 18. HD */}
                    <th className="py-2.5 px-1 text-center min-w-[34px] text-amber-800" title="Half Days (HD)">
                      HD
                    </th>

                    {/* 19. Pay Days */}
                    <th
                      className="py-2.5 px-2 text-center min-w-[55px] bg-indigo-50/80 text-indigo-950 font-bold cursor-pointer hover:bg-indigo-100 transition-colors"
                      onClick={() => handleTabBSort('payDays')}
                      title="Payable Days for Period"
                    >
                      <div className="flex items-center justify-center gap-1">
                        <span>Pay Days</span>
                        {tabBSortField === 'payDays' &&
                          (tabBSortOrder === 'asc' ? (
                            <ArrowUp className="h-3 w-3 text-indigo-950" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-indigo-950" />
                          ))}
                      </div>
                    </th>

                    {/* Status (Screen only) */}
                    <th className="py-2.5 px-2.5 text-center print:hidden">Status</th>

                    {/* Actions (Screen only) */}
                    <th className="py-2.5 px-2.5 text-center print:hidden">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStructures.length === 0 ? (
                    <tr>
                      <td colSpan={25} className="py-12 text-center text-slate-400">
                        No salary structures configured. Click &ldquo;Import Excel&rdquo; or &ldquo;Assign Single&rdquo; above.
                      </td>
                    </tr>
                  ) : (
                    filteredStructures.map((s, idx) => {
                      const r =
                        earningsMap.get(s.employee_id) ||
                        earningsMap.get(String(s.employee_code || '').toUpperCase().trim());

                      const basic = s.basic_paise ? s.basic_paise / 100 : (Number(s.basic) || Number(r?.actualBasic) || 0);
                      const da = s.da_paise ? s.da_paise / 100 : (Number(s.da) || Number(r?.actualDa) || 0);
                      const basicPlusDa = basic + da;
                      const hra = s.hra_paise ? s.hra_paise / 100 : (Number(s.hra) || Number(r?.actualHra) || 0);
                      const other = s.other_allowance_paise
                        ? s.other_allowance_paise / 100
                        : (Number(s.otherAllowance) || Number(s.other) || Number(r?.actualOtherAllowance) || 0);
                      const el = s.el_wages_paise
                        ? s.el_wages_paise / 100
                        : (Number(s.elWages) || Number(s.el) || Number(r?.actualElWages) || 0);
                      const conveyance = s.conveyance_paise
                        ? s.conveyance_paise / 100
                        : (Number(s.conveyance) || Number(r?.actualConveyance) || 0);
                      const varTransport = s.variable_transport_paise
                        ? s.variable_transport_paise / 100
                        : (getComponentAmountPaise(s, 'variable_transport') / 100 || Number(r?.actualVariableTransport) || 0);
                      const washing = s.washing_allowance_paise
                        ? s.washing_allowance_paise / 100
                        : (getComponentAmountPaise(s, 'washing_allowance') / 100 || Number(r?.actualWashingAllowance) || 0);
                      const rowCfgSet = new Set<string>(
                        Array.isArray(s.configured_components)
                          ? s.configured_components
                          : getConfiguredComponentCodes(s)
                      );
                      const total = s.total_actual_earnings_paise
                        ? s.total_actual_earnings_paise / 100
                        : basic + da + hra + varTransport + washing + other + el + conveyance;

                      const calDays = r?.totalCalendarDays || r?.periodDays || monthCalendarMetrics.totalCalendarDays;
                      const workingDays = r?.workingDays !== undefined ? r.workingDays : (r?.applicableWorkingDays ?? 0);
                      const p = r?.presentDays !== undefined ? r.presentDays : 0;
                      const ph = r?.publicHolidays !== undefined ? r.publicHolidays : 0;
                      const a = r?.absentDays !== undefined ? r.absentDays : 0;
                      const wo = r?.weeklyOffs !== undefined ? r.weeklyOffs : 0;
                      const hd = r?.halfDays !== undefined ? r.halfDays : 0;
                      const payDays = r?.payableDays !== undefined ? r.payableDays : (r?.eligiblePaidDays ?? 0);
                      const desig = s.designation || r?.designation || 'Staff';

                      return (
                        <tr key={s.id || idx} className="hover:bg-slate-50/80 transition-colors">
                          {/* 1. S.NO */}
                          <td className="py-2 px-2 text-center font-mono font-medium text-slate-500">
                            {(salaryPage - 1) * salaryPageSize + idx + 1}
                          </td>

                          {/* 2. ERP ID */}
                          <td className="py-2 px-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                            {s.employee_code}
                          </td>

                          {/* 3. Employee Name */}
                          <td className="py-2 px-3 font-medium text-slate-900 whitespace-nowrap">
                            {s.employee_name}
                          </td>

                          {/* 4. Designation */}
                          <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                            {desig}
                          </td>

                          {/* 5. Actual Basic */}
                          <td className="py-2 px-2.5 text-right font-mono text-slate-700">
                            {formatINR(basic)}
                          </td>

                          {/* 6. Actual DA */}
                          <td className="py-2 px-2.5 text-right font-mono text-slate-700">
                            {formatINR(da)}
                          </td>

                          {/* 7. Basic + DA */}
                          <td className="py-2 px-2.5 text-right font-mono font-bold text-indigo-800 bg-indigo-50/30 border-x border-indigo-100/50">
                            {formatINR(basicPlusDa)}
                          </td>

                          {/* 8. Actual HRA */}
                          {tabBVisibleCodes.has('hra') && (
                            <td className="py-2 px-2.5 text-right font-mono text-slate-700">
                              {rowCfgSet.has('hra') ? formatINR(hra) : '—'}
                            </td>
                          )}

                          {/* 8b. Actual Variable Transport */}
                          {tabBVisibleCodes.has('variable_transport') && (
                            <td className="py-2 px-2.5 text-right font-mono text-[#C5A46D] font-medium">
                              {rowCfgSet.has('variable_transport') ? formatINR(varTransport) : '—'}
                            </td>
                          )}

                          {/* 8c. Actual Washing Allowance */}
                          {tabBVisibleCodes.has('washing_allowance') && (
                            <td className="py-2 px-2.5 text-right font-mono text-[#C5A46D] font-medium">
                              {rowCfgSet.has('washing_allowance') ? formatINR(washing) : '—'}
                            </td>
                          )}

                          {/* 9. Actual Other Allowance */}
                          {tabBVisibleCodes.has('other_allowance') && (
                            <td className="py-2 px-2.5 text-right font-mono text-[#C5A46D] font-medium">
                              {rowCfgSet.has('other_allowance') ? formatINR(other) : '—'}
                            </td>
                          )}

                          {/* 10. Actual EL */}
                          {tabBVisibleCodes.has('el_wages') && (
                            <td className="py-2 px-2.5 text-right font-mono text-[#C5A46D] font-medium">
                              {rowCfgSet.has('el_wages') ? formatINR(el) : '—'}
                            </td>
                          )}

                          {/* 10b. Actual Conveyance */}
                          {tabBVisibleCodes.has('conveyance') && (
                            <td className="py-2 px-2.5 text-right font-mono text-[#C5A46D] font-medium">
                              {rowCfgSet.has('conveyance') ? formatINR(conveyance) : '—'}
                            </td>
                          )}

                          {/* 11. Total Actual */}
                          <td className="py-2 px-2.5 text-right font-mono font-extrabold text-[#14263F] bg-slate-50/60">
                            {formatINR(total)}
                          </td>

                          {/* 12. Rate Per Day (Reference Only) */}
                          <td className="py-2 px-2.5 text-right font-mono font-bold text-amber-950 bg-amber-50/40 border-l border-amber-200/60">
                            {formatINR(s.rate_per_day_paise ? s.rate_per_day_paise / 100 : (Number(s.ratePerDay) || Number(r?.ratePerDay) || 0))}
                          </td>

                          {/* 13. Incentive Rate Per Hour (Reference Only) */}
                          <td className="py-2 px-2.5 text-right font-mono font-bold text-blue-950 bg-blue-50/40 border-l border-blue-200/60">
                            {formatINR(s.incentive_rate_per_hour_paise ? s.incentive_rate_per_hour_paise / 100 : (Number(s.incentiveRatePerHour) || Number(r?.incentiveRatePerHour) || 0))}
                          </td>

                          {/* 13. Calendar Days */}
                          <td className="py-2 px-1.5 text-center font-mono text-slate-600">
                            {calDays}
                          </td>

                          {/* Sched. WO */}
                          <td className="py-2 px-1.5 text-center font-mono text-slate-700 font-semibold bg-slate-50/50">
                            {r?.scheduledWeeklyOffDays !== undefined ? r.scheduledWeeklyOffDays : monthCalendarMetrics.weeklyOffDays}
                          </td>

                          {/* Sched. W.Days */}
                          <td className="py-2 px-1.5 text-center font-mono font-bold text-indigo-900 bg-indigo-50/30">
                            {r?.scheduledWorkingDays !== undefined ? r.scheduledWorkingDays : monthCalendarMetrics.scheduledWorkingDays}
                          </td>

                          {/* 14. Actual Working Days */}
                          <td className="py-2 px-1.5 text-center font-mono text-slate-600">
                            {workingDays}
                          </td>

                          {/* 14. P */}
                          <td className="py-2 px-1 text-center font-mono font-semibold text-emerald-700">
                            {p}
                          </td>

                          {/* 15. PH */}
                          <td className="py-2 px-1 text-center font-mono font-semibold text-purple-700">
                            {ph}
                          </td>

                          {/* 16. A */}
                          <td className="py-2 px-1 text-center font-mono font-semibold text-rose-700">
                            {a}
                          </td>

                          {/* 17. WO */}
                          <td className="py-2 px-1 text-center font-mono text-slate-500">
                            {wo}
                          </td>

                          {/* 18. HD */}
                          <td className="py-2 px-1 text-center font-mono text-amber-700">
                            {hd}
                          </td>

                          {/* 19. Pay Days */}
                          <td className="py-2 px-2 text-center font-mono font-bold text-indigo-900 bg-indigo-50/40">
                            {payDays}
                          </td>

                          {/* Status (Screen only) */}
                          <td className="py-2 px-2.5 text-center print:hidden">
                            <Badge className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200">
                              ACTIVE
                            </Badge>
                          </td>

                          {/* Actions (Screen only) */}
                          <td className="py-2 px-2.5 text-center print:hidden">
                            <div className="flex items-center justify-center gap-1.5">
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-7 px-2 text-[11px] gap-1 border-slate-200 text-slate-700 hover:bg-slate-100"
                                onClick={() => {
                                  setEditingMaster(s);
                                  setMasterDialogOpen(true);
                                }}
                              >
                                <Edit className="h-3 w-3" /> Edit
                              </Button>
                              <Button
                                size="sm"
                                className="h-7 px-2 text-[11px] gap-1 shadow-sm font-semibold"
                                style={{ background: '#14263F', color: '#FFFFFF' }}
                                onClick={() => {
                                  setRevisingStructure(s);
                                  setRevisionDialogOpen(true);
                                }}
                              >
                                <TrendingUp className="h-3 w-3 text-[#C5A46D]" /> Revise
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>

                {/* Table Totals Row */}
                <tfoot className="bg-slate-100/90 font-bold border-t-2 border-slate-300 text-slate-900 text-xs print:text-[8pt]">
                  <tr>
                    <td colSpan={4} className="py-2.5 px-3 text-left font-bold text-[#14263F]">
                      TOTALS ({tabBTotals.count} Employees)
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono font-bold">
                      {formatINR(tabBTotals.basic)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono font-bold">
                      {formatINR(tabBTotals.da)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono font-extrabold text-indigo-900 bg-indigo-50/50 border-x border-indigo-100">
                      {formatINR(tabBTotals.basicPlusDa)}
                    </td>
                    {tabBVisibleCodes.has('hra') && (
                      <td className="py-2.5 px-2.5 text-right font-mono font-bold">
                        {formatINR(tabBTotals.hra)}
                      </td>
                    )}
                    {tabBVisibleCodes.has('variable_transport') && (
                      <td className="py-2.5 px-2.5 text-right font-mono font-bold text-[#C5A46D]">
                        {formatINR((tabBTotals as any).variableTransport || 0)}
                      </td>
                    )}
                    {tabBVisibleCodes.has('washing_allowance') && (
                      <td className="py-2.5 px-2.5 text-right font-mono font-bold text-[#C5A46D]">
                        {formatINR((tabBTotals as any).washingAllowance || 0)}
                      </td>
                    )}
                    {tabBVisibleCodes.has('other_allowance') && (
                      <td className="py-2.5 px-2.5 text-right font-mono font-bold text-[#C5A46D]">
                        {formatINR(tabBTotals.other)}
                      </td>
                    )}
                    {tabBVisibleCodes.has('el_wages') && (
                      <td className="py-2.5 px-2.5 text-right font-mono font-bold text-[#C5A46D]">
                        {formatINR(tabBTotals.el)}
                      </td>
                    )}
                    {tabBVisibleCodes.has('conveyance') && (
                      <td className="py-2.5 px-2.5 text-right font-mono font-bold text-[#C5A46D]">
                        {formatINR(tabBTotals.conveyance)}
                      </td>
                    )}
                    <td className="py-2.5 px-2.5 text-right font-mono font-black text-[#14263F] bg-slate-200/70">
                      {formatINR(tabBTotals.totalActual)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono font-bold text-amber-950 bg-amber-100/60 border-l border-amber-200">
                      {formatINR(tabBTotals.ratePerDay)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono font-bold text-blue-950 bg-blue-100/60 border-l border-blue-200">
                      {formatINR(tabBTotals.incentiveRatePerHour)}
                    </td>
                    <td className="py-2.5 px-1.5 text-center font-mono text-slate-500" title="Calendar Days">{monthCalendarMetrics.totalCalendarDays}</td>
                    <td className="py-2.5 px-1.5 text-center font-mono text-slate-700 font-semibold bg-slate-50/50" title="Scheduled Weekly Offs">{monthCalendarMetrics.weeklyOffDays}</td>
                    <td className="py-2.5 px-1.5 text-center font-mono font-bold text-indigo-900 bg-indigo-50/50" title="Scheduled Working Days">{monthCalendarMetrics.scheduledWorkingDays}</td>
                    <td className="py-2.5 px-1.5 text-center font-mono text-slate-400">-</td>
                    <td className="py-2.5 px-1 text-center font-mono text-emerald-800">
                      {tabBTotals.p}
                    </td>
                    <td className="py-2.5 px-1 text-center font-mono text-purple-800">
                      {tabBTotals.ph}
                    </td>
                    <td className="py-2.5 px-1 text-center font-mono text-rose-800">
                      {tabBTotals.a}
                    </td>
                    <td className="py-2.5 px-1 text-center font-mono text-slate-600">
                      {tabBTotals.wo}
                    </td>
                    <td className="py-2.5 px-1 text-center font-mono text-amber-800">
                      {tabBTotals.hd}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono font-bold text-indigo-900 bg-indigo-50/50">
                      {tabBTotals.payDays}
                    </td>
                    <td className="py-2.5 px-2.5 text-center print:hidden">-</td>
                    <td className="py-2.5 px-2.5 text-center print:hidden">-</td>
                  </tr>
                </tfoot>
              </table>
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-slate-200 bg-slate-50/70 text-xs text-slate-600 print:hidden">
                <span>
                  Showing {structures.length > 0 ? (salaryPage - 1) * salaryPageSize + 1 : 0}–{(salaryPage - 1) * salaryPageSize + structures.length} of {salaryTotal || structures.length} salary structures
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2.5 text-xs"
                    disabled={salaryPage <= 1}
                    onClick={() => {
                      const prev = Math.max(1, salaryPage - 1);
                      setSalaryPage(prev);
                      fetchSalaryStructures(prev);
                    }}
                  >
                    Previous
                  </Button>
                  <span className="font-medium text-slate-700">
                    Page {salaryPage} of {Math.max(1, Math.ceil((salaryTotal || structures.length) / salaryPageSize))}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2.5 text-xs"
                    disabled={!salaryHasMore}
                    onClick={() => {
                      const next = salaryPage + 1;
                      setSalaryPage(next);
                      fetchSalaryStructures(next);
                    }}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </div>
          </div>

          {/* Print-only Document Footer */}
          <div className="hidden print:flex justify-between items-center text-[9px] text-slate-500 pt-3 border-t border-slate-300 mt-4">
            <div>
              Gowtham Enterprises Payroll ERP &bull; Confidential &bull; For Authorized Management Use Only
            </div>
            <div>
              Generated: {new Date().toLocaleDateString('en-IN')} &bull; EMPLOYEE SALARY MASTER
            </div>
          </div>
        </TabsContent>

        {/* ══════════════════════════════════════════════════════════════
            TAB C: COMPANY-WISE PAYROLL FORMULA & RULES STUDIO
        ══════════════════════════════════════════════════════════════ */}
        <TabsContent value="components" className="pt-4 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between border-b pb-3 border-slate-200 gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#14263F]">Company-Wise Payroll Formula & Rules Studio</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure global defaults or company-specific payroll formulas using Visual Rules, Templates, or the Safe Formula Editor.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-slate-600">Company Policy:</span>
                  <Select
                    value={tabCClientId}
                    onValueChange={(val) => {
                      tabCManualSelectionRef.current = true;
                      setTabCClientId(val);
                      fetchComponents(true, val);
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs w-64 bg-white border-slate-200">
                      <SelectValue placeholder="Global Default (All Companies)" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Global Default (All Companies)</SelectItem>
                      {clients.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.code ? `${c.code} — ${c.name}` : c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Badge className="bg-[#14263F] text-white text-xs px-2.5 py-1">
                  {tabCClientId === 'all' ? 'Global Default' : 'Company Scope'}
                </Badge>
              </div>
            </div>

            <div className="border rounded-xl overflow-hidden bg-white border-slate-200">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="border-b bg-slate-50 border-slate-200 text-slate-700 font-semibold">
                    <tr>
                      <th className="py-3 px-3 text-left">Component</th>
                      <th className="py-3 px-3 text-left">Company Scope</th>
                      <th className="py-3 px-3 text-left">Calculation Type</th>
                      <th className="py-3 px-3 text-left">Active Rule</th>
                      <th className="py-3 px-3 text-center">Version</th>
                      <th className="py-3 px-3 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {components.map((cmp) => {
                      const summary = getComponentFormulaSummary(cmp);
                      return (
                      <tr key={cmp.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-3">
                          <div className="font-bold text-[#14263F] text-xs">{cmp.name}</div>
                          <div className="text-[10px] text-slate-400 truncate max-w-[240px]" title={cmp.description}>
                            {cmp.description || 'Salary component'}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {cmp.policyStatus === 'company_custom' ? (
                              <Badge className="text-[10px] bg-emerald-50 text-emerald-800 border-emerald-200 font-semibold">
                                Company Custom
                              </Badge>
                            ) : cmp.policyStatus === 'inactive' ? (
                              <Badge variant="outline" className="text-[10px] bg-slate-100 text-slate-500">
                                Inactive
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-[10px] bg-slate-50 text-slate-700 font-semibold">
                                Global Default
                              </Badge>
                            )}
                          </div>
                          {(cmp.effectiveFrom || cmp.effectiveTo) && (
                            <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                              {cmp.effectiveFrom || '2026-01-01'} → {cmp.effectiveTo || 'Open'}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <Badge variant="outline" className="text-[10px] bg-indigo-50/60 text-indigo-900 border-indigo-200 font-semibold">
                            {summary.calculationTypeLabel}
                          </Badge>
                        </td>
                        <td className="py-3 px-3">
                          <span className="text-xs text-slate-700 font-medium block max-w-sm" title={summary.activeRuleText}>
                            {summary.activeRuleText}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <Badge variant="outline" className="font-mono text-[10px] bg-white">
                            v{cmp.formulaVersion || 1}
                          </Badge>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 px-2.5 text-[11px] gap-1 border-slate-200 text-slate-700 hover:bg-slate-100"
                              onClick={() => {
                                setConfiguringComponent(cmp);
                                setConfigModalOpen(true);
                              }}
                            >
                              <Sliders className="h-3 w-3" /> Edit
                            </Button>
                            {tabCClientId !== 'all' && cmp.policyStatus === 'company_custom' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-[10px] text-rose-700 hover:bg-rose-50"
                                onClick={async () => {
                                  const res = await fetch('/api/v1/salary/components', {
                                    method: 'PATCH',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({
                                      action: 'reset_to_global',
                                      code: cmp.code,
                                      clientScope: tabCClientId,
                                      changeReason: 'Reset company override to Global Default from Tab C',
                                    }),
                                  });
                                  const data = await res.json();
                                  if (res.ok && data.ok) {
                                    showToast(`${cmp.name} reset to Global Default`);
                                    fetchComponents(true, tabCClientId);
                                  } else {
                                    showToast(data?.error || 'Failed to reset override');
                                  }
                                }}
                              >
                                Reset
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* ══════════════════════════════════════════════════════════════
            TAB D: MONTHLY EARNINGS INPUTS (MONTHLY MANUAL ENTRY & REVIEW)
        ══════════════════════════════════════════════════════════════ */}
        <TabsContent value="monthly_inputs" className="pt-4 space-y-4 min-w-0">
          {/* Controls & Filter Bar — Two-Row Responsive Layout */}
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs space-y-3">
            {/* Row 1 — Period and Calendar */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              {/* Period Selector */}
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5 whitespace-nowrap">
                  <Calendar className="h-3.5 w-3.5 text-[#C5A46D]" />
                  Period:
                </span>
                <Input
                  type="month"
                  className="h-9 text-xs w-40 font-mono border-slate-200 bg-white rounded-lg"
                  value={selectedMonth}
                  onChange={(e) => handleMonthChange(e.target.value)}
                />
              </div>

              {/* Unified Responsive Calendar Information Panel */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 bg-amber-50/70 border border-amber-200/90 rounded-lg px-3 py-1.5 text-xs text-amber-950 font-medium min-w-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    <Calendar className="h-3.5 w-3.5 text-[#C5A46D] shrink-0" />
                    Calendar Days: <strong className="font-mono text-slate-900">{monthCalendarMetrics.totalCalendarDays}</strong>
                  </span>
                  <span className="text-amber-300 hidden sm:inline">|</span>
                  <span className="whitespace-nowrap">
                    Scheduled Weekly Offs: <strong className="font-mono text-slate-900">{monthCalendarMetrics.weeklyOffDays}</strong>{' '}
                    <span className="text-[11px] text-amber-800">({monthCalendarMetrics.weeklyOffWeekdayNames.join(', ')})</span>
                  </span>
                  <span className="text-amber-300 hidden sm:inline">|</span>
                  <span className="whitespace-nowrap flex items-center gap-1">
                    Scheduled Working Days: <strong className="font-mono text-indigo-900 font-bold">{monthCalendarMetrics.scheduledWorkingDays}</strong>
                    <Badge
                      variant="outline"
                      className={`text-[9px] px-1 py-0 ${
                        monthCalendarMetrics.isScheduledWorkingDaysManual
                          ? 'bg-amber-100 text-amber-900 border-amber-300'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {monthCalendarMetrics.isScheduledWorkingDaysManual ? 'Manual' : 'Auto'}
                    </Badge>
                  </span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCalendarConfigModalOpen(true)}
                  className="h-7 px-2.5 text-[11px] text-amber-950 bg-white border-amber-300 hover:bg-amber-100 font-semibold rounded-md shrink-0"
                  title="Configure Weekly Off Calendar for this month"
                >
                  <Sliders className="h-3 w-3 mr-1 text-[#C5A46D]" /> Config
                </Button>
              </div>
            </div>

            {/* Row 2 — Filters (Left) and Actions (Right) */}
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              {/* Left Side: Filters */}
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                {/* Department Filter */}
                <div className="w-full sm:w-36 shrink-0">
                  <Select value={selectedDepartment} onValueChange={setSelectedDepartment}>
                    <SelectTrigger className="h-9 text-xs border-slate-200 bg-white w-full">
                      <SelectValue placeholder="Department" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Depts</SelectItem>
                      {availableDepartments.map((dept) => (
                        <SelectItem key={dept} value={dept}>
                          {dept}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Role / Designation Filter */}
                <div className="w-full sm:w-36 shrink-0">
                  <Select value={selectedDesignation} onValueChange={setSelectedDesignation}>
                    <SelectTrigger className="h-9 text-xs border-slate-200 bg-white w-full">
                      <SelectValue placeholder="Role" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Roles</SelectItem>
                      {availableDesignations.map((desig) => (
                        <SelectItem key={desig} value={desig}>
                          {desig}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Employee Status Filter */}
                <div className="w-full sm:w-32 shrink-0">
                  <Select value={selectedStatus} onValueChange={setSelectedStatus}>
                    <SelectTrigger className="h-9 text-xs border-slate-200 bg-white w-full">
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Status</SelectItem>
                      <SelectItem value="draft">Draft</SelectItem>
                      <SelectItem value="submitted">Submitted</SelectItem>
                      <SelectItem value="approved">Approved</SelectItem>
                      <SelectItem value="not_entered">Pending / Blank</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Employee Search */}
                <div className="relative flex-1 min-w-[180px] sm:max-w-[240px]">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
                  <Input
                    type="text"
                    placeholder="Filter employee / code..."
                    className="pl-9 h-9 text-xs border-slate-200 bg-white rounded-lg w-full"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
              </div>

              {/* Right Side: Action Buttons */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={refreshing}
                  className="h-9 text-xs font-semibold rounded-lg gap-1.5 border-indigo-200 text-indigo-700 bg-indigo-50/70 hover:bg-indigo-100 shadow-xs whitespace-nowrap"
                  onClick={handleAutoExecuteFormulas}
                  title="Execute active formula builder versions on the server and update calculations for this month"
                >
                  <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                  Auto-Execute Formulas
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 text-xs font-medium rounded-lg gap-1.5 border-slate-200 bg-white hover:bg-slate-50 text-slate-700 shadow-xs whitespace-nowrap"
                  onClick={handleCopyAllFromMaster}
                  title="Fill all rows with master actual salary values for rapid editing"
                >
                  <Copy className="h-3.5 w-3.5 text-blue-600" />
                  Pre-fill Master
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 text-xs font-medium rounded-lg gap-1.5 border-slate-200 bg-white hover:bg-slate-50 text-slate-700 shadow-xs whitespace-nowrap"
                  onClick={handleExportMonthlyTemplate}
                  title="Download Excel input template populated with employee list & attendance"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-600" />
                  Download Template
                </Button>

                <label className="inline-flex">
                  <input
                    type="file"
                    accept=".xlsx, .xls"
                    className="hidden"
                    onChange={handleImportExcel}
                    disabled={fileUploading}
                  />
                  <Button
                    size="sm"
                    asChild
                    disabled={fileUploading}
                    className="h-9 text-xs font-semibold rounded-lg gap-1.5 shadow-xs cursor-pointer whitespace-nowrap"
                    style={{ background: '#14263F', color: '#FFFFFF' }}
                  >
                    <span>
                      <Upload className="h-3.5 w-3.5 text-[#C5A46D]" />
                      {fileUploading ? 'Importing...' : 'Upload Excel'}
                    </span>
                  </Button>
                </label>

                <Button
                  size="sm"
                  variant="outline"
                  disabled={savingEarnedInputs}
                  onClick={() => handleSaveEarnedEntries('draft')}
                  className="h-9 text-xs font-semibold rounded-lg gap-1.5 border-amber-300 text-amber-800 bg-amber-50 hover:bg-amber-100 shadow-xs whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5 text-amber-600" />
                  Save Draft
                </Button>

                <Button
                  size="sm"
                  disabled={savingEarnedInputs}
                  onClick={() => handleSaveEarnedEntries('submitted')}
                  className="h-9 text-xs font-semibold rounded-lg gap-1.5 shadow-xs whitespace-nowrap"
                  style={{ background: '#C5A46D', color: '#14263F' }}
                >
                  <Send className="h-3.5 w-3.5 text-[#14263F]" />
                  Submit
                </Button>

                <Button
                  size="sm"
                  variant="outline"
                  disabled={
                    savingEarnedInputs ||
                    approvingAll ||
                    !canApproveMonthlyEarnings ||
                    eligibleApproveAllRows.length === 0
                  }
                  onClick={handleApproveAll}
                  title={
                    !canApproveMonthlyEarnings
                      ? 'Your role does not have permission to approve monthly earnings'
                      : eligibleApproveAllRows.length === 0
                      ? 'No submitted or pending records available to approve'
                      : `Approve ${eligibleApproveAllRows.length} submitted/pending record(s)`
                  }
                  className="h-9 text-xs font-semibold rounded-lg gap-1.5 border-emerald-300 text-emerald-800 bg-emerald-50 hover:bg-emerald-100 shadow-xs whitespace-nowrap disabled:opacity-50"
                >
                  {approvingAll ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin text-emerald-600" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  )}
                  {approvingAll
                    ? 'Approving...'
                    : `Approve All${eligibleApproveAllRows.length > 0 ? ` (${eligibleApproveAllRows.length})` : ''}`}
                </Button>
              </div>
            </div>
          </div>

          {approveAllSummary && (
            <div
              className={`w-full p-3.5 rounded-xl border text-xs space-y-1.5 ${
                approveAllSummary.error || approveAllSummary.failedCount > 0
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <strong className="font-semibold">
                  {approveAllSummary.error
                    ? `Approve All Failed: ${approveAllSummary.error}`
                    : `Approve All Summary (${selectedMonth})`}
                </strong>
                <button
                  type="button"
                  onClick={() => setApproveAllSummary(null)}
                  className="text-[11px] underline opacity-75 hover:opacity-100"
                >
                  Dismiss
                </button>
              </div>
              {!approveAllSummary.error && (
                <p>
                  Total Eligible: <strong>{approveAllSummary.totalEligible}</strong> • Approved:{' '}
                  <strong>{approveAllSummary.approvedCount}</strong> • Failed:{' '}
                  <strong>{approveAllSummary.failedCount}</strong> • Skipped:{' '}
                  <strong>{approveAllSummary.skippedCount}</strong>
                </p>
              )}
              {approveAllSummary.failedRecords.length > 0 && (
                <ul className="list-disc pl-4 text-[11px] text-red-800">
                  {approveAllSummary.failedRecords.slice(0, 5).map((f, idx) => (
                    <li key={`${f.employeeCode}_${idx}`}>
                      {f.employeeCode} ({f.employeeName}): {f.reason}
                    </li>
                  ))}
                </ul>
              )}
              {approveAllSummary.skippedRecords.length > 0 && (
                <ul className="list-disc pl-4 text-[11px] text-amber-800">
                  {approveAllSummary.skippedRecords.slice(0, 5).map((s, idx) => (
                    <li key={`${s.employeeCode}_${idx}`}>
                      {s.employeeCode} ({s.employeeName}): {s.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Formula Status Information — Full-Width Wrapping Panel */}
          <div
            className="w-full p-3.5 rounded-xl flex items-start gap-3 text-xs"
            style={{ background: 'rgba(197,164,109,0.08)', border: '1px solid rgba(197,164,109,0.25)' }}
          >
            <Info className="h-4 w-4 shrink-0 text-[#C5A46D] mt-0.5" />
            <div className="text-slate-700 leading-relaxed min-w-0 flex-1 break-words">
              <strong>Formula-Based Automatic Calculation Active:</strong> Earned Basic, Earned DA, Earned EL Wages, and Incentive Earnings are auto-calculated using the approved Formula Builder configurations for month{' '}
              <strong className="font-mono text-[#14263F]">{selectedMonth}</strong>. Attendance and Payable Days are loaded from official records. Earned HRA, Other Allowance, and Attendance Bonus remain configurable as needed.
            </div>
          </div>

          {/* Division by Zero Warning if Scheduled Working Days is 0 */}
          {monthCalendarMetrics.scheduledWorkingDays === 0 && (
            <div className="p-3.5 rounded-xl flex items-start gap-3 text-xs bg-rose-50 border border-rose-300 text-rose-900 shadow-xs">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
              <div>
                <strong>Warning: Scheduled Working Days is 0 for {selectedMonth}!</strong> Formula-based calculations (Earned Basic, DA, and EL Wages) divide by Scheduled Working Days and cannot execute when it is zero. Please configure the monthly work calendar or weekly off days.
              </div>
            </div>
          )}

          {/* Tab D: Live Real-time Totals Bar */}
          <div className="bg-slate-50/90 border border-slate-200 rounded-xl p-4 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#C5A46D]" />
                <span className="font-bold text-[#14263F] uppercase tracking-wide">
                  Live Monthly Earnings Totals ({filteredGridRows.length} Employees)
                </span>
                <Badge variant="outline" className="text-[10px] bg-white text-slate-600 font-mono">
                  Live Calculation
                </Badge>
              </div>
              <div className="text-[11px] text-slate-500">
                <span className="text-indigo-700 font-semibold">Basic + DA</span> is an auto-calculated reference subtotal and{' '}
                <strong className="text-slate-700">never double counted</strong> in Total.
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 text-xs">
              <div className="bg-white p-3.5 rounded-xl border border-slate-200 flex flex-col justify-between min-h-[72px] shadow-2xs">
                <span className="text-[11px] font-medium text-slate-500 leading-snug">Earned Basic</span>
                <span className="font-bold font-mono tabular-nums text-slate-800 text-sm sm:text-[15px] text-right whitespace-nowrap mt-1.5">
                  {formatINR(liveTabDTotals.sumBasic)}
                </span>
              </div>
              <div className="bg-white p-3.5 rounded-xl border border-slate-200 flex flex-col justify-between min-h-[72px] shadow-2xs">
                <span className="text-[11px] font-medium text-slate-500 leading-snug">Earned DA</span>
                <span className="font-bold font-mono tabular-nums text-slate-800 text-sm sm:text-[15px] text-right whitespace-nowrap mt-1.5">
                  {formatINR(liveTabDTotals.sumDa)}
                </span>
              </div>
              <div className="bg-indigo-50/80 p-3.5 rounded-xl border border-indigo-200 shadow-2xs flex flex-col justify-between min-h-[72px]">
                <span className="text-[11px] text-indigo-700 font-semibold flex items-center justify-between gap-2 leading-snug">
                  <span>Basic + DA</span>
                  <Badge className="text-[9px] h-4 px-1.5 bg-indigo-600 text-white font-medium shrink-0">Reference</Badge>
                </span>
                <span className="font-black font-mono tabular-nums text-indigo-900 text-sm sm:text-[15px] text-right whitespace-nowrap mt-1.5">
                  {formatINR(liveTabDTotals.sumBasicPlusDa)}
                </span>
              </div>
              <div className="bg-white p-3.5 rounded-xl border border-slate-200 flex flex-col justify-between min-h-[72px] shadow-2xs">
                <span className="text-[11px] font-medium text-slate-500 leading-snug">Earned HRA</span>
                <span className="font-bold font-mono tabular-nums text-slate-800 text-sm sm:text-[15px] text-right whitespace-nowrap mt-1.5">
                  {formatINR(liveTabDTotals.sumHra)}
                </span>
              </div>
              <div className="bg-white p-3.5 rounded-xl border border-slate-200 flex flex-col justify-between min-h-[72px] shadow-2xs">
                <span className="text-[11px] font-medium text-slate-500 leading-snug">Earned Other</span>
                <span className="font-bold font-mono tabular-nums text-slate-800 text-sm sm:text-[15px] text-right whitespace-nowrap mt-1.5">
                  {formatINR(liveTabDTotals.sumOther)}
                </span>
              </div>
              <div className="bg-white p-3.5 rounded-xl border border-slate-200 flex flex-col justify-between min-h-[72px] shadow-2xs">
                <span className="text-[11px] font-medium text-slate-500 leading-snug">Earned EL</span>
                <span className="font-bold font-mono tabular-nums text-slate-800 text-sm sm:text-[15px] text-right whitespace-nowrap mt-1.5">
                  {formatINR(liveTabDTotals.sumEl)}
                </span>
              </div>
              <div className="bg-white p-3.5 rounded-xl border border-slate-200 flex flex-col justify-between min-h-[72px] shadow-2xs">
                <span className="text-[11px] font-medium text-slate-500 leading-snug">Earned Conveyance</span>
                <span className="font-bold font-mono tabular-nums text-slate-800 text-sm sm:text-[15px] text-right whitespace-nowrap mt-1.5">
                  {formatINR(liveTabDTotals.sumConveyance)}
                </span>
              </div>
              <div className="bg-amber-50/70 p-3.5 rounded-xl border border-amber-200 flex flex-col justify-between min-h-[72px] shadow-2xs">
                <span className="text-[11px] font-medium text-amber-800 leading-snug">Attendance Bonus</span>
                <span className="font-bold font-mono tabular-nums text-amber-950 text-sm sm:text-[15px] text-right whitespace-nowrap mt-1.5">
                  {formatINR(liveTabDTotals.sumAttBonus)}
                </span>
              </div>
              <div className="bg-amber-50/70 p-3.5 rounded-xl border border-amber-200 flex flex-col justify-between min-h-[72px] shadow-2xs">
                <span className="text-[11px] font-medium text-amber-800 leading-snug">Incentive Earnings</span>
                <span className="font-bold font-mono tabular-nums text-amber-950 text-sm sm:text-[15px] text-right whitespace-nowrap mt-1.5">
                  {formatINR(liveTabDTotals.sumIncentive)}
                </span>
              </div>
              <div className="bg-amber-50/70 p-3.5 rounded-xl border border-amber-200 flex flex-col justify-between min-h-[72px] shadow-2xs">
                <span className="text-[11px] font-medium text-amber-800 leading-snug">Bonus 8.33%</span>
                <span className="font-bold font-mono tabular-nums text-amber-950 text-sm sm:text-[15px] text-right whitespace-nowrap mt-1.5">
                  {formatINR(liveTabDTotals.sumBonus)}
                </span>
              </div>
              <div className="bg-[#14263F] p-3.5 rounded-xl border border-[#14263F] text-white flex flex-col justify-between min-h-[72px] shadow-sm sm:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[#C5A46D] font-bold uppercase tracking-wider leading-snug">
                    Grand Total
                  </span>
                  <span className="text-[10px] text-slate-300 hidden sm:inline">
                    Earned Salary + Additional Earnings
                  </span>
                </div>
                <span className="font-black font-mono tabular-nums text-[#C5A46D] text-lg sm:text-xl text-right whitespace-nowrap mt-1">
                  {formatINR(liveTabDTotals.grandTotal)}
                </span>
              </div>
            </div>
          </div>

          {/* Editable Spreadsheet Table */}
          <div className="w-full max-w-full border rounded-xl overflow-hidden bg-white shadow-sm border-slate-200">
            <div className="w-full overflow-x-auto max-h-[65vh] overflow-y-auto scroll-smooth">
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 z-20 bg-slate-50 shadow-2xs">
                  <tr className="border-b text-[10px] uppercase font-bold tracking-wider">
                    <th colSpan={2} className="py-1.5 px-3 text-left bg-slate-100 text-slate-700 sticky left-0 z-30 border-r border-slate-200">
                      Employee Identity
                    </th>
                    <th colSpan={2} className="py-1.5 px-3 text-center bg-amber-100/80 text-amber-950 font-bold border-x border-amber-300">
                      Calculation Reference Inputs
                    </th>
                    <th colSpan={12} className="py-1.5 px-3 text-center bg-indigo-50/80 text-indigo-950 font-bold border-r border-indigo-200">
                      Official Attendance & Monthly Inputs
                    </th>
                    <th colSpan={6} className="py-1.5 px-3 text-center bg-blue-100/70 text-[#14263F]">
                      Earned Salary Components (Formula & Monthly Inputs)
                    </th>
                    <th colSpan={3} className="py-1.5 px-3 text-center bg-amber-100/70 text-amber-900">
                      Additional Earnings
                    </th>
                    <th colSpan={3} className="py-1.5 px-3 text-center bg-[#14263F] text-white">
                      Summary & Actions
                    </th>
                  </tr>

                  <tr className="border-b bg-slate-50 border-slate-200 text-slate-700 font-semibold">
                    {/* Employee Identity */}
                    <th className="py-2.5 px-2.5 text-left sticky left-0 bg-slate-50 z-30 w-[92px] min-w-[92px] whitespace-nowrap">ERP ID</th>
                    <th className="py-2.5 px-2.5 text-left sticky left-[92px] bg-slate-50 z-30 w-[200px] min-w-[200px] border-r border-slate-200 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)] whitespace-nowrap">
                      Employee Name
                    </th>

                    {/* Calculation Reference Inputs (read-only reference rates fetched from Tab B) */}
                    <th
                      className="py-2.5 px-2.5 text-right min-w-[110px] bg-amber-50/80 text-amber-950 font-bold border-l border-amber-200 whitespace-nowrap"
                      title="Rate Per Day (₹) fetched from Tab B (read-only reference - not included in Total Actual or Total Earned)"
                    >
                      Rate/Day (₹)
                    </th>
                    <th
                      className="py-2.5 px-2.5 text-right min-w-[115px] bg-blue-50/80 text-blue-950 font-bold border-l border-blue-200 whitespace-nowrap"
                      title="Incentive Rate Per Hour (₹) fetched from Tab B (read-only reference: (Basic + DA) / 26 / 8)"
                    >
                      Inc. Rate/Hr (₹)
                    </th>

                    {/* Official Attendance & Monthly Inputs */}
                    <th className="py-2.5 px-1.5 text-center min-w-[55px] border-l border-slate-200" title="Total Calendar Days in Month">Calendar Days</th>
                    <th className="py-2.5 px-1.5 text-center min-w-[55px] bg-slate-100/60 text-slate-700 font-semibold" title="Scheduled Weekly Off Days in month based on work calendar">Sched. WO</th>
                    <th className="py-2.5 px-1.5 text-center min-w-[65px] bg-indigo-50/60 text-indigo-950 font-bold" title="Scheduled Working Days = Calendar Days − Weekly Off Days">Sched. W.Days</th>
                    <th className="py-2.5 px-1.5 text-center min-w-[50px]" title="Employee Actual Working Days from Attendance: P + PH + (HD*0.5)">W.Days</th>
                    <th className="py-2.5 px-1.5 text-center min-w-[40px] text-emerald-800" title="Present Days (P)">P</th>
                    <th className="py-2.5 px-1.5 text-center min-w-[40px] text-purple-800" title="Public Holidays (PH)">PH</th>
                    <th className="py-2.5 px-1.5 text-center min-w-[40px] text-rose-800" title="Absent Days (A)">A</th>
                    <th className="py-2.5 px-1.5 text-center min-w-[40px] text-slate-600" title="Weekly Offs (WO)">WO</th>
                    <th className="py-2.5 px-1.5 text-center min-w-[40px] text-amber-800" title="Half Days (HD)">HD</th>
                    <th className="py-2.5 px-2 text-center min-w-[65px] bg-indigo-50/80 text-indigo-950 font-bold" title="Payable Days = P + PH + (HD*0.5)">
                      Pay Days
                    </th>
                    <th className="py-2.5 px-2 text-center min-w-[60px]" title="Overtime Hours (from Attendance)">OT Hours</th>
                    <th className="py-2.5 px-2 text-center min-w-[70px] bg-amber-50/50 text-amber-950 font-bold" title="Incentive Hours (Separate input used for Incentive Calculation: Inc. Rate/Hr × Inc. Hours)">Inc. Hours</th>

                    {/* Earned Components */}
                    <th className="py-2.5 px-2.5 text-right min-w-[155px] bg-blue-50/40 text-slate-700 font-bold border-l border-slate-200 whitespace-nowrap" title="Earned Basic (Auto Formula: Actual Basic / Sched. W.Days * Pay Days)">
                      Earned Basic (₹)
                    </th>
                    <th className="py-2.5 px-2.5 text-right min-w-[155px] bg-blue-50/40 text-slate-700 font-bold whitespace-nowrap" title="Earned DA (Auto Formula: Actual DA / Sched. W.Days * Pay Days)">
                      Earned DA (₹)
                    </th>
                    <th className="py-2.5 px-2.5 text-right min-w-[165px] bg-indigo-50/60 text-indigo-950 font-bold whitespace-nowrap" title="Auto Calculated Reference Subtotal (Basic + DA)">
                      Basic + DA (₹)
                    </th>
                    {tabDVisibleCodes.has('hra') && (
                      <th className="py-2.5 px-2.5 text-right min-w-[140px] bg-blue-50/40 text-slate-700 font-bold whitespace-nowrap">Earned HRA (₹)</th>
                    )}
                    {tabDVisibleCodes.has('variable_transport') && (
                      <>
                        <th className="py-2.5 px-2.5 text-right min-w-[135px] bg-slate-50 text-slate-600 font-bold whitespace-nowrap" title="Actual Variable Transport Allowance (Read-only from Salary Master)">
                          Act. Var. Trans. (₹)
                        </th>
                        <th className="py-2.5 px-2.5 text-right min-w-[155px] bg-blue-50/40 text-slate-700 font-bold whitespace-nowrap" title="Earned Variable Transport: (Actual / Calendar Days) * Pay Days">
                          Earn. Var. Trans. (₹)
                        </th>
                      </>
                    )}
                    {tabDVisibleCodes.has('washing_allowance') && (
                      <>
                        <th className="py-2.5 px-2.5 text-right min-w-[130px] bg-slate-50 text-slate-600 font-bold whitespace-nowrap" title="Actual Washing Allowance (Read-only from Salary Master)">
                          Act. Washing (₹)
                        </th>
                        <th className="py-2.5 px-2.5 text-right min-w-[150px] bg-blue-50/40 text-slate-700 font-bold whitespace-nowrap" title="Earned Washing Allowance: ROUND((Actual / Calendar Days) * Pay Days, 0)">
                          Earn. Washing (₹)
                        </th>
                      </>
                    )}
                    {tabDVisibleCodes.has('other_allowance') && (
                      <th className="py-2.5 px-2.5 text-right min-w-[165px] bg-blue-50/40 text-slate-700 font-bold whitespace-nowrap" title="Earned Other Allowance (Auto Formula: Actual Other / Sched. W.Days * Pay Days)">
                        Earned Other (₹)
                      </th>
                    )}
                    {tabDVisibleCodes.has('el_wages') && (
                      <th className="py-2.5 px-2.5 text-right min-w-[150px] bg-blue-50/40 text-slate-700 font-bold whitespace-nowrap" title="Earned EL Wages (Auto Formula: Actual EL / Sched. W.Days * Pay Days)">
                        Earned EL (₹)
                      </th>
                    )}
                    {tabDVisibleCodes.has('conveyance') && (
                      <>
                        <th className="py-2.5 px-2.5 text-right min-w-[130px] bg-slate-50 text-slate-600 font-bold whitespace-nowrap" title="Actual Conveyance Allowance (Read-only from Salary Master)">
                          Actual Conv. (₹)
                        </th>
                        <th className="py-2.5 px-2.5 text-right min-w-[150px] bg-blue-50/40 text-slate-700 font-bold whitespace-nowrap" title="Earned Conveyance Allowance (Auto Formula: ROUND((Actual Conveyance / 30) * Pay Days, 0))">
                          Earned Conv. (₹)
                        </th>
                      </>
                    )}

                    {/* Additional Earnings */}
                    <th className="py-2.5 px-2.5 text-right min-w-[165px] bg-amber-50/40 text-amber-900 font-bold border-l border-amber-200 whitespace-nowrap">Att. Bonus (₹)</th>
                    <th className="py-2.5 px-2.5 text-right min-w-[165px] bg-amber-50/40 text-amber-900 font-bold whitespace-nowrap" title="Incentive Earnings (Auto Formula: Incentive Rate Per Hr * Incentive Hours)">
                      Incentive (₹)
                    </th>
                    <th className="py-2.5 px-2.5 text-right min-w-[175px] bg-amber-50/40 text-amber-900 font-bold whitespace-nowrap">Bonus 8.33% (₹)</th>

                    {/* Totals, Status & Actions */}
                    <th className="py-2.5 px-2.5 text-right min-w-[150px] bg-slate-100 font-black text-[#14263F] border-l border-slate-200 whitespace-nowrap">
                      Total (₹)
                    </th>
                    <th className="py-2.5 px-2 text-center min-w-[75px] bg-slate-50">Status</th>
                    <th className="py-2.5 px-2 text-center min-w-[110px] bg-slate-50">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredGridRows.length === 0 ? (
                    <tr>
                      <td colSpan={28} className="py-10 px-6 text-center bg-slate-50/40">
                        <div className="max-w-md mx-auto space-y-1.5">
                          <Users className="h-8 w-8 text-slate-300 mx-auto" />
                          <p className="text-sm font-semibold text-[#14263F]">
                            No employees found for this client and selected period.
                          </p>
                          <p className="text-xs text-slate-500">
                            Employees must be created and assigned to the selected client before monthly earnings can be entered for {selectedMonth}.
                          </p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredGridRows.map((r) => {
                      const numBasic = Number(r.earnedBasic) || 0;
                      const numDa = Number(r.earnedDa) || 0;
                      const rowBasicPlusDa = numBasic + numDa; // Reference subtotal only
                      const numHra = Number(r.earnedHra) || 0;
                      const numOther = Number(r.earnedOther) || 0;
                      const numEl = Number(r.earnedEl) || 0;
                      const numConveyance = Number(r.earnedConveyance) || 0;
                      const numVarTransport = Number(r.earnedVariableTransport) || 0;
                      const numWashing = Number(r.earnedWashingAllowance) || 0;
                      const rowCfgSet = r.configuredComponents ? new Set(r.configuredComponents) : null;
                      const hasRowCfg = (code: string, val: number) => (rowCfgSet ? rowCfgSet.has(code) : val > 0);
                      const numAttBonus = Number(r.attendanceBonus) || 0;
                      const numIncentive = Number(r.incentive) || 0;
                      const numBonus = Number(r.bonus) || 0;

                      // Total: Basic + DA + HRA + Var.Trans + Washing + Other + EL + Conveyance + Att.Bonus + Incentive + Bonus
                      // Basic + DA subtotal is NOT added again!
                      const totalRowEarned =
                        numBasic +
                        numDa +
                        numHra +
                        numVarTransport +
                        numWashing +
                        numOther +
                        numEl +
                        numConveyance +
                        numAttBonus +
                        numIncentive +
                        numBonus;

                      return (
                        <tr
                          key={r.employeeId}
                          className={`group hover:bg-slate-50 transition-colors ${
                            r.isModified ? 'bg-amber-50/20' : ''
                          }`}
                        >
                          {/* ERP ID */}
                          <td className="py-2 px-2.5 font-mono font-bold text-slate-800 sticky left-0 z-10 bg-white group-hover:bg-slate-50 w-[92px] min-w-[92px] whitespace-nowrap">
                            {r.employeeCode}
                          </td>

                          {/* Employee Name & Role */}
                          <td className="py-2 px-2.5 font-medium text-slate-900 sticky left-[92px] z-10 bg-white group-hover:bg-slate-50 w-[200px] min-w-[200px] border-r border-slate-200 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]">
                            <div className="font-semibold text-slate-900 truncate" title={r.employeeName}>{r.employeeName}</div>
                            <div className="text-[10px] text-slate-400 flex items-center gap-1 whitespace-nowrap">
                              <span className="truncate max-w-[75px]">{r.designation || 'Staff'}</span>
                              <span>•</span>
                              <span className="font-mono tabular-nums">Master: {formatINR(r.totalActual)}</span>
                            </div>
                          </td>

                          {/* Calculation Reference Inputs (read-only reference rates fetched from Tab B) */}
                          {/* Rate Per Day */}
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums font-bold text-amber-950 bg-amber-50/50 border-l border-amber-200/80 whitespace-nowrap min-w-[110px]">
                            {formatINR(r.ratePerDay || 0)}
                          </td>

                          {/* Incentive Rate Per Hour */}
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums font-bold text-blue-950 bg-blue-50/50 border-l border-blue-200/80 whitespace-nowrap min-w-[115px]">
                            {formatINR(r.incentiveRatePerHour || 0)}
                          </td>

                          {/* Calendar Days */}
                          <td className="py-2 px-1.5 text-center font-mono text-slate-500 border-l border-slate-200" title="Total Calendar Days in Month">
                            {r.totalCalendarDays || r.periodDays || monthCalendarMetrics.totalCalendarDays}
                          </td>

                          {/* Sched. WO (Configured Weekly Off Days in month) */}
                          <td className="py-2 px-1.5 text-center font-mono text-slate-700 font-semibold bg-slate-50/50" title="Configured Weekly Off Days in month based on work calendar">
                            {r.scheduledWeeklyOffDays !== undefined ? r.scheduledWeeklyOffDays : monthCalendarMetrics.weeklyOffDays}
                          </td>

                          {/* Sched. W.Days (Scheduled Working Days = Calendar Days − Weekly Off Days) */}
                          <td className="py-2 px-1.5 text-center font-mono font-bold text-indigo-900 bg-indigo-50/30" title="Scheduled Working Days = Calendar Days − Weekly Off Days">
                            {r.scheduledWorkingDays !== undefined ? r.scheduledWorkingDays : monthCalendarMetrics.scheduledWorkingDays}
                          </td>

                          {/* Working Days */}
                          <td className="py-2 px-1.5 text-center font-mono text-slate-700 font-semibold" title="Employee Actual Working Days from Attendance: P + PH + (HD*0.5)">
                            {r.workingDays}
                          </td>

                          {/* Present Days (P) */}
                          <td className="py-2 px-1.5 text-center font-mono text-emerald-700 font-bold">
                            {r.presentDays}
                          </td>

                          {/* Public Holidays (PH) */}
                          <td className="py-2 px-1.5 text-center font-mono text-purple-700 font-bold">
                            {r.publicHolidays || 0}
                          </td>

                          {/* Absent Days (A) */}
                          <td className="py-2 px-1.5 text-center font-mono text-rose-600 font-medium">
                            {r.absentDays || 0}
                          </td>

                          {/* Weekly Off (WO) */}
                          <td className="py-2 px-1.5 text-center font-mono text-slate-500">
                            {r.weeklyOffs || 0}
                          </td>

                          {/* Half Days (HD) */}
                          <td className="py-2 px-1.5 text-center font-mono text-amber-600 font-medium">
                            {r.halfDays || 0}
                          </td>

                          {/* Payable Days */}
                          <td className="py-2 px-2 text-center font-mono">
                            <Badge className="bg-indigo-50 text-indigo-950 border-indigo-200 font-black text-[11px] px-2 py-0.5">
                              {r.payableDays !== undefined ? r.payableDays : r.eligiblePaidDays}
                            </Badge>
                          </td>

                          {/* OT Hours */}
                          <td className="py-2 px-2 text-center font-mono text-slate-700">
                            {formatOtHours(r.otHours, r.hasAttendance)}
                          </td>

                          {/* Incentive Hours Input */}
                          <td className="py-1.5 px-2 text-center min-w-[76px]">
                            <Input
                              type="number"
                              step="0.5"
                              value={r.incentiveHours}
                              placeholder={r.otHours > 0 ? String(r.otHours) : '0'}
                              onChange={(e) => handleGridCellChange(r.employeeId, 'incentiveHours', e.target.value)}
                              className="h-8 w-16 text-center font-mono tabular-nums text-xs mx-auto border-amber-300 focus:border-amber-500 bg-white shadow-2xs font-semibold text-amber-950"
                              title="Incentive Hours (Separate input used for Incentive Calculation: Inc. Rate/Hr × Inc. Hours)"
                            />
                          </td>

                          {/* Earned Basic (Auto-Calculated Read-Only Formula) */}
                          <td className="py-1.5 px-2.5 bg-blue-50/10 min-w-[155px]">
                            <div className="h-8 px-2.5 rounded-md border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 text-slate-800 font-mono tabular-nums font-bold text-xs shadow-2xs whitespace-nowrap">
                              <span className="text-[9px] px-1 py-0.5 bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold rounded shrink-0">Auto</span>
                              <span className="text-right flex-1">{formatINR(numBasic)}</span>
                            </div>
                          </td>

                          {/* Earned DA (Auto-Calculated Read-Only Formula) */}
                          <td className="py-1.5 px-2.5 bg-blue-50/10 min-w-[155px]">
                            <div className="h-8 px-2.5 rounded-md border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 text-slate-800 font-mono tabular-nums font-bold text-xs shadow-2xs whitespace-nowrap">
                              <span className="text-[9px] px-1 py-0.5 bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold rounded shrink-0">Auto</span>
                              <span className="text-right flex-1">{formatINR(numDa)}</span>
                            </div>
                          </td>

                          {/* Earned Basic + DA (Auto-Calculated Read-Only Subtotal) */}
                          <td className="py-1.5 px-2.5 bg-indigo-50/30 min-w-[165px]">
                            <div className="h-8 px-2.5 rounded-md border border-indigo-200 bg-indigo-50/70 flex items-center justify-between gap-2 text-indigo-950 font-mono tabular-nums font-bold text-xs shadow-2xs whitespace-nowrap">
                              <span className="text-[9px] px-1 py-0.5 bg-indigo-600 text-white font-medium rounded shrink-0">Auto</span>
                              <span className="text-right flex-1">{formatINR(rowBasicPlusDa)}</span>
                            </div>
                          </td>

                          {/* Earned HRA Input */}
                          {tabDVisibleCodes.has('hra') && (
                            <td className="py-1.5 px-2.5 bg-blue-50/10 min-w-[140px]">
                              {hasRowCfg('hra', numHra) ? (
                                <Input
                                  type="number"
                                  min="0"
                                  step="any"
                                  className="h-8 text-xs font-mono tabular-nums font-bold text-right border-slate-200 bg-white"
                                  placeholder={formatINR(r.actualHra)}
                                  value={r.earnedHra}
                                  onChange={(e) =>
                                    handleGridCellChange(r.employeeId, 'earnedHra', e.target.value)
                                  }
                                />
                              ) : (
                                <div className="text-right font-mono tabular-nums text-xs text-slate-400 pr-2">—</div>
                              )}
                            </td>
                          )}

                          {/* Actual & Earned Variable Transport Allowance */}
                          {tabDVisibleCodes.has('variable_transport') && (
                            <>
                              <td className="py-1.5 px-2.5 bg-slate-50/60 min-w-[135px] text-right font-mono tabular-nums text-xs text-slate-700 font-semibold whitespace-nowrap">
                                {hasRowCfg('variable_transport', r.actualVariableTransport || 0)
                                  ? formatINR(r.actualVariableTransport || 0)
                                  : '—'}
                              </td>
                              <td className="py-1.5 px-2.5 bg-blue-50/10 min-w-[155px]">
                                {hasRowCfg('variable_transport', r.actualVariableTransport || 0) ? (
                                  <div className="h-8 px-2.5 rounded-md border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 text-slate-800 font-mono tabular-nums font-bold text-xs shadow-2xs whitespace-nowrap">
                                    <span className="text-[9px] px-1 py-0.5 bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold rounded shrink-0">Auto</span>
                                    <span className="text-right flex-1">{formatINR(numVarTransport)}</span>
                                  </div>
                                ) : (
                                  <div className="text-right font-mono tabular-nums text-xs text-slate-400 pr-2">—</div>
                                )}
                              </td>
                            </>
                          )}

                          {/* Actual & Earned Washing Allowance */}
                          {tabDVisibleCodes.has('washing_allowance') && (
                            <>
                              <td className="py-1.5 px-2.5 bg-slate-50/60 min-w-[130px] text-right font-mono tabular-nums text-xs text-slate-700 font-semibold whitespace-nowrap">
                                {hasRowCfg('washing_allowance', r.actualWashingAllowance || 0)
                                  ? formatINR(r.actualWashingAllowance || 0)
                                  : '—'}
                              </td>
                              <td className="py-1.5 px-2.5 bg-blue-50/10 min-w-[150px]">
                                {hasRowCfg('washing_allowance', r.actualWashingAllowance || 0) ? (
                                  <div className="h-8 px-2.5 rounded-md border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 text-slate-800 font-mono tabular-nums font-bold text-xs shadow-2xs whitespace-nowrap">
                                    <span className="text-[9px] px-1 py-0.5 bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold rounded shrink-0">Auto</span>
                                    <span className="text-right flex-1">{formatINR(numWashing)}</span>
                                  </div>
                                ) : (
                                  <div className="text-right font-mono tabular-nums text-xs text-slate-400 pr-2">—</div>
                                )}
                              </td>
                            </>
                          )}

                          {/* Earned Other Allowance (Auto-Calculated Formula with Authorized Override) */}
                          {tabDVisibleCodes.has('other_allowance') && (
                            <td className="py-1.5 px-2.5 bg-blue-50/10 min-w-[165px]">
                              {hasRowCfg('other_allowance', numOther) ? (
                                <div className="flex items-center gap-1.5 justify-end">
                                  <Input
                                    type="number"
                                    min="0"
                                    step="any"
                                    className="h-8 text-xs font-mono tabular-nums font-bold text-right border-slate-200 bg-white flex-1 min-w-[95px]"
                                    placeholder={formatINR(r.actualOther)}
                                    value={r.earnedOther}
                                    onChange={(e) =>
                                      handleGridCellChange(r.employeeId, 'earnedOther', e.target.value)
                                    }
                                  />
                                  {r.isOtherAllowanceOverridden ? (
                                    <button
                                      type="button"
                                      onClick={() => handleResetToAuto(r.employeeId, 'earnedOther')}
                                      title="Manually overridden. Click to reset to auto formula value."
                                      className="shrink-0 text-[9px] bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 font-bold px-1.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shadow-2xs"
                                    >
                                      Ovr ↺
                                    </button>
                                  ) : r.isOtherAllowanceAutoCalculated && Number(r.earnedOther) > 0 ? (
                                    <span
                                      title="Auto-calculated from formula: ROUND((Actual Other / Sched. W.Days) * Pay Days, 0)"
                                      className="shrink-0 text-[9px] bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold px-1.5 py-1 rounded whitespace-nowrap shadow-2xs select-none"
                                    >
                                      Auto
                                    </span>
                                  ) : (
                                    <span className="w-8 shrink-0" />
                                  )}
                                </div>
                              ) : (
                                <div className="text-right font-mono tabular-nums text-xs text-slate-400 pr-2">—</div>
                              )}
                            </td>
                          )}

                          {/* Earned EL Wages (Auto-Calculated Read-Only Formula) */}
                          {tabDVisibleCodes.has('el_wages') && (
                            <td className="py-1.5 px-2.5 bg-blue-50/10 min-w-[150px]">
                              {hasRowCfg('el_wages', numEl) ? (
                                <div className="h-8 px-2.5 rounded-md border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 text-slate-800 font-mono tabular-nums font-bold text-xs shadow-2xs whitespace-nowrap">
                                  <span className="text-[9px] px-1 py-0.5 bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold rounded shrink-0">Auto</span>
                                  <span className="text-right flex-1">{formatINR(numEl)}</span>
                                </div>
                              ) : (
                                <div className="text-right font-mono tabular-nums text-xs text-slate-400 pr-2">—</div>
                              )}
                            </td>
                          )}

                          {/* Actual & Earned Conveyance */}
                          {tabDVisibleCodes.has('conveyance') && (
                            <>
                              <td className="py-1.5 px-2.5 bg-slate-50/60 min-w-[130px] text-right font-mono tabular-nums text-xs text-slate-700 font-semibold whitespace-nowrap">
                                {hasRowCfg('conveyance', r.actualConveyance || 0)
                                  ? formatINR(r.actualConveyance || 0)
                                  : '—'}
                              </td>
                              <td className="py-1.5 px-2.5 bg-blue-50/10 min-w-[150px]">
                                {hasRowCfg('conveyance', r.actualConveyance || 0) ? (
                                  <div className="h-8 px-2.5 rounded-md border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 text-slate-800 font-mono tabular-nums font-bold text-xs shadow-2xs whitespace-nowrap">
                                    <span className="text-[9px] px-1 py-0.5 bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold rounded shrink-0">Auto</span>
                                    <span className="text-right flex-1">{formatINR(numConveyance)}</span>
                                  </div>
                                ) : (
                                  <div className="text-right font-mono tabular-nums text-xs text-slate-400 pr-2">—</div>
                                )}
                              </td>
                            </>
                          )}

                          {/* Attendance Bonus Input */}
                          <td className="py-1.5 px-2.5 bg-amber-50/10 min-w-[165px]">
                            <div className="flex items-center gap-1.5 justify-end">
                              <Input
                                type="number"
                                min="0"
                                step="any"
                                className="h-8 text-xs font-mono tabular-nums font-bold text-right border-slate-200 bg-white flex-1 min-w-[95px]"
                                placeholder="0"
                                value={r.attendanceBonus}
                                onChange={(e) =>
                                  handleGridCellChange(r.employeeId, 'attendanceBonus', e.target.value)
                                }
                              />
                              {r.isAttendanceBonusOverridden ? (
                                <button
                                  type="button"
                                  onClick={() => handleResetToAuto(r.employeeId, 'attendanceBonus')}
                                  title="Manual Override active. Click to switch back to Auto formula."
                                  className="shrink-0 text-[9px] bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 font-bold px-1.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shadow-2xs"
                                >
                                  Manual ↺
                                </button>
                              ) : r.isAttendanceBonusAutoCalculated && Number(r.attendanceBonus) > 0 ? (
                                <span
                                  title="Auto-calculated from formula"
                                  className="shrink-0 text-[9px] bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold px-1.5 py-1 rounded whitespace-nowrap shadow-2xs select-none"
                                >
                                  Auto
                                </span>
                              ) : (
                                <span className="w-8 shrink-0" />
                              )}
                            </div>
                          </td>

                          {/* Incentive (Auto-Calculated Read-Only Formula) */}
                          <td className="py-1.5 px-2.5 bg-amber-50/10 min-w-[165px]">
                            <div className="h-8 px-2.5 rounded-md border border-amber-200 bg-amber-50/50 flex items-center justify-between gap-2 text-amber-950 font-mono tabular-nums font-bold text-xs shadow-2xs whitespace-nowrap">
                              <span className="text-[9px] px-1 py-0.5 bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold rounded shrink-0">Auto</span>
                              <span className="text-right flex-1">{formatINR(numIncentive)}</span>
                            </div>
                          </td>

                          {/* Bonus 8.33% Input */}
                          <td className="py-1.5 px-2.5 bg-amber-50/10 min-w-[175px]">
                            <div className="flex items-center gap-1.5 justify-end">
                              <Input
                                type="number"
                                min="0"
                                step="any"
                                className="h-8 text-xs font-mono tabular-nums font-bold text-right border-slate-200 bg-white flex-1 min-w-[100px]"
                                placeholder="0"
                                value={r.bonus}
                                onChange={(e) =>
                                  handleGridCellChange(r.employeeId, 'bonus', e.target.value)
                                }
                              />
                              {r.isBonusOverridden ? (
                                <button
                                  type="button"
                                  onClick={() => handleResetToAuto(r.employeeId, 'bonus')}
                                  title="Manual Override active. Click to switch back to Auto formula."
                                  className="shrink-0 text-[9px] bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 font-bold px-1.5 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shadow-2xs"
                                >
                                  Manual ↺
                                </button>
                              ) : r.isBonusAutoCalculated && Number(r.bonus) > 0 ? (
                                <span
                                  title="Auto-calculated from formula"
                                  className="shrink-0 text-[9px] bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold px-1.5 py-1 rounded whitespace-nowrap shadow-2xs select-none"
                                >
                                  Auto
                                </span>
                              ) : (
                                <span className="w-8 shrink-0" />
                              )}
                            </div>
                          </td>

                          {/* Row Total Earnings (Auto-Sum without double counting) */}
                          <td className="py-2 px-2.5 text-right font-mono tabular-nums font-black text-xs text-[#14263F] bg-slate-100/70 min-w-[150px] whitespace-nowrap">
                            {formatINR(totalRowEarned)}
                          </td>

                          {/* Status Badge */}
                          <td className="py-1.5 px-2 text-center">
                            <Badge
                              className={`text-[9px] capitalize ${
                                r.status === 'approved'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : r.status === 'submitted'
                                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                                  : r.status === 'draft'
                                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                                  : 'bg-slate-100 text-slate-500 border-slate-200'
                              }`}
                            >
                              {r.status === 'not_entered' ? 'Pending' : r.status}
                            </Badge>
                          </td>

                          {/* Row Actions */}
                          <td className="py-1.5 px-2 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-7 px-1.5 text-[10px] text-slate-600 border-slate-200"
                                onClick={() => handleCopyFromMaster(r.employeeId)}
                                title="Copy actual master values to earned inputs"
                              >
                                <Copy className="h-3 w-3 text-blue-600" />
                              </Button>

                              <Button
                                size="sm"
                                disabled={!r.isModified}
                                onClick={() =>
                                  handleSaveEarnedEntries(
                                    r.status === 'submitted' ? 'submitted' : 'draft',
                                    r
                                  )
                                }
                                className="h-7 px-2 text-[11px] font-semibold rounded-md gap-1"
                                style={{
                                  background: r.isModified ? '#14263F' : '#E2E8F0',
                                  color: r.isModified ? '#FFFFFF' : '#94A3B8',
                                }}
                              >
                                <Save className="h-3 w-3" /> Save
                              </Button>

                              {r.status !== 'approved' && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleSaveEarnedEntries('approved', r)}
                                  className="h-7 px-1.5 text-[10px] text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                                  title="Approve this employee record"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {activeTab === 'earned_earnings' && filteredEarningsResults.length > tabEPageSize && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-slate-200 bg-slate-50/70 text-xs text-slate-600 print:hidden">
                <span>
                  Showing{' '}
                  <strong>
                    {tabEShowAll
                      ? `1–${filteredEarningsResults.length}`
                      : `${(tabEPage - 1) * tabEPageSize + 1}–${Math.min(tabEPage * tabEPageSize, filteredEarningsResults.length)}`}
                  </strong>{' '}
                  of <strong>{filteredEarningsResults.length}</strong> employees
                </span>
                <div className="flex items-center gap-2">
                  {!tabEShowAll && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        disabled={tabEPage <= 1}
                        onClick={() => setTabEPage((p) => Math.max(1, p - 1))}
                      >
                        Previous
                      </Button>
                      <span className="font-mono text-[11px]">
                        Page {tabEPage} / {Math.ceil(filteredEarningsResults.length / tabEPageSize)}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        disabled={tabEPage >= Math.ceil(filteredEarningsResults.length / tabEPageSize)}
                        onClick={() =>
                          setTabEPage((p) =>
                            Math.min(Math.ceil(filteredEarningsResults.length / tabEPageSize), p + 1)
                          )
                        }
                      >
                        Next
                      </Button>
                    </>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2.5 text-xs text-[#14263F]"
                    onClick={() => {
                      setTabEShowAll((v) => !v);
                      setTabEPage(1);
                    }}
                  >
                    {tabEShowAll ? 'Paginate (50/page)' : `Show All (${filteredEarningsResults.length})`}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </TabsContent>

        {/* ══════════════════════════════════════════════════════════════
            TAB E: MONTHLY EARNINGS RESULTS (ACTUAL VS ENTERED EARNED)
        ══════════════════════════════════════════════════════════════ */}
        <TabsContent value="earned_earnings" className="pt-4 space-y-4">
          {/* Controls Bar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs print:hidden">
            <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
              {/* Month Picker */}
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5 whitespace-nowrap">
                  <Calendar className="h-3.5 w-3.5 text-[#C5A46D]" />
                  Period:
                </span>
                <Input
                  type="month"
                  className="h-9 text-xs w-36 font-mono border-slate-200 bg-white rounded-lg"
                  value={selectedMonth}
                  onChange={(e) => handleMonthChange(e.target.value)}
                />
              </div>

              {/* Work Calendar & Weekly Off Pill */}
              <div className="flex items-center gap-1.5 bg-amber-50/70 border border-amber-200/90 rounded-lg px-2.5 py-1 text-xs text-amber-950 font-medium shrink-0">
                <Calendar className="h-3.5 w-3.5 text-[#C5A46D] shrink-0" />
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span>Calendar: <strong className="font-mono">{monthCalendarMetrics.totalCalendarDays}</strong> Days</span>
                  <span>•</span>
                  <span>Weekly Offs: <strong className="font-mono">{monthCalendarMetrics.weeklyOffDays}</strong> ({monthCalendarMetrics.weeklyOffWeekdayNames.join(', ')})</span>
                  <span>•</span>
                  <span>Sched. W.Days: <strong className="font-mono text-indigo-900 font-bold">{monthCalendarMetrics.scheduledWorkingDays}</strong></span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setCalendarConfigModalOpen(true)}
                  className="h-6 px-1.5 text-[10px] text-amber-900 hover:bg-amber-100 font-semibold rounded ml-1"
                  title="Configure Weekly Off Calendar for this month"
                >
                  <Sliders className="h-3 w-3 mr-0.5" /> Config
                </Button>
              </div>

              {/* Department Filter */}
              <div className="w-36 shrink-0">
                <Select value={selectedDepartment} onValueChange={setSelectedDepartment}>
                  <SelectTrigger className="h-9 text-xs border-slate-200 bg-white">
                    <SelectValue placeholder="Department" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Depts</SelectItem>
                    {availableDepartments.map((dept) => (
                      <SelectItem key={dept} value={dept}>
                        {dept}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Designation Filter */}
              <div className="w-36 shrink-0">
                <Select value={selectedDesignation} onValueChange={setSelectedDesignation}>
                  <SelectTrigger className="h-9 text-xs border-slate-200 bg-white">
                    <SelectValue placeholder="Designation" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Roles</SelectItem>
                    {availableDesignations.map((desig) => (
                      <SelectItem key={desig} value={desig}>
                        {desig}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Search */}
              <div className="relative flex-1 max-w-sm min-w-[180px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
                <Input
                  type="text"
                  placeholder="Search employee / code..."
                  className="pl-9 h-9 text-xs border-slate-200 bg-white rounded-lg w-full"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
              <Button
                variant="outline"
                size="sm"
                className="h-9 text-xs font-medium rounded-lg gap-1.5 border-slate-200 bg-white hover:bg-slate-50 text-slate-700 shadow-xs"
                onClick={handleExportEarningsReport}
              >
                <Download className="h-3.5 w-3.5 text-emerald-600" />
                Export Ledger Excel
              </Button>

              <Button
                variant="outline"
                size="sm"
                className="h-9 text-xs font-medium rounded-lg gap-1.5 border-slate-200 bg-white hover:bg-slate-50 text-slate-700 shadow-xs"
                onClick={() => window.print()}
                title="Print or save as PDF"
              >
                <Printer className="h-3.5 w-3.5 text-slate-600" />
                Print View
              </Button>

              <Button
                size="sm"
                className="h-9 text-xs font-semibold rounded-lg gap-1.5 shadow-xs text-white"
                style={{ background: '#14263F' }}
                onClick={() => setActiveTab('monthly_inputs')}
              >
                <Edit className="h-3.5 w-3.5 text-[#C5A46D]" />
                Edit Inputs
              </Button>
            </div>
          </div>

          {/* 4 Summary KPI Cards */}
          {(() => {
            const showKpiSkeleton =
              (loading || earningsLoading) &&
              earningsResults.length === 0 &&
              displayEarningsSummary.totalActual === 0;
            return (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 print:grid-cols-4">
                <Card className="rounded-xl border border-slate-200 shadow-sm bg-white">
                  <CardContent className="p-4 flex flex-col justify-between">
                    <span className="text-[11px] font-semibold text-slate-500">1. Total Actual Salary (Master)</span>
                    <div className="mt-2">
                      {showKpiSkeleton ? (
                        <span className="inline-block h-7 w-28 rounded bg-slate-200 animate-pulse" />
                      ) : (
                        <span className="text-xl font-extrabold text-slate-800">{formatINR(displayEarningsSummary.totalActual)}</span>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400 mt-1">Fixed Contractual Baseline</span>
                  </CardContent>
                </Card>

                <Card className="rounded-xl border border-slate-200 shadow-sm bg-white">
                  <CardContent className="p-4 flex flex-col justify-between">
                    <span className="text-[11px] font-semibold text-slate-500">2. Total Earned Salary (Entered)</span>
                    <div className="mt-2">
                      {showKpiSkeleton ? (
                        <span className="inline-block h-7 w-28 rounded bg-slate-200 animate-pulse" />
                      ) : (
                        <span className="text-xl font-extrabold text-[#14263F]">{formatINR(displayEarningsSummary.totalEarned)}</span>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400 mt-1">Sum of 5 Monthly Earned Components</span>
                  </CardContent>
                </Card>

                <Card className="rounded-xl border border-slate-200 shadow-sm bg-white">
                  <CardContent className="p-4 flex flex-col justify-between">
                    <span className="text-[11px] font-semibold text-slate-500">3. Total Additional Earnings</span>
                    <div className="mt-2">
                      {showKpiSkeleton ? (
                        <span className="inline-block h-7 w-28 rounded bg-slate-200 animate-pulse" />
                      ) : (
                        <span className="text-xl font-extrabold text-[#C5A46D]">{formatINR(displayEarningsSummary.totalAdditional)}</span>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-400 mt-1">Bonus 8.33% + Incentives + Att. Bonus</span>
                  </CardContent>
                </Card>

                <Card className="rounded-xl border border-slate-200 shadow-sm bg-[#14263F] text-white">
                  <CardContent className="p-4 flex flex-col justify-between">
                    <span className="text-[11px] font-semibold text-slate-300">4. Grand Total Earned Earnings</span>
                    <div className="mt-2">
                      {showKpiSkeleton ? (
                        <span className="inline-block h-8 w-32 rounded bg-white/20 animate-pulse" />
                      ) : (
                        <span className="text-2xl font-black text-[#C5A46D] font-mono">{formatINR(displayEarningsSummary.totalEarnings)}</span>
                      )}
                    </div>
                    <span className="text-[10px] text-slate-300 mt-1">Total Gross Payable for {selectedMonth}</span>
                  </CardContent>
                </Card>
              </div>
            );
          })()}

          {/* Print-only Document Header */}
          <div className="hidden print:block mb-4 border-b-2 border-[#14263F] pb-3">
            <div className="flex justify-between items-start">
              <div>
                <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">
                  Gowtham Enterprises &bull; Facility &amp; Manpower Payroll Management
                </div>
                <h1 className="text-xl font-black text-[#14263F] tracking-tight uppercase">
                  Monthly Earnings Results Register
                </h1>
                <div className="text-xs font-semibold text-slate-700 mt-1">
                  {selectedClientName} &bull; Payroll Period: {formatPeriodMonthDisplay(selectedMonth)}
                </div>
              </div>
              <div className="text-right text-[10px] text-slate-600 space-y-0.5">
                <div>
                  <strong>Generated:</strong>{' '}
                  {new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}{' '}
                  {new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                </div>
                <div>
                  <strong>Total Employees:</strong> {filteredEarningsResults.length}
                </div>
                <div>
                  <strong>Document Type:</strong> Official Monthly Earnings Statement (A4 Landscape)
                </div>
              </div>
            </div>
          </div>

          {/* Consolidated Side-by-Side Ledger Table */}
          <div className="border rounded-xl overflow-hidden bg-white shadow-sm border-slate-200 print:border-none print:shadow-none print:rounded-none">
            <div className="overflow-x-auto">
              <table className="w-full text-xs print:text-[8pt] border-collapse">
                <thead>
                  <tr className="border-b text-[10px] uppercase font-bold tracking-wider">
                    <th colSpan={3} className="py-1.5 px-3 text-left bg-slate-100 text-slate-700">
                      EMPLOYEE IDENTITY
                    </th>
                    <th colSpan={4 + (tabEVisibleCodes.has('hra') ? 1 : 0) + (tabEVisibleCodes.has('variable_transport') ? 1 : 0) + (tabEVisibleCodes.has('washing_allowance') ? 1 : 0) + (tabEVisibleCodes.has('other_allowance') ? 1 : 0) + (tabEVisibleCodes.has('el_wages') ? 1 : 0) + (tabEVisibleCodes.has('conveyance') ? 1 : 0)} className="py-1.5 px-3 text-center bg-slate-200/70 text-slate-700">
                      1. ACTUAL FIXED SALARY MASTER (TAB B)
                    </th>
                    <th colSpan={2} className="py-1.5 px-3 text-center bg-amber-100/80 text-amber-950 font-bold border-x border-amber-300">
                      2. CALCULATION REFERENCE INPUTS
                    </th>
                    <th colSpan={12} className="py-1.5 px-3 text-center bg-indigo-50 text-indigo-950 font-bold">
                      3. EMPLOYEE ATTENDANCE & MONTHLY INPUTS
                    </th>
                    <th colSpan={11 + (tabEVisibleCodes.has('hra') ? 1 : 0) + (tabEVisibleCodes.has('variable_transport') ? 1 : 0) + (tabEVisibleCodes.has('washing_allowance') ? 1 : 0) + (tabEVisibleCodes.has('other_allowance') ? 1 : 0) + (tabEVisibleCodes.has('el_wages') ? 1 : 0) + (tabEVisibleCodes.has('conveyance') ? 1 : 0)} className="py-1.5 px-3 text-center bg-blue-100/70 text-[#14263F]">
                      4. MONTHLY EARNINGS RESULTS
                    </th>
                  </tr>

                  <tr className="border-b bg-slate-50 border-slate-200 text-slate-700 font-semibold print:bg-slate-100">
                    {/* SECTION 1 – EMPLOYEE IDENTITY */}
                    {/* 1. S.NO */}
                    <th
                      className="py-2.5 px-2 text-center sticky left-0 bg-slate-50 z-10 w-12 cursor-pointer hover:bg-slate-100 transition-colors print:static"
                      onClick={() => handleTabESort('sNo')}
                      title="Sequential Serial Number (recalculates on filter/sort)"
                    >
                      <div className="flex items-center justify-center gap-1">
                        <span>S.NO</span>
                      </div>
                    </th>

                    {/* 2. ERP ID */}
                    <th
                      className="py-2.5 px-2 text-left sticky left-12 bg-slate-50 z-10 min-w-[75px] cursor-pointer hover:bg-slate-100 transition-colors print:static"
                      onClick={() => handleTabESort('employeeCode')}
                      title="Permanent ERP Employee ID"
                    >
                      <div className="flex items-center gap-1">
                        <span>ERP ID</span>
                        {tabESortField === 'employeeCode' &&
                          (tabESortOrder === 'asc' ? (
                            <ArrowUp className="h-3 w-3 text-slate-700" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-slate-700" />
                          ))}
                      </div>
                    </th>

                    {/* 3. Employee Name */}
                    <th
                      className="py-2.5 px-2 text-left sticky left-[125px] bg-slate-50 z-10 min-w-[140px] cursor-pointer hover:bg-slate-100 transition-colors print:static"
                      onClick={() => handleTabESort('employeeName')}
                    >
                      <div className="flex items-center gap-1">
                        <span>Employee Name</span>
                        {tabESortField === 'employeeName' &&
                          (tabESortOrder === 'asc' ? (
                            <ArrowUp className="h-3 w-3 text-slate-700" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-slate-700" />
                          ))}
                      </div>
                    </th>

                    {/* SECTION 2 – ACTUAL FIXED SALARY MASTER (TAB B) */}
                    <th className="py-2.5 px-2 text-right bg-slate-100/50 text-slate-600">Act. Basic</th>
                    <th className="py-2.5 px-2 text-right bg-slate-100/50 text-slate-600">Act. DA</th>
                    <th className="py-2.5 px-2 text-right bg-indigo-50/40 text-indigo-950 font-bold" title="Auto Calculated Reference Subtotal (Basic + DA)">
                      Basic + DA
                    </th>
                    {tabEVisibleCodes.has('hra') && (
                      <th className="py-2.5 px-2 text-right bg-slate-100/50 text-slate-600">Act. HRA</th>
                    )}
                    {tabEVisibleCodes.has('variable_transport') && (
                      <th className="py-2.5 px-2 text-right bg-slate-100/50 text-slate-600">Act. Var. Trans.</th>
                    )}
                    {tabEVisibleCodes.has('washing_allowance') && (
                      <th className="py-2.5 px-2 text-right bg-slate-100/50 text-slate-600">Act. Washing</th>
                    )}
                    {tabEVisibleCodes.has('other_allowance') && (
                      <th className="py-2.5 px-2 text-right bg-slate-100/50 text-slate-600">Act. Other</th>
                    )}
                    {tabEVisibleCodes.has('el_wages') && (
                      <th className="py-2.5 px-2 text-right bg-slate-100/50 text-slate-600">Act. EL</th>
                    )}
                    {tabEVisibleCodes.has('conveyance') && (
                      <th className="py-2.5 px-2 text-right bg-slate-100/50 text-slate-600">Act. Conv.</th>
                    )}
                    <th className="py-2.5 px-2 text-right bg-slate-200/50 text-slate-800 font-bold">Total Act.</th>

                    {/* SECTION 3 – CALCULATION REFERENCE INPUTS */}
                    <th className="py-2.5 px-2 text-right bg-amber-50/70 text-amber-950 font-bold border-l border-amber-200" title="Rate Per Day (₹) fetched from Tab B (read-only reference)">
                      Rate/Day
                    </th>
                    <th className="py-2.5 px-2 text-right bg-blue-50/70 text-blue-950 font-bold border-l border-blue-200" title="Incentive Rate Per Hour (₹) fetched from Tab B (read-only reference)">
                      Inc. Rate/Hr
                    </th>

                    {/* SECTION 4 – EMPLOYEE ATTENDANCE & MONTHLY INPUTS */}
                    <th className="py-2.5 px-1.5 text-center min-w-[55px] border-l border-slate-200" title="Total Calendar Days in Month">Calendar Days</th>
                    <th className="py-2.5 px-1.5 text-center min-w-[55px] bg-slate-100/60 text-slate-700 font-semibold" title="Scheduled Weekly Off Days in month based on work calendar">Sched. WO</th>
                    <th className="py-2.5 px-1.5 text-center min-w-[65px] bg-indigo-50/60 text-indigo-950 font-bold" title="Scheduled Working Days = Calendar Days − Weekly Off Days">Sched. W.Days</th>
                    <th className="py-2.5 px-1.5 text-center min-w-[50px]" title="Total Working Days">W.Days</th>
                    <th className="py-2.5 px-1.5 text-center min-w-[40px] text-emerald-800" title="Present Days (P)">P</th>
                    <th className="py-2.5 px-1.5 text-center min-w-[40px] text-purple-800" title="Public Holidays (PH)">PH</th>
                    <th className="py-2.5 px-1.5 text-center min-w-[40px] text-rose-800" title="Absent Days (A)">A</th>
                    <th className="py-2.5 px-1.5 text-center min-w-[40px] text-slate-600" title="Weekly Off (WO)">WO</th>
                    <th className="py-2.5 px-1.5 text-center min-w-[40px] text-amber-800" title="Half Days (HD)">HD</th>
                    <th className="py-2.5 px-2 text-center min-w-[65px] bg-indigo-50/80 text-indigo-950 font-bold" title="Payable Days = P + PH + (HD*0.5)">
                      Pay Days
                    </th>
                    <th className="py-2.5 px-2 text-center min-w-[60px] text-slate-700 font-semibold" title="Overtime Hours (from Attendance)">
                      OT Hours
                    </th>
                    <th className="py-2.5 px-2 text-center min-w-[65px] bg-amber-50/50 text-amber-950 font-bold" title="Incentive Hours (Operational Input for Incentive Calculation)">
                      Inc. Hours
                    </th>

                    {/* SECTION 5 – MONTHLY EARNINGS RESULTS */}
                    <th className="py-2.5 px-2 text-right bg-blue-50/50 text-[#14263F] font-bold">Earn. Basic</th>
                    <th className="py-2.5 px-2 text-right bg-blue-50/50 text-[#14263F] font-bold">Earn. DA</th>
                    <th className="py-2.5 px-2 text-right bg-indigo-50/60 text-indigo-950 font-extrabold" title="Auto Calculated Reference Subtotal (Basic + DA)">
                      Basic + DA
                    </th>
                    {tabEVisibleCodes.has('hra') && (
                      <th className="py-2.5 px-2 text-right bg-blue-50/50 text-[#14263F] font-bold">Earn. HRA</th>
                    )}
                    {tabEVisibleCodes.has('variable_transport') && (
                      <th className="py-2.5 px-2 text-right bg-blue-50/50 text-[#14263F] font-bold">Earn. Var. Trans.</th>
                    )}
                    {tabEVisibleCodes.has('washing_allowance') && (
                      <th className="py-2.5 px-2 text-right bg-blue-50/50 text-[#14263F] font-bold">Earn. Washing</th>
                    )}
                    {tabEVisibleCodes.has('other_allowance') && (
                      <th className="py-2.5 px-2 text-right bg-blue-50/50 text-[#14263F] font-bold">Earn. Other</th>
                    )}
                    {tabEVisibleCodes.has('el_wages') && (
                      <th className="py-2.5 px-2 text-right bg-blue-50/50 text-[#14263F] font-bold">Earn. EL</th>
                    )}
                    {tabEVisibleCodes.has('conveyance') && (
                      <th className="py-2.5 px-2 text-right bg-blue-50/50 text-[#14263F] font-bold">Earn. Conv.</th>
                    )}
                    <th className="py-2.5 px-2 text-right bg-blue-100/60 text-[#14263F] font-black">Total Earn.</th>

                    {/* Additional Group */}
                    <th className="py-2.5 px-2 text-right bg-amber-50/50 text-amber-800">Att. Bonus</th>
                    <th className="py-2.5 px-2 text-right bg-amber-50/50 text-amber-800">Incentive</th>
                    <th className="py-2.5 px-2 text-right bg-amber-50/50 text-amber-800">Bonus 8.33%</th>
                    <th className="py-2.5 px-2 text-right bg-amber-100/50 text-amber-900 font-bold">Total Addl.</th>

                    {/* Total & Action */}
                    <th className="py-2.5 px-3 text-right bg-[#14263F] text-white font-black text-xs">
                      Grand Total (₹)
                    </th>
                    <th className="py-2.5 px-2 text-center bg-slate-100 min-w-[70px]">Status</th>
                    <th className="py-2.5 px-2 text-center bg-slate-100 min-w-[60px] print:hidden">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEarningsResults.length === 0 ? (
                    <tr>
                      <td colSpan={38} className="py-12 text-center text-slate-400">
                        {loading || earningsLoading
                          ? 'Loading monthly earnings results…'
                          : 'No employees found matching filter criteria. Enter monthly earned salary in Tab D.'}
                      </td>
                    </tr>
                  ) : (
                    (tabEShowAll
                      ? filteredEarningsResults
                      : filteredEarningsResults.slice((tabEPage - 1) * tabEPageSize, tabEPage * tabEPageSize)
                    ).map((r, idx) => {
                      const rowSerial = (tabEShowAll ? 0 : (tabEPage - 1) * tabEPageSize) + idx + 1;
                      return (
                        <tr
                          key={r.employeeId}
                          className="hover:bg-slate-50 transition-colors group cursor-pointer"
                          onClick={() => {
                            setSelectedBreakdownResult(r);
                            setBreakdownModalOpen(true);
                          }}
                        >
                          {/* SECTION 1 – EMPLOYEE IDENTITY */}
                          {/* 1. S.NO */}
                          <td className="py-2.5 px-2 text-center font-mono font-medium text-slate-500 sticky left-0 bg-white group-hover:bg-slate-50 print:static">
                            {rowSerial}
                          </td>

                          {/* 2. ERP ID */}
                          <td className="py-2.5 px-2 font-mono font-bold text-slate-800 sticky left-12 bg-white group-hover:bg-slate-50 print:static whitespace-nowrap">
                            {r.employeeCode}
                          </td>

                          {/* 3. Employee Name & Dept */}
                          <td className="py-2.5 px-2 font-medium text-slate-900 sticky left-[125px] bg-white group-hover:bg-slate-50 print:static whitespace-nowrap">
                            <div className="font-semibold text-slate-900">{r.employeeName}</div>
                            <span className="text-[10px] text-slate-400">
                              {r.designation} • {r.department}
                            </span>
                          </td>

                          {/* SECTION 2 – ACTUAL FIXED SALARY MASTER (TAB B) */}
                          {/* 4. Act. Basic */}
                          <td className="py-2.5 px-2 text-right font-mono bg-slate-50/40 text-slate-600">
                            {formatINR(r.actualBasic)}
                          </td>
                          {/* 5. Act. DA */}
                          <td className="py-2.5 px-2 text-right font-mono bg-slate-50/40 text-slate-600">
                            {formatINR(r.actualDa)}
                          </td>
                          {/* 6. Basic + DA (Auto Calculated Subtotal) */}
                          <td className="py-2.5 px-2 text-right font-mono bg-indigo-50/30 text-indigo-950 font-bold">
                            {formatINR(r.actualBasicPlusDa || r.actualBasic + r.actualDa)}
                          </td>
                          {/* 7. Act. HRA */}
                          {tabEVisibleCodes.has('hra') && (
                            <td className="py-2.5 px-2 text-right font-mono bg-slate-50/40 text-slate-600">
                              {(r.configuredComponents ? r.configuredComponents.includes('hra') : r.actualHra > 0) ? formatINR(r.actualHra) : '—'}
                            </td>
                          )}
                          {/* 7b. Act. Variable Transport */}
                          {tabEVisibleCodes.has('variable_transport') && (
                            <td className="py-2.5 px-2 text-right font-mono bg-slate-50/40 text-slate-600">
                              {(r.configuredComponents ? r.configuredComponents.includes('variable_transport') : (r.actualVariableTransport || 0) > 0) ? formatINR(r.actualVariableTransport || 0) : '—'}
                            </td>
                          )}
                          {/* 7c. Act. Washing Allowance */}
                          {tabEVisibleCodes.has('washing_allowance') && (
                            <td className="py-2.5 px-2 text-right font-mono bg-slate-50/40 text-slate-600">
                              {(r.configuredComponents ? r.configuredComponents.includes('washing_allowance') : (r.actualWashingAllowance || 0) > 0) ? formatINR(r.actualWashingAllowance || 0) : '—'}
                            </td>
                          )}
                          {/* 8. Act. Other Allowance */}
                          {tabEVisibleCodes.has('other_allowance') && (
                            <td className="py-2.5 px-2 text-right font-mono bg-slate-50/40 text-slate-600">
                              {(r.configuredComponents ? r.configuredComponents.includes('other_allowance') : r.actualOtherAllowance > 0) ? formatINR(r.actualOtherAllowance) : '—'}
                            </td>
                          )}
                          {/* 9. Act. EL Wages */}
                          {tabEVisibleCodes.has('el_wages') && (
                            <td className="py-2.5 px-2 text-right font-mono bg-slate-50/40 text-slate-600">
                              {(r.configuredComponents ? r.configuredComponents.includes('el_wages') : r.actualElWages > 0) ? formatINR(r.actualElWages) : '—'}
                            </td>
                          )}
                          {/* 9b. Act. Conveyance */}
                          {tabEVisibleCodes.has('conveyance') && (
                            <td className="py-2.5 px-2 text-right font-mono bg-slate-50/40 text-slate-600">
                              {(r.configuredComponents ? r.configuredComponents.includes('conveyance') : (r.actualConveyance || 0) > 0) ? formatINR(r.actualConveyance || 0) : '—'}
                            </td>
                          )}
                          {/* 10. Total Actual */}
                          <td className="py-2.5 px-2 text-right font-mono font-bold text-slate-800 bg-slate-100/40">
                            {formatINR(r.totalActualEarnings)}
                          </td>

                          {/* SECTION 3 – CALCULATION REFERENCE INPUTS */}
                          {/* Rate Per Day */}
                          <td className="py-2.5 px-2 text-right font-mono font-bold text-amber-950 bg-amber-50/50 border-l border-amber-200/80">
                            {formatINR(r.ratePerDay || 0)}
                          </td>

                          {/* Incentive Rate Per Hour */}
                          <td className="py-2.5 px-2 text-right font-mono font-bold text-blue-950 bg-blue-50/50 border-l border-blue-200/80">
                            {formatINR(r.incentiveRatePerHour || 0)}
                          </td>

                          {/* SECTION 4 – EMPLOYEE ATTENDANCE & MONTHLY INPUTS */}
                          {/* 11. Calendar Days */}
                          <td className="py-2.5 px-1.5 text-center font-mono text-slate-500 border-l border-slate-200">
                            {r.totalCalendarDays || r.periodDays || calendarDaysInPeriod}
                          </td>

                          {/* Scheduled Weekly Offs */}
                          <td className="py-2.5 px-1.5 text-center font-mono text-slate-700 font-semibold bg-slate-50/50" title="Configured Weekly Off Days in month">
                            {r.scheduledWeeklyOffDays !== undefined ? r.scheduledWeeklyOffDays : monthCalendarMetrics.weeklyOffDays}
                          </td>

                          {/* Scheduled Working Days */}
                          <td className="py-2.5 px-1.5 text-center font-mono font-bold text-indigo-900 bg-indigo-50/30" title="Scheduled Working Days = Calendar Days − Weekly Off Days">
                            {r.scheduledWorkingDays !== undefined ? r.scheduledWorkingDays : monthCalendarMetrics.scheduledWorkingDays}
                          </td>

                          {/* 12. Working Days */}
                          <td className="py-2.5 px-1.5 text-center font-mono text-slate-700 font-semibold">
                            {r.workingDays}
                          </td>

                          {/* 13. Present Days (P) */}
                          <td className="py-2.5 px-1.5 text-center font-mono text-emerald-700 font-bold">
                            {r.presentDays}
                          </td>

                          {/* 14. Public Holidays (PH) */}
                          <td className="py-2.5 px-1.5 text-center font-mono text-purple-700 font-bold">
                            {r.publicHolidays || 0}
                          </td>

                          {/* 15. Absent Days (A) */}
                          <td className="py-2.5 px-1.5 text-center font-mono text-rose-600 font-medium">
                            {r.absentDays || 0}
                          </td>

                          {/* 16. Weekly Off (WO) */}
                          <td className="py-2.5 px-1.5 text-center font-mono text-slate-500">
                            {r.weeklyOffs || 0}
                          </td>

                          {/* 17. Half Days (HD) */}
                          <td className="py-2.5 px-1.5 text-center font-mono text-amber-600 font-medium">
                            {r.halfDays || 0}
                          </td>

                          {/* 18. Pay Days */}
                          <td className="py-2.5 px-2 text-center font-mono">
                            <Badge className="bg-indigo-50 text-indigo-950 border-indigo-200 font-black text-[11px] px-2 py-0.5">
                              {r.payableDays !== undefined ? r.payableDays : r.eligiblePaidDays}
                            </Badge>
                          </td>

                          {/* 19. OT Hours */}
                          <td className="py-2.5 px-2 text-center font-mono text-slate-700">
                            {formatOtHours(r.otHours, r.hasAttendance)}
                          </td>

                          {/* Incentive Hours */}
                          <td className="py-2.5 px-2 text-center font-mono font-semibold text-amber-900 bg-amber-50/30">
                            {r.incentiveHours ? r.incentiveHours : (r.otHours > 0 ? r.otHours : '—')}
                          </td>

                          {/* SECTION 4 – MONTHLY EARNINGS */}
                          {/* 20. Earned Basic */}
                          <td className="py-2.5 px-2 text-right font-mono font-semibold text-[#14263F] bg-blue-50/20">
                            {r.hasEarnedRecord || r.earnedBasic > 0 ? formatINR(r.earnedBasic) : '—'}
                          </td>
                          {/* 21. Earned DA */}
                          <td className="py-2.5 px-2 text-right font-mono font-semibold text-[#14263F] bg-blue-50/20">
                            {r.hasEarnedRecord || r.earnedDa > 0 ? formatINR(r.earnedDa) : '—'}
                          </td>
                          {/* 22. Earned Basic + DA (Auto Calculated Subtotal) */}
                          <td className="py-2.5 px-2 text-right font-mono font-extrabold text-indigo-950 bg-indigo-50/50">
                            {r.hasEarnedRecord || (r.earnedBasic + r.earnedDa) > 0 ? formatINR(r.earnedBasicPlusDa || r.earnedBasic + r.earnedDa) : '—'}
                          </td>
                          {/* 23. Earned HRA */}
                          {tabEVisibleCodes.has('hra') && (
                            <td className="py-2.5 px-2 text-right font-mono font-semibold text-[#14263F] bg-blue-50/20">
                              {(r.configuredComponents ? r.configuredComponents.includes('hra') : r.earnedHra > 0) && (r.hasEarnedRecord || r.earnedHra > 0) ? formatINR(r.earnedHra) : '—'}
                            </td>
                          )}
                          {/* 23b. Earned Variable Transport */}
                          {tabEVisibleCodes.has('variable_transport') && (
                            <td className="py-2.5 px-2 text-right font-mono font-semibold text-[#14263F] bg-blue-50/20">
                              {(r.configuredComponents ? r.configuredComponents.includes('variable_transport') : (r.earnedVariableTransport || 0) > 0) && (r.hasEarnedRecord || (r.earnedVariableTransport || 0) > 0) ? formatINR(r.earnedVariableTransport || 0) : '—'}
                            </td>
                          )}
                          {/* 23c. Earned Washing Allowance */}
                          {tabEVisibleCodes.has('washing_allowance') && (
                            <td className="py-2.5 px-2 text-right font-mono font-semibold text-[#14263F] bg-blue-50/20">
                              {(r.configuredComponents ? r.configuredComponents.includes('washing_allowance') : (r.earnedWashingAllowance || 0) > 0) && (r.hasEarnedRecord || (r.earnedWashingAllowance || 0) > 0) ? formatINR(r.earnedWashingAllowance || 0) : '—'}
                            </td>
                          )}
                          {/* 24. Earned Other Allowance */}
                          {tabEVisibleCodes.has('other_allowance') && (
                            <td className="py-2.5 px-2 text-right font-mono font-semibold text-[#14263F] bg-blue-50/20">
                              {(r.configuredComponents ? r.configuredComponents.includes('other_allowance') : r.earnedOtherAllowance > 0) && (r.hasEarnedRecord || r.earnedOtherAllowance > 0) ? formatINR(r.earnedOtherAllowance) : '—'}
                            </td>
                          )}
                          {/* 25. Earned EL Wages */}
                          {tabEVisibleCodes.has('el_wages') && (
                            <td className="py-2.5 px-2 text-right font-mono font-semibold text-[#14263F] bg-blue-50/20">
                              {(r.configuredComponents ? r.configuredComponents.includes('el_wages') : r.earnedElWages > 0) && (r.hasEarnedRecord || r.earnedElWages > 0) ? formatINR(r.earnedElWages) : '—'}
                            </td>
                          )}
                          {/* 25b. Earned Conveyance */}
                          {tabEVisibleCodes.has('conveyance') && (
                            <td className="py-2.5 px-2 text-right font-mono font-semibold text-[#14263F] bg-blue-50/20">
                              {(r.configuredComponents ? r.configuredComponents.includes('conveyance') : (r.earnedConveyance || 0) > 0) && (r.hasEarnedRecord || (r.earnedConveyance || 0) > 0) ? formatINR(r.earnedConveyance || 0) : '—'}
                            </td>
                          )}
                          {/* 26. Total Earned */}
                          <td className="py-2.5 px-2 text-right font-mono font-black text-[#14263F] bg-blue-100/40">
                            {r.hasEarnedRecord || r.totalEarnedSalary > 0 ? formatINR(r.totalEarnedSalary) : '—'}
                          </td>

                          {/* 27. Attendance Bonus */}
                          <td className="py-2.5 px-2 text-right font-mono text-amber-700 bg-amber-50/20">
                            {r.attendanceBonus > 0 ? formatINR(r.attendanceBonus) : '—'}
                          </td>
                          {/* 28. Incentive */}
                          <td className="py-2.5 px-2 text-right font-mono text-amber-700 bg-amber-50/20">
                            {r.incentiveEarnings > 0 ? formatINR(r.incentiveEarnings) : '—'}
                          </td>
                          {/* 29. Bonus 8.33% */}
                          <td className="py-2.5 px-2 text-right font-mono text-amber-700 bg-amber-50/20">
                            {r.bonus > 0 ? formatINR(r.bonus) : '—'}
                          </td>
                          {/* 30. Total Additional */}
                          <td className="py-2.5 px-2 text-right font-mono font-bold text-amber-900 bg-amber-100/30">
                            {r.totalAdditionalEarnings > 0 ? formatINR(r.totalAdditionalEarnings) : '—'}
                          </td>

                          {/* 31. Grand Total */}
                          <td className="py-2.5 px-3 text-right font-mono font-extrabold text-[#14263F] bg-slate-100 text-sm">
                            {r.hasEarnedRecord || r.totalEarnings > 0 ? formatINR(r.totalEarnings) : '—'}
                          </td>

                          {/* 32. Status */}
                          <td className="py-2.5 px-2 text-center">
                            <Badge
                              className={`text-[9px] capitalize ${
                                r.status === 'approved'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : r.status === 'submitted'
                                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                                  : r.status === 'draft'
                                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                                  : 'bg-slate-100 text-slate-500 border-slate-200'
                              }`}
                            >
                              {r.status || 'Pending'}
                            </Badge>
                          </td>

                          {/* 33. Action Details */}
                          <td className="py-2.5 px-2 text-center print:hidden" onClick={(e) => e.stopPropagation()}>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-6 px-2 text-[10px] gap-1 border-slate-200 text-[#14263F] hover:bg-slate-100 shadow-none"
                              onClick={() => {
                                setSelectedBreakdownResult(r);
                                setBreakdownModalOpen(true);
                              }}
                            >
                              <Eye className="h-3 w-3 text-[#C5A46D]" /> View
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {filteredEarningsResults.length > 0 && (
                  <tfoot className="bg-slate-100 border-t-2 border-slate-300 font-bold text-xs">
                    <tr>
                      <td colSpan={21 + (tabEVisibleCodes.has('hra') ? 1 : 0) + (tabEVisibleCodes.has('variable_transport') ? 1 : 0) + (tabEVisibleCodes.has('washing_allowance') ? 1 : 0) + (tabEVisibleCodes.has('other_allowance') ? 1 : 0) + (tabEVisibleCodes.has('el_wages') ? 1 : 0) + (tabEVisibleCodes.has('conveyance') ? 1 : 0)} className="py-2.5 px-3 text-right text-[#14263F] uppercase tracking-wide">
                        TOTALS ({filteredEarningsResults.length} Employees)
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-[#14263F]">
                        {formatINR(Math.round(filteredEarningsResults.reduce((s, r) => s + (r.earnedBasic || 0), 0)))}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-[#14263F]">
                        {formatINR(Math.round(filteredEarningsResults.reduce((s, r) => s + (r.earnedDa || 0), 0)))}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-indigo-950">
                        {formatINR(Math.round(filteredEarningsResults.reduce((s, r) => s + (r.earnedBasicPlusDa || 0), 0)))}
                      </td>
                      {tabEVisibleCodes.has('hra') && (
                        <td className="py-2.5 px-2 text-right font-mono text-[#14263F]">
                          {formatINR(Math.round(filteredEarningsResults.reduce((s, r) => s + (r.earnedHra || 0), 0)))}
                        </td>
                      )}
                      {tabEVisibleCodes.has('variable_transport') && (
                        <td className="py-2.5 px-2 text-right font-mono text-[#14263F]">
                          {formatINR(Math.round(filteredEarningsResults.reduce((s, r) => s + (r.earnedVariableTransport || 0), 0) * 100) / 100)}
                        </td>
                      )}
                      {tabEVisibleCodes.has('washing_allowance') && (
                        <td className="py-2.5 px-2 text-right font-mono text-[#14263F]">
                          {formatINR(Math.round(filteredEarningsResults.reduce((s, r) => s + (r.earnedWashingAllowance || 0), 0)))}
                        </td>
                      )}
                      {tabEVisibleCodes.has('other_allowance') && (
                        <td className="py-2.5 px-2 text-right font-mono text-[#14263F]">
                          {formatINR(Math.round(filteredEarningsResults.reduce((s, r) => s + (r.earnedOtherAllowance || 0), 0)))}
                        </td>
                      )}
                      {tabEVisibleCodes.has('el_wages') && (
                        <td className="py-2.5 px-2 text-right font-mono text-[#14263F]">
                          {formatINR(Math.round(filteredEarningsResults.reduce((s, r) => s + (r.earnedElWages || 0), 0)))}
                        </td>
                      )}
                      {tabEVisibleCodes.has('conveyance') && (
                        <td className="py-2.5 px-2 text-right font-mono text-[#14263F]">
                          {formatINR(Math.round(filteredEarningsResults.reduce((s, r) => s + (r.earnedConveyance || 0), 0)))}
                        </td>
                      )}
                      <td className="py-2.5 px-2 text-right font-mono text-[#14263F] bg-blue-100/70">
                        {formatINR(Math.round(filteredEarningsResults.reduce((s, r) => s + (r.totalEarnedSalary || 0), 0)))}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-amber-800">
                        {formatINR(Math.round(filteredEarningsResults.reduce((s, r) => s + (r.attendanceBonus || 0), 0)))}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-amber-800">
                        {formatINR(Math.round(filteredEarningsResults.reduce((s, r) => s + (r.incentiveEarnings || 0), 0)))}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-amber-900 bg-amber-100/50">
                        {formatINR(Math.round(filteredEarningsResults.reduce((s, r) => s + (r.bonus || 0), 0)))}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-amber-950 bg-amber-100/70">
                        {formatINR(Math.round(filteredEarningsResults.reduce((s, r) => s + (r.totalAdditionalEarnings || 0), 0)))}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-black text-white bg-[#14263F] text-sm">
                        {formatINR(Math.round(filteredEarningsResults.reduce((s, r) => s + (r.totalEarnings || 0), 0)))}
                      </td>
                      <td colSpan={2} className="py-2.5 px-2 bg-slate-100" />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
            {activeTab === 'earned_earnings' && filteredEarningsResults.length > tabEPageSize && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-slate-200 bg-slate-50/70 text-xs text-slate-600 print:hidden">
                <span>
                  Showing{' '}
                  <strong>
                    {tabEShowAll
                      ? `1–${filteredEarningsResults.length}`
                      : `${(tabEPage - 1) * tabEPageSize + 1}–${Math.min(tabEPage * tabEPageSize, filteredEarningsResults.length)}`}
                  </strong>{' '}
                  of <strong>{filteredEarningsResults.length}</strong> employees
                </span>
                <div className="flex items-center gap-2">
                  {!tabEShowAll && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        disabled={tabEPage <= 1}
                        onClick={() => setTabEPage((p) => Math.max(1, p - 1))}
                      >
                        Previous
                      </Button>
                      <span className="font-mono text-[11px]">
                        Page {tabEPage} / {Math.ceil(filteredEarningsResults.length / tabEPageSize)}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        disabled={tabEPage >= Math.ceil(filteredEarningsResults.length / tabEPageSize)}
                        onClick={() =>
                          setTabEPage((p) =>
                            Math.min(Math.ceil(filteredEarningsResults.length / tabEPageSize), p + 1)
                          )
                        }
                      >
                        Next
                      </Button>
                    </>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2.5 text-xs text-[#14263F]"
                    onClick={() => {
                      setTabEShowAll((v) => !v);
                      setTabEPage(1);
                    }}
                  >
                    {tabEShowAll ? 'Paginate (50/page)' : `Show All (${filteredEarningsResults.length})`}
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Print-only Document Footer */}
          <div className="hidden print:flex justify-between items-center text-[9px] text-slate-500 pt-3 border-t border-slate-300 mt-4">
            <div>
              Gowtham Enterprises Payroll ERP &bull; Confidential &bull; For Authorized Management Use Only
            </div>
            <div>
              Generated: {new Date().toLocaleDateString('en-IN')} &bull; MONTHLY EARNINGS RESULTS
            </div>
          </div>
        </TabsContent>

        {/* ══════════════════════════════════════════════════════════════
            TAB F: SALARY REVISION HISTORY (AUDIT TRAIL)
        ══════════════════════════════════════════════════════════════ */}
        <TabsContent value="revisions" className="pt-4 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b pb-3 border-slate-200">
              <div>
                <h3 className="text-sm font-bold text-[#14263F]">Historical Salary Revisions Audit Trail</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Immutable record of every salary revision, preserving previous component breakdowns and reasons.
                </p>
              </div>
              <Badge className="bg-[#14263F] text-white text-xs">Full Audit Log</Badge>
            </div>

            <div className="border rounded-xl overflow-hidden bg-white border-slate-200">
              <table className="w-full text-xs">
                <thead className="border-b bg-slate-50 border-slate-200 text-slate-600 font-semibold">
                  <tr>
                    <th className="py-3 px-3 text-left">ERP ID</th>
                    <th className="py-3 px-3 text-left">Employee Name</th>
                    <th className="py-3 px-3 text-left">Client Company</th>
                    <th className="py-3 px-3 text-center">Revision #</th>
                    <th className="py-3 px-3 text-left">Effective Date</th>
                    <th className="py-3 px-3 text-right">Previous Gross (₹)</th>
                    <th className="py-3 px-3 text-right font-bold text-[#14263F]">New Gross (₹)</th>
                    <th className="py-3 px-3 text-right">Hike Amount</th>
                    <th className="py-3 px-3 text-left">Reason</th>
                    <th className="py-3 px-3 text-left">Modified By</th>
                    <th className="py-3 px-3 text-left">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {revisions.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-12 text-center text-slate-400">
                        No historical revisions recorded yet.
                      </td>
                    </tr>
                  ) : (
                    revisions.map((rev) => {
                      const prev = rev.previous_gross_paise / 100;
                      const next = rev.new_gross_paise / 100;
                      const diff = next - prev;

                      return (
                        <tr key={rev.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-3 font-mono font-semibold text-slate-800">
                            {rev.employee_code}
                          </td>
                          <td className="py-3 px-3 font-medium text-slate-900">{rev.employee_name}</td>
                          <td className="py-3 px-3 text-slate-600">{rev.client_name}</td>
                          <td className="py-3 px-3 text-center">
                            <Badge variant="outline" className="text-[10px] font-mono bg-white">
                              v{rev.revision_number}
                            </Badge>
                          </td>
                          <td className="py-3 px-3 font-mono text-[11px] text-slate-600">
                            {rev.effective_date}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-slate-400 line-through">
                            {formatINR(prev)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-extrabold text-[#14263F]">
                            {formatINR(next)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-emerald-600 font-semibold">
                            +{formatINR(diff)}
                          </td>
                          <td className="py-3 px-3 text-slate-700 italic max-w-xs">{rev.reason}</td>
                          <td className="py-3 px-3 text-slate-500 font-mono text-[11px]">{rev.changed_by}</td>
                          <td className="py-3 px-3 text-slate-400 font-mono text-[10px]">
                            {new Date(rev.created_at).toLocaleString('en-IN')}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {activeTab === 'earned_earnings' && filteredEarningsResults.length > tabEPageSize && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-slate-200 bg-slate-50/70 text-xs text-slate-600 print:hidden">
                <span>
                  Showing{' '}
                  <strong>
                    {tabEShowAll
                      ? `1–${filteredEarningsResults.length}`
                      : `${(tabEPage - 1) * tabEPageSize + 1}–${Math.min(tabEPage * tabEPageSize, filteredEarningsResults.length)}`}
                  </strong>{' '}
                  of <strong>{filteredEarningsResults.length}</strong> employees
                </span>
                <div className="flex items-center gap-2">
                  {!tabEShowAll && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        disabled={tabEPage <= 1}
                        onClick={() => setTabEPage((p) => Math.max(1, p - 1))}
                      >
                        Previous
                      </Button>
                      <span className="font-mono text-[11px]">
                        Page {tabEPage} / {Math.ceil(filteredEarningsResults.length / tabEPageSize)}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        disabled={tabEPage >= Math.ceil(filteredEarningsResults.length / tabEPageSize)}
                        onClick={() =>
                          setTabEPage((p) =>
                            Math.min(Math.ceil(filteredEarningsResults.length / tabEPageSize), p + 1)
                          )
                        }
                      >
                        Next
                      </Button>
                    </>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2.5 text-xs text-[#14263F]"
                    onClick={() => {
                      setTabEShowAll((v) => !v);
                      setTabEPage(1);
                    }}
                  >
                    {tabEShowAll ? 'Paginate (50/page)' : `Show All (${filteredEarningsResults.length})`}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>

      {/* ══════════════════════════════════════════════════════════════
          MODAL DIALOGS (Lazy-mounted only when opened)
      ══════════════════════════════════════════════════════════════ */}
      {/* 1. Actual Earnings Master Dialog */}
      {masterDialogOpen && (
        <ActualEarningsMasterDialog
          open={masterDialogOpen}
          onOpenChange={setMasterDialogOpen}
          employees={employees}
          clients={clients}
          existingStructures={structures}
          initialData={editingMaster}
          components={components}
          onConfigureComponent={(code) => {
            const cmp = components.find((c) => c.code === code);
            if (cmp) {
              setConfiguringComponent(cmp);
              setConfigModalOpen(true);
            }
          }}
          onSaved={() => {
            invalidateSalaryClientCache();
            showToast('Salary structure master updated successfully!');
            refreshAll(true);
          }}
        />
      )}

      {/* 2. Salary Revision Dialog */}
      {revisionDialogOpen && (
        <Phase4RevisionDialog
          open={revisionDialogOpen}
          onOpenChange={setRevisionDialogOpen}
          structure={revisingStructure}
          onSaved={() => {
            invalidateSalaryClientCache();
            showToast('Salary revision applied & archived successfully!');
            refreshAll(true);
          }}
        />
      )}

      {/* 3. Component Config Modal */}
      {configModalOpen && (
        <ComponentConfigModal
          open={configModalOpen}
          onOpenChange={setConfigModalOpen}
          componentDef={configuringComponent}
          allComponents={components}
          clients={clients}
          initialClientScope={tabCClientId}
          selectedMonth={selectedMonth}
          userRole={userDoc?.role}
          onSaved={(savedScope) => {
            const nextScope = savedScope || tabCClientId || 'all';
            if (nextScope !== tabCClientId) {
              tabCManualSelectionRef.current = true;
              setTabCClientId(nextScope);
            }
            showToast('Salary component configuration saved!');
            fetchComponents(true, nextScope);
          }}
        />
      )}

      {/* 4. Calculation Breakdown Modal */}
      {breakdownModalOpen && (
        <CalculationBreakdownModal
          open={breakdownModalOpen}
          onOpenChange={setBreakdownModalOpen}
          result={selectedBreakdownResult}
        />
      )}

      {/* 5. Tab B: Actual Salary Master Bulk Excel Import Modal */}
      {bulkMasterModalOpen && (
        <ActualSalaryMasterImportModal
          open={bulkMasterModalOpen}
          onOpenChange={setBulkMasterModalOpen}
          employees={employees}
          existingStructures={structures}
          clients={clients}
          paharpurClientId={paharpurClientId}
          clientName={paharpurClient?.name || 'Paharpur'}
          onSuccess={() => {
            invalidateSalaryClientCache();
            showToast('Salary Masters updated and verified successfully!');
            refreshAll(true);
          }}
        />
      )}

      {/* 6. Work Calendar & Weekly Off Configuration Modal */}
      {calendarConfigModalOpen && (
        <WorkCalendarConfigModal
          open={calendarConfigModalOpen}
          onOpenChange={setCalendarConfigModalOpen}
          selectedMonth={selectedMonth}
          weeklyOffDays={weeklyOffDays}
          payrollSalaryDivisor={payrollSalaryDivisor}
          manualScheduledWorkingDays={manualScheduledWorkingDays}
          onSave={async (days, divisor, manualSchedWd) => {
            setWeeklyOffDays(days);
            setPayrollSalaryDivisor(divisor ?? null);
            setManualScheduledWorkingDays(manualSchedWd ?? null);
            try {
              if (selectedClientId && selectedClientId !== 'all') {
                const res = await fetch('/api/v1/attendance/calendar', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    month: selectedMonth,
                    clientId: selectedClientId,
                    weeklyOffWeekdays: days,
                    payrollSalaryDivisor: divisor ?? null,
                    manualScheduledWorkingDays: manualSchedWd ?? null,
                  }),
                });
                const json = await res.json().catch(() => null);
                if (!res.ok || !json?.ok) {
                  showToast(json?.error || 'Failed to save work calendar configuration');
                  return;
                }
                refreshAll(true);
              }
              const divText = divisor && divisor > 0 ? ` · Salary Divisor: ${divisor}` : '';
              const manualText = manualSchedWd && manualSchedWd > 0 ? ` · Manual Working Days: ${manualSchedWd}` : '';
              showToast(`Work calendar updated: ${days.map((d) => WEEKDAY_NAMES[d]).join(', ')} configured as weekly off${divText}${manualText}.`);
            } catch {
              showToast('Failed to save work calendar configuration');
            }
          }}
        />
      )}
    </div>
  );
}
