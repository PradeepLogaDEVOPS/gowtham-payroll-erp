import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { DeploymentRepository } from '@/lib/db/repositories/deploymentRepository';
import { requireAuth, requireRole, requireClientAccess, handleApiError } from '@/lib/auth/serverAuth';

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin']);

    const body = await request.json();
    const { employeeId, newClientId, newLocation, newDesignation, newDepartment, effectiveDate, reason } = body;

    if (!employeeId || !newClientId || !newLocation || !effectiveDate || !reason) {
      return NextResponse.json(
        { ok: false, error: 'employeeId, newClientId, newLocation, effectiveDate, and reason are required' },
        { status: 400 }
      );
    }

    requireClientAccess(user, newClientId);

    const deploymentRepo = new DeploymentRepository();
    const deployment = await deploymentRepo.transferEmployee({
      employeeId,
      newClientId,
      newLocation,
      newDesignation,
      newDepartment,
      effectiveDate,
      reason,
    });

    return NextResponse.json({ ok: true, deployment });
  } catch (err) {
    return handleApiError(err);
  }
}
