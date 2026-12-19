import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { queryOne } from '@/lib/db/sqlite';
import { SalaryRepository } from '@/lib/db/repositories/salaryRepository';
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

    const salaryRepo = new SalaryRepository();

    // Check if KPIs requested
    if (searchParams.get('kpis') === 'true') {
      const clientId = searchParams.get('clientId');
      const authorizedIds = resolveAuthorizedClientIds(user, clientId);
      const scopedClientId =
        authorizedIds !== null && authorizedIds.length === 1 ? authorizedIds[0] : clientId;
      const kpis = await salaryRepo.getKPIs(scopedClientId, authorizedIds ?? undefined);
      return NextResponse.json({ ok: true, kpis });
    }

    const id = searchParams.get('id');
    if (id) {
      const structure = await salaryRepo.findById(id);
      if (!structure) {
        return NextResponse.json({ ok: false, error: 'Salary structure not found' }, { status: 404 });
      }
      let targetClientId = structure.client_id;
      if (!targetClientId) {
        const emp = await queryOne<{ current_client_id: string | null }>(
          { sql: 'SELECT current_client_id FROM employees WHERE id = ?', args: [structure.employee_id] }
        );
        targetClientId = emp?.current_client_id || null;
      }
      if (targetClientId) {
        requireClientAccess(user, targetClientId);
      } else {
        resolveAuthorizedClientIds(user);
      }
      return NextResponse.json({ ok: true, structure });
    }

    const employeeId = searchParams.get('employeeId');
    if (employeeId) {
      const date = searchParams.get('date') || new Date().toISOString().slice(0, 10);
      const emp = await queryOne<{ current_client_id: string | null }>(
        { sql: 'SELECT current_client_id FROM employees WHERE id = ?', args: [employeeId] }
      );
      if (emp?.current_client_id) {
        requireClientAccess(user, emp.current_client_id);
      } else {
        resolveAuthorizedClientIds(user);
      }
      const structure = await salaryRepo.findEffectiveForEmployee(employeeId, date);
      if (structure?.client_id) {
        requireClientAccess(user, structure.client_id);
      }
      return NextResponse.json({ ok: true, structure });
    }

    // List structures with filters
    const clientId = searchParams.get('clientId');
    const authorizedIds = resolveAuthorizedClientIds(user, clientId);
    const scopedClientId =
      authorizedIds !== null && authorizedIds.length === 1 ? authorizedIds[0] : clientId;
    const search = searchParams.get('search') || undefined;
    const status = searchParams.get('status') || undefined;
    const limit = searchParams.get('limit') ? parseInt(searchParams.get('limit')!, 10) : 1000;
    const offset = searchParams.get('offset') ? parseInt(searchParams.get('offset')!, 10) : 0;

    const { structures, total, totals } = await salaryRepo.listStructures({
      clientId: scopedClientId,
      allowedClientIds: authorizedIds ?? undefined,
      search,
      status,
      limit,
      offset,
    });

    return NextResponse.json({
      ok: true,
      structures,
      total,
      totals,
      limit,
      offset,
      hasMore: offset + structures.length < total,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin', 'payrollFinance']);

    const body = await request.json();
    const {
      employeeId,
      clientId,
      salaryType,
      baseRatePaise,
      basicPaise,
      daPaise,
      hraPaise,
      otherAllowancePaise,
      elWagesPaise,
      conveyancePaise,
      variableTransportPaise,
      washingAllowancePaise,
      totalActualEarningsPaise,
      grossSalaryPaise,
      totalDeductionsPaise,
      netSalaryPaise,
      employerCostPaise,
      effectiveFrom,
      effectiveTo,
      status,
      remarks,
      components,
      ratePerDayPaise,
      rate_per_day_paise,
      ratePerDay,
      incentiveRatePerHourPaise,
      incentive_rate_per_hour_paise,
      incentiveRatePerHour,
    } = body;

    if (!employeeId || !effectiveFrom) {
      return NextResponse.json(
        { ok: false, error: 'employeeId and effectiveFrom are required' },
        { status: 400 }
      );
    }

    // Verify employee master record and client company mapping (Salary Master Protection)
    const empMaster = await queryOne<{ id: string; current_client_id: string | null; name: string }>(
      `SELECT id, current_client_id, name FROM employees WHERE id = ?`,
      [employeeId]
    );

    if (!empMaster) {
      return NextResponse.json(
        { ok: false, error: 'Employee not found in Employee Master.' },
        { status: 404 }
      );
    }

    if (!empMaster.current_client_id) {
      return NextResponse.json(
        { ok: false, error: 'Cannot save Salary Master: Employee has no verified client company mapping in Employee Master.' },
        { status: 400 }
      );
    }

    // Verify client company exists in client_companies
    const clientCompany = await queryOne<{ id: string; name: string }>(
      `SELECT id, name FROM client_companies WHERE id = ?`,
      [empMaster.current_client_id]
    );

    if (!clientCompany) {
      return NextResponse.json(
        { ok: false, error: 'Cannot save Salary Master: Employee client company is invalid or no longer exists.' },
        { status: 400 }
      );
    }

    if (!clientId) {
      return NextResponse.json(
        { ok: false, error: 'clientId, employeeId, and effectiveFrom are required' },
        { status: 400 }
      );
    }

    // Verify employee belongs to the selected client company
    if (empMaster.current_client_id !== clientId) {
      return NextResponse.json(
        { ok: false, error: 'Selected employee does not belong to the selected Client Company.' },
        { status: 400 }
      );
    }

    // Enforce the verified client company ID from Employee Master
    const targetClientId = empMaster.current_client_id;
    requireClientAccess(user, targetClientId);

    const effectiveFromDate = effectiveFrom || body.effectiveFromDate;
    const effectiveToDate = effectiveTo || '9999-12-31';

    // Prevent duplicate active or same-period salary structures when creating new
    if (body.overwrite !== true) {
      const exactSame = await queryOne<{ id: string; effective_from: string }>(
        `SELECT id, COALESCE(effective_from_date, effective_from) as effective_from FROM salary_structures
         WHERE employee_id = ? AND client_id = ?
           AND (is_active = 1 OR status = 'active')
           AND COALESCE(effective_from_date, effective_from) = ?
         LIMIT 1`,
        [employeeId, targetClientId, effectiveFromDate]
      );
      if (exactSame) {
        return NextResponse.json(
          {
            ok: false,
            error: `Duplicate salary structure: Employee already has an active salary master for this company and effective date (${exactSame.effective_from}). Use Edit or Salary Revision instead.`,
          },
          { status: 409 }
        );
      }

      const overlapping = await queryOne<{ id: string; effective_from: string }>(
        `SELECT id, COALESCE(effective_from_date, effective_from) as effective_from FROM salary_structures
         WHERE employee_id = ? AND (is_active = 1 OR status = 'active')
           AND COALESCE(effective_from_date, effective_from) <= ?
           AND COALESCE(effective_to, '9999-12-31') >= ?
         LIMIT 1`,
        [employeeId, effectiveToDate, effectiveFromDate]
      );
      if (overlapping) {
        return NextResponse.json(
          {
            ok: false,
            error: `Employee already has an overlapping active salary master (effective from ${overlapping.effective_from}). Use Edit or Salary Revision instead.`,
          },
          { status: 409 }
        );
      }
    }

    const salaryRepo = new SalaryRepository();
    const created = await salaryRepo.createStructure({
      employeeId,
      clientId: targetClientId,
      salaryType: salaryType || 'monthly_fixed',
      baseRatePaise: baseRatePaise ?? grossSalaryPaise ?? totalActualEarningsPaise,
      basicPaise: basicPaise || 0,
      daPaise: daPaise || 0,
      hraPaise: hraPaise || 0,
      otherAllowancePaise: otherAllowancePaise || 0,
      elWagesPaise: elWagesPaise || 0,
      conveyancePaise: conveyancePaise || 0,
      variableTransportPaise: variableTransportPaise || 0,
      washingAllowancePaise: washingAllowancePaise || 0,
      totalActualEarningsPaise,
      grossSalaryPaise,
      totalDeductionsPaise: totalDeductionsPaise || 0,
      netSalaryPaise,
      employerCostPaise,
      effectiveFrom,
      effectiveTo,
      status: status || 'active',
      remarks,
      ratePerDayPaise: ratePerDayPaise ?? (rate_per_day_paise !== undefined ? rate_per_day_paise : (ratePerDay ? Math.round(Number(ratePerDay) * 100) : 0)),
      incentiveRatePerHourPaise: incentiveRatePerHourPaise ?? (incentive_rate_per_hour_paise !== undefined ? incentive_rate_per_hour_paise : (incentiveRatePerHour ? Math.round(Number(incentiveRatePerHour) * 100) : 0)),
      approvedBy: user.id || user.email,
      components,
    });

    return NextResponse.json({ ok: true, structure: created }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
