'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { getSupabaseBrowserClient, isSupabaseConfigured } from '@/lib/supabase/client';
import { useAuth } from '@/lib/hooks/useAuth';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import dynamic from 'next/dynamic';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';

const WidgetFormDialog = dynamic(
  () => import('@/components/dashboard/WidgetFormDialog').then((mod) => mod.WidgetFormDialog),
  { ssr: false }
);
import { EmptyState } from '@/components/shared/EmptyState';
import { DashboardAttendanceOverview } from '@/components/dashboard/DashboardAttendanceOverview';
import { formatCurrency, formatDateTime, formatPayrollPeriod, getCurrentPeriod } from '@/lib/utils';
import {
  DEFAULT_DASHBOARD_WIDGETS,
  type AuditLog,
  type ClientCompany,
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
} from 'lucide-react';
import { toast } from '@/components/ui/use-toast';

interface LiveStats {
  totalClients: number;
  activeClients: number;
  totalEmployees: number;
  activeEmployees: number;
  pendingPayrollRuns: number;
  attendanceMonths: number;
  payrollStatus: PayrollRunStatus | string | null;
  totalGross: number;
  totalDeductions: number;
  totalNet: number;
  clients: Pick<ClientCompany, 'id' | 'name' | 'activeEmployeeCount'>[];
}

let cachedDashboardStats: { stats: LiveStats; period: string; timestamp: number } | null = null;
let cachedAuditLogs: { logs: AuditLog[]; timestamp: number } | null = null;
const DASHBOARD_CACHE_TTL = 30000; // 30s TTL

function widgetSpan(size: DashboardWidgetSize) {
  if (size === 'lg') return 'lg:col-span-2';
  if (size === 'md') return 'lg:col-span-1';
  return '';
}

function PayrollStatusBadge({ status }: { status: string | null }) {
  if (!status) return <Badge variant="secondary">No payroll run</Badge>;
  const map: Record<string, { label: string; variant: 'success' | 'warning' | 'info' | 'secondary' | 'destructive' }> =
    {
      finalized: { label: 'Finalized', variant: 'success' },
      locked: { label: 'Locked', variant: 'success' },
      draft: { label: 'Draft', variant: 'secondary' },
      processing: { label: 'Processing', variant: 'info' },
      readyForReview: { label: 'Ready for Review', variant: 'warning' },
      validationRequired: { label: 'Validation Required', variant: 'warning' },
      cancelled: { label: 'Cancelled', variant: 'destructive' },
    };
  const entry = map[status] ?? { label: status, variant: 'secondary' as const };
  return <Badge variant={entry.variant}>{entry.label}</Badge>;
}

