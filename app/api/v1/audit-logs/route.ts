import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { requireAuth, requireRole, requireSuperAdmin, resolveAuthorizedClientIds, handleApiError } from '@/lib/auth/serverAuth';
import { AuditRepository } from '@/lib/db/repositories/auditRepository';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);
    const scope = searchParams.get('scope');
    const requestedLimit = Number(searchParams.get('limit') || 50);

    if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 100) {
      return NextResponse.json(
        { ok: false, error: 'limit must be an integer between 1 and 100' },
        { status: 400 }
      );
    }

    if (scope === 'operational') {
      requireRole(user, ['superAdmin', 'admin', 'hrAdmin', 'operations', 'payrollFinance']);
      const authorizedIds = resolveAuthorizedClientIds(user);
      const logs = await new AuditRepository().list({
        excludeModules: ['users', 'auth', 'system'],
        excludeActions: [
          'RECONSTRUCTED_SNAPSHOT_RECOVERY',
          'bulk_cleanup',
          'CLEANUP_PAHARPUR_OCT_2026_ATTENDANCE',
        ],
        excludeUserEmailPatterns: ['system_%@%'],
        clientIds: authorizedIds ?? undefined,
        limit: Math.min(requestedLimit, 10),
      });
      const sanitized = logs.map((l) => ({
        id: l.id,
        user_id: l.user_id,
        user_email: l.user_email,
        action: l.action,
        module: l.module,
        record_id: l.record_id,
        client_id: l.client_id,
        reason: l.reason,
        timestamp: l.timestamp,
      }));
      return NextResponse.json({ ok: true, logs: sanitized });
    }

    // Full / sensitive audit log access is strictly limited to Main Super Admin
    requireSuperAdmin(user);

    const logs = await new AuditRepository().list({
      module: searchParams.get('module') || undefined,
      limit: requestedLimit,
    });

    return NextResponse.json({ ok: true, logs });
  } catch (error) {
    return handleApiError(error);
  }
}
