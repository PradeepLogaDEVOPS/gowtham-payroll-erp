import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { SalaryRepository } from '@/lib/db/repositories/salaryRepository';
import { requireAuth, requireRole, handleApiError } from '@/lib/auth/serverAuth';
import { SALARY_VIEW_ROLES, canAccessCompany } from '@/lib/auth/roles';
import {
  APPROVED_VARIABLES,
  validateFormula,
  testFormula,
  evaluateFormula,
} from '@/lib/salary/formulaEngine';
import { queryAll, queryOne } from '@/lib/db/sqlite';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, SALARY_VIEW_ROLES);
    const salaryRepo = new SalaryRepository();

    const { searchParams } = new URL(request.url);
    const versionsFor = searchParams.get('versionsFor');
    const clientId = searchParams.get('clientId') || undefined;
    const includeVariables = searchParams.get('variables');

    if (clientId && clientId !== 'all' && !canAccessCompany(user.role as any, user.assignedClientIds, clientId)) {
      return NextResponse.json({ ok: false, error: 'Forbidden: company access denied' }, { status: 403 });
    }

    if (includeVariables === '1') {
      return NextResponse.json({ ok: true, variables: APPROVED_VARIABLES });
    }

    if (versionsFor) {
      const versions = await salaryRepo.listComponentFormulaVersions(versionsFor, clientId);
      return NextResponse.json({ ok: true, versions });
    }

    const components = await salaryRepo.listComponentDefinitions(clientId);
    return NextResponse.json({ ok: true, components });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * POST /api/v1/salary/components
 * Evaluates/tests a formula or previews Old vs Proposed impact without saving
 */
