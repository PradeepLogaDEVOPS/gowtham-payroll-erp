'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { useAuth } from '@/lib/hooks/useAuth';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { EmptyState } from '@/components/shared/EmptyState';
import { formatCurrency, formatDateTime, formatPayrollPeriod, getCurrentPeriod } from '@/lib/utils';
import type { LiveStats } from '@/lib/dashboard/cache';
import {
  DEFAULT_DASHBOARD_WIDGETS,
  type AuditLog,
  type DashboardWidget,
  type DashboardWidgetSize,
  type DashboardWidgetType,
  type PayrollRunStatus,
} from '@/lib/types/domain';
import {
  Building2,
  Users,
  CreditCard,
  Clock,
  Activity,
  Pencil,
  Plus,
  Trash2,
  LayoutDashboard,
  IndianRupee,
  TrendingDown,
  Wallet,
  ArrowRight,
  CalendarDays,
  FileText,
  ExternalLink,
  RotateCcw,
  RefreshCw,
} from 'lucide-react';
import { toast } from '@/components/ui/use-toast';

const WidgetFormDialog = dynamic(
  () => import('@/components/dashboard/WidgetFormDialog').then((mod) => mod.WidgetFormDialog),
  { ssr: false }
);

let cachedDashboardStats: { stats: LiveStats; cacheKey: string; timestamp: number } | null = null;
let cachedAuditLogs: { logs: AuditLog[]; timestamp: number } | null = null;
let inFlightStatsPromise: { cacheKey: string; promise: Promise<LiveStats | null> } | null = null;
let inFlightLogsPromise: Promise<AuditLog[]> | null = null;
const DASHBOARD_CACHE_TTL = 3 * 60 * 1000; // 3m TTL (invalidated on mutations)

function makeStatsCacheKey(period: string, clientId: string, date: string) {
  return `${period}_${clientId || 'all'}_${date || 'latest'}`;
}

