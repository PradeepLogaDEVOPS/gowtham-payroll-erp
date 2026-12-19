import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getDatabaseClient } from '@/lib/db/sqlite';
import { requireAuth, requireRole, requireClientAccess, resolveAuthorizedClientIds, handleApiError } from '@/lib/auth/serverAuth';
import { PayrollProcessingEngine } from '@/lib/payroll/payrollProcessingEngine';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);
    const clientId = searchParams.get('clientId') || '';
    const period = searchParams.get('period') || '';
    const runId = searchParams.get('runId') || undefined;
    const includeRuns = searchParams.get('includeRuns') === 'true';
    const mode = searchParams.get('mode') || '';

    const db = getDatabaseClient();
    const engine = new PayrollProcessingEngine(db);

    if (runId) {
      const snapshot = await engine.getPayrollRunSnapshot({ runId });
      if (!snapshot) {
        return NextResponse.json({ ok: false, error: 'Payroll run not found' }, { status: 404 });
      }
      requireClientAccess(user, snapshot.run.client_id);
      return NextResponse.json({ ok: true, ...snapshot });
    }

    if (includeRuns && !period) {
      const authorizedIds = resolveAuthorizedClientIds(user, clientId || undefined);
      const effectiveClientId =
        authorizedIds !== null && authorizedIds.length === 1 ? authorizedIds[0] : clientId || 'all';
      const allRuns = await engine.listPayrollRuns({ clientId: effectiveClientId });
      const runs =
        authorizedIds !== null
          ? allRuns.filter((r: any) => authorizedIds.includes(r.client_id))
          : allRuns;
      return NextResponse.json({ ok: true, runs });
    }

    if (!clientId || !/^\d{4}-\d{2}$/.test(period)) {
      return NextResponse.json(
        { ok: false, error: 'clientId and period (YYYY-MM) are required' },
        { status: 400 }
      );
    }

    requireClientAccess(user, clientId);
    if (mode === 'official_payslips') {
      const existingSnapshot = await engine.getPayrollRunSnapshot({ clientId, period });
      if (!existingSnapshot || !['finalized', 'locked'].includes(String(existingSnapshot.run.status))) {
        return NextResponse.json(
          { ok: false, error: 'Official payslips are locked until the payroll run is Finalized.' },
          { status: 409 }
        );
      }
      return NextResponse.json({
        ok: true,
        existingRun: existingSnapshot.run,
        existingRows: existingSnapshot.rows,
        approvals: existingSnapshot.approvals,
      });
    }
    const forcePreview = searchParams.get('forcePreview') === 'true';
    const [existingSnapshot, runs] = await Promise.all([
      engine.getPayrollRunSnapshot({ clientId, period }),
      includeRuns ? engine.listPayrollRuns({ clientId }) : Promise.resolve(undefined),
    ]);

    if (existingSnapshot && existingSnapshot.rows.length > 0 && !forcePreview) {
      const canViewBank = ['superAdmin', 'admin', 'payrollFinance', 'payrollStaff'].includes(user.role);
      const bankMap = (existingSnapshot as any).bankAccountsByEmployeeId || {};
      const sRows = existingSnapshot.rows.map((r) =>
        canViewBank ? { ...r, bankAccountNo: bankMap[r.employeeId] ?? null } : r
      );
      let totalGross = 0;
      let totalDeductions = 0;
      let totalNetPay = 0;
      let ready = 0;
      let warnings = 0;
      let blocked = 0;
      for (const r of sRows) {
        if (r.validationStatus === 'Ready') ready += 1;
        else if (r.validationStatus === 'Warning') warnings += 1;
        else {
          blocked += 1;
          continue;
        }
        totalGross += r.totalEarnings || 0;
        totalDeductions += r.totalDeductions || 0;
        totalNetPay += r.netPay || 0;
      }
      const confirmedRow = await db.execute({
        sql: `SELECT COUNT(*) AS c FROM payroll_manual_deductions WHERE client_id = ? AND period = ? AND is_confirmed = 1`,
        args: [clientId, period],
      });
      const deductionsComplete = Number(confirmedRow.rows[0]?.c || 0);
      const totalEmployees = sRows.length;
      const summary = {
        totalEmployees,
        withSalaryStructure: totalEmployees,
        withValidAttendance: totalEmployees,
        ready,
        warnings,
        blocked,
        totalGross: Math.round(totalGross * 100) / 100,
        totalDeductions: Math.round(totalDeductions * 100) / 100,
        totalNetPay: Math.round(totalNetPay * 100) / 100,
        deductionCompletion: {
          totalEmployees,
          attendanceComplete: totalEmployees,
          earningsComplete: totalEmployees,
          deductionsComplete,
          pendingConfirmations: Math.max(0, totalEmployees - deductionsComplete),
          validationErrors: blocked,
        },
      };

      return NextResponse.json({
        ok: true,
        rows: sRows,
        summary,
        existingRun: existingSnapshot.run,
        existingRows: sRows,
        approvals: existingSnapshot.approvals || [],
        runs,
      });
    }

    const preview = await engine.previewCompanyPayroll({ clientId, period });

    return NextResponse.json({
      ok: true,
      ...preview,
      existingRun: existingSnapshot?.run || null,
      existingRows: existingSnapshot?.rows || null,
      approvals: existingSnapshot?.approvals || [],
      runs,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const body = await request.json();
    const { runId, action, remarks } = body;

    if (!runId || !action) {
      return NextResponse.json(
        { ok: false, error: 'runId and action are required' },
        { status: 400 }
      );
    }

    const db = getDatabaseClient();
    const engine = new PayrollProcessingEngine(db);
    const existing = await engine.getPayrollRunSnapshot({ runId });
    if (!existing) {
      return NextResponse.json({ ok: false, error: 'Payroll run not found' }, { status: 404 });
    }

    requireClientAccess(user, existing.run.client_id);
    const updated = await engine.transitionPayrollRunStatus({
      runId,
      action,
      userId: user.id,
      userEmail: user.email || user.id,
      userRole: user.role,
      remarks,
    });

    return NextResponse.json({ ok: true, ...updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin', 'payrollFinance']);

    const body = await request.json();
    const { clientId, period, allowRecalculate = false } = body;

    if (!clientId || !/^\d{4}-\d{2}$/.test(period || '')) {
      return NextResponse.json(
        { ok: false, error: 'clientId and period (YYYY-MM) are required' },
        { status: 400 }
      );
    }

    requireClientAccess(user, clientId);
    const db = getDatabaseClient();
    const engine = new PayrollProcessingEngine(db);
    const result = await engine.createOrUpdateDraftPayrollRun({
      clientId,
      period,
      userEmail: user.email || user.id,
      allowRecalculate: Boolean(allowRecalculate),
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return handleApiError(err);
  }
}
