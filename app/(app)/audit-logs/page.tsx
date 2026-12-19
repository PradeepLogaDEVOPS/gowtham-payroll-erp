'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/hooks/useAuth';
import { PageHeader } from '@/components/shared/PageHeader';

interface AuditLog {
  id: string;
  user_email: string;
  action: string;
  module: string;
  record_id: string;
  timestamp: string;
  reason: string | null;
}

export default function AuditLogsPage() {
  const { userDoc, loading: authLoading } = useAuth();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (userDoc?.role !== 'superAdmin') {
      setLoading(false);
      setError('Access restricted: Super Admin permissions are required to view full audit logs.');
      return;
    }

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
