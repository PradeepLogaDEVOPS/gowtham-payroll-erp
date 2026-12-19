import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { SalaryRepository } from '@/lib/db/repositories/salaryRepository';
import { EmployeeRepository } from '@/lib/db/repositories/employeeRepository';
import {
  requireAuth,
  requireRole,
  requireClientAccess,
  resolveAuthorizedClientIds,
  handleApiError,
} from '@/lib/auth/serverAuth';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);

    const month = searchParams.get('month') || new Date().toISOString().slice(0, 7);
    const clientId = searchParams.get('clientId') || undefined;
    const authorizedIds = resolveAuthorizedClientIds(user, clientId);
    const effectiveClientId =
      authorizedIds !== null && authorizedIds.length === 1 ? authorizedIds[0] : clientId;

    const salaryRepo = new SalaryRepository();
    let inputs = await salaryRepo.getMonthlyInputs(month, effectiveClientId);
    if (authorizedIds !== null) {
      inputs = inputs.filter((item) => item.clientId && authorizedIds.includes(item.clientId));
    }

    return NextResponse.json({ ok: true, month, inputs });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin', 'payrollFinance', 'operations']);

    const body = await request.json();
    const salaryRepo = new SalaryRepository();
    const employeeRepo = new EmployeeRepository();

    // Check if bulk upload
    if (Array.isArray(body.inputs)) {
      const missingClientEmpIds = Array.from(
        new Set(
          body.inputs
            .filter((item: any) => !item.clientId && item.employeeId)
            .map((item: any) => String(item.employeeId))
        )
      ) as string[];

      const empClientMap = new Map<string, string | undefined>();
      if (missingClientEmpIds.length > 0) {
        const resolvedEmps = await Promise.all(
          missingClientEmpIds.map((empId) => employeeRepo.findById(empId))
        );
        missingClientEmpIds.forEach((empId, idx) => {
          empClientMap.set(empId, resolvedEmps[idx]?.current_client_id ?? undefined);
        });
      }

      const formatted = [];
      for (const item of body.inputs) {
        const resolvedClientId =
          item.clientId || (item.employeeId ? empClientMap.get(String(item.employeeId)) : undefined);
        requireClientAccess(user, resolvedClientId || '');
        formatted.push({
          month: item.month,
          employeeId: item.employeeId,
          clientId: resolvedClientId,
          componentCode: item.componentCode,
          overrideAmountPaise: Math.round(Number(item.overrideAmount || 0) * 100),
          remarks: item.remarks,
          createdBy: user.email || user.id,
        });
      }

      const res = await salaryRepo.bulkSaveMonthlyInputs(formatted);
      return NextResponse.json({ ok: true, savedCount: res.savedCount });
    }

    // Single override save
    const { month, employeeId, clientId, componentCode, overrideAmount, remarks } = body;

    if (!month || !employeeId || !componentCode || overrideAmount === undefined) {
      return NextResponse.json(
        { ok: false, error: 'month, employeeId, componentCode, and overrideAmount are required' },
        { status: 400 }
      );
    }

    let resolvedClientId = clientId;
    if (!resolvedClientId) {
      const emp = await employeeRepo.findById(employeeId);
      resolvedClientId = emp?.current_client_id;
    }
    requireClientAccess(user, resolvedClientId || '');

    await salaryRepo.saveMonthlyInput({
      month,
      employeeId,
      clientId: resolvedClientId,
      componentCode,
      overrideAmountPaise: Math.round(Number(overrideAmount) * 100),
      remarks,
      createdBy: user.email || user.id,
    });

    return NextResponse.json({ ok: true, message: 'Monthly salary input saved successfully' });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin', 'payrollFinance']);

    const { searchParams } = new URL(request.url);
    const month = searchParams.get('month');
    const employeeId = searchParams.get('employeeId');
    const componentCode = searchParams.get('componentCode');

    if (!month || !employeeId || !componentCode) {
      return NextResponse.json(
        { ok: false, error: 'month, employeeId, and componentCode are required' },
        { status: 400 }
      );
    }

    const employeeRepo = new EmployeeRepository();
    const emp = await employeeRepo.findById(employeeId);
    if (!emp) {
      return NextResponse.json({ ok: false, error: 'Employee not found' }, { status: 404 });
    }
    requireClientAccess(user, emp.current_client_id || '');

    const salaryRepo = new SalaryRepository();
    await salaryRepo.deleteMonthlyInput(month, employeeId, componentCode);

    return NextResponse.json({ ok: true, message: 'Monthly override reset to Master' });
  } catch (err) {
    return handleApiError(err);
  }
}
