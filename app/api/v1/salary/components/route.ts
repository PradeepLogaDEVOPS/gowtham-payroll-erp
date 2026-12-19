import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { SalaryRepository } from '@/lib/db/repositories/salaryRepository';
import { requireAuth, requireRole, handleApiError } from '@/lib/auth/serverAuth';
import { validateFormula, testFormula } from '@/lib/salary/formulaEngine';

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const salaryRepo = new SalaryRepository();

    const { searchParams } = new URL(request.url);
    const versionsFor = searchParams.get('versionsFor');

    if (versionsFor) {
      const versions = await salaryRepo.listComponentFormulaVersions(versionsFor);
      return NextResponse.json({ ok: true, versions });
    }

    const components = await salaryRepo.listComponentDefinitions();
    return NextResponse.json({ ok: true, components });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * POST /api/v1/salary/components
 * Evaluates and tests a formula without saving
 */
export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'payrollFinance', 'hrManager']);

    const body = await request.json();
    const { action, expression, sampleValues, targetComponentCode } = body;

    if (action === 'test' || expression !== undefined) {
      if (!expression || typeof expression !== 'string') {
        return NextResponse.json({ ok: false, error: 'Formula expression is required' }, { status: 400 });
      }

      // Collect existing component formulas for circular check
      const salaryRepo = new SalaryRepository();
      const allComponents = await salaryRepo.listComponentDefinitions();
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
    requireRole(user, ['superAdmin', 'payrollFinance']);

    const body = await request.json();
    const {
      code,
      inputMethod,
      isOverridable,
      description,
      formulaText,
      formulaDefinition,
      clientScope,
      effectiveFrom,
      effectiveTo,
      changeReason,
    } = body;

    if (!code) {
      return NextResponse.json({ ok: false, error: 'Component code is required' }, { status: 400 });
    }

    const salaryRepo = new SalaryRepository();

    let formulaDefJson: string | undefined = undefined;
    if (formulaDefinition) {
      formulaDefJson = typeof formulaDefinition === 'string'
        ? formulaDefinition
        : JSON.stringify(formulaDefinition);
    }

    // Backend validation for formula input method
    if (inputMethod === 'formula' && formulaText) {
      const allComponents = await salaryRepo.listComponentDefinitions();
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

    await salaryRepo.updateComponentDefinition(code, {
      inputMethod,
      isOverridable,
      description,
      formulaText,
      formulaDefinitionJson: formulaDefJson,
      clientScope,
      effectiveFrom,
      effectiveTo,
      changeReason: changeReason || 'Component configuration updated via Formula Builder',
      updatedBy: user.email,
    });

    // If Rate Per Day or Incentive Rate Per Hour formula is updated,
    // automatically recalculate and synchronize reference values across all active salary structures
    if (code === 'rate_per_day' || code === 'incentive_rate_per_hour') {
      await salaryRepo.recalculateSalaryStructureReferenceRates({
        componentCode: code,
        formulaText,
      });
    }

    return NextResponse.json({
      ok: true,
      message: 'Component configuration and formula updated successfully',
    });
  } catch (err) {
    return handleApiError(err);
  }
}
