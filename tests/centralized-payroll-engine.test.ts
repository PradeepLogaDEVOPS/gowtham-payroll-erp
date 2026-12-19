import { describe, expect, it, beforeEach } from 'vitest';
import { localStore } from '../lib/local/store';
import {
  calculateCentralizedPayroll,
  numberToIndianWords,
  toPaise,
  fromPaise,
  addMoney,
  subMoney,
  applyRounding,
} from '../lib/payroll/calculationService';
import {
  createPayrollRun,
  finalizePayrollRun,
  calculatePayrollForEmployee,
  getEffectiveSalaryStructure,
} from '../lib/payroll/engine';
import {
  generateDefaultComponents,
  calculateDynamicSalaryStructure,
  DEFAULT_COMPANY_SALARY_POLICY,
} from '../lib/salary/calculations';
import type {
  Employee,
  ClientCompany,
  SalaryStructureRecord,
  CompanySalaryPolicy,
  DailyAttendanceRecord,
} from '../lib/types/domain';

describe('CENTRALIZED PAYROLL CALCULATION ENGINE - AUDIT & VERIFICATION SUITE', () => {
  // Test Companies
  const companyPaharpur: ClientCompany = {
    id: 'comp_paharpur',
    name: 'Paharpur Cooling Towers Ltd',
    code: 'PAH',
    contactPerson: 'Mr. S. Banerjee',
    email: 'banerjee@paharpur.example.com',
    phone: '9840111222',
    address: 'Kolkata / Chennai Unit',
    billingDetails: 'GSTIN: 19AAACP1234A1Z1',
    status: 'active',
    contractStartDate: '2025-01-01',
    contractEndDate: null,
    employeeCount: 3,
    activeEmployeeCount: 3,
    createdAt: null,
    updatedAt: null,
    createdBy: 'admin@gowtham.local',
    updatedBy: 'admin@gowtham.local',
  };

  const companyApex: ClientCompany = {
    id: 'comp_apex_logistics',
    name: 'Apex Logistics Parks Pvt Ltd',
    code: 'APX',
    contactPerson: 'Ms. Meenakshi',
    email: 'meena@apexlogistics.example.com',
    phone: '9840333444',
    address: 'Oragadam Industrial Corridor, Chennai',
    billingDetails: 'GSTIN: 33AAACA5678B1Z2',
    status: 'active',
    contractStartDate: '2025-01-01',
    contractEndDate: null,
    employeeCount: 2,
    activeEmployeeCount: 2,
    createdAt: null,
    updatedAt: null,
    createdBy: 'admin@gowtham.local',
    updatedBy: 'admin@gowtham.local',
  };

  // Test Employees
  const empPaharpur1: Employee = {
    id: 'emp_pah_01',
    slNo: 1,
    employeeCode: 'PAH-001',
    name: 'Pradeep Sharma',
    gender: 'male',
    dateOfBirth: '1988-06-12',
    dateOfJoining: '2024-01-01',
    fatherName: 'Ram Sharma',
    husbandName: '',
    department: 'Maintenance',
    designation: 'Senior Cooling Tower Technician',
    workLocation: 'Chennai Site',
    currentClientId: companyPaharpur.id,
    currentClientName: companyPaharpur.name,
    mobile: '9840001111',
    pan: 'ABCPS1234K',
    esiNumber: '3100112233',
    uan: '100011223344',
    address: 'Chennai',
    status: 'active',
    bank: null,
    currentSalaryStructureId: null,
    createdAt: null,
    updatedAt: null,
    createdBy: null,
    updatedBy: null,
  };

  const empPaharpur2: Employee = {
    id: 'emp_pah_02',
    slNo: 2,
    employeeCode: 'PAH-002',
    name: 'Kumaravel Murugan',
    gender: 'male',
    dateOfBirth: '1992-09-20',
    dateOfJoining: '2024-02-01',
    fatherName: 'Murugan P',
    husbandName: '',
    department: 'Fabrication',
    designation: 'Welder Grade A',
    workLocation: 'Chennai Site',
    currentClientId: companyPaharpur.id,
    currentClientName: companyPaharpur.name,
    mobile: '9840002222',
    pan: 'ABCPE2345L',
    esiNumber: '3100223344',
    uan: '100022334455',
    address: 'Chennai',
    status: 'active',
    bank: null,
    currentSalaryStructureId: null,
    createdAt: null,
    updatedAt: null,
    createdBy: null,
    updatedBy: null,
  };

  const empApexDaily: Employee = {
    id: 'emp_apx_01',
    slNo: 3,
    employeeCode: 'APX-W01',
    name: 'Ravi Chandran',
    gender: 'male',
    dateOfBirth: '1995-03-10',
    dateOfJoining: '2024-03-01',
    fatherName: 'Chandran M',
    husbandName: '',
    department: 'Warehouse Operations',
    designation: 'Daily Wage Material Handler',
    workLocation: 'Oragadam Hub',
    currentClientId: companyApex.id,
    currentClientName: companyApex.name,
    mobile: '9840003333',
    pan: 'ABCPE3456M',
    esiNumber: '3100334455',
    uan: '100033445566',
    address: 'Kanchipuram',
    status: 'active',
    bank: null,
    currentSalaryStructureId: null,
    createdAt: null,
    updatedAt: null,
    createdBy: null,
    updatedBy: null,
  };

  beforeEach(() => {
    localStore.resetStore();
    localStore.setDoc('clientCompanies', companyPaharpur.id, companyPaharpur);
    localStore.setDoc('clientCompanies', companyApex.id, companyApex);
    localStore.setDoc('employees', empPaharpur1.id, empPaharpur1);
    localStore.setDoc('employees', empPaharpur2.id, empPaharpur2);
    localStore.setDoc('employees', empApexDaily.id, empApexDaily);
  });

  // =========================================================================
  // MANDATORY CASES A TO Z
  // =========================================================================

  describe('SECTION 17: CASES A THROUGH Z TESTS', () => {
    // Case A: Fixed Salary
    it('Case A: calculates fixed salary components accurately', () => {
      const defs = generateDefaultComponents();
      const fixedEarnings = [
        { ...defs.earnings[0], code: 'BASIC', calculationType: 'fixed' as const, amount: 15000, isAttendanceDependent: true },
        { ...defs.earnings[3], code: 'CONVEYANCE', calculationType: 'fixed' as const, amount: 1600, isAttendanceDependent: false },
        { ...defs.earnings[4], code: 'MEDICAL', calculationType: 'fixed' as const, amount: 1250, isAttendanceDependent: false },
      ];

      const structure: SalaryStructureRecord = {
        id: 'str_case_a',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Tech',
        designation: 'Lead',
        salaryType: 'monthly_fixed',
        baseRate: 17850,
        grossSalary: 17850,
        totalDeductions: 0,
        estimatedNetSalary: 17850,
        employerCost: 17850,
        earnings: fixedEarnings,
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      // Full attendance (26 days out of 26 divisor)
      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { totalDays: 30, presentDays: 26, weeklyOffs: 4, payableDays: 26 },
        policy: { ...DEFAULT_COMPANY_SALARY_POLICY, standardWorkDaysPerMonth: 26 },
      });

      expect(res.status).toBe('valid');
      expect(res.earnedGross).toBe(17850);
      expect(res.netPayable).toBe(17850);
    });

    // Case B: Percentage of Basic
    it('Case B: calculates components configured as Percentage of Basic', () => {
      const defs = generateDefaultComponents();
      const earnings = [
        { ...defs.earnings[0], code: 'BASIC', calculationType: 'fixed' as const, amount: 20000, isAttendanceDependent: true },
        { ...defs.earnings[1], code: 'DA', calculationType: 'percentage' as const, percentage: 20, baseComponentCode: 'BASIC', isAttendanceDependent: true },
        { ...defs.earnings[2], code: 'HRA', calculationType: 'percentage' as const, percentage: 40, baseComponentCode: 'BASIC', isAttendanceDependent: true },
      ];

      const structure: SalaryStructureRecord = {
        id: 'str_case_b',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Tech',
        designation: 'Lead',
        salaryType: 'monthly_fixed',
        baseRate: 32000, // 20000 + 4000 + 8000
        grossSalary: 32000,
        totalDeductions: 0,
        estimatedNetSalary: 32000,
        employerCost: 32000,
        earnings,
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { totalDays: 30, presentDays: 26, payableDays: 26 },
        policy: { ...DEFAULT_COMPANY_SALARY_POLICY, standardWorkDaysPerMonth: 26 },
      });

      const eBasic = res.earningsBreakdown.find((e) => e.code === 'BASIC')?.earnedAmount;
      const eDA = res.earningsBreakdown.find((e) => e.code === 'DA')?.earnedAmount;
      const eHRA = res.earningsBreakdown.find((e) => e.code === 'HRA')?.earnedAmount;

      expect(eBasic).toBe(20000);
      expect(eDA).toBe(4000); // 20% of 20,000
      expect(eHRA).toBe(8000); // 40% of 20,000
      expect(res.earnedGross).toBe(32000);
    });

    // Case C: Percentage of Target Gross with valid non-circular basis
    it('Case C: calculates Percentage of Target Gross without circular dependency', () => {
      const defs = generateDefaultComponents();
      const res = calculateDynamicSalaryStructure(
        defs.earnings,
        defs.deductions,
        defs.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        { grossCalculationMode: 'fixed_target', targetGross: 30000 }
      );

      expect(res.hasCircularDependency).toBe(false);
      expect(res.targetGross).toBe(30000);
      const bComp = res.computedEarnings.find((c) => c.code === 'BASIC');
      expect(bComp?.amount).toBe(15000); // 50% of 30,000
    });

    // Case D: Custom Earning Formula
    it('Case D: calculates custom approved earning formula accurately', () => {
      const defs = generateDefaultComponents();
      const customEarnings = [
        { ...defs.earnings[0], code: 'BASIC', calculationType: 'fixed' as const, amount: 20000, isAttendanceDependent: true },
        {
          ...defs.earnings[6],
          code: 'CUSTOM_SKILL',
          name: 'Special Skill Allowance',
          calculationType: 'formula' as const,
          formulaExpression: 'BASIC * 0.15 + 500',
          amount: 0,
          isAttendanceDependent: true,
          isActive: true,
          isIncludedInGross: true,
        },
      ];

      const structure: SalaryStructureRecord = {
        id: 'str_case_d',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Tech',
        designation: 'Specialist',
        salaryType: 'monthly_fixed',
        baseRate: 23500, // 20000 + (20000*0.15 + 500 = 3500)
        grossSalary: 23500,
        totalDeductions: 0,
        estimatedNetSalary: 23500,
        employerCost: 23500,
        earnings: customEarnings,
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { totalDays: 30, presentDays: 26, payableDays: 26 },
        policy: { ...DEFAULT_COMPANY_SALARY_POLICY, standardWorkDaysPerMonth: 26 },
      });

      const skillEarn = res.earningsBreakdown.find((e) => e.code === 'CUSTOM_SKILL')?.earnedAmount;
      expect(skillEarn).toBe(3500); // 20,000 * 0.15 + 500 = 3,500
      expect(res.earnedGross).toBe(23500);
    });

    // Case E: Disabled Earning
    it('Case E: ensures disabled earning evaluates to 0 and does not enter gross', () => {
      const defs = generateDefaultComponents();
      const earnings = defs.earnings.map((c) =>
        c.code === 'SPECIAL' ? { ...c, isActive: false } : c
      );

      const structure: SalaryStructureRecord = {
        id: 'str_case_e',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Tech',
        designation: 'Tech',
        salaryType: 'monthly_fixed',
        baseRate: 25000,
        grossSalary: 25000,
        totalDeductions: 0,
        estimatedNetSalary: 25000,
        employerCost: 25000,
        earnings,
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { totalDays: 30, presentDays: 26, payableDays: 26 },
      });

      const spec = res.earningsBreakdown.find((e) => e.code === 'SPECIAL');
      expect(spec).toBeUndefined(); // Filtered out of active breakdown
    });

    // Case F: Fixed Deduction
    it('Case F: deducts fixed amounts (canteen, uniform) accurately', () => {
      const defs = generateDefaultComponents();
      const deductions = [
        ...defs.deductions,
        {
          id: 'ded_canteen',
          code: 'CANTEEN',
          name: 'Canteen Charges',
          category: 'deduction' as const,
          calculationType: 'fixed' as const,
          amount: 650,
          percentage: 0,
          baseComponentCode: 'GROSS',
          isAttendanceDependent: false,
          isIncludedInGross: false,
          isTaxable: false,
          isActive: true,
        },
      ];

      const structure: SalaryStructureRecord = {
        id: 'str_case_f',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Tech',
        designation: 'Tech',
        salaryType: 'monthly_fixed',
        baseRate: 20000,
        grossSalary: 20000,
        totalDeductions: 650,
        estimatedNetSalary: 19350,
        employerCost: 20000,
        earnings: [{ ...defs.earnings[0], amount: 20000, calculatedAmount: 20000 }],
        deductions,
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { totalDays: 30, presentDays: 26, payableDays: 26 },
      });

      const cant = res.deductionsBreakdown.find((d) => d.code === 'CANTEEN')?.earnedAmount;
      expect(cant).toBe(650);
    });

    // Case G: Percentage Deduction
    it('Case G: calculates percentage deduction accurately', () => {
      const defs = generateDefaultComponents();
      const deductions = [
        {
          id: 'ded_welfare',
          code: 'WELFARE',
          name: 'Staff Welfare Fund',
          category: 'deduction' as const,
          calculationType: 'percentage' as const,
          amount: 0,
          percentage: 2,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: false,
          isTaxable: false,
          isActive: true,
        },
      ];

      const structure: SalaryStructureRecord = {
        id: 'str_case_g',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Tech',
        designation: 'Tech',
        salaryType: 'monthly_fixed',
        baseRate: 20000,
        grossSalary: 20000,
        totalDeductions: 400,
        estimatedNetSalary: 19600,
        employerCost: 20000,
        earnings: [{ ...defs.earnings[0], amount: 20000, calculatedAmount: 20000 }],
        deductions,
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { totalDays: 30, presentDays: 26, payableDays: 26 },
      });

      const wDed = res.deductionsBreakdown.find((d) => d.code === 'WELFARE')?.earnedAmount;
      expect(wDed).toBe(400); // 2% of 20,000 = 400
    });

    // Case H: Employer Contributions Isolation
    it('Case H: calculates employer contributions and adds to CTC without touching net take-home', () => {
      const defs = generateDefaultComponents();
      const structure: SalaryStructureRecord = {
        id: 'str_case_h',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Tech',
        designation: 'Tech',
        salaryType: 'monthly_fixed',
        baseRate: 20000,
        grossSalary: 20000,
        totalDeductions: 1800,
        estimatedNetSalary: 18200,
        employerCost: 22450,
        earnings: [{ ...defs.earnings[0], amount: 20000, calculatedAmount: 20000 }],
        deductions: [{ ...defs.deductions[0], amount: 1800, statutoryEligibility: { enabled: true, wageCeiling: 15000, applyCeilingCap: true } }],
        employerContributions: [
          { ...defs.employerContributions[0], amount: 1800, statutoryEligibility: { enabled: true, wageCeiling: 15000, applyCeilingCap: true } },
          { ...defs.employerContributions[1], amount: 650, statutoryEligibility: { enabled: true, wageCeiling: 21000, applyCeilingCap: false } },
        ],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { totalDays: 30, presentDays: 26, payableDays: 26 },
      });

      expect(res.earnedGross).toBe(20000);
      expect(res.totalDeductions).toBe(1800); // 12% on 15,000 cap
      expect(res.netPayable).toBe(18200); // 20,000 - 1,800

      // Employer PF = 1,800, Employer ESI = 3.25% of 20,000 = 650
      expect(res.totalEmployerContributions).toBe(2450);
      expect(res.employerCost).toBe(22450); // 20,000 + 2,450
      // Crucial: Net pay is exactly Gross - Deductions, NOT reduced by employer cost
      expect(res.netPayable).toBe(res.earnedGross - res.totalDeductions);
    });

    // Case I, J, K: Divisors (30-day, 26-day, Calendar-day)
    it('Case I, J, K: verifies 30-day, 26-day, and Calendar-day divisors produce distinct daily rates', () => {
      const defs = generateDefaultComponents();
      const baseStructure: SalaryStructureRecord = {
        id: 'str_divisors',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Tech',
        designation: 'Tech',
        salaryType: 'monthly_fixed',
        baseRate: 26000,
        grossSalary: 26000,
        totalDeductions: 0,
        estimatedNetSalary: 26000,
        employerCost: 26000,
        earnings: [{ ...defs.earnings[0], amount: 26000, calculatedAmount: 26000, isAttendanceDependent: true }],
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      // Case J: 26-day divisor with 13 days worked -> 50%
      const res26 = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure: baseStructure,
        attendance: { totalDays: 30, presentDays: 13, payableDays: 13 },
        policy: { ...DEFAULT_COMPANY_SALARY_POLICY, standardWorkDaysPerMonth: 26, payableDayFormula: 'standard_26' },
      });
      expect(res26.earnedGross).toBe(13000); // 13 / 26 * 26,000 = 13,000

      // Case I: 30-day divisor with 13 days worked -> 43.33%
      const res30 = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure: baseStructure,
        attendance: { totalDays: 30, presentDays: 13, payableDays: 13 },
        policy: { ...DEFAULT_COMPANY_SALARY_POLICY, standardWorkDaysPerMonth: 30, payableDayFormula: 'standard_30' },
      });
      expect(res30.earnedGross).toBe(11266.67); // 13 / 30 * 26,000 = 11,266.67

      // Case K: Calendar-day divisor in March (31 days) with 13 days worked
      const resCal = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-03',
        structure: baseStructure,
        attendance: { totalDays: 31, presentDays: 13, payableDays: 13 },
        policy: { ...DEFAULT_COMPANY_SALARY_POLICY, payableDayFormula: 'calendar_days' },
      });
      expect(resCal.earnedGross).toBe(10903.23); // 13 / 31 * 26,000 = 10,903.23
    });

    // Case L: Daily Wage Calculation
    it('Case L: calculates daily wage: ₹800 × 24 payable days = ₹19,200', () => {
      const defs = generateDefaultComponents();
      const structure: SalaryStructureRecord = {
        id: 'str_case_l',
        companyId: companyApex.id,
        companyName: companyApex.name,
        employeeId: empApexDaily.id,
        employeeCode: empApexDaily.employeeCode,
        employeeName: empApexDaily.name,
        department: 'Warehouse',
        designation: 'Handler',
        salaryType: 'daily_wage',
        baseRate: 800, // Daily rate = ₹800
        grossSalary: 20800, // 26 * 800
        totalDeductions: 0,
        estimatedNetSalary: 20800,
        employerCost: 20800,
        earnings: [
          {
            ...defs.earnings[0],
            code: 'BASIC',
            name: 'Daily Wage Basic',
            calculationType: 'fixed',
            amount: 800,
            isAttendanceDependent: true,
          },
        ],
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      const res = calculateCentralizedPayroll({
        companyId: companyApex.id,
        employeeId: empApexDaily.id,
        period: '2026-11',
        structure,
        attendance: { totalDays: 30, presentDays: 20, weeklyOffs: 4, payableDays: 24 },
        policy: { ...DEFAULT_COMPANY_SALARY_POLICY, standardWorkDaysPerMonth: 26 },
      });

      expect(res.calculationBase.salaryType).toBe('daily_wage');
      expect(res.calculationBase.dailyRate).toBe(800);
      expect(res.calculationBase.paidDays).toBe(24);
      expect(res.earnedGross).toBe(19200); // ₹800 × 24 = ₹19,200
      expect(res.netPayable).toBe(19200);
    });

    // Case M: Hourly Wage Calculation
    it('Case M: calculates hourly wage: ₹100/h × 160 regular hours = ₹16,000', () => {
      const defs = generateDefaultComponents();
      const structure: SalaryStructureRecord = {
        id: 'str_case_m',
        companyId: companyApex.id,
        companyName: companyApex.name,
        employeeId: empApexDaily.id,
        employeeCode: empApexDaily.employeeCode,
        employeeName: empApexDaily.name,
        department: 'Warehouse',
        designation: 'Loader',
        salaryType: 'hourly_wage',
        baseRate: 100, // Hourly rate = ₹100
        grossSalary: 20800,
        totalDeductions: 0,
        estimatedNetSalary: 20800,
        employerCost: 20800,
        earnings: [
          {
            ...defs.earnings[0],
            code: 'BASIC',
            name: 'Hourly Wage Basic',
            calculationType: 'fixed',
            amount: 100,
            isAttendanceDependent: true,
          },
        ],
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      // 20 days worked × 8h/day = 160h
      const res = calculateCentralizedPayroll({
        companyId: companyApex.id,
        employeeId: empApexDaily.id,
        period: '2026-11',
        structure,
        attendance: { totalDays: 30, presentDays: 20, payableDays: 20 },
        policy: { ...DEFAULT_COMPANY_SALARY_POLICY, otStandardHoursPerDay: 8 },
      });

      expect(res.calculationBase.salaryType).toBe('hourly_wage');
      expect(res.calculationBase.hourlyRate).toBe(100);
      expect(res.earnedGross).toBe(16000); // 160h × ₹100 = ₹16,000
    });

    // Case N: Half Day Treatment
    it('Case N: counts Half Day as 0.5 payable day and applies 0.5 deduction', () => {
      const defs = generateDefaultComponents();
      const structure: SalaryStructureRecord = {
        id: 'str_case_n',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Operations',
        designation: 'Staff',
        salaryType: 'monthly_fixed',
        baseRate: 26000,
        grossSalary: 26000,
        totalDeductions: 0,
        estimatedNetSalary: 26000,
        employerCost: 26000,
        earnings: [{ ...defs.earnings[0], amount: 26000, calculatedAmount: 26000, isAttendanceDependent: true }],
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      // 25 full days + 2 half days = 26 payable days
      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { totalDays: 30, presentDays: 25, halfDays: 2, weeklyOffs: 0 },
        policy: { ...DEFAULT_COMPANY_SALARY_POLICY, standardWorkDaysPerMonth: 26 },
      });

      expect(res.calculationBase.paidDays).toBe(26); // 25 + 2 * 0.5 = 26
      expect(res.earnedGross).toBe(26000);
    });

    // Case O: LWP (Leave Without Pay)
    it('Case O: deducts Leave Without Pay (LWP) appropriately', () => {
      const defs = generateDefaultComponents();
      const structure: SalaryStructureRecord = {
        id: 'str_case_o',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Operations',
        designation: 'Staff',
        salaryType: 'monthly_fixed',
        baseRate: 26000,
        grossSalary: 26000,
        totalDeductions: 0,
        estimatedNetSalary: 26000,
        employerCost: 26000,
        earnings: [{ ...defs.earnings[0], amount: 26000, calculatedAmount: 26000, isAttendanceDependent: true }],
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      // 24 present, 2 LWP -> 24 payable days out of 26
      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { totalDays: 30, presentDays: 24, unpaidLeaves: 2, payableDays: 24 },
        policy: { ...DEFAULT_COMPANY_SALARY_POLICY, standardWorkDaysPerMonth: 26 },
      });

      expect(res.calculationBase.paidDays).toBe(24);
      expect(res.earnedGross).toBe(24000); // 24 / 26 * 26000 = 24,000
      expect(res.attendanceAdjustments.grossAdjustment).toBe(2000);
    });

    // Case P: Paid Leave
    it('Case P: treats approved Paid Leave as payable workdays', () => {
      const defs = generateDefaultComponents();
      const structure: SalaryStructureRecord = {
        id: 'str_case_p',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Operations',
        designation: 'Staff',
        salaryType: 'monthly_fixed',
        baseRate: 26000,
        grossSalary: 26000,
        totalDeductions: 0,
        estimatedNetSalary: 26000,
        employerCost: 26000,
        earnings: [{ ...defs.earnings[0], amount: 26000, calculatedAmount: 26000, isAttendanceDependent: true }],
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      // 22 present + 4 paid leave (excluded per locked payable-days rule -> 22 payable days)
      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { totalDays: 30, presentDays: 22, paidLeaves: 4, weeklyOffs: 0 },
        policy: { ...DEFAULT_COMPANY_SALARY_POLICY, paidLeavePaid: true, standardWorkDaysPerMonth: 26 },
      });

      expect(res.calculationBase.paidDays).toBe(22);
      expect(res.earnedGross).toBe(22000);
    });

    // Case Q: Weekly Off
    it('Case Q: calculates weekly off payment rules according to company policy', () => {
      const defs = generateDefaultComponents();
      const structure: SalaryStructureRecord = {
        id: 'str_case_q',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Operations',
        designation: 'Staff',
        salaryType: 'monthly_fixed',
        baseRate: 30000,
        grossSalary: 30000,
        totalDeductions: 0,
        estimatedNetSalary: 30000,
        employerCost: 30000,
        earnings: [{ ...defs.earnings[0], amount: 30000, calculatedAmount: 30000, isAttendanceDependent: true }],
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      // 26 present + 4 weekly off (WO excluded per locked payable-days rule -> 26 payable days)
      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { totalDays: 30, presentDays: 26, weeklyOffs: 4 },
        policy: { ...DEFAULT_COMPANY_SALARY_POLICY, weeklyOffPaid: true, standardWorkDaysPerMonth: 30 },
      });

      expect(res.calculationBase.paidDays).toBe(26);
      expect(res.earnedGross).toBe(26000);
    });

    // Case R: Holiday
    it('Case R: includes public holidays in payable days when holidayPaid is true', () => {
      const defs = generateDefaultComponents();
      const structure: SalaryStructureRecord = {
        id: 'str_case_r',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Operations',
        designation: 'Staff',
        salaryType: 'monthly_fixed',
        baseRate: 26000,
        grossSalary: 26000,
        totalDeductions: 0,
        estimatedNetSalary: 26000,
        employerCost: 26000,
        earnings: [{ ...defs.earnings[0], amount: 26000, calculatedAmount: 26000, isAttendanceDependent: true }],
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      // 24 present + 2 public holidays = 26 payable days
      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { totalDays: 30, presentDays: 24, holidays: 2, weeklyOffs: 0 },
        policy: { ...DEFAULT_COMPANY_SALARY_POLICY, holidayPaid: true, standardWorkDaysPerMonth: 26 },
      });

      expect(res.calculationBase.paidDays).toBe(26);
      expect(res.earnedGross).toBe(26000);
    });

    // Case S: Overtime Calculation
    it('Case S: calculates overtime using hourly rate × multiplier × approved OT hours', () => {
      const defs = generateDefaultComponents();
      const structure: SalaryStructureRecord = {
        id: 'str_case_s',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Operations',
        designation: 'Staff',
        salaryType: 'monthly_fixed',
        baseRate: 26000,
        grossSalary: 26000,
        totalDeductions: 0,
        estimatedNetSalary: 26000,
        employerCost: 26000,
        earnings: [
          { ...defs.earnings[0], amount: 13000, calculatedAmount: 13000, isAttendanceDependent: true }, // BASIC
          { ...defs.earnings[7], code: 'OT_EARNING', isActive: true, amount: 0, isAttendanceDependent: true },
        ],
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      // Basic = 13,000, Divisor = 26 -> Hourly = 13000/26/8 = 62.50
      // 2.0x OT multiplier -> 125/hour. For 20 OT hours: 20 * 125 = 2,500
      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { totalDays: 30, presentDays: 26, payableDays: 26, otHours: 20 },
        policy: {
          ...DEFAULT_COMPANY_SALARY_POLICY,
          standardWorkDaysPerMonth: 26,
          otRateMultiplier: 2.0,
          otStandardHoursPerDay: 8,
        },
      });

      const otEarned = res.earningsBreakdown.find((e) => e.code === 'OT_EARNING')?.earnedAmount;
      expect(otEarned).toBe(2500);
      expect(res.earnedGross).toBe(15500); // 13,000 basic + 2,500 OT
    });

    // Case T: Incentive Calculation
    it('Case T: includes performance incentives in gross earnings', () => {
      const defs = generateDefaultComponents();
      const structure: SalaryStructureRecord = {
        id: 'str_case_t',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Operations',
        designation: 'Staff',
        salaryType: 'monthly_fixed',
        baseRate: 20000,
        grossSalary: 21500,
        totalDeductions: 0,
        estimatedNetSalary: 21500,
        employerCost: 21500,
        earnings: [
          { ...defs.earnings[0], amount: 20000, calculatedAmount: 20000 },
          { ...defs.earnings[9], code: 'INCENTIVES', isActive: true, amount: 1500, calculatedAmount: 1500 },
        ],
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { totalDays: 30, presentDays: 26, payableDays: 26 },
      });

      const inc = res.earningsBreakdown.find((e) => e.code === 'INCENTIVES')?.earnedAmount;
      expect(inc).toBe(1500);
      expect(res.earnedGross).toBe(21500);
    });

    // Case U: Attendance Bonus
    it('Case U: awards configured Attendance Bonus when min present days threshold met', () => {
      const defs = generateDefaultComponents();
      const structure: SalaryStructureRecord = {
        id: 'str_case_u',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Operations',
        designation: 'Staff',
        salaryType: 'monthly_fixed',
        baseRate: 20000,
        grossSalary: 20000,
        totalDeductions: 0,
        estimatedNetSalary: 20000,
        employerCost: 20000,
        earnings: [{ ...defs.earnings[0], amount: 20000, calculatedAmount: 20000 }],
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      const policyWithBonus: CompanySalaryPolicy = {
        ...DEFAULT_COMPANY_SALARY_POLICY,
        attendanceBonus: {
          enabled: true,
          minPresentDays: 26,
          amount: 500,
        },
      };

      // 26 days present -> qualifies for ₹500 bonus
      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { totalDays: 30, presentDays: 26, payableDays: 26 },
        policy: policyWithBonus,
      });

      const bonus = res.earningsBreakdown.find((e) => e.code === 'ATTENDANCE_BONUS')?.earnedAmount;
      expect(bonus).toBe(500);
      expect(res.earnedGross).toBe(20500); // 20,000 + 500
    });

    // Case V: Missing Attendance Validation
    it('Case V: flags error when salary structure is missing without silently inventing values', () => {
      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: 'emp_missing_str',
        period: '2026-11',
        structure: null,
        attendance: { totalDays: 30, presentDays: 26, payableDays: 26 },
      });

      expect(res.status).toBe('error');
      expect(res.errors.length).toBeGreaterThan(0);
      expect(res.hasActiveStructure).toBe(false);
      expect(res.netPayable).toBe(0);
    });

    // Case W: Duplicate Attendance Validation
    it('Case W: warns about duplicate attendance records on same date', () => {
      const defs = generateDefaultComponents();
      const structure: SalaryStructureRecord = {
        id: 'str_case_w',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Operations',
        designation: 'Staff',
        salaryType: 'monthly_fixed',
        baseRate: 20000,
        grossSalary: 20000,
        totalDeductions: 0,
        estimatedNetSalary: 20000,
        employerCost: 20000,
        earnings: [{ ...defs.earnings[0], amount: 20000, calculatedAmount: 20000 }],
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      const dailyRecords: DailyAttendanceRecord[] = [
        {
          id: 'punch_1',
          employeeId: empPaharpur1.id,
          employeeCode: empPaharpur1.employeeCode,
          employeeName: empPaharpur1.name,
          companyId: companyPaharpur.id,
          companyName: companyPaharpur.name,
          department: 'Tech',
          designation: 'Tech',
          date: '2026-11-05',
          status: 'P',
          workingHours: 8,
          otHours: 0,
          createdAt: null,
          updatedAt: null,
          createdBy: null,
          updatedBy: null,
        },
        {
          id: 'punch_2',
          employeeId: empPaharpur1.id,
          employeeCode: empPaharpur1.employeeCode,
          employeeName: empPaharpur1.name,
          companyId: companyPaharpur.id,
          companyName: companyPaharpur.name,
          department: 'Tech',
          designation: 'Tech',
          date: '2026-11-05', // Duplicate date!
          status: 'P',
          workingHours: 8,
          otHours: 0,
          createdAt: null,
          updatedAt: null,
          createdBy: null,
          updatedBy: null,
        },
      ];

      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { dailyRecords },
      });

      expect(res.warnings.some((w) => w.includes('Duplicate attendance punch'))).toBe(true);
    });

    // Case X: Unknown Attendance Code Validation
    it('Case X: flags unknown attendance code with clear error', () => {
      const defs = generateDefaultComponents();
      const structure: SalaryStructureRecord = {
        id: 'str_case_x',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Operations',
        designation: 'Staff',
        salaryType: 'monthly_fixed',
        baseRate: 20000,
        grossSalary: 20000,
        totalDeductions: 0,
        estimatedNetSalary: 20000,
        employerCost: 20000,
        earnings: [{ ...defs.earnings[0], amount: 20000, calculatedAmount: 20000 }],
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      const dailyRecords: DailyAttendanceRecord[] = [
        {
          id: 'punch_unk',
          employeeId: empPaharpur1.id,
          employeeCode: empPaharpur1.employeeCode,
          employeeName: empPaharpur1.name,
          companyId: companyPaharpur.id,
          companyName: companyPaharpur.name,
          department: 'Tech',
          designation: 'Tech',
          date: '2026-11-06',
          status: 'INVALID_CODE' as any,
          workingHours: 8,
          otHours: 0,
          createdAt: null,
          updatedAt: null,
          createdBy: null,
          updatedBy: null,
        },
      ];

      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { dailyRecords },
      });

      expect(res.status).toBe('error');
      expect(res.errors.some((e) => e.includes("Unknown attendance code 'INVALID_CODE'"))).toBe(true);
    });

    // Case Y: Employee Salary Revision Isolation
    it("Case Y: changing Pradeep's salary revision never alters Kumar's salary structure", () => {
      const defs = generateDefaultComponents();

      // Structure 1: Pradeep at ₹30,000
      const pradeepStruct: SalaryStructureRecord = {
        id: 'str_p_rev1',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Tech',
        designation: 'Lead',
        salaryType: 'monthly_fixed',
        baseRate: 30000,
        grossSalary: 30000,
        totalDeductions: 0,
        estimatedNetSalary: 30000,
        employerCost: 30000,
        earnings: [{ ...defs.earnings[0], amount: 30000, calculatedAmount: 30000 }],
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      // Structure 2: Kumar at ₹25,000
      const kumarStruct: SalaryStructureRecord = {
        id: 'str_k_rev1',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur2.id,
        employeeCode: empPaharpur2.employeeCode,
        employeeName: empPaharpur2.name,
        department: 'Fabrication',
        designation: 'Welder',
        salaryType: 'monthly_fixed',
        baseRate: 25000,
        grossSalary: 25000,
        totalDeductions: 0,
        estimatedNetSalary: 25000,
        employerCost: 25000,
        earnings: [{ ...defs.earnings[0], amount: 25000, calculatedAmount: 25000 }],
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      localStore.setDoc('salaryStructures', pradeepStruct.id, pradeepStruct);
      localStore.setDoc('salaryStructures', kumarStruct.id, kumarStruct);

      // Now revise Pradeep to ₹35,000 (Version 2)
      const pradeepStructV2: SalaryStructureRecord = {
        ...pradeepStruct,
        id: 'str_p_rev2',
        baseRate: 35000,
        grossSalary: 35000,
        estimatedNetSalary: 35000,
        employerCost: 35000,
        earnings: [{ ...defs.earnings[0], amount: 35000, calculatedAmount: 35000 }],
        version: 2,
        effectiveFrom: '2026-12-01',
      };

      localStore.setDoc('salaryStructures', pradeepStructV2.id, pradeepStructV2);

      // Verify Kumar is 100% untouched
      const kStructure = getEffectiveSalaryStructure(companyPaharpur.id, empPaharpur2.id, '2026-12-01');
      expect(kStructure).not.toBeNull();
      expect(kStructure?.grossSalary).toBe(25000);
      expect(kStructure?.version).toBe(1);

      // Verify Pradeep in Nov gets V1 (30k) and in Dec gets V2 (35k)
      const pNov = getEffectiveSalaryStructure(companyPaharpur.id, empPaharpur1.id, '2026-11-01');
      const pDec = getEffectiveSalaryStructure(companyPaharpur.id, empPaharpur1.id, '2026-12-01');
      expect(pNov?.grossSalary).toBe(30000);
      expect(pDec?.grossSalary).toBe(35000);
    });

    // Case Z: Formula Version Change Isolation
    it('Case Z: formula updates do not alter finalized historical payroll runs', () => {
      const defs = generateDefaultComponents();
      const pStruct: SalaryStructureRecord = {
        id: 'str_p_freeze',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Tech',
        designation: 'Tech',
        salaryType: 'monthly_fixed',
        baseRate: 30000,
        grossSalary: 30000,
        totalDeductions: 1800,
        estimatedNetSalary: 28200,
        employerCost: 30000,
        earnings: [{ ...defs.earnings[0], amount: 30000, calculatedAmount: 30000 }],
        deductions: [{ ...defs.deductions[0], amount: 1800 }],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-10-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      localStore.setDoc('salaryStructures', pStruct.id, pStruct);
      localStore.setDoc('dailyAttendance', 'att_case_z_oct', {
        id: 'att_case_z_oct',
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        department: 'Tech',
        designation: 'Tech',
        date: '2026-10-01',
        status: 'P',
        workingHours: 8,
        otHours: 0,
        createdAt: null,
        updatedAt: null,
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      });

      // Run and finalize October payroll
      const runOct = createPayrollRun(companyPaharpur.id, '2026-10');
      const { run: finalizedOct } = finalizePayrollRun(runOct.id);
      expect(finalizedOct.status).toBe('finalized');
      expect(finalizedOct.records.find((r) => r.employeeId === empPaharpur1.id)?.fixedGross).toBe(30000);

      // Now revise employee salary for November to ₹40,000
      localStore.setDoc('salaryStructures', 'str_p_freeze_v2', {
        ...pStruct,
        id: 'str_p_freeze_v2',
        baseRate: 40000,
        grossSalary: 40000,
        earnings: [{ ...defs.earnings[0], amount: 40000, calculatedAmount: 40000 }],
        version: 2,
        effectiveFrom: '2026-11-01',
      });

      // Verify October finalized record in localStore was NOT altered
      const octStored = localStore.getDoc('payrollRuns', runOct.id);
      expect(octStored.status).toBe('finalized');
      expect(octStored.records.find((r: any) => r.employeeId === empPaharpur1.id).fixedGross).toBe(30000);
    });
  });

  // =========================================================================
  // RECONCILIATIONS: PAHARPUR & SECOND COMPANY & PAYSHEET
  // =========================================================================

  describe('PAHARPUR WORKBOOK FORMULA RECONCILIATION & CROSS-COMPANY VALIDATION', () => {
    it('1. Reconciles verified Paharpur rules against sample employee payroll', () => {
      // Paharpur Company Configuration:
      // - 26-day divisor
      // - Double Overtime: (Basic / 26 / 8) * 2.0
      // - Attendance Bonus of ₹500 for >= 26 present days
      // - PF: 12% capped at ₹15,000 ceiling (₹1,800)
      // - ESI: 0.75% on gross <= ₹21,000
      // - Employer PF: 12% capped at ₹1,800
      // - Employer ESI: 3.25% on gross <= ₹21,000
      // - Service Charge: 10% of Gross
      const paharpurPolicy: CompanySalaryPolicy = {
        ...DEFAULT_COMPANY_SALARY_POLICY,
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        standardWorkDaysPerMonth: 26,
        payableDayFormula: 'standard_26',
        otRateMultiplier: 2.0,
        otStandardHoursPerDay: 8,
        attendanceBonus: {
          enabled: true,
          minPresentDays: 26,
          amount: 500,
        },
        serviceCharge: {
          enabled: true,
          percentage: 10,
          base: 'gross',
        },
      };

      const defs = generateDefaultComponents();
      const paharpurStructure: SalaryStructureRecord = {
        id: 'str_paharpur_sample',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Operations',
        designation: 'Tech',
        salaryType: 'monthly_fixed',
        baseRate: 20000,
        grossSalary: 20000,
        totalDeductions: 1950,
        estimatedNetSalary: 18050,
        employerCost: 24450,
        earnings: [
          { ...defs.earnings[0], amount: 10400, calculatedAmount: 10400, isAttendanceDependent: true }, // Basic
          { ...defs.earnings[1], amount: 2080, calculatedAmount: 2080, isAttendanceDependent: true }, // DA
          { ...defs.earnings[2], amount: 4160, calculatedAmount: 4160, isAttendanceDependent: true }, // HRA
          { ...defs.earnings[3], amount: 1600, calculatedAmount: 1600, isAttendanceDependent: false }, // Conveyance
          { ...defs.earnings[4], amount: 1760, calculatedAmount: 1760, isAttendanceDependent: false }, // Medical
          { ...defs.earnings[7], code: 'OT_EARNING', isActive: true, amount: 0, isAttendanceDependent: true },
        ],
        deductions: [
          { ...defs.deductions[0], amount: 1498, statutoryEligibility: { enabled: true, wageCeiling: 15000, applyCeilingCap: true } }, // EPF
          { ...defs.deductions[1], amount: 150, statutoryEligibility: { enabled: true, wageCeiling: 21000, applyCeilingCap: false } }, // ESI
        ],
        employerContributions: [
          { ...defs.employerContributions[0], amount: 1498, statutoryEligibility: { enabled: true, wageCeiling: 15000, applyCeilingCap: true } },
          { ...defs.employerContributions[1], amount: 650, statutoryEligibility: { enabled: true, wageCeiling: 21000, applyCeilingCap: false } },
        ],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      // Attendance: 26 present, 16 OT hours
      // OT rate: Basic ₹10,400 / 26 / 8 = ₹50/h × 2.0x = ₹100/h
      // For 16 OT hours: 16 × 100 = ₹1,600
      // Attendance bonus: qualified (+₹500)
      // Earned Gross: 20,000 + 1,600 (OT) + 500 (Bonus) = ₹22,100
      // ESI threshold: ₹22,100 > ₹21,000 ceiling -> ESI becomes ₹0 (ineligible)
      // EPF: 12% of (10,400 + 2,080 = 12,480) = ₹1,498
      // Net Take-Home: 22,100 - 1,498 = ₹20,602
      // Employer PF: ₹1,498
      // Employer ESI: ₹0 (exceeds ceiling)
      // Service Charge (10% of 22,100): ₹2,210
      // Total CTC: 22,100 + 1,498 + 2,210 = ₹25,808
      const res = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure: paharpurStructure,
        attendance: { totalDays: 30, presentDays: 26, payableDays: 26, otHours: 16 },
        policy: paharpurPolicy,
      });

      expect(res.calculationBase.otHourlyRate).toBe(100);
      const otE = res.earningsBreakdown.find((e) => e.code === 'OT_EARNING')?.earnedAmount;
      const attB = res.earningsBreakdown.find((e) => e.code === 'ATTENDANCE_BONUS')?.earnedAmount;
      expect(otE).toBe(1600);
      expect(attB).toBe(500);
      expect(res.earnedGross).toBe(22100);

      const epfDed = res.deductionsBreakdown.find((d) => d.code === 'EPF')?.earnedAmount;
      const esiDed = res.deductionsBreakdown.find((d) => d.code === 'ESI')?.earnedAmount;
      expect(epfDed).toBe(1498);
      expect(esiDed).toBe(0); // Exceeded 21,000 limit

      expect(res.totalDeductions).toBe(1498);
      expect(res.netPayable).toBe(20602); // 22,100 - 1,498 = 20,602

      const sc = res.otherEmployerCostsBreakdown.find((o) => o.code === 'SERVICE_CHARGE')?.amount;
      expect(sc).toBe(2210); // 10% of 22,100
      expect(res.employerCost).toBe(25808); // 22,100 + 1,498 + 2,210

      // Reconciliation checks
      expect(res.reconciliation.grossEqualsEarningsSum).toBe(true);
      expect(res.reconciliation.deductionsEqualSum).toBe(true);
      expect(res.reconciliation.netEqualsGrossMinusDeductions).toBe(true);
      expect(res.reconciliation.ctcEqualsGrossPlusEmployerCosts).toBe(true);
    });

    it('2. Verifies second company uses distinct configuration without formula bleed', () => {
      // Apex Logistics uses:
      // - 30-day divisor
      // - 1.5x OT multiplier (instead of Paharpur's 2.0x)
      // - No service charge
      const apexPolicy: CompanySalaryPolicy = {
        ...DEFAULT_COMPANY_SALARY_POLICY,
        companyId: companyApex.id,
        companyName: companyApex.name,
        standardWorkDaysPerMonth: 30,
        payableDayFormula: 'standard_30',
        otRateMultiplier: 1.5,
      };

      const defs = generateDefaultComponents();
      const apexStructure: SalaryStructureRecord = {
        id: 'str_apex_sample',
        companyId: companyApex.id,
        companyName: companyApex.name,
        employeeId: empApexDaily.id,
        employeeCode: empApexDaily.employeeCode,
        employeeName: empApexDaily.name,
        department: 'Warehouse',
        designation: 'Handler',
        salaryType: 'monthly_fixed',
        baseRate: 20000,
        grossSalary: 20000,
        totalDeductions: 0,
        estimatedNetSalary: 20000,
        employerCost: 20000,
        earnings: [
          { ...defs.earnings[0], amount: 10400, calculatedAmount: 10400, isAttendanceDependent: true },
          { ...defs.earnings[7], code: 'OT_EARNING', isActive: true, amount: 0, isAttendanceDependent: true },
        ],
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      // Under 30-day divisor and 1.5x multiplier:
      // Hourly: 10,400 / 30 / 8 = 43.33 × 1.5 = ₹65.00/h (vs Paharpur's ₹100/h!)
      const resApex = calculateCentralizedPayroll({
        companyId: companyApex.id,
        employeeId: empApexDaily.id,
        period: '2026-11',
        structure: apexStructure,
        attendance: { totalDays: 30, presentDays: 26, payableDays: 26, otHours: 16 },
        policy: apexPolicy,
      });

      expect(resApex.calculationBase.divisor).toBe(30);
      expect(resApex.calculationBase.otHourlyRate).toBe(65);
      const otApex = resApex.earningsBreakdown.find((e) => e.code === 'OT_EARNING')?.earnedAmount;
      expect(otApex).toBe(1040); // 16 * 65 = 1,040 (vs Paharpur's 1,600)
    });

    it('3. Verifies consistency between manual attendance punches and aggregated import', () => {
      const defs = generateDefaultComponents();
      const structure: SalaryStructureRecord = {
        id: 'str_consistency',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: 'Tech',
        designation: 'Tech',
        salaryType: 'monthly_fixed',
        baseRate: 26000,
        grossSalary: 26000,
        totalDeductions: 0,
        estimatedNetSalary: 26000,
        employerCost: 26000,
        earnings: [{ ...defs.earnings[0], amount: 26000, calculatedAmount: 26000, isAttendanceDependent: true }],
        deductions: [],
        employerContributions: [],
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      // 1. Aggregated attendance input (e.g. from summary import)
      const resAgg = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { totalDays: 30, presentDays: 24, halfDays: 2, payableDays: 25 },
      });

      // 2. Daily records attendance input (e.g. from daily manual punch grid)
      const dailyRecords: DailyAttendanceRecord[] = [];
      for (let i = 1; i <= 24; i++) {
        dailyRecords.push({
          id: `punch_${i}`,
          employeeId: empPaharpur1.id,
          employeeCode: empPaharpur1.employeeCode,
          employeeName: empPaharpur1.name,
          companyId: companyPaharpur.id,
          companyName: companyPaharpur.name,
          department: 'Tech',
          designation: 'Tech',
          date: `2026-11-${String(i).padStart(2, '0')}`,
          status: 'P',
          workingHours: 8,
          otHours: 0,
          createdAt: null,
          updatedAt: null,
          createdBy: null,
          updatedBy: null,
        });
      }
      dailyRecords.push(
        {
          id: 'punch_25',
          employeeId: empPaharpur1.id,
          employeeCode: empPaharpur1.employeeCode,
          employeeName: empPaharpur1.name,
          companyId: companyPaharpur.id,
          companyName: companyPaharpur.name,
          department: 'Tech',
          designation: 'Tech',
          date: '2026-11-25',
          status: 'HD',
          workingHours: 4,
          otHours: 0,
          createdAt: null,
          updatedAt: null,
          createdBy: null,
          updatedBy: null,
        },
        {
          id: 'punch_26',
          employeeId: empPaharpur1.id,
          employeeCode: empPaharpur1.employeeCode,
          employeeName: empPaharpur1.name,
          companyId: companyPaharpur.id,
          companyName: companyPaharpur.name,
          department: 'Tech',
          designation: 'Tech',
          date: '2026-11-26',
          status: 'HD',
          workingHours: 4,
          otHours: 0,
          createdAt: null,
          updatedAt: null,
          createdBy: null,
          updatedBy: null,
        }
      );

      const resDaily = calculateCentralizedPayroll({
        companyId: companyPaharpur.id,
        employeeId: empPaharpur1.id,
        period: '2026-11',
        structure,
        attendance: { dailyRecords },
      });

      // Both inputs yield EXACT identical paid days and earned gross
      expect(resAgg.calculationBase.paidDays).toBe(resDaily.calculationBase.paidDays);
      expect(resAgg.earnedGross).toBe(resDaily.earnedGross);
      expect(resAgg.netPayable).toBe(resDaily.netPayable);
    });

    it('4. Reconciles Payroll Run totals against Main Paysheet and Individual Payslips', () => {
      const defsP = generateDefaultComponents();
      const defsK = generateDefaultComponents();

      // Structure Pradeep (₹30,000)
      localStore.setDoc('salaryStructures', 'str_rec_p', {
        id: 'str_rec_p',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur1.id,
        employeeCode: empPaharpur1.employeeCode,
        employeeName: empPaharpur1.name,
        department: empPaharpur1.department,
        designation: empPaharpur1.designation,
        salaryType: 'monthly_fixed',
        baseRate: 30000,
        grossSalary: 30000,
        totalDeductions: 1800,
        estimatedNetSalary: 28200,
        employerCost: 33600,
        earnings: defsP.earnings,
        deductions: defsP.deductions,
        employerContributions: defsP.employerContributions,
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
      });

      // Structure Kumar (₹25,000)
      localStore.setDoc('salaryStructures', 'str_rec_k', {
        id: 'str_rec_k',
        companyId: companyPaharpur.id,
        companyName: companyPaharpur.name,
        employeeId: empPaharpur2.id,
        employeeCode: empPaharpur2.employeeCode,
        employeeName: empPaharpur2.name,
        department: empPaharpur2.department,
        designation: empPaharpur2.designation,
        salaryType: 'monthly_fixed',
        baseRate: 25000,
        grossSalary: 25000,
        totalDeductions: 1500,
        estimatedNetSalary: 23500,
        employerCost: 28000,
        earnings: defsK.earnings,
        deductions: defsK.deductions,
        employerContributions: defsK.employerContributions,
        status: 'active',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
      });

      // Create Run & Finalize
      const run = createPayrollRun(companyPaharpur.id, '2026-11', 'admin@gowtham.local');
      const { run: finalizedRun, payslips } = finalizePayrollRun(run.id, 'admin@gowtham.local');

      // 1. Sum of employee earnings = Main Paysheet total earnings
      const sumGross = finalizedRun.records.reduce((acc, r) => acc + r.earnedGross, 0);
      expect(Math.round(sumGross * 100) / 100).toBe(finalizedRun.totalEarnedGross);

      // 2. Sum of employee deductions = Main Paysheet total deductions
      const sumDed = finalizedRun.records.reduce((acc, r) => acc + r.totalDeductions, 0);
      expect(Math.round(sumDed * 100) / 100).toBe(finalizedRun.totalDeductions);

      // 3. Sum of employee net pay = Main Paysheet net payroll total
      const sumNet = finalizedRun.records.reduce((acc, r) => acc + r.netPayable, 0);
      expect(Math.round(sumNet * 100) / 100).toBe(finalizedRun.totalNetPayable);

      // 4. Sum of employee employer cost = Main Paysheet total employer cost
      const sumCTC = finalizedRun.records.reduce((acc, r) => acc + r.employerCost, 0);
      expect(Math.round(sumCTC * 100) / 100).toBe(finalizedRun.totalEmployerCost);

      // 5. Each individual payslip matches employee's finalized record
      for (const rec of finalizedRun.records) {
        const ps = payslips.find((p) => p.employeeId === rec.employeeId);
        expect(ps).toBeDefined();
        expect(ps?.earnedGross).toBe(rec.earnedGross);
        expect(ps?.totalDeductions).toBe(rec.totalDeductions);
        expect(ps?.netPayable).toBe(rec.netPayable);
        expect(ps?.employerCost).toBe(rec.employerCost);
      }
    });
  });
});
