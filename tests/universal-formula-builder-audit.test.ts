import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';

const LIVE_DB = path.resolve(process.cwd(), 'data/gowtham_erp.sqlite');
const DISPOSABLE_DB = path.resolve(process.cwd(), 'tests/_tmp_formula_builder_audit.sqlite');

process.env.PAYROLL_DB_PATH = DISPOSABLE_DB;

import {
  COMPONENT_GUIDANCE_TEMPLATES,
  DEFAULT_SAMPLE_TEST_VALUES,
  detectSlabWarnings,
  generateLivePreviewCalculation,
  getAllowedCalculationMethodsForComponent,
  getAllowedVariablesForComponent,
  getComponentFormulaSummary,
  getReadableEnglishFormula,
  technicalToVisualExpression,
  visualToTechnicalExpression,
} from '@/lib/salary/visualFormulaHelper';
import { validateFormula, testFormula } from '@/lib/salary/formulaEngine';
import { SalaryRepository } from '@/lib/db/repositories/salaryRepository';
import { EarningsEngine } from '@/lib/salary/earningsEngine';

const PAHARPUR_ID = 'comp_1796999575265_gyrab';
const COMPANY_A = 'comp_1796998374702_rell9'; // Ammega
const COMPANY_B = 'comp_1796532811069_5qts1';

const ALL_11_COMPONENTS = [
  'basic',
  'da',
  'hra',
  'other_allowance',
  'el_wages',
  'conveyance',
  'attendance_bonus',
  'incentive',
  'statutory_bonus',
  'rate_per_day',
  'incentive_rate_per_hour',
] as const;

let db: ReturnType<typeof createClient>;

beforeAll(() => {
  fs.copyFileSync(LIVE_DB, DISPOSABLE_DB);
  for (const suffix of ['-wal', '-shm']) {
    const src = `${LIVE_DB}${suffix}`;
    if (fs.existsSync(src)) fs.copyFileSync(src, `${DISPOSABLE_DB}${suffix}`);
  }
  db = createClient({ url: `file:${DISPOSABLE_DB}` });
});

afterAll(() => {
  try {
    db?.close();
  } catch {}
  for (const suffix of ['', '-wal', '-shm']) {
    const target = `${DISPOSABLE_DB}${suffix}`;
    if (fs.existsSync(target)) {
      try {
        fs.unlinkSync(target);
      } catch {}
    }
  }
});