function formatAuditActionLabel(action: string): string {
  return action
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatAuditModuleLabel(mod: string): string {
  return mod
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function widgetSpan(size: DashboardWidgetSize) {
  if (size === 'lg') return 'lg:col-span-2';
  if (size === 'md') return 'lg:col-span-1';
  return '';
}

function PayrollStatusBadge({ status }: { status: string | null }) {
  if (!status) {
    return (
      <Badge
        variant="secondary"
        className="font-medium text-xs px-2.5 py-0.5 bg-slate-100 text-slate-600 border border-slate-200"
      >
        No payroll run
      </Badge>
    );
  }
  const map: Record<string, { label: string; className: string }> = {
    finalized:          { label: 'Finalized',          className: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
    locked:             { label: 'Locked',             className: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
    draft:              { label: 'Draft',              className: 'bg-slate-100 text-slate-700 border-slate-200' },
    processing:         { label: 'Processing',         className: 'bg-sky-50 text-sky-700 border-sky-200' },
    readyForReview:     { label: 'Ready for Review',   className: 'bg-amber-50 text-amber-800 border-amber-200' },
    validationRequired: { label: 'Validation Required', className: 'bg-amber-50 text-amber-800 border-amber-200' },
    cancelled:          { label: 'Cancelled',          className: 'bg-red-50 text-red-700 border-red-200' },
  };
  const entry = map[status] ?? { label: status, className: 'bg-slate-100 text-slate-700 border-slate-200' };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${entry.className}`}>
      {entry.label}
    </span>
  );
}

export default function DashboardPage() {
  const { user, userDoc } = useAuth();
  const router = useRouter();
  const currentPeriod = getCurrentPeriod();
  const [selectedPeriod, setSelectedPeriod] = useState<string>(
    () => cachedDashboardStats?.stats.period || currentPeriod
  );
  const [selectedClientId, setSelectedClientId] = useState<string>('all');
  const [selectedDate, setSelectedDate] = useState<string>('');
  const hasUserSelectedPeriod = useRef(false);

  const periodLabel = formatPayrollPeriod(selectedPeriod);
  const activeCacheKey = makeStatsCacheKey(selectedPeriod, selectedClientId, selectedDate);

  const [stats, setStats] = useState<LiveStats | null>(() => {
    if (cachedDashboardStats && cachedDashboardStats.cacheKey === activeCacheKey) {
      return cachedDashboardStats.stats;
    }
    return null;
  });

  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(() => {
    return cachedAuditLogs?.logs || [];
  });

  const [widgets, setWidgets] = useState<DashboardWidget[]>(DEFAULT_DASHBOARD_WIDGETS);

  const [statsLoading, setStatsLoading] = useState(() => {
    return !(cachedDashboardStats && cachedDashboardStats.cacheKey === activeCacheKey);
  });
  const [logsLoading, setLogsLoading] = useState(() => {
    return !cachedAuditLogs;
  });

  const [loadError, setLoadError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DashboardWidget | null>(null);
  const [removing, setRemoving] = useState<DashboardWidget | null>(null);
  const [saving, setSaving] = useState(false);

  const persistWidgets = useCallback(
    async (next: DashboardWidget[]) => {
      if (!user) return;
      setSaving(true);
      try {
        if (typeof window !== 'undefined') {
          localStorage.setItem(`gowtham_dashboard_layout_${user.uid}`, JSON.stringify(next));
        }
        setWidgets(next);
      } catch (err) {
        toast({
          variant: 'destructive',
          title: 'Could not save layout',
          description: err instanceof Error ? err.message : 'Please try again.',
        });
      } finally {
        setSaving(false);
      }
    },
    [user]
  );

  const loadStats = useCallback(
    async (bypassCache = false) => {
      if (
        !bypassCache &&
        cachedDashboardStats &&
        cachedDashboardStats.cacheKey === activeCacheKey &&
        Date.now() - cachedDashboardStats.timestamp < DASHBOARD_CACHE_TTL
      ) {
        setStats(cachedDashboardStats.stats);
        setStatsLoading(false);
        return;
      }

      if (!cachedDashboardStats || cachedDashboardStats.cacheKey !== activeCacheKey || bypassCache) {
        setStatsLoading(true);
      }
      setLoadError(null);
      try {
        let fetchPromise =
          !bypassCache && inFlightStatsPromise && inFlightStatsPromise.cacheKey === activeCacheKey
            ? inFlightStatsPromise.promise
            : null;

        if (!fetchPromise) {
          fetchPromise = (async () => {
            const params = new URLSearchParams({ period: selectedPeriod });
            if (!hasUserSelectedPeriod.current && selectedPeriod === currentPeriod) {
              params.set('autoPeriod', '1');
            }
            if (selectedClientId && selectedClientId !== 'all') {
              params.set('clientId', selectedClientId);
            }
            if (selectedDate && selectedDate.startsWith(selectedPeriod)) {
              params.set('date', selectedDate);
            }
            const res = await fetch(`/api/v1/dashboard/stats?${params.toString()}`, {
              cache: 'no-store',
            });
            if (res.status === 401) {
              if (typeof document !== 'undefined') {
                document.cookie = '__session=; path=/; max-age=0; SameSite=Strict';
              }
              if (typeof window !== 'undefined') {
                localStorage.removeItem('gowtham_erp_auth_user');
                window.location.href = '/login?from=%2Fdashboard';
              }
              return null;
            }
            if (res.ok) {
              const data = await res.json();
              if (data.ok && data.stats) {
                const resolvedStats = data.stats as LiveStats;
                const resolvedCacheKey = makeStatsCacheKey(
                  resolvedStats.period,
                  selectedClientId,
                  selectedDate
                );
                cachedDashboardStats = {
                  stats: resolvedStats,
                  cacheKey: resolvedCacheKey,
                  timestamp: Date.now(),
                };
                return resolvedStats;
              }
            }
            const errJson = await res.json().catch(() => null);
            throw new Error(errJson?.error || `Failed to load dashboard statistics (${res.status})`);
          })();
          inFlightStatsPromise = { cacheKey: activeCacheKey, promise: fetchPromise };
        }

        const loadedStats = await fetchPromise;
        if (loadedStats) {
          // If the server auto-resolved to the latest active period, sync selectedPeriod without refetching.
          if (!hasUserSelectedPeriod.current && loadedStats.period !== selectedPeriod) {
            setStats(loadedStats);
            setLoadError(null);
            setSelectedPeriod(loadedStats.period);
            return;
          }
          // Fallback if server didn't auto-resolve (e.g. non-SQLite mode)
          if (
            !hasUserSelectedPeriod.current &&
            selectedPeriod === currentPeriod &&
            loadedStats.payrollRunCount === 0 &&
            !loadedStats.availablePeriods.includes(selectedPeriod) &&
            loadedStats.availablePeriods.length > 0 &&
            loadedStats.availablePeriods[0] !== selectedPeriod
          ) {
            setSelectedPeriod(loadedStats.availablePeriods[0]);
            return;
          }
          setStats(loadedStats);
          setLoadError(null);
        }
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Failed to load dashboard data');
      } finally {
        if (inFlightStatsPromise?.cacheKey === activeCacheKey) {
          inFlightStatsPromise = null;
        }
        setStatsLoading(false);
      }
    },
    [activeCacheKey, currentPeriod, selectedClientId, selectedDate, selectedPeriod]
  );

  const loadLogs = useCallback(
    async (bypassCache = false) => {
      if (!bypassCache && cachedAuditLogs && Date.now() - cachedAuditLogs.timestamp < DASHBOARD_CACHE_TTL) {
        setAuditLogs(cachedAuditLogs.logs);
        setLogsLoading(false);
        return;
      }

      if (!cachedAuditLogs || bypassCache) {
        setLogsLoading(true);
      }
      try {
        let fetchPromise = !bypassCache ? inFlightLogsPromise : null;
        if (!fetchPromise) {
          fetchPromise = (async () => {
            const res = await fetch('/api/v1/audit-logs?limit=10&scope=operational', { cache: 'no-store' });
            if (res.ok) {
              const data = await res.json();
              if (data.ok && Array.isArray(data.logs)) {
                const mappedLogs: AuditLog[] = data.logs.map((log: any) => ({
                  id: log.id,
                  userId: log.user_id,
                  userEmail: log.user_email,
                  action: log.action,
                  module: log.module,
                  recordId: log.record_id,
                  clientId: log.client_id || null,
                  timestamp: log.timestamp,
                  previousValue: null,
                  newValue: null,
                  reason: log.reason ?? null,
                }));
                cachedAuditLogs = { logs: mappedLogs, timestamp: Date.now() };
                return mappedLogs;
              }
            }
            return [];
          })();
          inFlightLogsPromise = fetchPromise;
        }

        const mappedLogs = await fetchPromise;
        if (mappedLogs.length > 0 || cachedAuditLogs) {
          setAuditLogs(mappedLogs);
        }
      } catch {
        // Fallback gracefully to empty logs
      } finally {
        inFlightLogsPromise = null;
        setLogsLoading(false);
      }
    },
    []
  );

  const loadStatsRef = useRef(loadStats);
  loadStatsRef.current = loadStats;
  const loadLogsRef = useRef(loadLogs);
  loadLogsRef.current = loadLogs;

  useEffect(() => {
    if (!user) return;

    // 1. Load layout once per authenticated user
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem(`gowtham_dashboard_layout_${user.uid}`);
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setWidgets(parsed);
          }
        } catch {
          // Keep default widgets
        }
      }
    }

    // 2. Listen for global cache invalidation without re-registering on filter changes
    const handleInvalidate = () => {
      cachedDashboardStats = null;
      cachedAuditLogs = null;
      loadStatsRef.current(true);
      loadLogsRef.current(true);
    };

    window.addEventListener('erp:dashboard-invalidate', handleInvalidate);
    return () => {
      window.removeEventListener('erp:dashboard-invalidate', handleInvalidate);
    };
  }, [user]);

  useEffect(() => {
    if (!user) {
      setStatsLoading(false);
      return;
    }
    loadStats();
  }, [user, loadStats]);

  useEffect(() => {
    if (!user) {
      setLogsLoading(false);
      return;
    }
    loadLogs();
  }, [user, loadLogs]);

  const DASHBOARD_CACHE_TTL_SHORT = 15_000; // 15s short TTL; also invalidated on cross-module events & focus
  useEffect(() => {
    if (!user) return;
    const handleInvalidate = () => {
      cachedDashboardStats = null;
      cachedAuditLogs = null;
      loadStats(true);
      loadLogs(true);
    };
    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!cachedDashboardStats || Date.now() - cachedDashboardStats.timestamp >= DASHBOARD_CACHE_TTL_SHORT) {
        loadStats(true);
      }
    };
    window.addEventListener('erp:dashboard-invalidate', handleInvalidate);
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    return () => {
      window.removeEventListener('erp:dashboard-invalidate', handleInvalidate);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [user, loadStats, loadLogs]);

  const orderedWidgets = useMemo(
    () => [...widgets].sort((a, b) => a.order - b.order),
    [widgets]
  );

  function handleSaveWidget(values: {
    title: string;
    type: DashboardWidgetType;
    size: DashboardWidgetSize;
  }) {
    if (editing) {
      const next = widgets.map((w) => (w.id === editing.id ? { ...w, ...values } : w));
      persistWidgets(next);
    } else {
      const next: DashboardWidget[] = [
        ...widgets,
        {
          id: `widget_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          order: widgets.length,
          ...values,
        },
      ];
      persistWidgets(next);
    }
    setFormOpen(false);
    setEditing(null);
  }

  const selectedClientName = useMemo(() => {
    if (selectedClientId === 'all') return null;
    return stats?.allClients?.find((c) => c.id === selectedClientId)?.name ?? null;
  }, [selectedClientId, stats?.allClients]);

  const periodOptions = useMemo(() => {
    const set = new Set<string>([currentPeriod, ...(stats?.availablePeriods ?? [])]);
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [currentPeriod, stats?.availablePeriods]);

  async function confirmRemove() {
    if (!removing) return;
    const next = widgets.filter((w) => w.id !== removing.id).map((w, i) => ({ ...w, order: i }));
    await persistWidgets(next);
    setRemoving(null);
  }

  async function handleResetLayout() {
    await persistWidgets(DEFAULT_DASHBOARD_WIDGETS);
  }

  function renderWidget(widget: DashboardWidget) {
    const common = { key: widget.id, className: widgetSpan(widget.size) };
    const { key, ...cardProps } = common;

    // --- Widget 5: Current Period Payroll ---
    if (widget.type === 'currentPayroll') {
      const hasRuns = Boolean(stats && stats.payrollRunCount > 0);
      return (
        <Card
          key={key}
          {...cardProps}
          className="sm:col-span-2 lg:col-span-4 bg-white border rounded-xl overflow-hidden shadow-sm h-full flex flex-col"
          style={{ borderColor: '#E4E7EC', boxShadow: '0 1px 3px rgba(20,38,63,0.08)' }}
        >
          <CardHeader className="px-5 py-3.5 border-b" style={{ borderColor: '#E4E7EC' }}>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5 min-w-0">
                <CardTitle className="text-sm font-semibold truncate" style={{ color: '#14263F' }}>
                  {widget.title} — {periodLabel}
                </CardTitle>
                <PayrollStatusBadge status={stats?.payrollStatus ?? null} />
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <Link
                  href="/payroll"
                  className="text-xs font-medium hover:underline flex items-center gap-1 whitespace-nowrap"
                  style={{ color: '#14263F' }}
                >
                  Open Payroll
                  <ArrowRight className="h-3 w-3" />
                </Link>
                <WidgetMenu
                  onEdit={() => {
                    setEditing(widget);
                    setFormOpen(true);
                  }}
                  onRemove={() => setRemoving(widget)}
                />
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-5 flex-1 flex flex-col justify-center">
            {statsLoading ? (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : stats && hasRuns ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5 items-stretch">
                  <div className="flex flex-col justify-center py-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap" style={{ color: '#64748B' }}>
                      Payroll Runs &amp; Employees
                    </p>
                    <p className="text-xl font-bold tracking-tight tabular-nums whitespace-nowrap mt-1" style={{ color: '#14263F' }}>
                      {stats.payrollRunCount.toLocaleString('en-IN')} {stats.payrollRunCount === 1 ? 'Run' : 'Runs'} · {stats.payrollEmployeeCount.toLocaleString('en-IN')} Emp
                    </p>
                    <p className="text-[11px] mt-0.5 tabular-nums whitespace-nowrap" style={{ color: '#64748B' }}>
                      {stats.completedPayrollRuns ?? stats.finalizedRuns} completed · {stats.draftPayrollRuns ?? stats.pendingPayrollRuns} draft/review
                      {(stats.cancelledPayrollRuns ?? 0) > 0 ? ` · ${stats.cancelledPayrollRuns} cancelled` : ''}
                    </p>
                  </div>
                <div className="flex flex-col justify-center py-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap" style={{ color: '#64748B' }}>
                    Gross Earnings
                  </p>
                  <p className="text-xl font-bold tracking-tight tabular-nums whitespace-nowrap mt-1" style={{ color: '#14263F' }}>
                    {formatCurrency(stats.totalGross)}
                  </p>
                  <p className="text-[11px] mt-0.5 whitespace-nowrap" style={{ color: '#64748B' }}>Earned gross</p>
                </div>
                <div className="flex flex-col justify-center py-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap" style={{ color: '#64748B' }}>
                    Total Deductions
                  </p>
                  <p className="text-xl font-bold tracking-tight tabular-nums whitespace-nowrap mt-1 text-red-600">
                    {formatCurrency(stats.totalDeductions)}
                  </p>
                  <p className="text-[11px] mt-0.5 whitespace-nowrap" style={{ color: '#64748B' }}>PF, ESI, PT &amp; other</p>
                </div>
                <div className="flex flex-col justify-center rounded-lg bg-emerald-50/70 border border-emerald-200 px-3.5 py-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap text-emerald-800">
                    Net Payable
                  </p>
                  <p className="text-xl font-bold tracking-tight tabular-nums whitespace-nowrap mt-1 text-emerald-700">
                    {formatCurrency(stats.totalNet)}
                  </p>
                  <p className="text-[11px] mt-0.5 whitespace-nowrap text-emerald-700/80">Bank transfer</p>
                </div>
                </div>
                {(stats.totalPayrollRunsAllPeriods ?? 0) > stats.payrollRunCount && (
                  <p className="text-[11px] tabular-nums pt-1 border-t border-slate-100" style={{ color: '#64748B' }}>
                    Total across all periods: <span className="font-semibold text-[#14263F]">{stats.totalCompletedRunsAllPeriods ?? 0}</span> completed / <span className="font-semibold text-[#14263F]">{stats.totalPayrollRunsAllPeriods ?? 0}</span> active payroll runs
                  </p>
                )}
              </div>
            ) : loadError && !stats ? (
              <div className="py-4 text-center">
                <p className="text-sm font-medium text-red-700">Failed to load payroll summary.</p>
                <p className="text-xs text-red-600 mt-1">{loadError}</p>
              </div>
            ) : (
              <div className="py-4 text-center">
                <CreditCard className="h-6 w-6 mx-auto mb-2 opacity-30" style={{ color: '#14263F' }} />
                <p className="text-sm font-medium" style={{ color: '#64748B' }}>
                  No payroll run exists for {periodLabel}{selectedClientName ? ` (${selectedClientName})` : ''}.
                </p>
                <p className="text-xs mt-1 tabular-nums" style={{ color: '#94A3B8' }}>
                  {(stats?.totalCompletedRunsAllPeriods ?? 0) > 0
                    ? `${stats?.totalCompletedRunsAllPeriods} completed payroll ${(stats?.totalCompletedRunsAllPeriods ?? 0) === 1 ? 'run' : 'runs'} in other periods · Select period or open Payroll`
                    : 'Employees: 0 · Gross: ₹0.00 · Deductions: ₹0.00 · Net Payable: ₹0.00'}
                </p>
                <Button asChild size="sm" variant="outline" className="mt-3 h-8 text-xs">
                  <Link href="/payroll">Go to Payroll</Link>
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      );
    }

    // --- Widget 6: Employees by Client ---
    if (widget.type === 'employeesByClient') {
      const allRows = stats?.allClients ?? stats?.clients ?? [];
      const clientRows =
        selectedClientId !== 'all' ? allRows.filter((c) => c.id === selectedClientId) : allRows;
      return (
        <Card
          key={key}
          {...cardProps}
          className="sm:col-span-1 lg:col-span-2 bg-white border rounded-xl overflow-hidden shadow-sm h-full flex flex-col"
          style={{ borderColor: '#E4E7EC', boxShadow: '0 1px 3px rgba(20,38,63,0.08)' }}
        >
          <CardHeader className="px-5 py-3.5 border-b" style={{ borderColor: '#E4E7EC' }}>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-sm font-semibold truncate" style={{ color: '#14263F' }}>
                {widget.title}
              </CardTitle>
              <div className="flex items-center gap-3 shrink-0">
                {selectedClientId !== 'all' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedClientId('all');
                      setSelectedDate('');
                    }}
                    className="text-xs font-medium hover:underline whitespace-nowrap"
                    style={{ color: '#14263F' }}
                  >
                    Show all
                  </button>
                ) : (
                  <Link
                    href="/clients"
                    className="text-xs font-medium hover:underline flex items-center gap-1 whitespace-nowrap"
                    style={{ color: '#14263F' }}
                  >
                    View all
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                )}
                <WidgetMenu
                  onEdit={() => {
                    setEditing(widget);
                    setFormOpen(true);
                  }}
                  onRemove={() => setRemoving(widget)}
                />
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-4 flex-1">
            {statsLoading ? (
              <div className="space-y-3 py-2">
                <Skeleton className="h-5 w-full" />
                <Skeleton className="h-5 w-full" />
                <Skeleton className="h-5 w-full" />
              </div>
            ) : clientRows.length === 0 ? (
              <div className="py-8 text-center">
                <Building2 className="h-6 w-6 mx-auto mb-2 opacity-30" style={{ color: '#14263F' }} />
                <p className="text-xs" style={{ color: '#64748B' }}>No client companies yet</p>
              </div>
            ) : (
              <ul className="divide-y divide-[#E4E7EC] max-h-60 overflow-y-auto">
                {clientRows.map((c) => {
                  const isSelected = selectedClientId === c.id;
                  return (
                    <li
                      key={c.id}
                      className={`flex justify-between items-center gap-3 py-2.5 px-2.5 rounded-md transition-colors text-sm ${
                        isSelected ? 'bg-[#EEF2F6]' : 'hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedClientId(isSelected ? 'all' : c.id);
                          setSelectedDate('');
                        }}
                        className="font-medium truncate min-w-0 flex-1 text-left hover:underline"
                        style={{ color: '#253247' }}
                        title={isSelected ? 'Click to clear company filter' : `Filter dashboard by ${c.name}`}
                      >
                        {c.name}
                      </button>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="font-bold text-sm tabular-nums text-right min-w-[2.5rem]" style={{ color: '#14263F' }}>
                          {c.activeEmployeeCount.toLocaleString('en-IN')}
                        </span>
                        <Link
                          href={`/clients/${c.id}`}
                          className="text-slate-400 hover:text-[#14263F] transition-colors"
                          title={`Open ${c.name} profile`}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      );
    }

    // --- Widget 7: Payslip Generation Summary ---
    if (widget.type === 'payslipSummary') {
      const generatedCount = stats?.payslipsGenerated ?? 0;
      const eligibleCount = stats?.payslipsEligible ?? 0;
      const pendingCount = stats?.payslipsPending ?? 0;
      const hasRuns = Boolean(stats && stats.payrollRunCount > 0);
      const isFinalized = hasRuns && pendingCount === 0 && generatedCount > 0;

      return (
        <Card
          key={key}
          {...cardProps}
          className="sm:col-span-1 lg:col-span-2 bg-white border rounded-xl overflow-hidden shadow-sm h-full flex flex-col"
          style={{ borderColor: '#E4E7EC', boxShadow: '0 1px 3px rgba(20,38,63,0.08)' }}
        >
          <CardHeader className="px-5 py-3.5 border-b" style={{ borderColor: '#E4E7EC' }}>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-sm font-semibold truncate" style={{ color: '#14263F' }}>
                {widget.title}
              </CardTitle>
              <div className="flex items-center gap-3 shrink-0">
                <Link
                  href="/payslips"
                  className="text-xs font-medium hover:underline flex items-center gap-1 whitespace-nowrap"
                  style={{ color: '#14263F' }}
                >
                  Open Payslips
                  <ArrowRight className="h-3 w-3" />
                </Link>
                <WidgetMenu
                  onEdit={() => {
                    setEditing(widget);
                    setFormOpen(true);
                  }}
                  onRemove={() => setRemoving(widget)}
                />
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-5 flex-1 flex flex-col justify-between">
            {statsLoading ? (
              <div className="space-y-3 py-2">
                <Skeleton className="h-8 w-24" />
                <Skeleton className="h-5 w-full" />
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: '#64748B' }}>
                      Generated Payslips
                    </p>
                    <p className="text-2xl font-bold tracking-tight tabular-nums whitespace-nowrap mt-1" style={{ color: '#14263F' }}>
                      {generatedCount.toLocaleString('en-IN')}
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${
                      isFinalized
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : hasRuns
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {isFinalized ? 'Ready for Download' : hasRuns ? 'Pending Finalization' : 'No Payroll Run'}
                  </span>
                </div>
                <div className="pt-3 border-t text-xs grid grid-cols-2 gap-4" style={{ borderColor: '#E4E7EC', color: '#64748B' }}>
                  <div className="flex justify-between items-center gap-2">
                    <span className="whitespace-nowrap">Eligible on Run</span>
                    <span className="font-semibold text-sm tabular-nums" style={{ color: '#14263F' }}>
                      {eligibleCount.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span className="whitespace-nowrap">Pending</span>
                    <span className="font-semibold text-sm tabular-nums" style={{ color: pendingCount > 0 ? '#D97706' : '#10B981' }}>
                      {pendingCount.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      );
    }

    // --- Widget 8: Recent Activity ---
    if (widget.type === 'recentActivity') {
      const canViewAllLogs = userDoc?.role === 'superAdmin';
      const scopedLogs =
        selectedClientId !== 'all'
          ? auditLogs.filter((l) => !l.clientId || l.clientId === selectedClientId)
          : auditLogs;
      const resolveActivityHref = (mod: string) => {
        const m = (mod || '').toLowerCase();
        const qs = selectedClientId !== 'all' ? `?clientId=${encodeURIComponent(selectedClientId)}` : '';
        if (m.includes('payroll')) return `/payroll?period=${encodeURIComponent(selectedPeriod)}${selectedClientId !== 'all' ? `&clientId=${encodeURIComponent(selectedClientId)}` : ''}`;
        if (m.includes('salary')) return `/salary${qs}`;
        if (m.includes('attendance')) return `/attendance${qs}`;
        if (m.includes('employee')) return `/employees${qs}`;
        if (m.includes('client')) return '/clients';
        return '/payroll';
      };
      return (
        <Card
          key={key}
          {...cardProps}
          className="sm:col-span-2 lg:col-span-2 bg-white border rounded-xl overflow-hidden shadow-sm h-full flex flex-col"
          style={{ borderColor: '#E4E7EC', boxShadow: '0 1px 3px rgba(20,38,63,0.08)' }}
        >
          <CardHeader className="px-5 py-3.5 border-b" style={{ borderColor: '#E4E7EC' }}>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-sm font-semibold truncate" style={{ color: '#14263F' }}>
                {widget.title}
              </CardTitle>
              <div className="flex items-center gap-3 shrink-0">
                {canViewAllLogs ? (
                  <Link
                    href="/audit-logs"
                    className="text-xs font-medium hover:underline flex items-center gap-1 whitespace-nowrap"
                    style={{ color: '#14263F' }}
                  >
                    View all
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                ) : null}
                <WidgetMenu
                  onEdit={() => {
                    setEditing(widget);
                    setFormOpen(true);
                  }}
                  onRemove={() => setRemoving(widget)}
                />
              </div>
            </div>
          </CardHeader>
          <CardContent className="px-5 py-3 flex-1">
            {logsLoading ? (
              <div className="space-y-3 py-2">
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
              </div>
            ) : scopedLogs.length === 0 ? (
              <div className="py-8 text-center">
                <Activity className="h-6 w-6 mx-auto mb-2 opacity-30" style={{ color: '#14263F' }} />
                <p className="text-xs" style={{ color: '#64748B' }}>No operational payroll activity recorded yet</p>
              </div>
            ) : (
              <ul className="divide-y divide-[#E4E7EC] max-h-60 overflow-y-auto">
                {scopedLogs.map((log) => (
                  <li
                    key={log.id}
                    onClick={() => router.push(resolveActivityHref(log.module))}
                    className="py-2.5 px-1.5 rounded hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-4">
                      <p className="text-sm min-w-0 truncate" style={{ color: '#253247' }}>
                        <span className="font-semibold" style={{ color: '#14263F' }}>{log.userEmail}</span>{' '}
                        <span style={{ color: '#64748B' }}>
                          {formatAuditActionLabel(log.action)} · {formatAuditModuleLabel(log.module)}
                        </span>
                      </p>
                      <span className="text-[11px] tabular-nums whitespace-nowrap shrink-0" style={{ color: '#64748B' }}>
                        {formatDateTime(log.timestamp)}
                      </span>
                    </div>
                    {log.reason ? (
                      <p className="text-xs mt-0.5 truncate" style={{ color: '#64748B' }} title={log.reason}>
                        {log.reason}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      );
    }

    // --- Standard KPI Metric Cards (Client Companies, Employee Summary, Attendance Summary, Pending Payroll Actions, etc.) ---
    const metric = metricFor(widget.type, stats, selectedClientId, selectedPeriod, Boolean(loadError && !stats));
    const isClickable = Boolean(metric.href);
    return (
      <Card
        key={key}
        {...cardProps}
        onClick={isClickable && metric.href ? () => router.push(metric.href!) : undefined}
        className={`bg-white border rounded-xl overflow-hidden shadow-sm h-full flex flex-col ${
          isClickable ? 'cursor-pointer hover:border-[#14263F]/40 transition-colors' : ''
        }`}
        style={{ borderColor: '#E4E7EC', boxShadow: '0 1px 3px rgba(20,38,63,0.08)' }}
      >
        <CardContent className="p-5 flex-1 flex flex-col justify-between gap-3">
          {/* Top Row: Title + Icon & Edit/Delete */}
          <div className="flex items-center justify-between gap-1.5">
            <p className="text-[10.5px] font-semibold uppercase tracking-wide leading-tight" style={{ color: '#64748B' }}>
              {widget.title}
            </p>
            <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
              <div
                className="h-7 w-7 rounded-lg border flex items-center justify-center"
                style={{
                  background: 'rgba(20,38,63,0.04)',
                  borderColor: '#E4E7EC',
                  color: '#14263F',
                }}
              >
                <metric.icon className="h-3.5 w-3.5" />
              </div>
              <WidgetMenu
                onEdit={() => {
                  setEditing(widget);
                  setFormOpen(true);
                }}
                onRemove={() => setRemoving(widget)}
              />
            </div>
          </div>

          {/* Primary Value Row */}
          {statsLoading ? (
            <Skeleton className="h-8 w-28" />
          ) : (
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-2xl font-bold tracking-tight tabular-nums whitespace-nowrap" style={{ color: '#14263F' }}>
                {metric.value}
              </p>
              {metric.badge ? (
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border tabular-nums whitespace-nowrap ${
                    metric.badgeTone === 'warning'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : metric.badgeTone === 'success'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  {metric.badge}
                </span>
              ) : null}
            </div>
          )}

          {/* Structured Footer Row */}
          <div className="pt-2.5 border-t border-[#F1F5F9] min-h-[2.25rem] flex items-center">
            {statsLoading ? (
              <Skeleton className="h-4 w-full" />
            ) : metric.breakdown && metric.breakdown.length > 0 ? (
              <div className="w-full grid grid-cols-3 gap-2 text-[11px]">
                {metric.breakdown.map((item) => (
                  <div key={item.label} className="min-w-0">
                    <span className="block truncate" style={{ color: '#64748B' }}>{item.label}</span>
                    <span className="font-semibold tabular-nums whitespace-nowrap" style={{ color: '#14263F' }}>
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="w-full flex items-center justify-between gap-2 text-xs">
                <span className="truncate" style={{ color: '#64748B' }}>
                  {metric.subtitle}
                </span>
                {metric.footerNote ? (
                  <span
                    className={`font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                      metric.footerTone === 'warning' ? 'text-amber-700' : 'text-[#14263F]'
                    }`}
                  >
                    {metric.footerNote}
                  </span>
                ) : null}
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Header Bar & Operational Filters */}
      <div className="flex flex-col gap-3 pb-3 border-b" style={{ borderColor: '#E4E7EC' }}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight" style={{ color: '#14263F' }}>
              Dashboard
            </h1>
            <p className="text-xs mt-1" style={{ color: '#758196' }}>
              Selected payroll period:{' '}
              <span className="font-semibold" style={{ color: '#14263F' }}>{periodLabel}</span>
              {selectedClientName ? (
                <>
                  {' '}· Company:{' '}
                  <span className="font-semibold" style={{ color: '#14263F' }}>{selectedClientName}</span>
                </>
              ) : null}
              <span style={{ color: '#758196' }}> (Asia/Kolkata)</span>
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                cachedDashboardStats = null;
                cachedAuditLogs = null;
                loadStats(true);
                loadLogs(true);
              }}
              disabled={statsLoading}
              className="h-9 px-3 text-xs font-semibold rounded-lg border hover:bg-slate-50 transition-colors"
              style={{ borderColor: '#E4E7EC', color: '#253247' }}
            >
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${statsLoading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            {widgets.length < DEFAULT_DASHBOARD_WIDGETS.length ? (
              <Button
                variant="outline"
                size="sm"
                onClick={handleResetLayout}
                disabled={saving}
                className="h-9 px-3 text-xs font-semibold rounded-lg border hover:bg-slate-50 transition-colors"
                style={{ borderColor: '#E4E7EC', color: '#253247' }}
              >
                <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                Reset layout
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
              disabled={saving}
              className="h-9 px-3.5 text-xs font-semibold rounded-lg border hover:bg-slate-50 transition-colors"
              style={{ borderColor: '#E4E7EC', color: '#253247' }}
            >
              <Plus className="h-4 w-4 mr-1.5" />
              Add widget
            </Button>

            <Button
              asChild
              size="sm"
              className="h-9 px-4 text-xs font-semibold rounded-lg shadow-sm transition-colors"
              style={{ background: '#14263F', color: '#FFFFFF' }}
            >
              <Link
                href={`/payroll?period=${encodeURIComponent(selectedPeriod)}${
                  selectedClientId !== 'all' ? `&clientId=${encodeURIComponent(selectedClientId)}` : ''
                }`}
              >
                <CreditCard className="h-4 w-4 mr-1.5" />
                Process Payroll
              </Link>
            </Button>
          </div>
        </div>

        {/* Period, Company & Attendance Date Filters */}
        <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2.5 sm:gap-3 pt-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <label htmlFor="dash-period" className="text-xs font-medium shrink-0" style={{ color: '#758196' }}>
              Period
            </label>
            <select
              id="dash-period"
              value={selectedPeriod}
              onChange={(e) => {
                hasUserSelectedPeriod.current = true;
                setSelectedPeriod(e.target.value);
                setSelectedDate('');
              }}
              className="h-8 w-full sm:w-auto min-w-0 rounded-md border bg-white px-2.5 text-xs font-medium text-[#14263F] focus:outline-none focus:ring-2 focus:ring-[#14263F]/20"
              style={{ borderColor: '#E4E7EC' }}
            >
              {periodOptions.map((p) => (
                <option key={p} value={p}>
                  {formatPayrollPeriod(p)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <label htmlFor="dash-company" className="text-xs font-medium shrink-0" style={{ color: '#758196' }}>
              Company
            </label>
            <select
              id="dash-company"
              value={selectedClientId}
              onChange={(e) => {
                setStats(null);
                setSelectedClientId(e.target.value);
                setSelectedDate('');
              }}
              className="h-8 w-full sm:w-auto max-w-full min-w-0 rounded-md border bg-white px-2.5 text-xs font-medium text-[#14263F] focus:outline-none focus:ring-2 focus:ring-[#14263F]/20"
              style={{ borderColor: '#E4E7EC' }}
            >
              <option value="all">All Companies</option>
              {(stats?.allClients ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <label htmlFor="dash-date" className="text-xs font-medium shrink-0" style={{ color: '#758196' }}>
              Attendance Date
            </label>
            <input
              id="dash-date"
              type="date"
              min={`${selectedPeriod}-01`}
              max={`${selectedPeriod}-${String(
                new Date(Number(selectedPeriod.slice(0, 4)), Number(selectedPeriod.slice(5, 7)), 0).getDate()
              ).padStart(2, '0')}`}
              value={
                (selectedDate && selectedDate.startsWith(selectedPeriod) ? selectedDate : '') ||
                (stats?.dailyAttendance?.selectedDate &&
                stats.dailyAttendance.selectedDate.startsWith(selectedPeriod)
                  ? stats.dailyAttendance.selectedDate
                  : '')
              }
              onChange={(e) => {
                const val = e.target.value;
                setSelectedDate(!val || val.startsWith(selectedPeriod) ? val : '');
              }}
              className="h-8 w-full sm:w-auto min-w-0 rounded-md border bg-white px-2 text-xs font-medium text-[#14263F] focus:outline-none focus:ring-2 focus:ring-[#14263F]/20"
              style={{ borderColor: '#E4E7EC' }}
            />
            {selectedDate ? (
              <button
                type="button"
                onClick={() => setSelectedDate('')}
                className="text-[11px] font-medium hover:underline"
                style={{ color: '#758196' }}
              >
                Latest
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {loadError ? (
        <Card className="border border-red-200 bg-red-50">
          <CardContent className="pt-5 pb-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-red-800">Connection Error</p>
                <p className="text-xs text-red-600 mt-0.5">{loadError}</p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => loadStats(true)}
                className="bg-white text-xs border-red-200 hover:bg-red-50 text-red-700"
              >
                Retry
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Main Grid: Row 1 + Remaining Customizable Widgets */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {orderedWidgets
          .filter((w) => !['employeesByClient', 'recentActivity', 'currentPayroll', 'payslipSummary'].includes(w.type))
          .map((w) => renderWidget(w))}
      </div>

      {/* Row 2: Payroll Financial Summary */}
      {(() => {
        const fin = stats?.financialSummary;
        const scopeName = selectedClientName || 'All Companies';
        const periodQs = `period=${encodeURIComponent(selectedPeriod)}${
          selectedClientId !== 'all' ? `&clientId=${encodeURIComponent(selectedClientId)}` : ''
        }`;
        const fmtRupees = (n: number) =>
          `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        const compSet = new Set(fin?.applicableComponents || []);
        const earningCards = [
          { key: 'basic', label: 'Basic Earnings', val: fin?.basicEarnings ?? 0 },
          { key: 'da', label: 'DA Earnings', val: fin?.daEarnings ?? 0 },
          { key: 'hra', label: 'HRA', val: fin?.hra ?? 0 },
          { key: 'conveyance', label: 'Conveyance', val: fin?.conveyance ?? 0 },
          { key: 'other_allowance', label: 'Other Allowances', val: fin?.otherAllowances ?? 0 },
          { key: 'variable_transport', label: 'Variable Transport Allowance', val: fin?.variableTransport ?? 0 },
          { key: 'washing_allowance', label: 'Washing Allowance', val: fin?.washingAllowance ?? 0 },
        ].filter((c) => compSet.has(c.key) || c.val > 0);

        return (
          <Card
            className="bg-white border rounded-xl overflow-hidden shadow-sm"
            style={{ borderColor: '#E4E7EC', boxShadow: '0 1px 3px rgba(20,38,63,0.08)' }}
          >
            <CardHeader className="px-5 py-3.5 border-b" style={{ borderColor: '#E4E7EC' }}>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2.5 min-w-0">
                  <CardTitle className="text-sm font-semibold truncate" style={{ color: '#14263F' }}>
                    Payroll Financial Summary – {scopeName} – {periodLabel}
                  </CardTitle>
                  {fin?.isDraft && (
                    <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-800 border-amber-200">
                      Draft Figures
                    </Badge>
                  )}
                  <PayrollStatusBadge status={stats?.payrollStatus ?? null} />
                </div>
                <Link
                  href={`/payroll?tab=history&${periodQs}`}
                  className="text-xs font-medium hover:underline flex items-center gap-1 whitespace-nowrap"
                  style={{ color: '#14263F' }}
                >
                  Open Payroll History
                  <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            </CardHeader>
            <CardContent className="p-5">
              {statsLoading ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                </div>
              ) : loadError && !stats ? (
                <p className="text-xs text-red-600 py-4 text-center">{loadError}</p>
              ) : fin && fin.hasPayrollRun ? (
                <div className="space-y-4">
                  {earningCards.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                      {earningCards.map((item) => (
                        <div
                          key={item.key}
                          onClick={() => router.push(`/payroll?tab=history&${periodQs}`)}
                          className="rounded-lg border p-3 cursor-pointer hover:border-[#14263F]/40 transition-colors bg-slate-50/50"
                          style={{ borderColor: '#E4E7EC' }}
                        >
                          <p className="text-[11px] font-medium text-slate-500">{item.label}</p>
                          <p className="text-base font-bold tabular-nums mt-0.5" style={{ color: '#14263F' }}>
                            {fmtRupees(item.val)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-1">
                    <div
                      onClick={() => router.push(`/payroll?tab=history&${periodQs}`)}
                      className="rounded-lg border p-3 cursor-pointer hover:border-[#14263F]/40 transition-colors"
                      style={{ borderColor: '#E4E7EC' }}
                    >
                      <p className="text-[11px] font-semibold uppercase text-slate-500">Gross Earnings</p>
                      <p className="text-lg font-bold tabular-nums mt-0.5" style={{ color: '#14263F' }}>
                        {fmtRupees(fin.grossEarnings)}
                      </p>
                    </div>
                    <div
                      onClick={() => router.push(`/payroll?tab=history&${periodQs}`)}
                      className="rounded-lg border p-3 cursor-pointer hover:border-[#14263F]/40 transition-colors"
                      style={{ borderColor: '#E4E7EC' }}
                    >
                      <p className="text-[11px] font-semibold uppercase text-slate-500">PF Deduction</p>
                      <p className="text-lg font-bold tabular-nums mt-0.5 text-slate-800">
                        {fmtRupees(fin.pfDeduction)}
                      </p>
                    </div>
                    <div
                      onClick={() => router.push(`/payroll?tab=history&${periodQs}`)}
                      className="rounded-lg border p-3 cursor-pointer hover:border-[#14263F]/40 transition-colors"
                      style={{ borderColor: '#E4E7EC' }}
                    >
                      <p className="text-[11px] font-semibold uppercase text-slate-500">ESI Deduction</p>
                      <p className="text-lg font-bold tabular-nums mt-0.5 text-slate-800">
                        {fmtRupees(fin.esiDeduction)}
                      </p>
                    </div>
                    <div
                      onClick={() => router.push(`/payroll?tab=history&${periodQs}`)}
                      className="rounded-lg border p-3 cursor-pointer hover:border-[#14263F]/40 transition-colors"
                      style={{ borderColor: '#E4E7EC' }}
                    >
                      <p className="text-[11px] font-semibold uppercase text-slate-500">Other &amp; Total Ded.</p>
                      <p className="text-lg font-bold tabular-nums mt-0.5 text-red-600">
                        {fmtRupees(fin.totalDeductions)}
                      </p>
                      <p className="text-[10px] text-slate-500 tabular-nums">
                        Other: {fmtRupees(fin.otherDeductions)}
                      </p>
                    </div>
                    <div
                      onClick={() => router.push(`/payroll?tab=history&${periodQs}`)}
                      className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 cursor-pointer hover:border-emerald-400 transition-colors"
                    >
                      <p className="text-[11px] font-semibold uppercase text-emerald-800">Net Payable</p>
                      <p className="text-lg font-bold tabular-nums mt-0.5 text-emerald-700">
                        {fmtRupees(fin.netPayable)}
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-5 text-center">
                  <CreditCard className="h-6 w-6 mx-auto mb-2 opacity-30" style={{ color: '#14263F' }} />
                  <p className="text-sm font-medium text-slate-600">
                    No payroll run exists for this company and period ({scopeName} · {periodLabel}).
                  </p>
                  <Button asChild size="sm" variant="outline" className="mt-3 h-8 text-xs">
                    <Link href={`/payroll?${periodQs}`}>Process Payroll</Link>
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        );
      })()}

      {/* Row 3: Payroll Workflow Status */}
      {(() => {
        const wf = stats?.workflowSummary;
        const periodQs = `period=${encodeURIComponent(selectedPeriod)}${
          selectedClientId !== 'all' ? `&clientId=${encodeURIComponent(selectedClientId)}` : ''
        }`;
        return (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card
              onClick={() => router.push(`/payroll?${periodQs}`)}
              className="bg-white border rounded-xl p-5 cursor-pointer hover:border-[#14263F]/40 transition-colors shadow-sm"
              style={{ borderColor: '#E4E7EC' }}
            >
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Draft Payroll</p>
              <p className="text-2xl font-bold tabular-nums mt-2" style={{ color: '#14263F' }}>
                {statsLoading ? '…' : (wf?.draftCount ?? 0).toLocaleString('en-IN')}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {formatCurrency(wf?.draftAmount ?? 0)} · Open draft
              </p>
            </Card>
            <Card
              onClick={() => router.push(`/payroll?${periodQs}`)}
              className="bg-white border rounded-xl p-5 cursor-pointer hover:border-[#14263F]/40 transition-colors shadow-sm"
              style={{ borderColor: '#E4E7EC' }}
            >
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Pending Payroll</p>
              <p className="text-2xl font-bold tabular-nums mt-2 text-amber-700">
                {statsLoading ? '…' : (wf?.pendingCount ?? 0).toLocaleString('en-IN')}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {formatCurrency(wf?.pendingAmount ?? 0)} · Validation / Review
              </p>
            </Card>
            <Card
              onClick={() => router.push(`/payroll?tab=history&${periodQs}`)}
              className="bg-white border rounded-xl p-5 cursor-pointer hover:border-[#14263F]/40 transition-colors shadow-sm"
              style={{ borderColor: '#E4E7EC' }}
            >
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Completed Payroll</p>
              <p className="text-2xl font-bold tabular-nums mt-2 text-emerald-700">
                {statsLoading ? '…' : (wf?.completedCount ?? 0).toLocaleString('en-IN')}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {formatCurrency(wf?.completedAmount ?? 0)} · Finalized / Locked
              </p>
            </Card>
            <Card
              onClick={() => router.push(`/payslips?${periodQs}`)}
              className="bg-white border rounded-xl p-5 cursor-pointer hover:border-[#14263F]/40 transition-colors shadow-sm"
              style={{ borderColor: '#E4E7EC' }}
            >
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Payslip Status</p>
              <p className="text-2xl font-bold tabular-nums mt-2" style={{ color: '#14263F' }}>
                {statsLoading ? '…' : `${(wf?.payslipsGenerated ?? 0).toLocaleString('en-IN')} / ${(wf?.payslipsPending ?? 0).toLocaleString('en-IN')}`}
              </p>
              <p className="text-xs text-slate-500 mt-1">Generated / Pending</p>
            </Card>
          </div>
        );
      })()}

      {/* Row 4: Employee & Compliance Summary */}
      {(() => {
        const cmp = stats?.complianceSummary;
        const clientQs = selectedClientId !== 'all' ? `clientId=${encodeURIComponent(selectedClientId)}` : '';
        const periodQs = `period=${encodeURIComponent(selectedPeriod)}${clientQs ? `&${clientQs}` : ''}`;
        const dateQs = stats?.dailyAttendance?.selectedDate
          ? `date=${encodeURIComponent(stats.dailyAttendance.selectedDate)}${clientQs ? `&${clientQs}` : ''}`
          : clientQs;
        const items = [
          { label: 'With Salary Structure', val: cmp?.withSalaryStructure ?? stats?.employeesWithSalaryStructure ?? 0, href: `/salary?tab=master${clientQs ? `&${clientQs}` : ''}` },
          { label: 'Missing Salary Structure', val: cmp?.missingSalaryStructure ?? stats?.employeesMissingSalaryStructure ?? 0, href: `/salary?tab=master&filter=missing${clientQs ? `&${clientQs}` : ''}`, warn: true },
          { label: 'PF Applicable Employees', val: cmp?.pfApplicable ?? 0, href: `/employees?pf=yes${clientQs ? `&${clientQs}` : ''}` },
          { label: 'ESI Applicable Employees', val: cmp?.esiApplicable ?? 0, href: `/employees?esi=yes${clientQs ? `&${clientQs}` : ''}` },
          { label: 'Attendance Exceptions', val: cmp?.attendanceExceptions ?? 0, href: `/attendance?filter=exceptions${dateQs ? `&${dateQs}` : ''}`, warn: true },
          { label: 'Pending Payroll Processing', val: cmp?.pendingPayrollProcessing ?? 0, href: `/payroll?${periodQs}` },
        ];
        return (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {items.map((item) => (
              <Card
                key={item.label}
                onClick={() => router.push(item.href)}
                className="bg-white border rounded-xl p-4 cursor-pointer hover:border-[#14263F]/40 transition-colors shadow-sm"
                style={{ borderColor: '#E4E7EC' }}
              >
                <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500 leading-tight">
                  {item.label}
                </p>
                <p
                  className={`text-xl font-bold tabular-nums mt-2 ${
                    item.warn && item.val > 0 ? 'text-amber-700' : ''
                  }`}
                  style={!item.warn || item.val === 0 ? { color: '#14263F' } : undefined}
                >
                  {statsLoading ? '…' : item.val.toLocaleString('en-IN')}
                </p>
              </Card>
            ))}
          </div>
        );
      })()}

      {/* Row 5: Employees by Client & Recent Payroll Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        {orderedWidgets
          .filter((w) => w.type === 'employeesByClient' || w.type === 'recentActivity')
          .map((w) => renderWidget(w))}
      </div>

      {/* Dialog for adding/editing widgets */}
      {formOpen && (
        <WidgetFormDialog
          open={formOpen}
          onOpenChange={setFormOpen}
          initial={editing}
          onSave={handleSaveWidget}
        />
      )}

      {/* Dialog for confirming widget removal */}
      {Boolean(removing) && (
        <ConfirmDialog
          open={Boolean(removing)}
          onOpenChange={(open) => {
            if (!open) setRemoving(null);
          }}
          title="Remove widget"
          description={`Remove “${removing?.title}” from your dashboard? Live data is unchanged.`}
          confirmLabel="Remove"
          destructive
          loading={saving}
          onConfirm={confirmRemove}
        />
      )}
    </div>
  );
}

function WidgetMenu({ onEdit, onRemove }: { onEdit: () => void; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        className="p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors"
        onClick={onEdit}
        title="Edit widget"
      >
        <Pencil className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        className="p-1 rounded hover:bg-red-50 text-slate-400 hover:text-red-600 transition-colors"
        onClick={onRemove}
        title="Remove widget"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

interface MetricCardData {
  value: string | number;
  subtitle?: string;
  badge?: string;
  badgeTone?: 'neutral' | 'success' | 'warning';
  footerNote?: string;
  footerTone?: 'neutral' | 'warning';
  breakdown?: { label: string; value: string | number }[];
  icon: typeof LayoutDashboard;
  href?: string;
}

function metricFor(
  type: DashboardWidgetType,
  stats: LiveStats | null,
  selectedClientId = 'all',
  selectedPeriod = '',
  hasError = false
): MetricCardData {
  if (hasError && !stats) {
    const iconMap: Partial<Record<DashboardWidgetType, typeof LayoutDashboard>> = {
      clientCompanies: Building2,
      activeEmployees: Users,
      pendingPayroll: Clock,
      attendanceSummary: CalendarDays,
      payslipSummary: FileText,
      grossSalary: IndianRupee,
      totalDeductions: TrendingDown,
      netSalary: Wallet,
    };
    return {
      value: '—',
      badge: 'Error',
      badgeTone: 'warning',
      subtitle: 'Failed to load data',
      icon: iconMap[type] ?? LayoutDashboard,
    };
  }
  const clientQuery = selectedClientId && selectedClientId !== 'all' ? `?clientId=${encodeURIComponent(selectedClientId)}` : '';
  const periodQuery = selectedPeriod
    ? `?period=${encodeURIComponent(selectedPeriod)}${selectedClientId && selectedClientId !== 'all' ? `&clientId=${encodeURIComponent(selectedClientId)}` : ''}`
    : clientQuery;
  switch (type) {
    case 'clientCompanies':
      return {
        value: stats ? stats.activeClients.toLocaleString('en-IN') : '0',
        badge: 'Active',
        badgeTone: 'success',
        subtitle: 'Active / total companies',
        footerNote: stats ? `${stats.activeClients} / ${stats.totalClients}` : '0 / 0',
        icon: Building2,
        href: '/clients',
      };
    case 'activeEmployees':
      return {
        value: stats ? stats.activeEmployees.toLocaleString('en-IN') : '0',
        badge: stats ? `${stats.employeesWithSalaryStructure.toLocaleString('en-IN')} salaried` : undefined,
        badgeTone: 'neutral',
        subtitle: stats ? `${stats.totalEmployees.toLocaleString('en-IN')} total employees` : '0 total employees',
        footerNote:
          stats && stats.employeesMissingSalaryStructure > 0
            ? `${stats.employeesMissingSalaryStructure.toLocaleString('en-IN')} no structure`
            : 'All structured',
        footerTone: stats && stats.employeesMissingSalaryStructure > 0 ? 'warning' : 'neutral',
        icon: Users,
        href: `/employees${clientQuery}`,
      };
    case 'pendingPayroll': {
      const periodRuns = stats?.payrollRunCount ?? 0;
      const completedInPeriod = stats?.completedPayrollRuns ?? stats?.finalizedRuns ?? 0;
      const totalAllRuns = stats?.totalPayrollRunsAllPeriods ?? periodRuns;
      const totalCompletedAll = stats?.totalCompletedRunsAllPeriods ?? completedInPeriod;
      const pendingCount = stats?.pendingPayrollRuns ?? 0;
      const hasAnyRuns = periodRuns > 0 || totalAllRuns > 0;
      return {
        value: stats
          ? pendingCount > 0
            ? `${pendingCount.toLocaleString('en-IN')} Pending`
            : `${(periodRuns > 0 ? completedInPeriod : totalCompletedAll).toLocaleString('en-IN')} Completed`
          : '0',
        badge: !hasAnyRuns
          ? 'No runs'
          : pendingCount > 0
          ? 'Action needed'
          : periodRuns > 0
          ? `${periodRuns} in period`
          : `${totalAllRuns} total runs`,
        badgeTone: !hasAnyRuns ? 'neutral' : pendingCount > 0 ? 'warning' : 'success',
        subtitle: !hasAnyRuns
          ? 'No payroll run created'
          : pendingCount > 0
          ? `${completedInPeriod} completed · ${pendingCount} draft/review`
          : periodRuns > 0
          ? `All ${periodRuns} period runs finalized`
          : `${totalCompletedAll} completed across all periods`,
        footerNote:
          stats && stats.employeesMissingSalaryStructure > 0
            ? `${stats.employeesMissingSalaryStructure.toLocaleString('en-IN')} missing salary`
            : undefined,
        footerTone: 'warning',
        icon: Clock,
        href: `/payroll${periodQuery}`,
      };
    }
    case 'attendanceSummary': {
      const da = stats?.dailyAttendance;
      const dateStr = da?.selectedDate || '';
      const leaveAndOff = da ? da.leaveCount : 0;
      const woAndHoliday = da ? da.weeklyOffCount + da.holidayCount : 0;
      const attParams = new URLSearchParams();
      if (dateStr) attParams.set('date', dateStr);
      if (selectedClientId && selectedClientId !== 'all') attParams.set('clientId', selectedClientId);
      const attQs = attParams.toString();
      return {
        value: da ? `${da.presentCount.toLocaleString('en-IN')} Present` : '0 Present',
        badge: da?.selectedDate
          ? `${da.completionPercentage}% (${da.markedCount}/${da.totalActiveEmployees})`
          : undefined,
        badgeTone: da && da.isComplete ? 'success' : 'neutral',
        breakdown: [
          { label: 'Absent', value: da ? da.absentCount.toLocaleString('en-IN') : '0' },
          { label: 'Leave', value: leaveAndOff.toLocaleString('en-IN') },
          { label: dateStr ? dateStr.slice(5) + ' WO' : 'Weekly Off', value: woAndHoliday.toLocaleString('en-IN') },
        ],
        icon: CalendarDays,
        href: attQs ? `/attendance?${attQs}` : '/attendance',
      };
    }
    case 'payslipSummary':
      return {
        value: stats ? (stats.payslipsGenerated ?? 0).toLocaleString('en-IN') : '0',
        subtitle: 'Generated for selected period',
        icon: FileText,
        href: `/payslips${periodQuery}`,
      };
    case 'grossSalary':
      return {
        value: stats && stats.totalGross > 0 ? formatCurrency(stats.totalGross) : '₹0.00',
        subtitle: 'Selected period earned gross',
        icon: IndianRupee,
        href: `/payroll${periodQuery}`,
      };
    case 'totalDeductions':
      return {
        value: stats && stats.totalDeductions > 0 ? formatCurrency(stats.totalDeductions) : '₹0.00',
        subtitle: 'PF, ESI, PT & statutory',
        icon: TrendingDown,
        href: `/payroll${periodQuery}`,
      };
    case 'netSalary':
      return {
        value: stats && stats.totalNet > 0 ? formatCurrency(stats.totalNet) : '₹0.00',
        subtitle: 'Bank transfer disbursement',
        icon: Wallet,
        href: `/payroll${periodQuery}`,
      };
    default:
      return {
        value: '0',
        subtitle: undefined,
        icon: LayoutDashboard,
      };
  }
}
