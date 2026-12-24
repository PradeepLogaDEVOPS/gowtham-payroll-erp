import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getDatabaseClient, queryAll, queryOne, execute } from '@/lib/db/sqlite';
import { requireAuth, requireRole, requireClientAccess, handleApiError } from '@/lib/auth/serverAuth';
import { PayrollProcessingEngine } from '@/lib/payroll/payrollProcessingEngine';
import {
  previewBulkDeductionsImport,
  commitBulkDeductionsImport,
} from '@/lib/payroll/bulkDeductionsService';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);
    const clientId = searchParams.get('clientId') || '';
    const period = searchParams.get('period') || '';

    if (!clientId || !/^\d{4}-\d{2}$/.test(period)) {
      return NextResponse.json(
        { ok: false, error: 'clientId and period (YYYY-MM) are required' },
        { status: 400 }
      );
    }

    requireClientAccess(user, clientId);
    const db = getDatabaseClient();
    const deductions = await queryAll(
      {
        sql: `SELECT d.*, e.employee_code, e.name as employee_name
              FROM payroll_manual_deductions d
              JOIN employees e ON d.employee_id = e.id
              WHERE d.client_id = ? AND d.period = ?
              ORDER BY e.employee_code ASC`,
        args: [clientId, period],
      },
      db
    );

    return NextResponse.json({ ok: true, deductions });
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
      action,
      clientId,
      employeeId,
      employeeIds,
      period,
      professionalTax = 0,
      canteen = 0,
      uniform = 0,
      advance = 0,
      room = 0,
      lwf = 0,
      employerLwf = 0,
      serviceCharge = 0,
      employerUniform = 0,
      canteenOverride = null,
      canteenOverrideReason = null,
      reason = '',
      approvalStatus = 'approved',
      rejectDuplicate = false,
    } = body;

    if (!clientId || !/^\d{4}-\d{2}$/.test(period || '')) {
      return NextResponse.json(
        { ok: false, error: 'clientId and period (YYYY-MM) are required' },
        { status: 400 }
      );
    }

    requireClientAccess(user, clientId);
    const db = getDatabaseClient();
    const now = new Date().toISOString();

    // Prevent modifications to finalized/locked/submitted/approved payroll runs
    const existingRun = await queryOne<{ id: string; status: string }>(
      {
        sql: `SELECT id, status FROM payroll_runs WHERE client_id = ? AND payroll_period = ? AND status != 'cancelled' LIMIT 1`,
        args: [clientId, period],
      },
      db
    );
    if (existingRun) {
      if (['finalized', 'locked', 'paid'].includes(existingRun.status)) {
        return NextResponse.json(
          { ok: false, error: `Cannot modify deductions: payroll run for ${period} is ${existingRun.status}.` },
          { status: 409 }
        );
      }
      const latestApp = await queryOne<{ to_status: string }>(
        {
          sql: `SELECT to_status FROM payroll_approvals WHERE payroll_run_id = ? ORDER BY performed_at DESC LIMIT 1`,
          args: [existingRun.id],
        },
        db
      );
      if (latestApp && ['Submitted for Approval', 'Approved', 'Finalized', 'Locked', 'Paid'].includes(latestApp.to_status)) {
        return NextResponse.json(
          { ok: false, error: `Cannot modify deductions: payroll run for ${period} is in '${latestApp.to_status}' stage. Reject back to Draft first.` },
          { status: 409 }
        );
      }
    }

    const cols = await queryAll<{ name: string }>({ sql: `PRAGMA table_info(payroll_manual_deductions)`, args: [] }, db);
    const hasConfirmCols = cols.some((c) => c.name === 'is_confirmed');
    const hasManualPtCols = cols.some((c) => c.name === 'pt_paise');

    // Bulk Excel Import Preview (read-only, zero DB writes)
    if (action === 'bulk_import_preview') {
      const rows = Array.isArray(body.rows) ? body.rows : [];
      const preview = await previewBulkDeductionsImport(db, { clientId, period, rows });
      return NextResponse.json({ ok: true, preview });
    }

    // Bulk Excel Import Commit (atomic transaction)
    if (action === 'bulk_import_commit') {
      if (body.explicitConfirmation !== true) {
        return NextResponse.json(
          { ok: false, error: 'Explicit confirmation is required to commit bulk deductions import.' },
          { status: 400 }
        );
      }
      const rows = Array.isArray(body.rows) ? body.rows : [];
      const result = await commitBulkDeductionsImport(db, {
        clientId,
        period,
        rows,
        importHash: body.importHash,
        reason: body.reason,
        actor: { id: user.id, email: user.email || user.id },
      });
      return NextResponse.json({ ok: true, result });
    }

    // Bulk explicit zero confirmation for unconfirmed employees in this company & period
    if (action === 'confirm_zero_bulk') {
      if (!['superAdmin', 'payrollFinance'].includes(user.role)) {
        return NextResponse.json(
          {
            ok: false,
            error: `Forbidden: Role '${user.role}' is not authorized for bulk zero confirmation. Only Super Admin or Payroll Finance may authorize.`,
          },
          { status: 403 }
        );
      }
      if (body.explicitConfirmation !== true) {
        return NextResponse.json(
          { ok: false, error: 'Explicit authorized confirmation (explicitConfirmation: true) is required for bulk zero confirmation.' },
          { status: 400 }
        );
      }

      let targetEmps: Array<{ id: string; employee_code: string }> = [];
      if (Array.isArray(employeeIds) && employeeIds.length > 0) {
        const foundEmps = await queryAll<{ id: string; employee_code: string; current_client_id: string }>(
          {
            sql: `SELECT id, employee_code, current_client_id FROM employees WHERE id IN (${employeeIds.map(() => '?').join(',')})`,
            args: [...employeeIds],
          },
          db
        );
        if (foundEmps.length !== employeeIds.length) {
          return NextResponse.json(
            { ok: false, error: 'One or more employeeIds do not exist.' },
            { status: 400 }
          );
        }
        const crossCompany = foundEmps.filter((e) => e.current_client_id !== clientId);
        if (crossCompany.length > 0) {
          return NextResponse.json(
            { ok: false, error: `Cross-company confirmation rejected for employee(s): ${crossCompany.map((e) => e.employee_code).join(', ')}` },
            { status: 400 }
          );
        }
        targetEmps = foundEmps.map((e) => ({ id: e.id, employee_code: e.employee_code }));
      } else {
        targetEmps = await queryAll<{ id: string; employee_code: string }>(
          {
            sql: `SELECT id, employee_code FROM employees WHERE current_client_id = ? AND status != 'archived'`,
            args: [clientId],
          },
          db
        );
      }

      const existingDeds = await queryAll<{ employee_id: string }>(
        { sql: `SELECT employee_id FROM payroll_manual_deductions WHERE client_id = ? AND period = ?`, args: [clientId, period] },
        db
      );
      const existingSet = new Set(existingDeds.map((d) => d.employee_id));
      let confirmedCount = 0;

      const tx = await db.transaction('write');
      try {
        for (const emp of targetEmps) {
          if (existingSet.has(emp.id)) continue;
          const id = `pmd_${clientId}_${emp.id}_${period}`;
          const confirmReason = reason || 'Explicitly confirmed zero manual deductions';
          if (hasConfirmCols) {
            await tx.execute({
              sql: `INSERT INTO payroll_manual_deductions (
                      id, client_id, employee_id, period,
                      uniform_paise, advance_paise, room_paise, lwf_paise, employer_lwf_paise,
                      reason, entered_by, approval_status, approved_by, approved_at,
                      is_confirmed, confirmed_by, confirmed_at, source, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, 0, 0, 0, 0, 0, ?, ?, 'approved', ?, ?, 1, ?, ?, 'zero_confirmed', ?, ?)`,
              args: [
                id,
                clientId,
                emp.id,
                period,
                confirmReason,
                user.email || user.id,
                user.email || user.id,
                now,
                user.email || user.id,
                now,
                now,
                now,
              ],
            });
          } else {
            await tx.execute({
              sql: `INSERT INTO payroll_manual_deductions (
                      id, client_id, employee_id, period,
                      uniform_paise, advance_paise, room_paise, lwf_paise, employer_lwf_paise,
                      reason, entered_by, approval_status, approved_by, approved_at, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, 0, 0, 0, 0, 0, ?, ?, 'approved', ?, ?, ?, ?)`,
              args: [id, clientId, emp.id, period, confirmReason, user.email || user.id, user.email || user.id, now, now, now],
            });
          }

          await tx.execute({
            sql: `INSERT INTO audit_logs (
                    id, user_id, user_email, action, module, record_id, client_id,
                    previous_value_json, new_value_json, reason, ip_address, timestamp
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL, ?)`,
            args: [
              `aud_${Date.now()}_${emp.employee_code}_${Math.random().toString(36).slice(2, 6)}`,
              user.id,
              user.email || user.id,
              'CONFIRM_ZERO_DEDUCTIONS',
              'payroll_deductions',
              id,
              clientId,
              JSON.stringify({ employeeId: emp.id, employeeCode: emp.employee_code, period, uniform: 0, advance: 0, room: 0, lwf: 0, employerLwf: 0, source: 'zero_confirmed' }),
              confirmReason,
              now,
            ],
          });

          confirmedCount += 1;
        }
        await tx.commit();
      } catch (err) {
        await tx.rollback();
        throw err;
      }

      const engine = new PayrollProcessingEngine(db);
      const syncResult = await engine.syncDraftRunAfterManualDeductionChange({
        clientId,
        period,
        userEmail: user.email || user.id,
      });

      return NextResponse.json({ ok: true, confirmedCount, syncResult });
    }

    if (!employeeId) {
      return NextResponse.json(
        { ok: false, error: 'employeeId is required' },
        { status: 400 }
      );
    }

    // Verify employee belongs to clientId (prevent cross-company mismatch)
    const empCheck = await queryOne<{ id: string; current_client_id: string }>(
      { sql: `SELECT id, current_client_id FROM employees WHERE id = ? LIMIT 1`, args: [employeeId] },
      db
    );
    if (!empCheck) {
      return NextResponse.json({ ok: false, error: `Employee '${employeeId}' not found.` }, { status: 404 });
    }
    if (empCheck.current_client_id !== clientId) {
      return NextResponse.json(
        { ok: false, error: `Employee/company mismatch: employee '${employeeId}' belongs to '${empCheck.current_client_id}', not '${clientId}'.` },
        { status: 400 }
      );
    }

    for (const [k, v] of Object.entries({
      professionalTax,
      canteen,
      uniform,
      advance,
      room,
      lwf,
      employerLwf,
      serviceCharge,
      employerUniform,
    })) {
      if (Number(v) < 0 || isNaN(Number(v))) {
        return NextResponse.json(
          { ok: false, error: `Invalid ${k} amount: must be non-negative` },
          { status: 400 }
        );
      }
    }
    if (canteenOverride !== null && canteenOverride !== undefined && (Number(canteenOverride) < 0 || isNaN(Number(canteenOverride)))) {
      return NextResponse.json(
        { ok: false, error: 'Invalid canteenOverride amount: must be non-negative' },
        { status: 400 }
      );
    }

    if (rejectDuplicate) {
      const dup = await queryOne<{ id: string }>(
        { sql: `SELECT id FROM payroll_manual_deductions WHERE client_id = ? AND employee_id = ? AND period = ? LIMIT 1`, args: [clientId, employeeId, period] },
        db
      );
      if (dup) {
        return NextResponse.json(
          { ok: false, error: `Duplicate manual deduction entry for employee ${employeeId} in ${period}.` },
          { status: 409 }
        );
      }
    }

    const prevRow = await queryOne<any>(
      {
        sql: `SELECT uniform_paise, advance_paise, room_paise, lwf_paise, employer_lwf_paise, approval_status
              FROM payroll_manual_deductions WHERE client_id = ? AND employee_id = ? AND period = ? LIMIT 1`,
        args: [clientId, employeeId, period],
      },
      db
    );

    const id = `pmd_${clientId}_${employeeId}_${period}`;
    const resolvedCanteenVal =
      canteenOverride !== null && canteenOverride !== undefined ? Number(canteenOverride) : Number(canteen || 0);
    const canteenOverridePaise =
      canteenOverride !== null && canteenOverride !== undefined ? Math.round(Number(canteenOverride) * 100) : null;

    if (hasConfirmCols && hasManualPtCols) {
      await execute(
        {
          sql: `INSERT INTO payroll_manual_deductions (
                  id, client_id, employee_id, period,
                  pt_paise, canteen_paise, uniform_paise, advance_paise, room_paise, lwf_paise, employer_lwf_paise,
                  service_charge_paise, empr_uniform_paise,
                  canteen_override_paise, canteen_override_reason,
                  reason, entered_by, approval_status, approved_by, approved_at,
                  is_confirmed, confirmed_by, confirmed_at, source, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 'manual', ?, ?)
                ON CONFLICT(client_id, employee_id, period) DO UPDATE SET
                  pt_paise = excluded.pt_paise,
                  canteen_paise = excluded.canteen_paise,
                  uniform_paise = excluded.uniform_paise,
                  advance_paise = excluded.advance_paise,
                  room_paise = excluded.room_paise,
                  lwf_paise = excluded.lwf_paise,
                  employer_lwf_paise = excluded.employer_lwf_paise,
                  service_charge_paise = excluded.service_charge_paise,
                  empr_uniform_paise = excluded.empr_uniform_paise,
                  canteen_override_paise = excluded.canteen_override_paise,
                  canteen_override_reason = excluded.canteen_override_reason,
                  reason = excluded.reason,
                  entered_by = excluded.entered_by,
                  approval_status = excluded.approval_status,
                  approved_by = excluded.approved_by,
                  approved_at = excluded.approved_at,
                  is_confirmed = 1,
                  confirmed_by = excluded.confirmed_by,
                  confirmed_at = excluded.confirmed_at,
                  source = 'manual',
                  updated_at = excluded.updated_at`,
          args: [
            id,
            clientId,
            employeeId,
            period,
            Math.round(Number(professionalTax || 0) * 100),
            Math.round(resolvedCanteenVal * 100),
            Math.round(Number(uniform || 0) * 100),
            Math.round(Number(advance || 0) * 100),
            Math.round(Number(room || 0) * 100),
            Math.round(Number(lwf || 0) * 100),
            Math.round(Number(employerLwf || 0) * 100),
            Math.round(Number(serviceCharge || 0) * 100),
            Math.round(Number(employerUniform || 0) * 100),
            canteenOverridePaise,
            canteenOverrideReason ? String(canteenOverrideReason).trim() : null,
            String(reason || '').trim() || null,
            user.email || user.id,
            approvalStatus,
            approvalStatus === 'approved' ? user.email || user.id : null,
            approvalStatus === 'approved' ? now : null,
            user.email || user.id,
            now,
            now,
            now,
          ],
        },
        db
      );
    } else if (hasConfirmCols) {
      await execute(
        {
          sql: `INSERT INTO payroll_manual_deductions (
                  id, client_id, employee_id, period,
                  uniform_paise, advance_paise, room_paise, lwf_paise, employer_lwf_paise,
                  canteen_override_paise, canteen_override_reason,
                  reason, entered_by, approval_status, approved_by, approved_at,
                  is_confirmed, confirmed_by, confirmed_at, source, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 'manual', ?, ?)
                ON CONFLICT(client_id, employee_id, period) DO UPDATE SET
                  uniform_paise = excluded.uniform_paise,
                  advance_paise = excluded.advance_paise,
                  room_paise = excluded.room_paise,
                  lwf_paise = excluded.lwf_paise,
                  employer_lwf_paise = excluded.employer_lwf_paise,
                  canteen_override_paise = excluded.canteen_override_paise,
                  canteen_override_reason = excluded.canteen_override_reason,
                  reason = excluded.reason,
                  entered_by = excluded.entered_by,
                  approval_status = excluded.approval_status,
                  approved_by = excluded.approved_by,
                  approved_at = excluded.approved_at,
                  is_confirmed = 1,
                  confirmed_by = excluded.confirmed_by,
                  confirmed_at = excluded.confirmed_at,
                  source = 'manual',
                  updated_at = excluded.updated_at`,
          args: [
            id,
            clientId,
            employeeId,
            period,
            Math.round(Number(uniform || 0) * 100),
            Math.round(Number(advance || 0) * 100),
            Math.round(Number(room || 0) * 100),
            Math.round(Number(lwf || 0) * 100),
            Math.round(Number(employerLwf || 0) * 100),
            canteenOverridePaise,
            canteenOverrideReason ? String(canteenOverrideReason).trim() : null,
            String(reason || '').trim() || null,
            user.email || user.id,
            approvalStatus,
            approvalStatus === 'approved' ? user.email || user.id : null,
            approvalStatus === 'approved' ? now : null,
            user.email || user.id,
            now,
            now,
            now,
          ],
        },
        db
      );
    } else {
      await execute(
        {
          sql: `INSERT INTO payroll_manual_deductions (
                  id, client_id, employee_id, period,
                  uniform_paise, advance_paise, room_paise, lwf_paise, employer_lwf_paise,
                  reason, entered_by, approval_status, approved_by, approved_at, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(client_id, employee_id, period) DO UPDATE SET
                  uniform_paise = excluded.uniform_paise,
                  advance_paise = excluded.advance_paise,
                  room_paise = excluded.room_paise,
                  lwf_paise = excluded.lwf_paise,
                  employer_lwf_paise = excluded.employer_lwf_paise,
                  reason = excluded.reason,
                  entered_by = excluded.entered_by,
                  approval_status = excluded.approval_status,
                  approved_by = excluded.approved_by,
                  approved_at = excluded.approved_at,
                  updated_at = excluded.updated_at`,
          args: [
            id,
            clientId,
            employeeId,
            period,
            Math.round(Number(uniform || 0) * 100),
            Math.round(Number(advance || 0) * 100),
            Math.round(Number(room || 0) * 100),
            Math.round(Number(lwf || 0) * 100),
            Math.round(Number(employerLwf || 0) * 100),
            String(reason || '').trim() || null,
            user.email || user.id,
            approvalStatus,
            approvalStatus === 'approved' ? user.email || user.id : null,
            approvalStatus === 'approved' ? now : null,
            now,
            now,
          ],
        },
        db
      );
    }

    await execute(
      {
        sql: `INSERT INTO audit_logs (
                id, user_id, user_email, action, module, record_id, client_id,
                previous_value_json, new_value_json, reason, ip_address, timestamp
              ) VALUES (?, ?, ?, ?, 'payroll_deductions', ?, ?, ?, ?, ?, NULL, ?)`,
        args: [
          `aud_${Date.now()}_${employeeId}_${Math.random().toString(36).slice(2, 6)}`,
          user.id,
          user.email || user.id,
          prevRow ? 'UPDATE_MANUAL_DEDUCTIONS' : 'CREATE_MANUAL_DEDUCTIONS',
          id,
          clientId,
          prevRow ? JSON.stringify(prevRow) : null,
          JSON.stringify({
            employeeId,
            period,
            professionalTax: Number(professionalTax || 0),
            canteen: resolvedCanteenVal,
            uniform: Number(uniform || 0),
            advance: Number(advance || 0),
            room: Number(room || 0),
            lwf: Number(lwf || 0),
            employerLwf: Number(employerLwf || 0),
            serviceCharge: Number(serviceCharge || 0),
            employerUniform: Number(employerUniform || 0),
            canteenOverride: canteenOverridePaise !== null ? canteenOverridePaise / 100 : null,
            approvalStatus,
          }),
          String(reason || '').trim() || 'Manual deduction updated',
          now,
        ],
      },
      db
    );

    const engine = new PayrollProcessingEngine(db);
    const syncResult = await engine.syncDraftRunAfterManualDeductionChange({
      clientId,
      period,
      userEmail: user.email || user.id,
    });

    return NextResponse.json({ ok: true, id, syncResult });
  } catch (err) {
    return handleApiError(err);
  }
}
