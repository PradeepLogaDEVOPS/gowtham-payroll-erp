import { describe, it, expect } from 'vitest';
import {
  normalizeHumanReadableFormula,
  formatToHumanReadableFormula,
  validateFormula,
  evaluateFormula,
  testFormula,
} from '@/lib/salary/formulaEngine';
import {
  calculatePayrollRowFromEarnings,
  parseCompanySlabs,
  type PayrollCompanyConfig,
} from '@/lib/payroll/payrollProcessingEngine';

const SAMPLE_CONFIG: PayrollCompanyConfig = {
  id: 'cfg_test',
  client_id: 'comp_test',
  effective_from: '2026-01-01',
  effective_to: null,
  is_active: 1,
  emp_pf_percent: 12.0,
  emp_pf_base: 'earned_basic_da',
  emp_esi_percent: 0.75,
  emp_esi_gross_limit_paise: 2100000,
  emp_esi_base: 'total_earnings',
  pt_slabs_json:
    '[{"min":0,"max":15000,"amount":0},{"min":15001,"max":20001,"amount":150},{"min":20002,"max":null,"amount":200}]',
  canteen_slabs_json:
    '[{"minDays":16,"maxDays":null,"amount":837},{"minDays":0,"maxDays":15.99,"amount":419}]',
  empr_pf_percent: 13.0,
  empr_pf_cap_paise: 1500000,
  empr_esi_percent: 3.25,
  empr_esi_gross_limit_paise: 2100000,
  service_charge_slabs_json:
    '[{"minDays":0,"maxDays":9.99,"amount":0},{"minDays":10,"maxDays":15.99,"amount":500},{"minDays":16,"maxDays":null,"amount":1000}]',
  empr_uniform_min_days: 10,
  empr_uniform_amount_paise: 20000,
  rounding_method: 'nearest',
};

describe('Batch 2: Deterministic Formula & Company Slab Cache Parity', () => {
  it('produces identical results across repeated cached normalize/validate/evaluate/testFormula calls and bounded eviction (>512 distinct formulas)', () => {
    const expr = 'ROUND((Earned Basic + Earned DA) × 8.33%, 0)';
    const firstNorm = normalizeHumanReadableFormula(expr);
    const secondNorm = normalizeHumanReadableFormula(expr);
    expect(secondNorm).toBe(firstNorm);
    expect(formatToHumanReadableFormula(firstNorm)).toContain('Earned Basic');

    const vars = { earned_basic: 10000, earned_da: 2627 };
    const eval1 = evaluateFormula(expr, vars);
    const eval2 = evaluateFormula(expr, vars);
    expect(eval1.success).toBe(true);
    expect(eval2).toEqual(eval1);

    const t1 = testFormula(expr, vars);
    const t2 = testFormula(expr, vars);
    expect(t1.success).toBe(true);
    expect(t2.result).toBe(t1.result);

    // Trigger bounded LRU eviction (> 512 unique expressions) and re-verify
    for (let i = 0; i < 600; i++) {
      const uniqueExpr = `actual_basic + ${i}`;
      const r = evaluateFormula(uniqueExpr, { actual_basic: 100 });
      expect(r.value).toBe(100 + i);
    }

    const evalAfterEviction = evaluateFormula(expr, vars);
    expect(evalAfterEviction).toEqual(eval1);

    // Target cycle validation must still detect cycles dynamically even if AST was cached
    const cycleRes = validateFormula('earned_basic + bonus', 'bonus', {
      earned_basic: ['actual_basic'],
      bonus: ['earned_basic'],
    });
    expect(cycleRes.valid).toBe(false);
    expect(cycleRes.error).toContain('Circular dependency');
  });

  it('produces identical payroll row calculations with preParsedSlabs vs inline JSON.parse', () => {
    const earnings = {
      employeeId: 'e1',
      employeeCode: 'PPE001',
      employeeName: 'Test Worker',
      clientId: 'comp_test',
      clientName: 'Paharpur',
      department: 'Ops',
      designation: 'Tech',
      month: '2026-09',
      scheduledWorkingDays: 26,
      presentDays: 26,
      absentDays: 0,
      halfDays: 0,
      weeklyOffs: 4,
      publicHolidays: 0,
      holidays: 0,
      payableDays: 26,
      otHours: 44,
      totalActualEarnings: 15000,
      earnedBasic: 9000,
      earnedDa: 3627,
      earnedBasicPlusDa: 12627,
      earnedHra: 0,
      earnedOtherAllowance: 1500,
      earnedElWages: 0,
      incentiveEarnings: 2684,
      attendanceBonus: 500,
      bonus: 1052,
      totalEarnings: 18363,
      hasStructure: true,
      hasAttendance: true,
    };

    const parsedSlabs = parseCompanySlabs(SAMPLE_CONFIG);
    const rowDirect = calculatePayrollRowFromEarnings(earnings, SAMPLE_CONFIG, { isConfirmed: true }, 'str_1');
    const rowCached = calculatePayrollRowFromEarnings(
      earnings,
      SAMPLE_CONFIG,
      { isConfirmed: true },
      'str_1',
      parsedSlabs
    );

    expect(rowCached).toEqual(rowDirect);
  });
});