export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, SALARY_VIEW_ROLES);

    const body = await request.json();
    const {
      action,
      expression,
      oldExpression,
      sampleValues,
      targetComponentCode,
      clientId,
      month,
    } = body;

    if (action === 'preview_impact') {
      if (!expression || typeof expression !== 'string') {
        return NextResponse.json({ ok: false, error: 'Proposed formula expression is required' }, { status: 400 });
      }
      if (clientId && clientId !== 'all' && !canAccessCompany(user.role as any, user.assignedClientIds, clientId)) {
        return NextResponse.json({ ok: false, error: 'Forbidden: company access denied' }, { status: 403 });
      }

      const salaryRepo = new SalaryRepository();
      const allComponents = await salaryRepo.listComponentDefinitions(clientId);
      const existingFormulas: Record<string, string[]> = {};
      let currentActiveExpr = oldExpression;
      for (const comp of allComponents) {
        if (comp.code === targetComponentCode && !currentActiveExpr) {
          currentActiveExpr = comp.formulaText;
        }
        if (comp.code !== targetComponentCode && comp.formulaDefinition?.variables) {
          existingFormulas[comp.code] = comp.formulaDefinition.variables;
        }
      }

      const validation = validateFormula(expression, targetComponentCode, existingFormulas);
      if (!validation.isValid) {
        return NextResponse.json(
          { ok: false, error: validation.error || 'Proposed formula validation failed', warnings: validation.warnings || [] },
          { status: 400 }
        );
      }

      const targetMonth = month || new Date().toISOString().slice(0, 7);
      const [yStr, mStr] = targetMonth.split('-');
      const calendarDays = yStr && mStr ? new Date(parseInt(yStr, 10), parseInt(mStr, 10), 0).getDate() : 30;

      const calCfg = clientId && clientId !== 'all'
        ? await queryOne<any>(
            {
              sql: `SELECT weekly_off_days, scheduled_working_days, manual_scheduled_working_days, payroll_salary_divisor FROM company_work_calendar_configs WHERE client_id = ? AND month = ?`,
              args: [clientId, targetMonth],
            }
          ).catch(() => null)
        : null;

      const schedWo = calCfg?.weekly_off_days ?? 4;
      const autoSchedWd = Math.max(1, calendarDays - schedWo);
      const manualSchedWd =
        calCfg?.manual_scheduled_working_days !== undefined &&
        calCfg?.manual_scheduled_working_days !== null &&
        calCfg.manual_scheduled_working_days >= 1 &&
        calCfg.manual_scheduled_working_days <= calendarDays
          ? Number(calCfg.manual_scheduled_working_days)
          : null;
      const schedWd = manualSchedWd ?? autoSchedWd;
      const divisor = calCfg?.payroll_salary_divisor && calCfg.payroll_salary_divisor > 0 ? calCfg.payroll_salary_divisor : schedWd;

      const scopeFilter = clientId && clientId !== 'all' ? 'AND e.client_id = ?' : '';
      const empArgs = clientId && clientId !== 'all' ? [targetMonth, clientId] : [targetMonth];
      const empRows = await queryAll<any>({
        sql: `SELECT e.id as employee_id, e.employee_code, e.name,
                     ss.basic_paise, ss.da_paise, ss.hra_paise, ss.other_allowance_paise,
                     ss.el_wages_paise, ss.total_actual_earnings_paise,
                     mas.present_days, mas.public_holidays, mas.absent_days,
                     mas.weekly_offs, mas.half_days, mas.payable_days, mas.ot_hours
              FROM employees e
              LEFT JOIN salary_structures ss ON ss.employee_id = e.id AND ss.status = 'active'
              LEFT JOIN monthly_attendance_summaries mas ON mas.employee_id = e.id AND mas.month = ?
              WHERE e.status = 'active' ${scopeFilter}
              ORDER BY e.employee_code ASC
              LIMIT 10`,
        args: empArgs,
      });

      const comparisons = empRows.map((row: any) => {
        const actualBasic = Math.round((row.basic_paise || 0) / 100);
        const actualDa = Math.round((row.da_paise || 0) / 100);
        const actualHra = Math.round((row.hra_paise || 0) / 100);
        const actualOther = Math.round((row.other_allowance_paise || 0) / 100);
        const actualEl = Math.round((row.el_wages_paise || 0) / 100);
        const totalActual = Math.round((row.total_actual_earnings_paise || 0) / 100) || (actualBasic + actualDa + actualHra + actualOther + actualEl);
        const payableDays = row.payable_days ?? schedWd;
        const earnedBasic = divisor > 0 ? Math.round((actualBasic / divisor) * payableDays) : actualBasic;
        const earnedDa = divisor > 0 ? Math.round((actualDa / divisor) * payableDays) : actualDa;

        const ctx: Record<string, number> = {
          actual_basic: actualBasic,
          actual_da: actualDa,
          actual_basic_da: actualBasic + actualDa,
          basic_plus_da: actualBasic + actualDa,
          actual_hra: actualHra,
          actual_other_allowance: actualOther,
          actual_el_wages: actualEl,
          total_actual: totalActual,
          earned_basic: earnedBasic,
          earned_da: earnedDa,
          earned_basic_da: earnedBasic + earnedDa,
          wage_base: earnedBasic + earnedDa,
          percentage_rate: 8.33,
          calendar_days: calendarDays,
          scheduled_working_days: schedWd,
          payroll_salary_divisor: divisor,
          scheduled_weekly_off_days: schedWo,
          working_days: payableDays,
          payable_days: payableDays,
          present_days: row.present_days ?? payableDays,
          public_holidays: row.public_holidays ?? 0,
          absent_days: row.absent_days ?? 0,
          weekly_offs: row.weekly_offs ?? schedWo,
          half_days: row.half_days ?? 0,
          ot_hours: row.ot_hours ?? 0,
          incentive_hours: row.ot_hours ?? 0,
          rate_per_day: schedWd > 0 ? Math.round(totalActual / schedWd) : 0,
          incentive_rate_per_hour: schedWd > 0 ? Math.round((actualBasic + actualDa) / schedWd / 8) : 0,
          incentive_rate: schedWd > 0 ? Math.round((actualBasic + actualDa) / schedWd / 8) : 0,
        };

        const oldEval = currentActiveExpr ? evaluateFormula(currentActiveExpr, ctx) : { success: true, value: 0 };
        const newEval = evaluateFormula(expression, ctx);
        const existingResult = oldEval.success ? Math.round(oldEval.value) : 0;
        const proposedResult = newEval.success ? Math.round(newEval.value) : 0;

        return {
          employeeId: row.employee_id,
          employeeCode: row.employee_code,
          employeeName: row.name,
          payableDays,
          existingResult,
          proposedResult,
          difference: proposedResult - existingResult,
          error: newEval.success ? undefined : newEval.error,
        };
      });

      const totalExisting = comparisons.reduce((s: number, r: any) => s + r.existingResult, 0);
      const totalProposed = comparisons.reduce((s: number, r: any) => s + r.proposedResult, 0);

      return NextResponse.json({
        ok: true,
        month: targetMonth,
        warnings: validation.warnings || [],
        employees: comparisons,
        totalExisting,
        totalProposed,
        totalImpact: totalProposed - totalExisting,
      });
    }

    if (action === 'test' || expression !== undefined) {
      if (!expression || typeof expression !== 'string') {
        return NextResponse.json({ ok: false, error: 'Formula expression is required' }, { status: 400 });
      }

      const salaryRepo = new SalaryRepository();
      const allComponents = await salaryRepo.listComponentDefinitions(clientId);
      const existingFormulas: Record<string, string[]> = {};
      for (const comp of allComponents) {
        if (comp.formulaDefinition?.variables) {
          existingFormulas[comp.code] = comp.formulaDefinition.variables;
        }
      }

      const testResult = testFormula(
        expression,
        sampleValues || {},
        targetComponentCode,
        existingFormulas
      );

      if (!testResult.success) {
        return NextResponse.json(
          { ok: false, error: testResult.error || 'Formula test failed' },
          { status: 400 }
        );
      }

      return NextResponse.json({
        ok: true,
        result: testResult.result,
        formattedResult: testResult.formattedResult,
        resolvedVariables: testResult.resolvedVariables,
      });
    }

    return NextResponse.json({ ok: false, error: 'Unknown action' }, { status: 400 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    // Only superAdmin can create, edit, activate, deactivate, or roll back formula policies
    requireRole(user, ['superAdmin']);

    const body = await request.json();
    const {
      action,
      code,
      targetVersionId,
      inputMethod,
      isOverridable,
      description,
      formulaText,
      formulaDefinition,
      clientScope,
      effectiveFrom,
      effectiveTo,
      ruleMode,
      visualRulesJson,
      changeReason,
      saveMode,
      isActive,
    } = body;

    if (!code) {
      return NextResponse.json({ ok: false, error: 'Component code is required' }, { status: 400 });
    }

    const salaryRepo = new SalaryRepository();

    if (action === 'rollback') {
      if (!targetVersionId) {
        return NextResponse.json({ ok: false, error: 'targetVersionId is required for rollback' }, { status: 400 });
      }
      const res = await salaryRepo.rollbackComponentFormulaVersion({
        code,
        targetVersionId,
        clientScope,
        changeReason: changeReason || 'Rollback to historical formula version',
        updatedBy: user.email,
      });
      return NextResponse.json({
        ok: true,
        version: res.newVersion,
        message: `Rolled back successfully as version v${res.newVersion}`,
      });
    }

    if (action === 'activate_version') {
      if (!targetVersionId) {
        return NextResponse.json({ ok: false, error: 'targetVersionId is required to activate' }, { status: 400 });
      }
      const res = await salaryRepo.activateFormulaVersion({
        code,
        targetVersionId,
        updatedBy: user.email,
      });
      return NextResponse.json({
        ok: true,
        version: res.version,
        message: `Activated formula version v${res.version}`,
      });
    }

    if (action === 'reset_to_global') {
      if (!clientScope || clientScope === 'all') {
        return NextResponse.json({ ok: false, error: 'Company clientScope is required to reset to Global Default' }, { status: 400 });
      }
      await salaryRepo.deactivateCompanyFormulaOverride({
        code,
        clientScope,
        changeReason: changeReason || 'Reset company override to Global Default',
        updatedBy: user.email,
      });
      return NextResponse.json({
        ok: true,
        message: 'Company override deactivated; company now inherits Global Default',
      });
    }

    let formulaDefJson: string | undefined = undefined;
    if (formulaDefinition) {
      formulaDefJson = typeof formulaDefinition === 'string'
        ? formulaDefinition
        : JSON.stringify(formulaDefinition);
    }

    // Backend validation for formula input method
    if (inputMethod === 'formula' && formulaText) {
      const allComponents = await salaryRepo.listComponentDefinitions(clientScope);
      const existingFormulas: Record<string, string[]> = {};
      for (const comp of allComponents) {
        if (comp.code !== code && comp.formulaDefinition?.variables) {
          existingFormulas[comp.code] = comp.formulaDefinition.variables;
        }
      }

      const validation = validateFormula(formulaText, code, existingFormulas);
      if (!validation.isValid) {
        return NextResponse.json(
          { ok: false, error: validation.error || 'Invalid formula definition' },
          { status: 400 }
        );
      }
    }

    const saveRes = await salaryRepo.updateComponentDefinition(code, {
      inputMethod,
      isOverridable,
      description,
      formulaText,
      formulaDefinitionJson: formulaDefJson,
      clientScope: clientScope || 'all',
      effectiveFrom,
      effectiveTo,
      ruleMode,
      visualRulesJson: typeof visualRulesJson === 'string' ? visualRulesJson : visualRulesJson ? JSON.stringify(visualRulesJson) : null,
      changeReason: changeReason || 'Component configuration updated via Tab C Formula Builder',
      updatedBy: user.email,
      saveMode: saveMode === 'draft' ? 'draft' : 'activate',
      isActive: isActive === false ? false : true,
    });

    // Only recalculate global reference rates when activating Global Default ('all')
    if (saveMode !== 'draft' && (!clientScope || clientScope === 'all') && (code === 'rate_per_day' || code === 'incentive_rate_per_hour')) {
      await salaryRepo.recalculateSalaryStructureReferenceRates({
        componentCode: code,
        formulaText,
      });
    }

    return NextResponse.json({
      ok: true,
      version: saveRes.version,
      message: 'Component configuration and formula updated successfully',
    });
  } catch (err) {
    return handleApiError(err);
  }
}
