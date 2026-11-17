'use client';

import { useAuth } from '@/lib/hooks/useAuth';
import { PageHeader } from '@/components/shared/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ROLE_LABELS } from '@/lib/auth/roles';
import { TIMEZONE } from '@/lib/types/domain';

export default function SettingsPage() {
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
            <CardTitle className="text-base">Configuration (Phase 6)</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-slate-600 space-y-2">
            <p>The following are stored in Firestore with effective dates — not hardcoded:</p>
            <ul className="list-disc pl-5 space-y-1 text-slate-500">
              <li>Attendance code treatments</li>
              <li>PF, ESI, PT, TDS, LWF rules</li>
              <li>Rounding rules</li>
              <li>Payslip templates</li>
              <li>Roles and audit log viewer</li>
            </ul>
            <p className="text-amber-800 bg-amber-50 border border-amber-100 rounded-md p-3 mt-3">
              Unknown business rules are listed in docs/BUSINESS_RULES.md. Provide source Excel files before payroll
              calculations are enabled.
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
