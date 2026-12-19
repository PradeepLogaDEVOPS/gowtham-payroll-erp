import { describe, it, expect, beforeAll } from 'vitest';
import {
  tokenize,
  FormulaParser,
  validateFormula,
  testFormula,
  detectCircularDependency,
  evaluateBonusConfig,
  APPROVED_VARIABLES,
  ALLOWED_VARIABLE_IDS,
} from '@/lib/salary/formulaEngine';
import { SalaryRepository } from '@/lib/db/repositories/salaryRepository';
import { getDatabaseClient, queryAll, queryOne } from '@/lib/db/sqlite';

describe('FORMULA BUILDER & SAFE ENGINE COMPREHENSIVE TESTS', () => {
  // ── TEST 1: Basic + DA = Basic + DA ──────────────────────────────
  it('TEST 1: Evaluates Basic + DA = Actual Basic + Actual DA correctly', () => {
    const expr = 'actual_basic + actual_da';
    const sample = {
      actual_basic: 15000,
      actual_da: 3000,
    };

    const res = testFormula(expr, sample);
    expect(res.success).toBe(true);
    expect(res.result).toBe(18000);
    expect(res.formattedResult).toBe('₹ 18,000.00');

    // Test with Earned Basic + DA
    const earnedExpr = 'earned_basic + earned_da';
    const earnedSample = {
      earned_basic: 13000,
      earned_da: 2600,
    };
    const earnedRes = testFormula(earnedExpr, earnedSample);
    expect(earnedRes.success).toBe(true);
    expect(earnedRes.result).toBe(15600);
  });

  // ── TEST 2: Incentive = Eligible Hours × Rate ────────────────────
  it('TEST 2: Evaluates Incentive = Eligible Incentive Hours × Rate correctly', () => {
    // Canonical variable names
    const expr = 'ot_hours * incentive_rate';
    const sample = {
      ot_hours: 44,
      incentive_rate: 100,
    };

    const res = testFormula(expr, sample);
    expect(res.success).toBe(true);
    expect(res.result).toBe(4400);
    expect(res.formattedResult).toBe('₹ 4,400.00');

    // Test with human-friendly multiplication symbol '×'
    const symbolExpr = 'ot_hours × incentive_rate';
    const symbolRes = testFormula(symbolExpr, sample);
    expect(symbolRes.success).toBe(true);
    expect(symbolRes.result).toBe(4400);
  });

  // ── TEST 3: Bonus = Eligible Wage Base × Configured Rate ──────────
  it('TEST 3: Evaluates Bonus = Eligible Wage Base × Configured Rate correctly', () => {
    const expr = 'ROUND(wage_base * (percentage_rate / 100), 0)';
    const sample = {
      wage_base: 15600,
      percentage_rate: 8.33,
    };

    const res = testFormula(expr, sample);
    expect(res.success).toBe(true);
    // 15600 * 0.0833 = 1299.48 -> rounded = 1299
    expect(res.result).toBe(1299);

    // Test evaluateBonusConfig with ceiling cap
    const bonusResWithCap = evaluateBonusConfig(
      {
        percentageRate: 8.33,
        wageBase: 'earned_basic_da',
        eligibilityConditions: [{ id: 'c1', field: 'payable_days', operator: '>=', value: 1 }],
        wageCeilingPaise: 700000, // ₹7,000 ceiling
        roundingRule: 'nearest',
        allowOverride: true,
      },
      {
        earned_basic: 13000,
        earned_da: 2600,
        payable_days: 26,
      }
    );
    expect(bonusResWithCap.eligible).toBe(true);
    expect(bonusResWithCap.wageBaseAmount).toBe(15600);
    expect(bonusResWithCap.cappedWageBase).toBe(7000); // capped at ₹7,000
    // 7000 * 0.0833 = 583.1 -> rounded = 583
    expect(bonusResWithCap.roundedBonus).toBe(583);

    // Test eligibility condition failure
    const notEligibleRes = evaluateBonusConfig(
      {
        percentageRate: 8.33,
        wageBase: 'earned_basic_da',
        eligibilityConditions: [{ id: 'c1', field: 'payable_days', operator: '>=', value: 30 }],
        wageCeilingPaise: null,
        roundingRule: 'nearest',
        allowOverride: true,
      },
      {
        earned_basic: 13000,
        earned_da: 2600,
        payable_days: 26, // Less than 30
      }
    );
    expect(notEligibleRes.eligible).toBe(false);
    expect(notEligibleRes.roundedBonus).toBe(0);
    expect(notEligibleRes.reason).toContain('payable_days');
  });

  // ── TEST 4: Invalid formulas are rejected ────────────────────────
  it('TEST 4: Rejects invalid formulas, unknown variables, syntax errors, and zero division', () => {
    // 1. Empty formula
    expect(validateFormula('').isValid).toBe(false);
    expect(validateFormula('   ').isValid).toBe(false);

    // 2. Syntax error: trailing operator
    const trailingOp = validateFormula('actual_basic +');
    expect(trailingOp.isValid).toBe(false);

    // 3. Syntax error: mismatched parentheses
    const mismatchedParens = validateFormula('(actual_basic + actual_da');
    expect(mismatchedParens.isValid).toBe(false);

    // 4. Unknown variable
    const unknownVar = validateFormula('actual_basic + random_unknown_variable');
    expect(unknownVar.isValid).toBe(false);
    expect(unknownVar.error).toContain('random_unknown_variable');

    // 5. Division by zero protection during test
    const zeroDiv = testFormula('actual_basic / 0', { actual_basic: 15000 });
    expect(zeroDiv.success).toBe(false);
    expect(zeroDiv.error).toContain('Division by zero');
  });

  // ── TEST 5: Circular dependencies are blocked ─────────────────────
  it('TEST 5: Blocks direct self-references and indirect circular dependencies', () => {
    // 1. Direct self reference: component 'statutory_bonus' references 'statutory_bonus'
    const directCycle = detectCircularDependency('statutory_bonus', ['statutory_bonus'], {});
    expect(directCycle.hasCycle).toBe(true);

    const directValidation = validateFormula('statutory_bonus * 0.1', 'statutory_bonus', {});
    expect(directValidation.isValid).toBe(false);
    expect(directValidation.error).toContain('Circular dependency');

    // 2. Indirect cycle: A depends on B, and B depends on A
    // Component A = 'cmp_a', formula uses 'cmp_b'
    // Component B = 'cmp_b', formula uses 'cmp_a'
    const existingFormulas = {
      cmp_b: ['cmp_a'],
    };
    const indirectCycle = detectCircularDependency('cmp_a', ['cmp_b'], existingFormulas);
    expect(indirectCycle.hasCycle).toBe(true);
    expect(indirectCycle.cyclePath).toEqual(['cmp_a', 'cmp_b', 'cmp_a']);

    const indirectValidation = validateFormula('cmp_b + 100', 'cmp_a', existingFormulas);
    expect(indirectValidation.isValid).toBe(false);
    expect(indirectValidation.error).toContain('Circular dependency');

    // 3. Valid non-circular dependency
    const validNoCycle = detectCircularDependency('statutory_bonus', ['actual_basic', 'actual_da'], {
      incentive: ['ot_hours'],
    });
    expect(validNoCycle.hasCycle).toBe(false);
  });

  // ── TEST 6: Formula changes preserve revision history & audit log ──
  it('TEST 6: Updates component definition, creates version history and audit log', async () => {
    const salaryRepo = new SalaryRepository();
    const testReason = 'Updated bonus formula to standard statutory rate';

    await salaryRepo.updateComponentDefinition('statutory_bonus', {
      inputMethod: 'formula',
      isOverridable: true,
      description: 'Statutory 8.33% bonus with verified wage base',
      formulaText: 'ROUND(wage_base * (percentage_rate / 100), 0)',
      formulaDefinitionJson: JSON.stringify({
        formulaName: 'Statutory Bonus (8.33%)',
        formulaText: 'ROUND(wage_base * (percentage_rate / 100), 0)',
        variables: ['wage_base', 'percentage_rate'],
        bonusConfig: {
          percentageRate: 8.33,
          wageBase: 'earned_basic_da',
          eligibilityConditions: [{ id: 'cond_1', field: 'payable_days', operator: '>=', value: 1 }],
          roundingRule: 'nearest',
          allowOverride: true,
        },
      }),
      changeReason: testReason,
      updatedBy: 'admin-test@gowtham.local',
    });

    // Check component definition updated
    const components = await salaryRepo.listComponentDefinitions();
    const bonusCmp = components.find((c) => c.code === 'statutory_bonus');
    expect(bonusCmp).toBeDefined();
    expect(bonusCmp?.inputMethod).toBe('formula');
    expect(bonusCmp?.formulaText).toBe('ROUND(wage_base * (percentage_rate / 100), 0)');
    expect(bonusCmp?.formulaDefinition?.bonusConfig?.percentageRate).toBe(8.33);

    // Check version history logged
    const versions = await salaryRepo.listComponentFormulaVersions('statutory_bonus');
    expect(versions.length).toBeGreaterThan(0);
    const latestVersion = versions[0];
    expect(latestVersion.componentCode).toBe('statutory_bonus');
    expect(latestVersion.changeReason).toBe(testReason);
    expect(latestVersion.createdBy).toBe('admin-test@gowtham.local');

    // Check audit log recorded
    const client = getDatabaseClient();
    const auditRow = await queryOne<{ id: string; action: string; module: string; reason: string }>(
      {
        sql: `SELECT id, action, module, reason FROM audit_logs 
              WHERE module = 'salary_components' AND record_id = 'statutory_bonus'
              ORDER BY timestamp DESC LIMIT 1`,
        args: [],
      },
      client
    );
    expect(auditRow).toBeDefined();
    expect(auditRow?.action).toBe('UPDATE_COMPONENT_FORMULA');
    expect(auditRow?.reason).toBe(testReason);
  });

  // ── TEST 7: Existing salary master and monthly earnings remain unchanged ─
  it('TEST 7: Verifies existing Salary Master and Monthly Earnings data remain intact', async () => {
    const client = getDatabaseClient();

    // 1. Verify 156 Paharpur employee records exist
    const empCount = await queryOne<{ count: number }>(
      {
        sql: `SELECT COUNT(*) as count FROM employees WHERE current_client_id = 'comp_1795177249819_orfr3'`,
        args: [],
      },
      client
    );
    expect(empCount?.count).toBe(156);

    // 2. Verify 156 active salary structures in Tab B intact
    const structCount = await queryOne<{ count: number }>(
      {
        sql: `SELECT COUNT(*) as count FROM salary_structures WHERE is_active = 1`,
        args: [],
      },
      client
    );
    expect(structCount?.count).toBe(156);

    // 3. Verify September 2026 daily attendance (4,375 rows) intact
    const attCount = await queryOne<{ count: number }>(
      {
        sql: `SELECT COUNT(*) as count FROM daily_attendance WHERE date LIKE '2026-09%'`,
        args: [],
      },
      client
    );
    expect(attCount?.count).toBe(4375);

    // 4. Verify ROJA's baseline salary master values intact
    const roja = await queryOne<{ basic_paise: number; da_paise: number; hra_paise: number }>(
      {
        sql: `SELECT s.basic_paise, s.da_paise, s.hra_paise 
              FROM salary_structures s
              JOIN employees e ON s.employee_id = e.id
              WHERE (e.employee_code = 'EMP0001' OR e.old_code = 'GE3P0007') AND s.is_active = 1`,
        args: [],
      },
      client
    );
    expect(roja).toBeDefined();
    expect(roja?.basic_paise).toBeGreaterThan(0);
    expect(roja?.da_paise).toBeGreaterThan(0);
  });
});