export default function DashboardPage() {
  const { user } = useAuth();
  const currentPeriod = getCurrentPeriod();
  const [stats, setStats] = useState<LiveStats | null>(() => {
    if (cachedDashboardStats && cachedDashboardStats.period === currentPeriod) {
      return cachedDashboardStats.stats;
    }
    return null;
  });
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(() => {
    return cachedAuditLogs?.logs || [];
  });
  const [widgets, setWidgets] = useState<DashboardWidget[]>(DEFAULT_DASHBOARD_WIDGETS);
  const [statsLoading, setStatsLoading] = useState(() => {
    return !(cachedDashboardStats && cachedDashboardStats.period === currentPeriod);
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

  useEffect(() => {
    if (!user) {
      setStatsLoading(false);
      setLogsLoading(false);
      return;
    }

    async function loadLayout() {
      if (typeof window !== 'undefined') {
        const stored = localStorage.getItem(`gowtham_dashboard_layout_${user?.uid}`);
        if (stored) {
          try {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed) && parsed.length > 0) {
              setWidgets(parsed);
              return;
            }
          } catch {
            // Keep default widgets
          }
        }
      }
    }

    async function loadStats() {
      if (
        cachedDashboardStats &&
        cachedDashboardStats.period === currentPeriod &&
        Date.now() - cachedDashboardStats.timestamp < DASHBOARD_CACHE_TTL
      ) {
        setStats(cachedDashboardStats.stats);
        setStatsLoading(false);
        return;
      }

      if (!stats) {
        setStatsLoading(true);
      }
      setLoadError(null);
      try {
        const res = await fetch(`/api/v1/dashboard/stats?period=${encodeURIComponent(currentPeriod)}`);
        if (res.ok) {
          const data = await res.json();
          if (data.ok && data.stats) {
            cachedDashboardStats = {
              stats: data.stats,
              period: currentPeriod,
              timestamp: Date.now(),
            };
            setStats(data.stats);
            setStatsLoading(false);
            return;
          }
        }

        // Supabase direct fallback (only if configured)
        if (isSupabaseConfigured()) {
          const supabase = getSupabaseBrowserClient();
          const [
            totalClientsRes,
            activeClientsRes,
            totalEmpRes,
            activeEmpRes,
            pendingRunsRes,
            clientsRes,
          ] = await Promise.all([
            supabase.from('client_companies').select('count', { count: 'exact', head: true }),
            supabase.from('client_companies').select('count', { count: 'exact', head: true }).eq('status', 'active'),
            supabase.from('employees').select('count', { count: 'exact', head: true }),
            supabase.from('employees').select('count', { count: 'exact', head: true }).eq('status', 'active'),
            supabase.from('payroll_runs').select('count', { count: 'exact', head: true }).in('status', ['draft', 'validationRequired', 'readyForReview']),
            supabase.from('client_companies').select('id, name').order('name').limit(80),
          ]);

          const computedStats: LiveStats = {
            totalClients: totalClientsRes.count ?? 0,
            activeClients: activeClientsRes.count ?? 0,
            totalEmployees: totalEmpRes.count ?? 0,
            activeEmployees: activeEmpRes.count ?? 0,
            pendingPayrollRuns: pendingRunsRes.count ?? 0,
            attendanceMonths: 0,
            payrollStatus: null,
            totalGross: 0,
            totalDeductions: 0,
            totalNet: 0,
            clients: (clientsRes.data || []).map((c: any) => ({
              id: c.id,
              name: c.name ?? 'Client',
              activeEmployeeCount: 0,
            })),
          };

          cachedDashboardStats = {
            stats: computedStats,
            period: currentPeriod,
            timestamp: Date.now(),
          };
          setStats(computedStats);
        }
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Failed to load dashboard data');
      } finally {
        setStatsLoading(false);
      }
    }

    async function loadLogs() {
      if (cachedAuditLogs && Date.now() - cachedAuditLogs.timestamp < DASHBOARD_CACHE_TTL) {
        setAuditLogs(cachedAuditLogs.logs);
        setLogsLoading(false);
        return;
      }

      if (auditLogs.length === 0) {
        setLogsLoading(true);
      }
      try {
        if (isSupabaseConfigured()) {
          const supabase = getSupabaseBrowserClient();
          const { data } = await supabase
            .from('audit_logs')
            .select('*')
            .order('timestamp', { ascending: false })
            .limit(10);

          if (data && data.length > 0) {
            const mappedLogs: AuditLog[] = data.map((d: any) => ({
              id: d.id,
              userId: d.user_id,
              userEmail: d.user_email,
              action: d.action,
              module: d.module,
              recordId: d.record_id,
              clientId: d.client_id || null,
              timestamp: d.timestamp,
              previousValue: d.previous_value ?? null,
              newValue: d.new_value ?? null,
              reason: d.reason ?? null,
            }));
            cachedAuditLogs = { logs: mappedLogs, timestamp: Date.now() };
            setAuditLogs(mappedLogs);
          }
        }
      } catch {
        // Fallback to empty audit logs
      } finally {
        setLogsLoading(false);
      }
    }

    loadLayout();
    loadStats();
    loadLogs();
  }, [user, currentPeriod]);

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
          id: crypto.randomUUID(),
          order: widgets.length,
          ...values,
        },
      ];
      persistWidgets(next);
    }
    setFormOpen(false);
    setEditing(null);
  }

  async function confirmRemove() {
    if (!removing) return;
    const next = widgets.filter((w) => w.id !== removing.id).map((w, i) => ({ ...w, order: i }));
    await persistWidgets(next);
    setRemoving(null);
  }

  const periodLabel = formatPayrollPeriod(currentPeriod);

  function renderWidget(widget: DashboardWidget) {
    const common = { key: widget.id, className: widgetSpan(widget.size) };
    const { key, ...cardProps } = common;

    if (widget.type === 'currentPayroll') {
      return (
        <Card key={key} {...cardProps} className={`${widgetSpan(widget.size)} lg:col-span-2`}>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-base">{widget.title} — {periodLabel}</CardTitle>
              <div className="flex items-center gap-2">
                {stats ? <PayrollStatusBadge status={stats.payrollStatus} /> : null}
                <WidgetMenu onEdit={() => { setEditing(widget); setFormOpen(true); }} onRemove={() => setRemoving(widget)} />
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {statsLoading ? (
              <Skeleton className="h-16 w-full" />
            ) : stats?.payrollStatus ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                <MoneyBlock label="Gross salary" value={stats.totalGross} />
                <MoneyBlock label="Total deductions" value={stats.totalDeductions} tone="text-red-700" />
                <MoneyBlock label="Net payable" value={stats.totalNet} tone="text-green-800" />
              </div>
            ) : (
              <p className="text-sm text-slate-500">No payroll run exists for {periodLabel}.</p>
            )}
          </CardContent>
        </Card>
      );
    }

    if (widget.type === 'employeesByClient') {
      return (
        <Card key={key} {...cardProps}>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">{widget.title}</CardTitle>
              <WidgetMenu onEdit={() => { setEditing(widget); setFormOpen(true); }} onRemove={() => setRemoving(widget)} />
            </div>
          </CardHeader>
          <CardContent>
            {statsLoading ? (
              <Skeleton className="h-24 w-full" />
            ) : !stats || stats.clients.length === 0 ? (
              <p className="text-sm text-slate-500">No client companies yet. Counts will appear from Firestore after Phase 2 data entry.</p>
            ) : (
              <ul className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                {stats.clients.map((c) => (
                  <li key={c.id} className="flex justify-between py-2 text-sm">
                    <span className="text-slate-700 truncate pr-3">{c.name}</span>
                    <span className="text-slate-900 font-medium">{c.activeEmployeeCount}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      );
    }

    if (widget.type === 'recentActivity') {
      return (
        <Card key={key} {...cardProps} className={`${widgetSpan(widget.size)} lg:col-span-2`}>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">{widget.title}</CardTitle>
              <WidgetMenu onEdit={() => { setEditing(widget); setFormOpen(true); }} onRemove={() => setRemoving(widget)} />
            </div>
          </CardHeader>
          <CardContent>
            {logsLoading ? (
              <Skeleton className="h-24 w-full" />
            ) : auditLogs.length === 0 ? (
              <EmptyState
                icon={Activity}
                title="No activity yet"
                description="Audit entries are written by Cloud Functions. They cannot be edited in the app."
              />
            ) : (
              <ul className="divide-y divide-slate-50">
                {auditLogs.map((log) => (
                  <li key={log.id} className="py-3">
                    <p className="text-sm text-slate-700">
                      <span className="font-medium">{log.userEmail}</span> {log.action} {log.module}
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">{formatDateTime(log.timestamp)}</p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      );
    }

    const metric = metricFor(widget.type, stats);
    return (
      <Card key={key} {...cardProps}>
        <CardContent className="pt-6">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-slate-500 text-sm font-medium">{widget.title}</p>
              {statsLoading ? (
                <Skeleton className="h-8 w-24 mt-2" />
              ) : (
                <p className="text-slate-900 text-2xl font-bold mt-1">{metric.value}</p>
              )}
              {metric.subtitle ? <p className="text-slate-400 text-xs mt-1">{metric.subtitle}</p> : null}
            </div>
            <div className="flex flex-col items-end gap-2">
              <div className="bg-slate-100 text-slate-700 p-2.5 rounded-xl">
                <metric.icon className="h-5 w-5" />
              </div>
              <WidgetMenu onEdit={() => { setEditing(widget); setFormOpen(true); }} onRemove={() => setRemoving(widget)} />
            </div>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <p className="text-slate-600 text-sm">
          Current payroll period:{' '}
          <span className="text-slate-900 font-semibold">{periodLabel}</span>
          <span className="text-slate-400"> (Asia/Kolkata)</span>
        </p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
            disabled={saving}
          >
            <Plus className="h-4 w-4" />
            Add widget
          </Button>
          <Button asChild className="bg-slate-900 hover:bg-slate-800">
            <Link href="/payroll">
              <CreditCard className="h-4 w-4" />
              Payroll
            </Link>
          </Button>
        </div>
      </div>

      {loadError ? (
        <Card>
          <CardContent className="pt-6">
            <EmptyState
              icon={LayoutDashboard}
              title="Dashboard data unavailable"
              description={loadError}
            />
          </CardContent>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {orderedWidgets.map((w) => renderWidget(w))}
      </div>

      {/* Live Monthly Attendance Overview & Company-wise Summary */}
      <DashboardAttendanceOverview />

      {formOpen && (
        <WidgetFormDialog
          open={formOpen}
          onOpenChange={setFormOpen}
          initial={editing}
          onSave={handleSaveWidget}
        />
      )}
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

function MoneyBlock({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div>
      <p className="text-slate-500 text-xs font-medium uppercase tracking-wide">{label}</p>
      <p className={`text-xl font-bold mt-1 ${tone ?? 'text-slate-900'}`}>{formatCurrency(value)}</p>
    </div>
  );
}

function WidgetMenu({ onEdit, onRemove }: { onEdit: () => void; onRemove: () => void }) {
  return (
    <div className="flex gap-1">
      <button type="button" className="p-1 rounded hover:bg-slate-100 text-slate-400" onClick={onEdit} title="Edit widget">
        <Pencil className="h-3.5 w-3.5" />
      </button>
      <button type="button" className="p-1 rounded hover:bg-red-50 text-slate-400 hover:text-red-600" onClick={onRemove} title="Remove widget">
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function metricFor(type: DashboardWidgetType, stats: LiveStats | null) {
  switch (type) {
    case 'clientCompanies':
      return {
        value: stats ? `${stats.activeClients} / ${stats.totalClients}` : '—',
        subtitle: 'Active / total',
        icon: Building2,
      };
    case 'activeEmployees':
      return {
        value: stats?.activeEmployees ?? '—',
        subtitle: stats ? `${stats.totalEmployees} total including inactive` : undefined,
        icon: Users,
      };
    case 'pendingPayroll':
      return { value: stats?.pendingPayrollRuns ?? '—', subtitle: 'Draft or review', icon: Clock };
    case 'attendanceSummary':
      return {
        value: stats?.attendanceMonths ?? '—',
        subtitle: 'Employee-month sheets this period',
        icon: Activity,
      };
    case 'grossSalary':
      return { value: stats ? formatCurrency(stats.totalGross) : '—', subtitle: 'Current period', icon: CreditCard };
    case 'totalDeductions':
      return { value: stats ? formatCurrency(stats.totalDeductions) : '—', subtitle: 'Current period', icon: CreditCard };
    case 'netSalary':
      return { value: stats ? formatCurrency(stats.totalNet) : '—', subtitle: 'Current period', icon: CreditCard };
    default:
      return { value: '—', subtitle: undefined, icon: LayoutDashboard };
  }
}