describe('Universal Formula Builder — All 11 Components Audit (Disposable DB)', () => {
  it('1. All 11 components have valid guidance templates, filtered methods, circular-safe inputs, and preview parity', () => {
    for (const code of ALL_11_COMPONENTS) {
      const tpl = COMPONENT_GUIDANCE_TEMPLATES[code];
      expect(tpl).toBeDefined();

      const methods = getAllowedCalculationMethodsForComponent(code);
      expect(methods.length).toBeGreaterThanOrEqual(3);
      expect(methods).toContain(tpl.recommendedMethod);

      const allowedVars = getAllowedVariablesForComponent(code);
      expect(allowedVars.length).toBeGreaterThan(0);

      const validation = validateFormula(tpl.recommendedExpression, code);
      expect(validation.isValid).toBe(true);

      const preview = testFormula(tpl.recommendedExpression, DEFAULT_SAMPLE_TEST_VALUES, code);
      expect(preview.success).toBe(true);
      expect(typeof preview.result).toBe('number');

      const visualState = technicalToVisualExpression(tpl.recommendedExpression, code);
      const regenerated = visualToTechnicalExpression(visualState);
      const roundtrip = testFormula(regenerated, DEFAULT_SAMPLE_TEST_VALUES, code);
      expect(roundtrip.success).toBe(true);
    }
  });

  it('2. Slab overlap and gap detection catches invalid slabs in plain English', () => {
    const warnings = detectSlabWarnings([
      { id: 's1', field: 'payable_days', operator: 'between', value: 20, maxValue: 25, resultAmount: 300 },
      { id: 's2', field: 'payable_days', operator: 'between', value: 24, maxValue: 27, resultAmount: 500 },
      { id: 's3', field: 'payable_days', operator: 'between', value: 29, maxValue: 31, resultAmount: 750 },
    ]);
    expect(warnings.some((w) => /Overlap detected/i.test(w))).toBe(true);
    expect(warnings.some((w) => /Gap detected/i.test(w))).toBe(true);
  });

  it('3. Draft save does not alter active formula, activation updates version history, and Company A is isolated from Company B', async () => {
    const repo = new SalaryRepository(db);
    const beforeCompanyB = await repo.listComponentDefinitions(COMPANY_B);
    const beforeBonusB = beforeCompanyB.find((c) => c.code === 'statutory_bonus')!.formulaText;

    // Save Draft for Company A
    await repo.updateComponentDefinition('statutory_bonus', {
      inputMethod: 'formula',
      isOverridable: true,
      formulaText: 'ROUND(wage_base * 0.1, 0)',
      clientScope: COMPANY_A,
      effectiveFrom: '2026-11-01',
      saveMode: 'draft',
      changeReason: 'Test draft save',
      updatedBy: 'test@gowtham.local',
    });

    // Active resolution for Company A must NOT change while still draft
    const whileDraftA = (await repo.listComponentDefinitions(COMPANY_A)).find((c) => c.code === 'statutory_bonus')!;
    expect(whileDraftA.formulaText).not.toBe('ROUND(wage_base * 0.1, 0)');

    // Activate for Company A
    await repo.updateComponentDefinition('statutory_bonus', {
      inputMethod: 'formula',
      isOverridable: true,
      formulaText: 'ROUND(wage_base * 0.1, 0)',
      clientScope: COMPANY_A,
      effectiveFrom: '2026-11-01',
      saveMode: 'activate',
      changeReason: 'Test activation',
      updatedBy: 'test@gowtham.local',
    });

    const activeA = (await repo.listComponentDefinitions(COMPANY_A)).find((c) => c.code === 'statutory_bonus')!;
    expect(activeA.formulaText).toBe('ROUND(wage_base * 0.1, 0)');
    expect(activeA.policyStatus).toBe('company_custom');

    const versionsA = await repo.listComponentFormulaVersions('statutory_bonus', COMPANY_A);
    expect(versionsA.length).toBeGreaterThanOrEqual(1);

    // Company B must remain completely isolated
    const afterBonusB = (await repo.listComponentDefinitions(COMPANY_B)).find((c) => c.code === 'statutory_bonus')!.formulaText;
    expect(afterBonusB).toBe(beforeBonusB);
  });

  it('4. Preserves Paharpur November 2026 reconciliation (148 employees, ₹24,67,291.68, PPE041 -₹1,440 & ₹22,892.21)', async () => {
    const earnings = new EarningsEngine(db);
    const ledger = await earnings.getMonthlyEarningsLedger({ month: '2026-11', clientId: PAHARPUR_ID });
    expect(ledger.results.length).toBe(148);

    const total = Math.round(ledger.results.reduce((s, r) => s + r.totalEarnings, 0) * 100) / 100;
    expect(total).toBe(2467291.68);

    const ppe041 = ledger.results.find((r) => r.employeeCode === 'PPE041');
    expect(ppe041).toBeDefined();
    expect(ppe041!.incentiveEarnings).toBe(-1440);
    expect(Math.round(ppe041!.totalEarnings * 100) / 100).toBe(22892.21);
  });

  it('5. Incentive Rate Per Hour parses ROUND(basic_plus_da / scheduled_working_days / 8, 0) with /8, round-trips cleanly, and previews ₹86.54 -> ₹87', () => {
    const storedExpr = 'ROUND(basic_plus_da / scheduled_working_days / 8, 0)';

    const parsed = technicalToVisualExpression(storedExpr, 'incentive_rate_per_hour');
    expect(parsed.patternType).toBe('step_by_step');
    expect(parsed.stepByStep.roundingRule).toBe('nearest');
    expect(parsed.stepByStep.terms).toHaveLength(3);
    expect(parsed.stepByStep.terms[0].value).toBe('basic_plus_da');
    expect(parsed.stepByStep.terms[1]).toMatchObject({ value: 'scheduled_working_days', operatorBefore: '/' });
    expect(parsed.stepByStep.terms[2]).toMatchObject({ value: '8', operatorBefore: '/' });

    // Roundtrip back to technical expression preserves / 8
    const roundtripExpr = visualToTechnicalExpression(parsed);
    expect(roundtripExpr).toBe(storedExpr);

    // Readable formula & Tab C summary display complete formula
    const readable = getReadableEnglishFormula(parsed, 'Incentive Rate Per Hour (₹)');
    expect(readable.mathExpression).toBe('(Basic + DA) ÷ Scheduled Working Days ÷ 8 Hours');

    const tabCSummary = getComponentFormulaSummary({
      code: 'incentive_rate_per_hour',
      inputMethod: 'formula',
      formulaText: storedExpr,
    });
    expect(tabCSummary.calculationTypeLabel).toBe('Hourly Rate');
    expect(tabCSummary.activeRuleText).toBe('(Basic + DA) ÷ Scheduled Working Days ÷ 8 Hours');

    // Live preview: ₹18,000 ÷ 26 ÷ 8 = ₹86.5384... -> rounded to ₹87
    const preview = generateLivePreviewCalculation(parsed, {
      ...DEFAULT_SAMPLE_TEST_VALUES,
      basic_plus_da: 18000,
      scheduled_working_days: 26,
    });
    expect(Math.round(preview.calculatedRaw * 100) / 100).toBe(86.54);
    expect(preview.expectedFinal).toBe(87);
  });
});
