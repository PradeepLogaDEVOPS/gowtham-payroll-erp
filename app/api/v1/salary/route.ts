import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { SalaryRepository } from '@/lib/db/repositories/salaryRepository';
import { requireAuth, requireRole, requireClientAccess, handleApiError } from '@/lib/auth/serverAuth';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);

    const employeeId = searchParams.get('employeeId');
    const date = searchParams.get('date') || new Date().toISOString().slice(0, 10);

    if (!employeeId) {
      return NextResponse.json({ ok: false, error: 'employeeId parameter is required' }, { status: 400 });
    }

    const salaryRepo = new SalaryRepository();
    const structure = await salaryRepo.findEffectiveForEmployee(employeeId, date);

    return NextResponse.json({ ok: true, structure });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'payrollFinance']);

    const body = await request.json();
    const {
      employeeId,
      clientId,
      salaryType,
      baseRatePaise,
      grossSalaryPaise,
      totalDeductionsPaise,
      netSalaryPaise,
      employerCostPaise,
      effectiveFrom,
      effectiveTo,
      status,
      components,
    } = body;

    if (!employeeId || !salaryType || baseRatePaise === undefined || !effectiveFrom || !Array.isArray(components)) {
      return NextResponse.json(
        { ok: false, error: 'employeeId, salaryType, baseRatePaise, effectiveFrom, and components[] are required' },
        { status: 400 }
      );
    }

    if (clientId) {
      requireClientAccess(user, clientId);
    }

    const salaryRepo = new SalaryRepository();
    const created = await salaryRepo.createStructure({
      employeeId,
      clientId,
      salaryType,
      baseRatePaise,
      grossSalaryPaise,
      totalDeductionsPaise,
      netSalaryPaise,
      employerCostPaise,
      effectiveFrom,
      effectiveTo,
      status,
      approvedBy: user.id,
      components,
    });

    return NextResponse.json({ ok: true, structure: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
