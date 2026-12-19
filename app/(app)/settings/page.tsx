'use client';

import React, { useEffect, useState } from 'react';
import { Settings, UserCog, ScrollText, ShieldCheck } from 'lucide-react';
import dynamic from 'next/dynamic';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useAuth } from '@/lib/hooks/useAuth';
import { PageHeader } from '@/components/shared/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { UserManagementPanel } from '@/components/users/UserManagementPanel';
import { ROLE_LABELS } from '@/lib/auth/roles';
import { TIMEZONE } from '@/lib/types/domain';

const PayrollConfigSettingsPanel = dynamic(
  () => import('@/components/settings/PayrollConfigSettingsPanel').then((mod) => mod.PayrollConfigSettingsPanel),
  { ssr: false, loading: () => <div className="py-10 text-center text-xs text-slate-500">Loading payroll configuration...</div> }
);

export default function SettingsPage() {
  const { userDoc } = useAuth();
  const isSuperAdmin = userDoc?.role === 'superAdmin';
  const [activeTab, setActiveTab] = useState('settings');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam === 'audit') {
        setActiveTab('audit');
      } else if (tabParam === 'payroll-config') {
        setActiveTab('payroll-config');
      } else if (tabParam === 'users' && isSuperAdmin) {
        setActiveTab('users');
      }
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    if (activeTab === 'users' && !isSuperAdmin) {
      setActiveTab('settings');
    }
  }, [activeTab, isSuperAdmin]);

  const handleTabChange = (nextTab: string) => {
    if (nextTab === 'users' && !isSuperAdmin) return;
    setActiveTab(nextTab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (nextTab === 'settings') url.searchParams.delete('tab');
      else url.searchParams.set('tab', nextTab);
      window.history.replaceState({}, '', url.toString());
    }
  };

  return (
    <div className="space-y-4">
      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <TabsList className="h-10 mb-2">
          <TabsTrigger value="settings" className="text-xs gap-1.5">
            <Settings className="h-3.5 w-3.5" /> General Settings
          </TabsTrigger>
          <TabsTrigger value="payroll-config" className="text-xs gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5" /> Payroll &amp; Statutory Config
          </TabsTrigger>
          {isSuperAdmin && (
            <TabsTrigger value="users" className="text-xs gap-1.5">
              <UserCog className="h-3.5 w-3.5" /> User Management
            </TabsTrigger>
          )}
          <TabsTrigger value="audit" className="text-xs gap-1.5">
            <ScrollText className="h-3.5 w-3.5" /> Audit Logs
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: General Settings (existing content) */}
        <TabsContent value="settings" className="m-0">
          <SettingsContent />
        </TabsContent>

        {/* Tab 1b: Payroll & Statutory Config (Lazy-loaded on demand) */}
        <TabsContent value="payroll-config" className="m-0">
          {activeTab === 'payroll-config' && <PayrollConfigSettingsPanel />}
        </TabsContent>

        {/* Tab 2: User Management (Super Admin only) */}
        {isSuperAdmin && (
          <TabsContent value="users" className="m-0">
            {activeTab === 'users' && <UserManagementPanel />}
          </TabsContent>
        )}

        {/* Tab 3: Audit Logs (Loaded on demand when tab selected) */}
        <TabsContent value="audit" className="m-0">
          {activeTab === 'audit' && <AuditLogsContent />}
        </TabsContent>
      </Tabs>
    </div>
  );
}

/* ── Settings tab content ── */
function SettingsContent() {
  const { userDoc, user } = useAuth();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Company, statutory, attendance, and access configuration. Rates are effective-dated; history is preserved."
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Signed-in account</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <Row label="Name" value={userDoc?.displayName || '—'} />
            <Row label="Email" value={userDoc?.email || user?.email || '—'} />
            <Row label="Role" value={userDoc?.role ? ROLE_LABELS[userDoc.role] : '—'} />
            <Row label="User ID" value={user?.uid || '—'} />
            <Row label="Timezone" value={TIMEZONE} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Local configuration</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-slate-600 space-y-2">
            <p>The following configuration remains managed by the local ERP database:</p>
            <ul className="list-disc pl-5 space-y-1 text-slate-500">
              <li>Attendance code treatments</li>
              <li>PF, ESI, PT, TDS, LWF rules</li>
              <li>Rounding rules</li>
              <li>Payslip templates</li>
              <li>Roles and audit log viewer</li>
            </ul>
            <p className="text-amber-800 bg-amber-50 border border-amber-100 rounded-md p-3 mt-3">
              Review <code>docs/BUSINESS_RULES.md</code> for outstanding business rules before changing payroll
              configuration.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-slate-50 py-2 last:border-0">
      <span className="text-slate-500">{label}</span>
      <span className="text-slate-900 font-medium text-right break-all">{value}</span>
    </div>
  );
}

/* ── Audit Logs tab content ── */
interface AuditLog {
  id: string;
  user_email: string;
  action: string;
  module: string;
  record_id: string;
  timestamp: string;
  reason: string | null;
}

function AuditLogsContent() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    fetch('/api/v1/audit-logs?limit=100', { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok || !result.ok || !Array.isArray(result.logs)) {
          throw new Error(result.error || `Unable to load audit logs (${response.status})`);
        }
        setLogs(result.logs);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Unable to load audit logs');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Audit Logs"
        description="Recent changes recorded by the local ERP."
      />

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Audit logs could not be loaded: {error}
        </div>
      )}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <div role="status" className="px-5 py-10 text-center text-sm text-slate-500">
            Loading audit logs…
          </div>
        ) : logs.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-slate-500">
            No audit activity recorded.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">Time</th>
                  <th scope="col" className="px-4 py-3 font-semibold">User</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Action</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Module</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Record</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="text-slate-700">
                    <td className="whitespace-nowrap px-4 py-3">
                      {new Date(log.timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                    </td>
                    <td className="px-4 py-3">{log.user_email}</td>
                    <td className="px-4 py-3">{log.action}</td>
                    <td className="px-4 py-3">{log.module}</td>
                    <td className="max-w-40 truncate px-4 py-3 font-mono text-xs">{log.record_id}</td>
                    <td className="max-w-56 truncate px-4 py-3">{log.reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
