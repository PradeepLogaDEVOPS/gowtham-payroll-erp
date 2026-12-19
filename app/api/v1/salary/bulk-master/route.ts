import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getDatabaseClient } from '@/lib/db/sqlite';
import { requireAuth, requireRole, requireClientAccess, resolveAuthorizedClientIds, handleApiError } from '@/lib/auth/serverAuth';
import {
  processBulkSalaryMasterImport,
  getPendingSalaryStructureSummary,
  BulkMasterValidationError,
  type BulkMasterRecordInput,
} from '@/lib/salary/bulkMasterService';

export type { BulkMasterRecordInput };

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin', 'payrollFinance']);

    const clientId = request.nextUrl.searchParams.get('clientId') || '';
    const authorizedIds = resolveAuthorizedClientIds(user, clientId || undefined);
    const effectiveClientId =
      authorizedIds !== null && authorizedIds.length === 1 ? authorizedIds[0] : clientId;
    if (authorizedIds !== null && authorizedIds.length !== 1) {
      return NextResponse.json(
        { ok: false, error: 'A specific authorized clientId is required' },
        { status: 400 }
      );
    }

    const db = getDatabaseClient();
    const summary = await getPendingSalaryStructureSummary(db, effectiveClientId);
    return NextResponse.json({ ok: true, ...summary });
  } catch (err) {
    if (err instanceof BulkMasterValidationError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.statusCode });
    }
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin', 'payrollFinance']);

    const body = await request.json();
    const records: BulkMasterRecordInput[] = body.records || [];
    const requestedClientId: string | undefined = body.clientId;
    const overwriteExisting: boolean = Boolean(body.overwriteExisting);

    if (requestedClientId && requestedClientId !== 'all') {
      requireClientAccess(user, requestedClientId);
    }
    const authorizedIds = resolveAuthorizedClientIds(user, requestedClientId);
    if (authorizedIds !== null) {
      for (const rec of records) {
        const recClientId = (rec as any).clientId || requestedClientId;
        if (!recClientId || recClientId === 'all') {
          return NextResponse.json(
            { ok: false, error: 'A specific authorized clientId is required for bulk import' },
            { status: 400 }
          );
        }
        requireClientAccess(user, recClientId);
      }
    }

    const db = getDatabaseClient();
    const result = await processBulkSalaryMasterImport(db, {
      clientId: requestedClientId,
      records,
      overwriteExisting,
      userId: user.id,
      userEmail: user.email,
    });

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof BulkMasterValidationError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.statusCode });
    }
    return handleApiError(err);
  }
}
