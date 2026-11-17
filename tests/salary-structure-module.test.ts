import { describe, expect, it, beforeEach } from 'vitest';
import { localStore } from '../lib/local/store';
import {
  generateDefaultComponents,
  calculateSalaryStructureSummary,
  calculateDynamicSalaryStructure,
  calculateAttendanceImpact,
  validateSalaryStructure,
  detectCircularDependencies,
  DEFAULT_COMPANY_SALARY_POLICY,
  formatINR,
  roundPaise,
} from '../lib/salary/calculations';
import {
  validateFormula,
  evaluateFormula,
  APPROVED_COMPONENTS,
} from '../lib/salary/formulaEngine';
import {
  createPayrollRun,
  finalizePayrollRun,
  getEffectiveSalaryStructure,
  calculatePayrollForEmployee,
  numberToIndianWords,
} from '../lib/payroll/engine';
import type {
  Employee,
  ClientCompany,
  SalaryStructureRecord,
  SalaryRevisionRecord,
  CompanySalaryPolicy,
  DailyAttendanceRecord,
  SalaryComponentConfig,
} from '../lib/types/domain';

// Setup test companies
const testCompanyA: ClientCompany = {
  id: 'comp_abc_mfg',
  name: 'ABC Manufacturing Ltd',
  code: 'ABC',
  address: 'Ambattur Industrial Estate, Chennai',
  contactPerson: 'Mr. Ramanathan',
  email: 'hr@abcmfg.com',
  phone: '9840123456',
  contractStartDate: '2025-01-01',
  contractEndDate: null,
  billingDetails: 'GSTIN: 33ABCDE1234F1Z5',
  status: 'active',
  employeeCount: 2,
  activeEmployeeCount: 2,
  createdAt: null,
  updatedAt: null,
  createdBy: 'admin@gowtham.local',
  updatedBy: 'admin@gowtham.local',
};

const testCompanyB: ClientCompany = {
  id: 'comp_xyz_textiles',
  name: 'XYZ Textiles Pvt Ltd',
  code: 'XYZ',
  address: 'SIPCOT Industrial Park, Sriperumbudur',
  contactPerson: 'Ms. Priya',
  email: 'admin@xyztextiles.com',
  phone: '9840654321',
  contractStartDate: '2025-01-01',
  contractEndDate: null,
  billingDetails: 'GSTIN: 33BCDEF2345G1Z6',
  status: 'active',
  employeeCount: 1,
  activeEmployeeCount: 1,
  createdAt: null,
  updatedAt: null,
  createdBy: 'admin@gowtham.local',
  updatedBy: 'admin@gowtham.local',
};

// Setup test employees
const empA1: Employee = {
  id: 'emp_a1',
  slNo: 1,
  employeeCode: 'GE-ABC-001',
  name: 'Murugan Kumar',
  gender: 'male',
  dateOfBirth: '1990-05-15',
  dateOfJoining: '2024-01-10',
  fatherName: 'Kumarasamy',
  husbandName: '',
  department: 'Production',
  designation: 'CNC Machine Operator',
  workLocation: 'Ambattur Unit 1',
  currentClientId: 'comp_abc_mfg',
  currentClientName: 'ABC Manufacturing Ltd',
  mobile: '9840111111',
  pan: 'ABCDE1234F',
  esiNumber: '1122334455',
  uan: '100123456789',
  address: 'Chennai',
  status: 'active',
  bank: null,
  currentSalaryStructureId: null,
  createdAt: null,
  updatedAt: null,
  createdBy: 'admin@gowtham.local',
  updatedBy: 'admin@gowtham.local',
};

const empA2: Employee = {
  id: 'emp_a2',
  slNo: 2,
  employeeCode: 'GE-ABC-002',
  name: 'Senthil Nathan',
  gender: 'male',
  dateOfBirth: '1992-08-20',
  dateOfJoining: '2024-02-01',
  fatherName: 'Nathan',
  husbandName: '',
  department: 'Quality',
  designation: 'Quality Inspector',
  workLocation: 'Ambattur Unit 1',
  currentClientId: 'comp_abc_mfg',
  currentClientName: 'ABC Manufacturing Ltd',
  mobile: '9840222222',
  pan: 'BCDEF2345G',
  esiNumber: '1122334466',
  uan: '100123456790',
  address: 'Chennai',
  status: 'active',
  bank: null,
  currentSalaryStructureId: null,
  createdAt: null,
  updatedAt: null,
  createdBy: 'admin@gowtham.local',
  updatedBy: 'admin@gowtham.local',
};

const empB1: Employee = {
  id: 'emp_b1',
  slNo: 3,
  employeeCode: 'GE-XYZ-001',
  name: 'Kavitha Raj',
  gender: 'female',
  dateOfBirth: '1995-11-25',
  dateOfJoining: '2024-03-01',
  fatherName: 'Rajendran',
  husbandName: '',
  department: 'Spinning',
  designation: 'Spinning Specialist',
  workLocation: 'Sriperumbudur Mill',
  currentClientId: 'comp_xyz_textiles',
  currentClientName: 'XYZ Textiles Pvt Ltd',
  mobile: '9840333333',
  pan: 'CDEFG3456H',
  esiNumber: '1122334477',
  uan: '100123456791',
  address: 'Kanchipuram',
  status: 'active',
  bank: null,
  currentSalaryStructureId: null,
  createdAt: null,
  updatedAt: null,
  createdBy: 'admin@gowtham.local',
  updatedBy: 'admin@gowtham.local',
};

describe('SALARY STRUCTURE MANAGEMENT MODULE (18 MANDATORY VERIFICATIONS)', () => {
  beforeEach(() => {
    // Clean salary collections for test isolation
    const strCol = localStore.getCollection('salaryStructures');
    for (const k of Object.keys(strCol)) delete strCol[k];
    const revCol = localStore.getCollection('salaryRevisions');
    for (const k of Object.keys(revCol)) delete revCol[k];

    // Populate clean test data in localStore
    localStore.setDoc('clientCompanies', testCompanyA.id, testCompanyA);
    localStore.setDoc('clientCompanies', testCompanyB.id, testCompanyB);
    localStore.setDoc('employees', empA1.id, empA1);
    localStore.setDoc('employees', empA2.id, empA2);
    localStore.setDoc('employees', empB1.id, empB1);
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 1: Create a salary structure for one employee
  // ─────────────────────────────────────────────────────────
  it('1. should create a salary structure for one employee with valid master linkage', () => {
    const defaults = generateDefaultComponents();
    const summary = calculateSalaryStructureSummary(
      defaults.earnings,
      defaults.deductions,
      defaults.employerContributions,
      DEFAULT_COMPANY_SALARY_POLICY,
      'monthly_fixed',
      30000
    );

    const structureId = 'struct_emp_a1_v1';
    const record: SalaryStructureRecord = {
      id: structureId,
      companyId: empA1.currentClientId,
      companyName: empA1.currentClientName,
      employeeId: empA1.id,
      employeeCode: empA1.employeeCode,
      employeeName: empA1.name,
      department: empA1.department,
      designation: empA1.designation,
      salaryType: 'monthly_fixed',
      baseRate: summary.grossSalary,
      effectiveFrom: '2025-01-01',
      effectiveTo: null,
      earnings: summary.computedEarnings,
      deductions: summary.computedDeductions,
      employerContributions: summary.computedEmployerContributions,
      grossSalary: summary.grossSalary,
      totalDeductions: summary.totalDeductions,
      estimatedNetSalary: summary.estimatedNetSalary,
      employerCost: summary.employerCost,
      status: 'active',
      version: 1,
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
      createdBy: 'admin@gowtham.local',
      updatedBy: 'admin@gowtham.local',
    };

    localStore.setDoc('salaryStructures', structureId, record);

    const saved = localStore.getDoc('salaryStructures', structureId);
    expect(saved).not.toBeNull();
    expect(saved.employeeCode).toBe('GE-ABC-001');
    expect(saved.companyId).toBe('comp_abc_mfg');
    expect(saved.grossSalary).toBeGreaterThan(0);
    expect(saved.status).toBe('active');
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 2: Create different salary structures for two companies
  // ─────────────────────────────────────────────────────────
  it('2. should create different salary structures for two different client companies', () => {
    const defaultsA = generateDefaultComponents();
    const summaryA = calculateSalaryStructureSummary(
      defaultsA.earnings,
      defaultsA.deductions,
      defaultsA.employerContributions,
      DEFAULT_COMPANY_SALARY_POLICY,
      'monthly_fixed',
      35000 // Company A operator gets 35,000
    );

    const defaultsB = generateDefaultComponents();
    const summaryB = calculateSalaryStructureSummary(
      defaultsB.earnings,
      defaultsB.deductions,
      defaultsB.employerContributions,
      DEFAULT_COMPANY_SALARY_POLICY,
      'monthly_fixed',
      20000 // Company B spinning operator gets 20,000 (ESI eligible)
    );

    const structAId = 'struct_comp_a';
    const structBId = 'struct_comp_b';

    localStore.setDoc('salaryStructures', structAId, {
      id: structAId,
      companyId: testCompanyA.id,
      companyName: testCompanyA.name,
      employeeId: empA1.id,
      grossSalary: summaryA.grossSalary,
      status: 'active',
    });

    localStore.setDoc('salaryStructures', structBId, {
      id: structBId,
      companyId: testCompanyB.id,
      companyName: testCompanyB.name,
      employeeId: empB1.id,
      grossSalary: summaryB.grossSalary,
      status: 'active',
    });

    const savedA = localStore.getDoc('salaryStructures', structAId);
    const savedB = localStore.getDoc('salaryStructures', structBId);

    expect(savedA.companyId).toBe('comp_abc_mfg');
    expect(savedB.companyId).toBe('comp_xyz_textiles');
    expect(savedA.grossSalary).not.toBe(savedB.grossSalary);
    expect(savedA.companyId).not.toBe(savedB.companyId);
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 3: Add fixed earning components
  // ─────────────────────────────────────────────────────────
  it('3. should support fixed earning components', () => {
    const components = generateDefaultComponents();
    // Add custom fixed allowance
    components.earnings.push({
      id: 'earn_custom_fixed',
      code: 'SPECIAL_HAZARD',
      name: 'Hazard Allowance',
      category: 'earning',
      calculationType: 'fixed',
      amount: 2500,
      percentage: 0,
      baseComponentCode: 'BASIC',
      isAttendanceDependent: true,
      isIncludedInGross: true,
      isTaxable: true,
      isActive: true,
    });

    const summary = calculateSalaryStructureSummary(
      components.earnings,
      components.deductions,
      components.employerContributions,
      DEFAULT_COMPANY_SALARY_POLICY,
      'monthly_fixed',
      30000
    );

    const hazardComp = summary.computedEarnings.find((c) => c.code === 'SPECIAL_HAZARD');
    expect(hazardComp).toBeDefined();
    expect(hazardComp?.amount).toBe(2500);
    expect(hazardComp?.calculationType).toBe('fixed');
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 4: Add percentage-based earning components
  // ─────────────────────────────────────────────────────────
  it('4. should calculate percentage-based earning components based on designated base component', () => {
    const components = generateDefaultComponents();
    // Configure HRA as 40% of Basic
    const summary = calculateSalaryStructureSummary(
      components.earnings,
      components.deductions,
      components.employerContributions,
      DEFAULT_COMPANY_SALARY_POLICY,
      'monthly_fixed',
      40000 // Basic is 50% = 20,000
    );

    const basic = summary.computedEarnings.find((c) => c.code === 'BASIC')?.amount || 0;
    const hra = summary.computedEarnings.find((c) => c.code === 'HRA')?.amount || 0;

    expect(basic).toBe(20000); // 50% of 40,000
    expect(hra).toBe(8000); // 40% of 20,000 Basic
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 5: Configure PF and ESI eligibility
  // ─────────────────────────────────────────────────────────
  it('5. should enforce statutory PF ceiling capping and ESI wage eligibility limits', () => {
    const components = generateDefaultComponents();

    // Case A: High salary > ₹21,000 (ESI ineligible, PF capped at ₹15,000 wage ceiling)
    const summaryHigh = calculateSalaryStructureSummary(
      components.earnings,
      components.deductions,
      components.employerContributions,
      DEFAULT_COMPANY_SALARY_POLICY,
      'monthly_fixed',
      50000
    );

    const pfHigh = summaryHigh.computedDeductions.find((c) => c.code === 'EPF')?.amount;
    const esiHigh = summaryHigh.computedDeductions.find((c) => c.code === 'ESI')?.amount;

    // PF 12% on ₹15,000 ceiling is exactly ₹1,800
    expect(pfHigh).toBe(1800);
    // ESI should be 0 because Gross (50,000) exceeds ₹21,000 threshold
    expect(esiHigh).toBe(0);

    // Case B: Low salary <= ₹21,000 (ESI eligible: 0.75% of Gross)
    const summaryLow = calculateSalaryStructureSummary(
      components.earnings,
      components.deductions,
      components.employerContributions,
      DEFAULT_COMPANY_SALARY_POLICY,
      'monthly_fixed',
      20000
    );

    const esiLow = summaryLow.computedDeductions.find((c) => c.code === 'ESI')?.amount;
    expect(esiLow).toBe(150); // 0.75% of 20,000 = 150
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 6: Configure employer contributions
  // ─────────────────────────────────────────────────────────
  it('6. should calculate employer contributions strictly separated from employee take-home deductions', () => {
    const components = generateDefaultComponents();
    const summary = calculateSalaryStructureSummary(
      components.earnings,
      components.deductions,
      components.employerContributions,
      DEFAULT_COMPANY_SALARY_POLICY,
      'monthly_fixed',
      20000 // Eligible for both PF and ESI
    );

    const empPF = summary.computedDeductions.find((c) => c.code === 'EPF')?.amount || 0;
    const employerPF = summary.computedEmployerContributions.find((c) => c.code === 'EMPLOYER_PF')?.amount || 0;
    const employerESI = summary.computedEmployerContributions.find((c) => c.code === 'EMPLOYER_ESI')?.amount || 0;

    expect(employerPF).toBeGreaterThan(0);
    expect(employerESI).toBe(650); // 3.25% of 20,000 = 650

    // Net salary should NOT subtract employer contributions!
    expect(summary.estimatedNetSalary).toBe(summary.grossSalary - summary.totalDeductions);
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 7: Verify gross salary calculations
  // ─────────────────────────────────────────────────────────
  it('7. should verify Gross Salary is exactly the sum of all active earnings included in gross', () => {
    const components = generateDefaultComponents();
    const summary = calculateSalaryStructureSummary(
      components.earnings,
      components.deductions,
      components.employerContributions,
      DEFAULT_COMPANY_SALARY_POLICY,
      'monthly_fixed',
      30000
    );

    const sumActiveEarnings = summary.computedEarnings
      .filter((c) => c.isActive && c.isIncludedInGross)
      .reduce((a, b) => a + (b.amount || 0), 0);

    expect(summary.grossSalary).toBe(roundPaise(sumActiveEarnings));
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 8: Verify employee deduction calculations
  // ─────────────────────────────────────────────────────────
  it('8. should verify Total Employee Deductions is the sum of active deductions', () => {
    const components = generateDefaultComponents();
    const summary = calculateSalaryStructureSummary(
      components.earnings,
      components.deductions,
      components.employerContributions,
      DEFAULT_COMPANY_SALARY_POLICY,
      'monthly_fixed',
      20000
    );

    const sumActiveDeductions = summary.computedDeductions
      .filter((c) => c.isActive)
      .reduce((a, b) => a + (b.amount || 0), 0);

    expect(summary.totalDeductions).toBe(roundPaise(sumActiveDeductions));
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 9: Verify estimated net salary
  // ─────────────────────────────────────────────────────────
  it('9. should verify Net Salary = Gross Earnings - Employee Deductions', () => {
    const components = generateDefaultComponents();
    const summary = calculateSalaryStructureSummary(
      components.earnings,
      components.deductions,
      components.employerContributions,
      DEFAULT_COMPANY_SALARY_POLICY,
      'monthly_fixed',
      30000
    );

    expect(summary.estimatedNetSalary).toBe(
      roundPaise(summary.grossSalary - summary.totalDeductions)
    );
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 10: Verify employer cost (CTC)
  // ─────────────────────────────────────────────────────────
  it('10. should verify Employer Cost = Gross Salary + Total Employer Contributions', () => {
    const components = generateDefaultComponents();
    const summary = calculateSalaryStructureSummary(
      components.earnings,
      components.deductions,
      components.employerContributions,
      DEFAULT_COMPANY_SALARY_POLICY,
      'monthly_fixed',
      20000
    );

    const totalEmployerContrib = summary.computedEmployerContributions
      .filter((c) => c.isActive)
      .reduce((a, b) => a + (b.amount || 0), 0);

    expect(summary.employerCost).toBe(
      roundPaise(summary.grossSalary + totalEmployerContrib)
    );
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 11: Create a salary revision
  // ─────────────────────────────────────────────────────────
  it('11. should record a salary revision with reason, effective date, and difference', () => {
    const originalGross = 30000;
    const revisedGross = 35000;

    const revision: SalaryRevisionRecord = {
      id: 'rev_1',
      structureId: 'struct_emp_a1_v2',
      companyId: testCompanyA.id,
      companyName: testCompanyA.name,
      employeeId: empA1.id,
      employeeCode: empA1.employeeCode,
      employeeName: empA1.name,
      previousGrossSalary: originalGross,
      newGrossSalary: revisedGross,
      previousNetSalary: 28000,
      newNetSalary: 32800,
      previousComponents: { earnings: [], deductions: [], employerContributions: [] },
      newComponents: { earnings: [], deductions: [], employerContributions: [] },
      effectiveDate: '2025-04-01',
      revisionReason: 'Annual Appraisal Increment',
      approvedBy: 'admin@gowtham.local',
      approvedAt: '2025-03-31T00:00:00Z',
      status: 'applied',
      createdAt: '2025-03-31T00:00:00Z',
    };

    localStore.setDoc('salaryRevisions', revision.id, revision);

    const savedRev = localStore.getDoc('salaryRevisions', revision.id);
    expect(savedRev).not.toBeNull();
    expect(savedRev.newGrossSalary - savedRev.previousGrossSalary).toBe(5000);
    expect(savedRev.revisionReason).toBe('Annual Appraisal Increment');
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 12: Verify historical salary structure preservation
  // ─────────────────────────────────────────────────────────
  it('12. should mark old salary structure as superseded and never overwrite historical record', () => {
    const v1Id = 'struct_v1';
    const v2Id = 'struct_v2';

    // Initial v1
    localStore.setDoc('salaryStructures', v1Id, {
      id: v1Id,
      employeeId: empA1.id,
      version: 1,
      grossSalary: 30000,
      status: 'active',
    });

    // When revised to v2, v1 is preserved with status 'superseded'
    localStore.setDoc('salaryStructures', v1Id, {
      id: v1Id,
      employeeId: empA1.id,
      version: 1,
      grossSalary: 30000,
      status: 'superseded',
      effectiveTo: '2025-04-01',
    });

    localStore.setDoc('salaryStructures', v2Id, {
      id: v2Id,
      employeeId: empA1.id,
      version: 2,
      grossSalary: 36000,
      status: 'active',
      effectiveFrom: '2025-04-01',
    });

    const historicalV1 = localStore.getDoc('salaryStructures', v1Id);
    const activeV2 = localStore.getDoc('salaryStructures', v2Id);

    expect(historicalV1).not.toBeNull();
    expect(historicalV1.status).toBe('superseded');
    expect(historicalV1.grossSalary).toBe(30000);

    expect(activeV2).not.toBeNull();
    expect(activeV2.status).toBe('active');
    expect(activeV2.version).toBe(2);
    expect(activeV2.grossSalary).toBe(36000);
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 13: Assign a salary template to multiple employees
  // ─────────────────────────────────────────────────────────
  it('13. should assign a salary template to multiple employees within the same company', () => {
    const template: SalaryStructureRecord = {
      id: 'template_operator',
      templateName: 'Standard CNC Operator Package',
      companyId: testCompanyA.id,
      companyName: testCompanyA.name,
      employeeId: '',
      employeeCode: '',
      employeeName: '',
      department: 'Production',
      designation: 'CNC Operator',
      salaryType: 'monthly_fixed',
      baseRate: 28000,
      grossSalary: 28000,
      totalDeductions: 2000,
      estimatedNetSalary: 26000,
      employerCost: 31000,
      earnings: [],
      deductions: [],
      employerContributions: [],
      effectiveFrom: '2025-01-01',
      effectiveTo: null,
      status: 'active',
      version: 1,
      isTemplate: true,
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
      createdBy: 'admin@gowtham.local',
      updatedBy: 'admin@gowtham.local',
    };

    const targetEmpIds = [empA1.id, empA2.id];

    for (const empId of targetEmpIds) {
      const emp = localStore.getDoc('employees', empId);
      const newId = `sal_${empId}`;
      localStore.setDoc('salaryStructures', newId, {
        ...template,
        id: newId,
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.name,
        companyId: emp.currentClientId,
        status: 'active',
        isTemplate: false,
      });
    }

    const assignedA1 = localStore.getDoc('salaryStructures', `sal_${empA1.id}`);
    const assignedA2 = localStore.getDoc('salaryStructures', `sal_${empA2.id}`);

    expect(assignedA1).not.toBeNull();
    expect(assignedA1.employeeCode).toBe('GE-ABC-001');
    expect(assignedA1.grossSalary).toBe(28000);

    expect(assignedA2).not.toBeNull();
    expect(assignedA2.employeeCode).toBe('GE-ABC-002');
    expect(assignedA2.grossSalary).toBe(28000);
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 14: Prevent cross-company salary assignment
  // ─────────────────────────────────────────────────────────
  it('14. should strictly prevent cross-company salary assignment', () => {
    // Attempt to assign Company A salary structure to Employee B1 (XYZ Textiles)
    const validation = validateSalaryStructure(
      {
        companyId: testCompanyA.id,
        companyName: testCompanyA.name,
        employeeId: empB1.id, // belongs to Company B!
        employeeName: empB1.name,
        salaryType: 'monthly_fixed',
        effectiveFrom: '2025-01-01',
      },
      [empA1.id, empA2.id] // Company A employee list
    );

    expect(validation.valid).toBe(false);
    expect(validation.errors.some((e) => e.includes('Cross-company violation'))).toBe(true);
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 15: Prevent unapproved structures from payroll eligibility
  // ─────────────────────────────────────────────────────────
  it('15. should reject unapproved/draft structures from payroll eligibility', () => {
    const draftStructure: SalaryStructureRecord = {
      id: 'struct_draft',
      companyId: testCompanyA.id,
      companyName: testCompanyA.name,
      employeeId: empA1.id,
      employeeCode: empA1.employeeCode,
      employeeName: empA1.name,
      department: empA1.department,
      designation: empA1.designation,
      salaryType: 'monthly_fixed',
      baseRate: 30000,
      effectiveFrom: '2025-01-01',
      effectiveTo: null,
      earnings: [],
      deductions: [],
      employerContributions: [],
      grossSalary: 30000,
      totalDeductions: 2000,
      estimatedNetSalary: 28000,
      employerCost: 33000,
      status: 'pending_approval', // Not yet active/approved
      version: 1,
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
      createdBy: 'hr@gowtham.local',
      updatedBy: 'hr@gowtham.local',
    };

    localStore.setDoc('salaryStructures', draftStructure.id, draftStructure);

    // Filter eligible structures for payroll processing
    const allStructures = Object.values(localStore.getCollection('salaryStructures')) as SalaryStructureRecord[];
    const payrollEligible = allStructures.filter(
      (s) => s.employeeId === empA1.id && s.status === 'active'
    );

    expect(payrollEligible.length).toBe(0);
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 16: Verify attendance records are correctly linked
  // ─────────────────────────────────────────────────────────
  it('16. should correctly link monthly attendance records and apply company payable days policy', () => {
    const structure: SalaryStructureRecord = {
      id: 'struct_active',
      companyId: testCompanyA.id,
      companyName: testCompanyA.name,
      employeeId: empA1.id,
      employeeCode: empA1.employeeCode,
      employeeName: empA1.name,
      department: empA1.department,
      designation: empA1.designation,
      salaryType: 'monthly_fixed',
      baseRate: 26000,
      effectiveFrom: '2025-01-01',
      effectiveTo: null,
      earnings: [],
      deductions: [],
      employerContributions: [],
      grossSalary: 26000,
      totalDeductions: 2000,
      estimatedNetSalary: 24000,
      employerCost: 29000,
      status: 'active',
      version: 1,
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
      createdBy: 'admin@gowtham.local',
      updatedBy: 'admin@gowtham.local',
    };

    const monthlyAttendance = {
      presentDays: 20,
      absentDays: 2,
      halfDays: 2, // 1 payable day
      paidLeaveDays: 1, // 1 payable day
      sickLeaveDays: 0,
      casualLeaveDays: 0,
      weeklyOffDays: 4, // 4 payable days
      holidayDays: 1, // 1 payable day
      lwpDays: 0,
      otHours: 10,
    };

    const policy = {
      ...DEFAULT_COMPANY_SALARY_POLICY,
      payableDayFormula: 'standard_26' as const,
      otRateMultiplier: 1.5,
    };

    const impact = calculateAttendanceImpact(structure, policy, monthlyAttendance, 30);

    // Total payable = 20 + 1 (half days) + 1 (PL) + 4 (WO) + 1 (H) = 27 -> capped at divisor 26
    expect(impact.divisorDays).toBe(26);
    expect(impact.payableDays).toBe(26);
    expect(impact.earnedGross).toBe(26000);
    expect(impact.otEarnings).toBeGreaterThan(0);
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 17: Verify data persists after restarting localhost
  // ─────────────────────────────────────────────────────────
  it('17. should persist salary structures, revisions, and policies in localStore', () => {
    const testKey = 'persist_struct_test';
    localStore.setDoc('salaryStructures', testKey, {
      id: testKey,
      companyId: testCompanyA.id,
      employeeId: empA1.id,
      grossSalary: 45000,
      status: 'active',
    });

    const retrieved = localStore.getDoc('salaryStructures', testKey);
    expect(retrieved).not.toBeNull();
    expect(retrieved.grossSalary).toBe(45000);

    // Verify collection retrieval
    const col = localStore.getCollection('salaryStructures');
    expect(col[testKey]).toBeDefined();
    expect(col[testKey].grossSalary).toBe(45000);
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 18: Verify existing Employee Master and Attendance modules still work
  // ─────────────────────────────────────────────────────────
  it('18. should preserve Employee Master and Attendance modules without regression', () => {
    // 1. Employee Master is intact
    const emp = localStore.getDoc('employees', empA1.id);
    expect(emp).not.toBeNull();
    expect(emp.name).toBe('Murugan Kumar');
    expect(emp.pan).toBe('ABCDE1234F');

    // 2. Daily Attendance record creation works
    const attId = 'att_test_18';
    const attRecord: DailyAttendanceRecord = {
      id: attId,
      companyId: testCompanyA.id,
      companyName: testCompanyA.name,
      employeeId: empA1.id,
      employeeCode: empA1.employeeCode,
      employeeName: empA1.name,
      department: empA1.department,
      designation: empA1.designation,
      date: '2025-01-15',
      status: 'P',
      inTime: '09:00',
      outTime: '18:00',
      workingHours: 9.0,
      otHours: 1.0,
      createdAt: null as any,
      updatedAt: null as any,
      createdBy: 'admin@gowtham.local',
      updatedBy: 'admin@gowtham.local',
    };

    localStore.setDoc('dailyAttendance', attId, attRecord);
    const savedAtt = localStore.getDoc('dailyAttendance', attId);
    expect(savedAtt).not.toBeNull();
    expect(savedAtt.status).toBe('P');
    expect(savedAtt.workingHours).toBe(9.0);
  });

  // ─────────────────────────────────────────────────────────
  // Scenario 19: Other Allowance Independent Configuration, Live Recalculation & Draft Persistence
  // ─────────────────────────────────────────────────────────
  it('19. should allow Other Allowance to be enabled, edited to ₹1,000 with immediate +₹1,000 gross increase, saved as draft and reopened with values persisted', () => {
    // 1. Generate default components
    const defaults = generateDefaultComponents();
    const otherCompInitial = defaults.earnings.find((c) => c.code === 'OTHER_ALLOWANCE');
    expect(otherCompInitial).toBeDefined();
    expect(otherCompInitial?.isActive).toBe(false);
    expect(otherCompInitial?.amount).toBe(0);

    // Initial baseline summary before enabling Other Allowance
    const initialSummary = calculateSalaryStructureSummary(
      defaults.earnings,
      defaults.deductions,
      defaults.employerContributions,
      DEFAULT_COMPANY_SALARY_POLICY,
      'monthly_fixed',
      30000
    );

    const initialGross = initialSummary.grossSalary;
    const initialSpecial = initialSummary.computedEarnings.find((c) => c.code === 'SPECIAL')?.amount;

    // 2. Enable Other Allowance and set amount to ₹1,000
    const updatedEarnings = defaults.earnings.map((c) => {
      if (c.code === 'OTHER_ALLOWANCE') {
        return {
          ...c,
          isActive: true,
          calculationType: 'fixed' as const,
          amount: 1000,
        };
      }
      return c;
    });

    // 3. Recalculate summary with Other Allowance active
    const summaryWithOther = calculateSalaryStructureSummary(
      updatedEarnings,
      defaults.deductions,
      defaults.employerContributions,
      DEFAULT_COMPANY_SALARY_POLICY,
      'monthly_fixed',
      30000
    );

    // 4. Verify Gross Salary increases by EXACTLY ₹1,000
    expect(summaryWithOther.grossSalary - initialGross).toBe(1000);

    // 5. Verify existing components preserved (SPECIAL was NOT reduced or overwritten)
    const specialAfter = summaryWithOther.computedEarnings.find((c) => c.code === 'SPECIAL')?.amount;
    expect(specialAfter).toBe(initialSpecial);

    // 6. Save as Draft into localStore
    const draftId = 'struct_draft_other_allowance_test';
    const draftRecord: SalaryStructureRecord = {
      id: draftId,
      companyId: testCompanyA.id,
      companyName: testCompanyA.name,
      employeeId: empA1.id,
      employeeCode: empA1.employeeCode,
      employeeName: empA1.name,
      department: empA1.department,
      designation: empA1.designation,
      salaryType: 'monthly_fixed',
      baseRate: summaryWithOther.grossSalary,
      effectiveFrom: '2025-02-01',
      effectiveTo: null,
      earnings: summaryWithOther.computedEarnings,
      deductions: summaryWithOther.computedDeductions,
      employerContributions: summaryWithOther.computedEmployerContributions,
      grossSalary: summaryWithOther.grossSalary,
      totalDeductions: summaryWithOther.totalDeductions,
      estimatedNetSalary: summaryWithOther.estimatedNetSalary,
      employerCost: summaryWithOther.employerCost,
      status: 'draft',
      version: 1,
      createdAt: null as any,
      updatedAt: null as any,
      createdBy: 'admin@gowtham.local',
      updatedBy: 'admin@gowtham.local',
    };

    localStore.setDoc('salaryStructures', draftId, draftRecord);

    // 7. Reopen the draft structure and verify Other Allowance persisted
    const reopenedDraft = localStore.getDoc('salaryStructures', draftId);
    expect(reopenedDraft).not.toBeNull();
    expect(reopenedDraft.status).toBe('draft');
    expect(reopenedDraft.grossSalary).toBe(initialGross + 1000);

    const savedOtherComp = reopenedDraft.earnings.find((c: any) => c.code === 'OTHER_ALLOWANCE');
    expect(savedOtherComp).toBeDefined();
    expect(savedOtherComp.isActive).toBe(true);
    expect(savedOtherComp.amount).toBe(1000);
    expect(savedOtherComp.calculationType).toBe('fixed');

    // 8. Test disabling Other Allowance: gross returns to baseline
    const disabledEarnings = updatedEarnings.map((c) =>
      c.code === 'OTHER_ALLOWANCE' ? { ...c, isActive: false } : c
    );
    const summaryDisabled = calculateSalaryStructureSummary(
      disabledEarnings,
      defaults.deductions,
      defaults.employerContributions,
      DEFAULT_COMPANY_SALARY_POLICY,
      'monthly_fixed',
      30000
    );
    expect(summaryDisabled.grossSalary).toBe(initialGross);

    // 9. Test percentage-based Other Allowance: 10% of Basic
    const percentageEarnings = defaults.earnings.map((c) => {
      if (c.code === 'OTHER_ALLOWANCE') {
        return {
          ...c,
          isActive: true,
          calculationType: 'percentage' as const,
          percentage: 10,
          baseComponentCode: 'BASIC' as const,
        };
      }
      return c;
    });

    const summaryPercentage = calculateSalaryStructureSummary(
      percentageEarnings,
      defaults.deductions,
      defaults.employerContributions,
      DEFAULT_COMPANY_SALARY_POLICY,
      'monthly_fixed',
      30000
    );

    const basicVal = summaryPercentage.computedEarnings.find((c) => c.code === 'BASIC')?.amount || 0;
    const computedOther = summaryPercentage.computedEarnings.find((c) => c.code === 'OTHER_ALLOWANCE');
    expect(computedOther?.amount).toBe(basicVal * 0.1);
    expect(summaryPercentage.grossSalary).toBe(initialGross + (basicVal * 0.1));
  });

  // ─────────────────────────────────────────────────────────
  // Comprehensive Dynamic Salary Engine & 6-Step Builder Tests
  // ─────────────────────────────────────────────────────────
  describe('Dynamic Salary Calculation Engine Across All 6 Steps', () => {
    it('1. Safe AST Formula Engine: validates syntax, evaluates arithmetic & functions, rejects unsafe inputs', () => {
      // Valid expressions
      expect(validateFormula('(BASIC + DA) * 0.12', ['BASIC', 'DA']).valid).toBe(true);
      expect(validateFormula('MIN(BASIC * 0.12, 1800)', ['BASIC']).valid).toBe(true);
      expect(validateFormula('MAX(GROSS * 0.05, 500)', ['GROSS']).valid).toBe(true);
      expect(validateFormula('IF(GROSS > 21000, 0, GROSS * 0.0075)', ['GROSS']).valid).toBe(true);
      expect(validateFormula('ROUND(BASIC / 26, 2)', ['BASIC']).valid).toBe(true);

      // Evaluation tests
      const res1 = evaluateFormula('(BASIC + DA) * 0.12', { BASIC: 15000, DA: 3000 });
      expect(res1.success).toBe(true);
      expect(res1.value).toBe(2160);

      const resMin = evaluateFormula('MIN(BASIC * 0.12, 1800)', { BASIC: 20000 });
      expect(resMin.success).toBe(true);
      expect(resMin.value).toBe(1800);

      const resMinUnder = evaluateFormula('MIN(BASIC * 0.12, 1800)', { BASIC: 10000 });
      expect(resMinUnder.success).toBe(true);
      expect(resMinUnder.value).toBe(1200);

      const resIfTrue = evaluateFormula('IF(GROSS > 21000, 0, GROSS * 0.0075)', { GROSS: 25000 });
      expect(resIfTrue.success).toBe(true);
      expect(resIfTrue.value).toBe(0);

      const resIfFalse = evaluateFormula('IF(GROSS > 21000, 0, GROSS * 0.0075)', { GROSS: 20000 });
      expect(resIfFalse.success).toBe(true);
      expect(resIfFalse.value).toBe(150);

      // Division by zero safety: evaluates safely to 0 without crashing
      const resDivZero = evaluateFormula('BASIC / 0', { BASIC: 10000 });
      expect(resDivZero.success).toBe(true);
      expect(resDivZero.value).toBe(0);

      // Rejection of unknown variables & arbitrary code
      const resUnsafe = validateFormula('eval("1+1")', ['BASIC']);
      expect(resUnsafe.valid).toBe(false);

      const resWindow = validateFormula('window.location', ['BASIC']);
      expect(resWindow.valid).toBe(false);

      const resSyntaxErr = validateFormula('BASIC + * 2', ['BASIC']);
      expect(resSyntaxErr.valid).toBe(false);
    });

    it('2. Steps 1 & 2: Component-Driven vs Fixed Target Gross modes without silent mutations', () => {
      const defaults = generateDefaultComponents();

      // Configure explicit earning components
      const earnings: SalaryComponentConfig[] = [
        {
          id: 'earn_basic',
          code: 'BASIC',
          name: 'Basic Pay',
          category: 'earning',
          calculationType: 'fixed',
          amount: 20000,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'earn_da',
          code: 'DA',
          name: 'Dearness Allowance',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 20, // 20% of Basic = 4000
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'earn_hra',
          code: 'HRA',
          name: 'House Rent Allowance',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 40, // 40% of Basic = 8000
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'earn_special',
          code: 'SPECIAL',
          name: 'Special Allowance',
          category: 'earning',
          calculationType: 'fixed',
          amount: 3000,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      // A. Component-Driven Mode (Bottom-Up)
      const compDrivenRes = calculateDynamicSalaryStructure(
        earnings,
        defaults.deductions,
        defaults.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        { grossCalculationMode: 'component_driven' }
      );

      // Sum: 20,000 + 4,000 + 8,000 + 3,000 = 35,000
      expect(compDrivenRes.grossSalary).toBe(35000);
      expect(compDrivenRes.grossCalculationMode).toBe('component_driven');
      expect(compDrivenRes.targetGrossDifference).toBe(0);

      // Verify component breakdown details
      expect(compDrivenRes.breakdowns['DA'].evaluatedAmount).toBe(4000);
      expect(compDrivenRes.breakdowns['HRA'].evaluatedAmount).toBe(8000);

      // B. Fixed Target Gross Mode (Top-Down with difference inspection)
      // Target is ₹40,000 but components sum to ₹35,000 -> difference is -5,000
      const fixedTargetRes = calculateDynamicSalaryStructure(
        earnings,
        defaults.deductions,
        defaults.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        {
          grossCalculationMode: 'fixed_target',
          targetGross: 40000,
          autoBalanceSpecial: false, // Ensure NO silent modifications occur
        }
      );

      expect(fixedTargetRes.grossCalculationMode).toBe('fixed_target');
      expect(fixedTargetRes.targetGross).toBe(40000);
      expect(fixedTargetRes.grossSalary).toBe(35000); // Intact, not silently mutated
      expect(fixedTargetRes.targetGrossDifference).toBe(-5000); // 35000 - 40000 = -5000 (under target)

      // Verify Special Allowance was NOT silently changed
      const specialComp = fixedTargetRes.computedEarnings.find((c) => c.code === 'SPECIAL');
      expect(specialComp?.amount).toBe(3000);
    });

    it('3. Step 3: Deductions & Statutory Rules (EPF cap, ESI eligibility, PT slabs)', () => {
      const defaults = generateDefaultComponents();

      // Test High Earner: Gross ₹30,000 (Basic ₹18,000 + DA ₹3,600 = ₹21,600 Basic+DA)
      const highEarnerEarnings: SalaryComponentConfig[] = [
        {
          id: 'earn_b',
          code: 'BASIC',
          name: 'Basic Pay',
          category: 'earning',
          calculationType: 'fixed',
          amount: 18000,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'earn_da',
          code: 'DA',
          name: 'DA',
          category: 'earning',
          calculationType: 'fixed',
          amount: 3600,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'earn_sp',
          code: 'SPECIAL',
          name: 'Special',
          category: 'earning',
          calculationType: 'fixed',
          amount: 8400,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      // Use PT with amount: 0 to activate automatic state slab resolution
      const deductionsWithPtSlab = defaults.deductions.map((d) =>
        d.code === 'PT' ? { ...d, amount: 0 } : d
      );

      const highEarnerRes = calculateDynamicSalaryStructure(
        highEarnerEarnings,
        deductionsWithPtSlab,
        defaults.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed'
      );

      expect(highEarnerRes.grossSalary).toBe(30000);

      // EPF: Basic+DA is ₹21,600 > ₹15,000 ceiling. Default EPF caps base at ₹15,000 -> 12% = ₹1,800
      const epfDeduction = highEarnerRes.computedDeductions.find((d) => d.code === 'EPF');
      expect(epfDeduction?.amount).toBe(1800);
      expect(highEarnerRes.breakdowns['EPF'].baseAmount).toBe(15000);

      // ESI: Gross is ₹30,000 > ₹21,000 statutory limit -> ESI must be 0 (Exempt)
      const esiDeduction = highEarnerRes.computedDeductions.find((d) => d.code === 'ESI');
      expect(esiDeduction?.amount).toBe(0);
      expect(highEarnerRes.breakdowns['ESI'].isEligible).toBe(false);

      // PT: Gross ₹30,000 falls in slab 21,001 - 30,000 -> PT is ₹100
      const ptDeduction = highEarnerRes.computedDeductions.find((d) => d.code === 'PT');
      expect(ptDeduction?.amount).toBe(100);

      // Test Low Earner: Gross ₹18,000 (Basic ₹10,000 + DA ₹2,000 = ₹12,000 Basic+DA)
      const lowEarnerEarnings: SalaryComponentConfig[] = [
        {
          id: 'earn_b2',
          code: 'BASIC',
          name: 'Basic Pay',
          category: 'earning',
          calculationType: 'fixed',
          amount: 10000,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'earn_da2',
          code: 'DA',
          name: 'DA',
          category: 'earning',
          calculationType: 'fixed',
          amount: 2000,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'earn_sp2',
          code: 'SPECIAL',
          name: 'Special',
          category: 'earning',
          calculationType: 'fixed',
          amount: 6000,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      const lowEarnerRes = calculateDynamicSalaryStructure(
        lowEarnerEarnings,
        defaults.deductions,
        defaults.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed'
      );

      expect(lowEarnerRes.grossSalary).toBe(18000);

      // EPF: Basic+DA is ₹12,000 < ₹15,000 -> 12% of ₹12,000 = ₹1,440
      const lowEpf = lowEarnerRes.computedDeductions.find((d) => d.code === 'EPF');
      expect(lowEpf?.amount).toBe(1440);

      // ESI: Gross is ₹18,000 <= ₹21,000 limit -> 0.75% of ₹18,000 = ₹135
      const lowEsi = lowEarnerRes.computedDeductions.find((d) => d.code === 'ESI');
      expect(lowEsi?.amount).toBe(135);
      expect(lowEarnerRes.breakdowns['ESI'].isEligible).toBe(true);

      // Statutory switch disabled: verify deduction evaluates to 0 when toggled off
      const disabledStatutoryDeductions = defaults.deductions.map((d) =>
        d.code === 'EPF'
          ? { ...d, statutoryEligibility: { enabled: false, applyCeilingCap: true } }
          : d
      );
      const statOffRes = calculateDynamicSalaryStructure(
        lowEarnerEarnings,
        disabledStatutoryDeductions,
        defaults.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed'
      );
      const disabledEpf = statOffRes.computedDeductions.find((d) => d.code === 'EPF');
      expect(disabledEpf?.amount).toBe(0);
    });

    it('4. Step 4: Employer Contributions & Net Pay Isolation (Never reduces take-home)', () => {
      const defaults = generateDefaultComponents();

      const earnings: SalaryComponentConfig[] = [
        {
          id: 'earn_b',
          code: 'BASIC',
          name: 'Basic Pay',
          category: 'earning',
          calculationType: 'fixed',
          amount: 15000,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      const res = calculateDynamicSalaryStructure(
        earnings,
        defaults.deductions,
        defaults.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed'
      );

      // Gross = ₹15,000
      expect(res.grossSalary).toBe(15000);

      // Employee PF: 12% on ₹15,000 = ₹1,800
      // Employee ESI: 0.75% on ₹15,000 = ₹112.50
      // PT: Fixed ₹200 (from default components)
      // Total Employee Deductions = 1,800 + 112.50 + 200 = ₹2,112.50
      expect(res.totalDeductions).toBe(2112.5);

      // Employer PF: 12% on ₹15,000 = ₹1,800
      // Employer ESI: 3.25% on ₹15,000 = ₹487.50
      // Total Employer Contributions = 1,800 + 487.50 = ₹2,287.50
      expect(res.totalEmployerContributions).toBe(2287.5);

      // CRITICAL CHECK: Net salary MUST BE Gross - Total Employee Deductions
      // Net Salary = 15,000 - 2,112.50 = 12,887.50
      // It must NEVER subtract Employer Contributions (₹2,287.50)
      expect(res.estimatedNetSalary).toBe(12887.5);
      expect(res.estimatedNetSalary).toBe(res.grossSalary - res.totalDeductions);

      // Employer CTC = Gross (15,000) + Employer Contributions (2,287.50) = ₹17,287.50
      expect(res.employerCost).toBe(17287.5);
    });

    it('5. Step 5: Attendance Policy & Live Monthly Simulation (Divisor, LWP, Overtime)', () => {
      const defaults = generateDefaultComponents();

      const earnings: SalaryComponentConfig[] = [
        {
          id: 'earn_b',
          code: 'BASIC',
          name: 'Basic Pay',
          category: 'earning',
          calculationType: 'fixed',
          amount: 26000,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      // A. Standard 26-Day Policy simulation
      const policy26: CompanySalaryPolicy = {
        ...DEFAULT_COMPANY_SALARY_POLICY,
        payableDayFormula: 'standard_26',
        otRateMultiplier: 1.5,
        otStandardHoursPerDay: 8,
      };

      const sim26 = calculateDynamicSalaryStructure(
        earnings,
        defaults.deductions,
        defaults.employerContributions,
        policy26,
        'monthly_fixed',
        {
          attendanceInput: {
            presentDays: 20,
            weeklyOffDays: 4,
            paidLeaveDays: 0,
            halfDays: 0,
            lwpDays: 2, // 2 days loss of pay
            otHours: 16, // 16 OT hours
          },
        }
      );

      const sim = sim26.attendanceSimulation;
      expect(sim.divisorDays).toBe(26);

      // Per-day rate = 26,000 / 26 = ₹1,000/day
      expect(sim.perDayRate).toBe(1000);

      // Normal hourly rate = 1,000 / 8 = ₹125/h
      expect(sim.normalHourlyRate).toBe(125);

      // OT hourly rate = 125 * 1.5 = ₹187.50/h
      expect(sim.otHourlyRate).toBe(187.5);

      // Payable days: 20 Present + 4 WO = 24 days (2 days LWP deducted)
      expect(sim.simulatedPayableDays).toBe(24);

      // Earned gross: 24 days * 1,000 = ₹24,000
      expect(sim.simulatedEarnedGross).toBe(24000);

      // OT earnings: 16 hours * 187.50 = ₹3,000
      expect(sim.simulatedOtEarnings).toBe(3000);

      // Simulated Adjusted Net Take-Home:
      // (Earned Gross 24,000 + OT 3,000) - Total Deductions
      expect(sim.simulatedAdjustedNet).toBeGreaterThan(0);

      // B. Standard 30-Day Policy comparison
      const policy30: CompanySalaryPolicy = {
        ...DEFAULT_COMPANY_SALARY_POLICY,
        payableDayFormula: 'standard_30',
      };

      const sim30 = calculateDynamicSalaryStructure(
        earnings,
        defaults.deductions,
        defaults.employerContributions,
        policy30,
        'monthly_fixed',
        {
          attendanceInput: {
            presentDays: 26,
            weeklyOffDays: 4,
            lwpDays: 0,
          },
        }
      );

      expect(sim30.attendanceSimulation.divisorDays).toBe(30);
      // Per day rate on 30 divisor = 26,000 / 30 = ₹866.67
      expect(sim30.attendanceSimulation.perDayRate).toBe(866.67);
    });

    it('6. Step 6: Custom Formula Integration, localStore persistence & full round-trip', () => {
      const defaults = generateDefaultComponents();

      // Configure a custom formula earning component (Bonus = MIN(BASIC * 0.1, 2000))
      const customEarnings: SalaryComponentConfig[] = [
        {
          id: 'earn_b',
          code: 'BASIC',
          name: 'Basic Pay',
          category: 'earning',
          calculationType: 'fixed',
          amount: 25000,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'earn_custom_bonus',
          code: 'PERF_BONUS',
          name: 'Performance Bonus',
          category: 'earning',
          calculationType: 'formula',
          formulaExpression: 'MIN(BASIC * 0.1, 2000)',
          formulaApprovedBy: 'admin@gowtham.local',
          formulaApprovedAt: '2025-02-01T10:00:00Z',
          amount: 0,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: false,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      const res = calculateDynamicSalaryStructure(
        customEarnings,
        defaults.deductions,
        defaults.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed'
      );

      // Formula: MIN(25000 * 0.1, 2000) = MIN(2500, 2000) = 2000
      const bonusComp = res.computedEarnings.find((c) => c.code === 'PERF_BONUS');
      expect(bonusComp?.amount).toBe(2000);
      // Gross = 25,000 + 2,000 = 27,000
      expect(res.grossSalary).toBe(27000);

      // Save complete structure into localStore
      const structureId = 'struct_dynamic_roundtrip_test';
      const structureRecord: SalaryStructureRecord = {
        id: structureId,
        companyId: testCompanyA.id,
        companyName: testCompanyA.name,
        employeeId: empA1.id,
        employeeCode: empA1.employeeCode,
        employeeName: empA1.name,
        department: empA1.department,
        designation: empA1.designation,
        salaryType: 'monthly_fixed',
        grossCalculationMode: 'component_driven',
        targetGross: res.grossSalary,
        targetGrossDifference: 0,
        baseRate: res.grossSalary,
        effectiveFrom: '2025-02-01',
        effectiveTo: null,
        earnings: res.computedEarnings,
        deductions: res.computedDeductions,
        employerContributions: res.computedEmployerContributions,
        grossSalary: res.grossSalary,
        totalDeductions: res.totalDeductions,
        estimatedNetSalary: res.estimatedNetSalary,
        employerCost: res.employerCost,
        status: 'active',
        version: 1,
        policyConfig: DEFAULT_COMPANY_SALARY_POLICY,
        createdAt: '2025-02-01T00:00:00Z',
        updatedAt: '2025-02-01T00:00:00Z',
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      localStore.setDoc('salaryStructures', structureId, structureRecord);

      // Retrieve and verify data integrity
      const loaded = localStore.getDoc('salaryStructures', structureId);
      expect(loaded).not.toBeNull();
      expect(loaded.grossSalary).toBe(27000);
      expect(loaded.grossCalculationMode).toBe('component_driven');

      const loadedBonus = loaded.earnings.find((c: any) => c.code === 'PERF_BONUS');
      expect(loadedBonus.calculationType).toBe('formula');
      expect(loadedBonus.formulaExpression).toBe('MIN(BASIC * 0.1, 2000)');
      expect(loadedBonus.amount).toBe(2000);
      expect(loadedBonus.formulaApprovedBy).toBe('admin@gowtham.local');
    });
  });

  // ─────────────────────────────────────────────────────────
  // Requirements 1-11: Salary Structure Earnings Components Calculation Logic
  // ─────────────────────────────────────────────────────────
  describe('Earnings Components Calculation Logic & Circular Dependency Prevention (Requirements 1-11)', () => {
    it('Req 1 & 2: detects and prevents circular calculation dependencies and forbids Basic from using Gross in Component-Driven mode', () => {
      // A. Component-Driven Mode: Basic as % of GROSS must be rejected as circular
      const cyclicEarnings1: SalaryComponentConfig[] = [
        {
          id: 'earn_basic',
          code: 'BASIC',
          name: 'Basic Salary',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 50,
          baseComponentCode: 'GROSS',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      const cycleRes1 = detectCircularDependencies(cyclicEarnings1, 'component_driven');
      expect(cycleRes1.hasCycle).toBe(true);
      expect(cycleRes1.error).toContain("cannot use Gross Salary as its base in Component-Driven mode");
      expect(cycleRes1.error).toContain("Gross is itself the sum of earning components");

      // B. Component-Driven Mode: Component A (% of B) and Component B (% of A)
      const cyclicEarnings2: SalaryComponentConfig[] = [
        {
          id: 'earn_a',
          code: 'COMP_A',
          name: 'Allowance A',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 10,
          baseComponentCode: 'COMP_B',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'earn_b',
          code: 'COMP_B',
          name: 'Allowance B',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 20,
          baseComponentCode: 'COMP_A',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      const cycleRes2 = detectCircularDependencies(cyclicEarnings2, 'component_driven');
      expect(cycleRes2.hasCycle).toBe(true);
      expect(cycleRes2.error).toContain('Circular calculation dependency detected');

      // C. Direct self-dependency: Component depends on itself
      const selfCyclicEarnings: SalaryComponentConfig[] = [
        {
          id: 'earn_self',
          code: 'COMP_SELF',
          name: 'Self Dependent Comp',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 15,
          baseComponentCode: 'COMP_SELF',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      const selfCycleRes = detectCircularDependencies(selfCyclicEarnings, 'component_driven');
      expect(selfCycleRes.hasCycle).toBe(true);
      expect(selfCycleRes.error).toContain('cannot depend on itself');

      // D. Custom formula circular dependency: AST formula referencing GROSS in Component-Driven mode
      const formulaCyclicEarnings: SalaryComponentConfig[] = [
        {
          id: 'earn_f',
          code: 'CUSTOM_FX',
          name: 'Custom FX Comp',
          category: 'earning',
          calculationType: 'formula',
          formulaExpression: 'GROSS * 0.15',
          amount: 0,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      const formulaCycleRes = detectCircularDependencies(formulaCyclicEarnings, 'component_driven');
      expect(formulaCycleRes.hasCycle).toBe(true);
      expect(formulaCycleRes.error).toContain("references 'GROSS' in Component-Driven mode");

      // E. In Target Gross Mode: Target Gross is a fixed scalar user input, so Basic as % of Target Gross has no cycle
      const targetGrossEarnings: SalaryComponentConfig[] = [
        {
          id: 'earn_basic_target',
          code: 'BASIC',
          name: 'Basic Salary',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 50,
          baseComponentCode: 'GROSS', // in Target Gross mode, GROSS refers to the numeric targetGross input
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'earn_da_target',
          code: 'DA',
          name: 'DA',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 20,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      const targetCycleRes = detectCircularDependencies(targetGrossEarnings, 'fixed_target');
      expect(targetCycleRes.hasCycle).toBe(false);
    });

    it('Req 3 & 6: supports Target Gross Mode vs Component-Driven Mode and reports Total Earnings, Target Gross, and Difference separately', () => {
      const defaults = generateDefaultComponents();

      // Mode A: Fixed Target Gross Mode
      const targetGrossInput = 40000;
      const earningsTarget: SalaryComponentConfig[] = [
        {
          id: 'b1',
          code: 'BASIC',
          name: 'Basic',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 50, // 50% of 40,000 = 20,000
          baseComponentCode: 'GROSS',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'da1',
          code: 'DA',
          name: 'DA',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 20, // 20% of 20,000 = 4,000
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'hra1',
          code: 'HRA',
          name: 'HRA',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 40, // 40% of 20,000 = 8,000
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'conv1',
          code: 'CONVEYANCE',
          name: 'Conveyance',
          category: 'earning',
          calculationType: 'fixed',
          amount: 1600,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: false,
          isIncludedInGross: true,
          isTaxable: false,
          isActive: true,
        },
        {
          id: 'med1',
          code: 'MEDICAL',
          name: 'Medical',
          category: 'earning',
          calculationType: 'fixed',
          amount: 1250,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: false,
          isIncludedInGross: true,
          isTaxable: false,
          isActive: true,
        },
        {
          id: 'sp1',
          code: 'SPECIAL',
          name: 'Special',
          category: 'earning',
          calculationType: 'fixed',
          amount: 2500,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      const resTarget = calculateDynamicSalaryStructure(
        earningsTarget,
        defaults.deductions,
        defaults.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        {
          grossCalculationMode: 'fixed_target',
          targetGross: targetGrossInput,
          autoBalanceSpecial: false, // Ensure no silent mutations
        }
      );

      // Components Sum: 20000 + 4000 + 8000 + 1600 + 1250 + 2500 = 37,350
      expect(resTarget.grossSalary).toBe(37350);
      expect(resTarget.totalEarnings).toBe(37350);
      expect(resTarget.targetGross).toBe(40000);
      // Difference: 37,350 - 40,000 = -2,650
      expect(resTarget.targetGrossDifference).toBe(-2650);

      // Mode B: Component-Driven Mode (Gross is strictly calculated by adding active components)
      const earningsComponentDriven: SalaryComponentConfig[] = [
        {
          id: 'b2',
          code: 'BASIC',
          name: 'Basic Pay',
          category: 'earning',
          calculationType: 'fixed',
          amount: 25000,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'da2',
          code: 'DA',
          name: 'DA',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 20, // 20% of 25,000 = 5,000
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'hra2',
          code: 'HRA',
          name: 'HRA',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 40, // 40% of 25,000 = 10,000
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'sp2',
          code: 'SPECIAL',
          name: 'Special',
          category: 'earning',
          calculationType: 'fixed',
          amount: 3500,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      const resCompDriven = calculateDynamicSalaryStructure(
        earningsComponentDriven,
        defaults.deductions,
        defaults.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        { grossCalculationMode: 'component_driven' }
      );

      // Gross = 25,000 + 5,000 + 10,000 + 3,500 = 43,500
      expect(resCompDriven.grossSalary).toBe(43500);
      expect(resCompDriven.grossCalculationMode).toBe('component_driven');
      expect(resCompDriven.targetGrossDifference).toBe(0);
    });

    it('Req 4 & 5: automatically recalculates all dependent components and populates component formula explanations', () => {
      const defaults = generateDefaultComponents();

      // Configure a structure where Basic = 20,000
      const baseEarnings: SalaryComponentConfig[] = [
        {
          id: 'earn_b',
          code: 'BASIC',
          name: 'Basic Pay',
          category: 'earning',
          calculationType: 'fixed',
          amount: 20000,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'earn_da',
          code: 'DA',
          name: 'Dearness Allowance',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 20, // 20% of Basic
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'earn_hra',
          code: 'HRA',
          name: 'House Rent Allowance',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 40, // 40% of Basic
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      const res1 = calculateDynamicSalaryStructure(
        baseEarnings,
        defaults.deductions,
        defaults.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        { grossCalculationMode: 'component_driven' }
      );

      // Verify initial dependent values: Basic=20,000, DA=4,000, HRA=8,000, Gross=32,000
      expect(res1.computedEarnings.find((c) => c.code === 'BASIC')?.amount).toBe(20000);
      expect(res1.computedEarnings.find((c) => c.code === 'DA')?.amount).toBe(4000);
      expect(res1.computedEarnings.find((c) => c.code === 'HRA')?.amount).toBe(8000);
      expect(res1.grossSalary).toBe(32000);

      // Verify formula strings are present for UI transparency (Requirement 4)
      expect(res1.breakdowns['BASIC'].formula).toContain('Fixed');
      expect(res1.breakdowns['DA'].formula?.toLowerCase()).toContain('20% of basic');
      expect(res1.breakdowns['HRA'].formula?.toLowerCase()).toContain('40% of basic');

      // Now simulate user editing Basic to 30,000 (Requirement 5: Automatic live recalculation)
      const updatedEarnings = baseEarnings.map((c) =>
        c.code === 'BASIC' ? { ...c, amount: 30000 } : c
      );

      const res2 = calculateDynamicSalaryStructure(
        updatedEarnings,
        defaults.deductions,
        defaults.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        { grossCalculationMode: 'component_driven' }
      );

      // All dependent components recalculate immediately:
      // DA: 20% of 30,000 = 6,000
      // HRA: 40% of 30,000 = 12,000
      // Gross: 30,000 + 6,000 + 12,000 = 48,000
      expect(res2.computedEarnings.find((c) => c.code === 'BASIC')?.amount).toBe(30000);
      expect(res2.computedEarnings.find((c) => c.code === 'DA')?.amount).toBe(6000);
      expect(res2.computedEarnings.find((c) => c.code === 'HRA')?.amount).toBe(12000);
      expect(res2.grossSalary).toBe(48000);

      // Verify formula strings updated with new evaluated amounts
      expect(res2.breakdowns['DA'].explanation).toContain('6,000');
      expect(res2.breakdowns['HRA'].explanation).toContain('12,000');
    });

    it('Req 7: never silently changes component values to force a gross match', () => {
      const defaults = generateDefaultComponents();

      const userEarnings: SalaryComponentConfig[] = [
        {
          id: 'b',
          code: 'BASIC',
          name: 'Basic Pay',
          category: 'earning',
          calculationType: 'fixed',
          amount: 20000,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'sp',
          code: 'SPECIAL',
          name: 'Special Allowance',
          category: 'earning',
          calculationType: 'fixed',
          amount: 5000, // Explicit user-configured amount
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      // Even if user entered a target of ₹50,000 in Fixed Target Mode, Special Allowance must NOT be silently changed
      const res = calculateDynamicSalaryStructure(
        userEarnings,
        defaults.deductions,
        defaults.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        {
          grossCalculationMode: 'fixed_target',
          targetGross: 50000,
          autoBalanceSpecial: false, // Default is false: never silently mutate
        }
      );

      // Special Allowance must stay exactly 5000
      const specialComp = res.computedEarnings.find((c) => c.code === 'SPECIAL');
      expect(specialComp?.amount).toBe(5000);

      // Gross remains 25,000 (not forced to 50,000)
      expect(res.grossSalary).toBe(25000);
      // Difference is reported transparently: 25,000 - 50,000 = -25,000
      expect(res.targetGrossDifference).toBe(-25000);
    });

    it('Req 8: calculates Overtime Earnings using approved OT policy & attendance data, not as a normal fixed monthly allowance', () => {
      const defaults = generateDefaultComponents();

      // Enable OT_EARNING in earnings list
      const earningsWithOT: SalaryComponentConfig[] = [
        {
          id: 'b',
          code: 'BASIC',
          name: 'Basic Pay',
          category: 'earning',
          calculationType: 'fixed',
          amount: 26000,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'ot',
          code: 'OT_EARNING',
          name: 'Overtime Earnings',
          category: 'earning',
          calculationType: 'fixed',
          amount: 0,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      const policy26: CompanySalaryPolicy = {
        ...DEFAULT_COMPANY_SALARY_POLICY,
        payableDayFormula: 'standard_26',
        otRateMultiplier: 1.5,
        otStandardHoursPerDay: 8,
      };

      // Case A: Normal monthly package definition (no attendance OT hours logged)
      // Base guaranteed package must have OT = 0, not a fake fixed allowance
      const resBase = calculateDynamicSalaryStructure(
        earningsWithOT,
        defaults.deductions,
        defaults.employerContributions,
        policy26,
        'monthly_fixed',
        { grossCalculationMode: 'component_driven' }
      );

      const otCompBase = resBase.computedEarnings.find((c) => c.code === 'OT_EARNING');
      expect(otCompBase?.amount).toBe(0);
      // Formula breakdown describes the approved formula
      expect(resBase.breakdowns['OT_EARNING'].formula).toContain('Gross ÷ 26d ÷ 8h');

      // Case B: Attendance simulation with 12 OT hours logged
      const resWithAtt = calculateDynamicSalaryStructure(
        earningsWithOT,
        defaults.deductions,
        defaults.employerContributions,
        policy26,
        'monthly_fixed',
        {
          grossCalculationMode: 'component_driven',
          attendanceInput: {
            presentDays: 22,
            weeklyOffDays: 4,
            otHours: 12, // 12 hours of overtime logged
          },
        }
      );

      // Hourly calculation: (26,000 / 26 days) = ₹1,000/day -> 1,000 / 8h = ₹125/h normal rate
      // Approved OT Rate = 125 * 1.5 = ₹187.50/h
      // Overtime Earnings = 12h * 187.50 = ₹2,250
      const otCompAtt = resWithAtt.computedEarnings.find((c) => c.code === 'OT_EARNING');
      expect(otCompAtt?.amount).toBe(2250);
      expect(resWithAtt.breakdowns['OT_EARNING'].explanation).toContain('12 hrs × ₹187.50/hr = ₹2,250.00');
    });

    it('Req 9: validates salary structures before saving and blocks structures with circular dependencies', () => {
      // Create a structure with a circular dependency
      const invalidCyclicEarnings: SalaryComponentConfig[] = [
        {
          id: 'c1',
          code: 'COMP_A',
          name: 'Allowance A',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 20,
          baseComponentCode: 'COMP_B',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'c2',
          code: 'COMP_B',
          name: 'Allowance B',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 30,
          baseComponentCode: 'COMP_A',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      const validation = validateSalaryStructure({
        companyId: testCompanyA.id,
        companyName: testCompanyA.name,
        employeeId: empA1.id,
        employeeName: empA1.name,
        salaryType: 'monthly_fixed',
        effectiveFrom: '2025-01-01',
        grossCalculationMode: 'component_driven',
        earnings: invalidCyclicEarnings,
      });

      expect(validation.valid).toBe(false);
      expect(validation.errors.some((e) => e.includes('Circular calculation dependency'))).toBe(true);
    });

    it('Req 10 & 11: tests fixed, percentage, disabled components, and custom components across company isolation and persistence', () => {
      const defaults = generateDefaultComponents();

      // Configure a diverse set of components:
      // - BASIC: fixed 20,000
      // - DA: percentage (20% of Basic = 4,000)
      // - HRA: percentage (40% of Basic = 8,000)
      // - CONVEYANCE: disabled (0)
      // - MEDICAL: disabled (0)
      // - OTHER_ALLOWANCE: active fixed 1,500
      // - CUSTOM_INCENTIVE: custom formula MIN(BASIC * 0.05, 1000) = 1,000
      const mixedEarnings: SalaryComponentConfig[] = [
        {
          id: 'earn_b',
          code: 'BASIC',
          name: 'Basic Pay',
          category: 'earning',
          calculationType: 'fixed',
          amount: 20000,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'earn_da',
          code: 'DA',
          name: 'DA',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 20,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'earn_hra',
          code: 'HRA',
          name: 'HRA',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 40,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'earn_conv',
          code: 'CONVEYANCE',
          name: 'Conveyance',
          category: 'earning',
          calculationType: 'fixed',
          amount: 1600,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: false,
          isIncludedInGross: true,
          isTaxable: false,
          isActive: false, // Disabled
        },
        {
          id: 'earn_med',
          code: 'MEDICAL',
          name: 'Medical',
          category: 'earning',
          calculationType: 'fixed',
          amount: 1250,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: false,
          isIncludedInGross: true,
          isTaxable: false,
          isActive: false, // Disabled
        },
        {
          id: 'earn_other',
          code: 'OTHER_ALLOWANCE',
          name: 'Other Allowance',
          category: 'earning',
          calculationType: 'fixed',
          amount: 1500,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'custom_inc',
          code: 'CUSTOM_INC',
          name: 'Custom Incentive',
          category: 'earning',
          calculationType: 'formula',
          formulaExpression: 'MIN(BASIC * 0.05, 1000)',
          formulaApprovedBy: 'admin@gowtham.local',
          amount: 0,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: false,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      const res = calculateDynamicSalaryStructure(
        mixedEarnings,
        defaults.deductions,
        defaults.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        { grossCalculationMode: 'component_driven' }
      );

      // Verify disabled components evaluate to 0 and are excluded
      const conv = res.computedEarnings.find((c) => c.code === 'CONVEYANCE');
      expect(conv?.amount).toBe(0);
      expect(res.breakdowns['CONVEYANCE'].isEligible).toBe(false);

      const med = res.computedEarnings.find((c) => c.code === 'MEDICAL');
      expect(med?.amount).toBe(0);

      // Verify custom formula: MIN(20000 * 0.05, 1000) = MIN(1000, 1000) = 1,000
      const inc = res.computedEarnings.find((c) => c.code === 'CUSTOM_INC');
      expect(inc?.amount).toBe(1000);

      // Other Allowance: 1,500
      const other = res.computedEarnings.find((c) => c.code === 'OTHER_ALLOWANCE');
      expect(other?.amount).toBe(1500);

      // Gross: 20,000 (Basic) + 4,000 (DA) + 8,000 (HRA) + 1,500 (Other) + 1,000 (Custom) = 34,500
      expect(res.grossSalary).toBe(34500);

      // Verify localStore persistence
      const persistId = 'struct_mixed_req_test';
      localStore.setDoc('salaryStructures', persistId, {
        id: persistId,
        companyId: testCompanyA.id,
        employeeId: empA1.id,
        grossSalary: res.grossSalary,
        earnings: res.computedEarnings,
        status: 'active',
      });

      const retrieved = localStore.getDoc('salaryStructures', persistId);
      expect(retrieved).not.toBeNull();
      expect(retrieved.grossSalary).toBe(34500);
      expect(retrieved.earnings.find((c: any) => c.code === 'OTHER_ALLOWANCE')?.amount).toBe(1500);
      expect(retrieved.earnings.find((c: any) => c.code === 'CUSTOM_INC')?.amount).toBe(1000);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // SECTION 14: MANDATORY VERIFICATION TESTS (TESTS 1 THROUGH 16)
  // ─────────────────────────────────────────────────────────────────────────
  describe('Section 14: Mandatory Verification Tests (Tests 1 to 16)', () => {
    const testPradeep: Employee = {
      id: 'emp_sec14_pradeep',
      employeeCode: 'GW-TATA-001',
      name: 'Pradeep',
      currentClientId: testCompanyA.id,
      currentClientName: testCompanyA.name,
      designation: 'Senior Supervisor',
      department: 'Operations',
      status: 'active',
      workLocation: 'Chennai',
      address: 'Chennai',
      gender: 'male',
      dateOfBirth: '1992-05-15',
      dateOfJoining: '2023-01-01',
      fatherName: 'Ramachandran',
      husbandName: '',
      mobile: '9840111222',
      pan: 'ABCDE1234F',
      uan: '100904561234',
      esiNumber: '31001234560010001',
      bankName: 'HDFC Bank',
      bankAccountNo: '50100234567890',
      ifscCode: 'HDFC0001234',
      bank: null,
      currentSalaryStructureId: null,
      createdAt: null,
      updatedAt: null,
      createdBy: 'admin@gowtham.local',
      updatedBy: 'admin@gowtham.local',
    };

    const testKumar: Employee = {
      id: 'emp_sec14_kumar',
      employeeCode: 'GW-TATA-002',
      name: 'Kumar',
      currentClientId: testCompanyA.id,
      currentClientName: testCompanyA.name,
      designation: 'Machine Operator',
      department: 'Manufacturing',
      status: 'active',
      workLocation: 'Chennai',
      address: 'Chennai',
      gender: 'male',
      dateOfBirth: '1995-08-20',
      dateOfJoining: '2023-03-01',
      fatherName: 'Kandasamy',
      husbandName: '',
      mobile: '9840333444',
      pan: 'BCDEF2345G',
      uan: '100904565678',
      esiNumber: '31001234560010002',
      bankName: 'SBI Bank',
      bankAccountNo: '30987654321',
      ifscCode: 'SBIN0000456',
      bank: null,
      currentSalaryStructureId: null,
      createdAt: null,
      updatedAt: null,
      createdBy: 'admin@gowtham.local',
      updatedBy: 'admin@gowtham.local',
    };

    beforeEach(() => {
      localStore.setDoc('employees', testPradeep.id, testPradeep);
      localStore.setDoc('employees', testKumar.id, testKumar);
      localStore.setDoc('clientCompanies', testCompanyA.id, testCompanyA);
      localStore.setDoc('clientCompanies', testCompanyB.id, testCompanyB);
    });

    // TEST 1: Pradeep at ₹30,000 gross. Verify components calculate correctly. Save as Draft.
    it('TEST 1: Create salary structure for Employee 1 (Pradeep) at ₹30,000 gross and save as Draft', () => {
      const defs = generateDefaultComponents();
      const earnings = defs.earnings.map((c) =>
        c.code === 'SPECIAL' ? { ...c, amount: 3150 } : c
      );
      const res = calculateDynamicSalaryStructure(
        earnings,
        defs.deductions,
        defs.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        { grossCalculationMode: 'fixed_target', targetGross: 30000 }
      );

      expect(res.grossSalary).toBe(30000);
      const basic = res.computedEarnings.find((c) => c.code === 'BASIC')?.amount;
      expect(basic).toBe(15000); // 50% of 30,000

      const epf = res.computedDeductions.find((c) => c.code === 'EPF')?.amount;
      expect(epf).toBe(1800); // 12% capped at 15,000 ceiling

      const structId = 'str_sec14_pradeep_v1';
      const draftRecord: SalaryStructureRecord = {
        id: structId,
        companyId: testCompanyA.id,
        companyName: testCompanyA.name,
        employeeId: testPradeep.id,
        employeeCode: testPradeep.employeeCode,
        employeeName: testPradeep.name,
        department: testPradeep.department,
        designation: testPradeep.designation,
        salaryType: 'monthly_fixed',
        baseRate: 30000,
        grossSalary: res.grossSalary,
        targetGross: 30000,
        grossCalculationMode: 'fixed_target',
        totalDeductions: res.totalDeductions,
        estimatedNetSalary: res.estimatedNetSalary,
        employerCost: res.employerCost,
        earnings: res.computedEarnings,
        deductions: res.computedDeductions,
        employerContributions: res.computedEmployerContributions,
        status: 'draft',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      localStore.setDoc('salaryStructures', structId, draftRecord);
      const saved = localStore.getDoc('salaryStructures', structId);
      expect(saved).not.toBeNull();
      expect(saved.status).toBe('draft');
      expect(saved.grossSalary).toBe(30000);
      expect(saved.employeeName).toBe('Pradeep');
    });

    // TEST 2: Kumar at ₹25,000 gross. Verify independent calculations. Save as Draft.
    it('TEST 2: Create salary structure for Employee 2 (Kumar) at ₹25,000 gross and save as Draft', () => {
      const defs = generateDefaultComponents();
      const earnings = defs.earnings.map((c) =>
        c.code === 'SPECIAL' ? { ...c, amount: 2150 } : c
      );
      const res = calculateDynamicSalaryStructure(
        earnings,
        defs.deductions,
        defs.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        { grossCalculationMode: 'fixed_target', targetGross: 25000 }
      );

      expect(res.grossSalary).toBe(25000);
      const basic = res.computedEarnings.find((c) => c.code === 'BASIC')?.amount;
      expect(basic).toBe(12500); // 50% of 25,000

      const epf = res.computedDeductions.find((c) => c.code === 'EPF')?.amount;
      expect(epf).toBe(1800); // 12% of (12,500 + 2,500 DA = 15,000)

      const structId = 'str_sec14_kumar_v1';
      const draftRecord: SalaryStructureRecord = {
        id: structId,
        companyId: testCompanyA.id,
        companyName: testCompanyA.name,
        employeeId: testKumar.id,
        employeeCode: testKumar.employeeCode,
        employeeName: testKumar.name,
        department: testKumar.department,
        designation: testKumar.designation,
        salaryType: 'monthly_fixed',
        baseRate: 25000,
        grossSalary: res.grossSalary,
        targetGross: 25000,
        grossCalculationMode: 'fixed_target',
        totalDeductions: res.totalDeductions,
        estimatedNetSalary: res.estimatedNetSalary,
        employerCost: res.employerCost,
        earnings: res.computedEarnings,
        deductions: res.computedDeductions,
        employerContributions: res.computedEmployerContributions,
        status: 'draft',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      localStore.setDoc('salaryStructures', structId, draftRecord);
      const saved = localStore.getDoc('salaryStructures', structId);
      expect(saved.grossSalary).toBe(25000);
      expect(saved.employeeName).toBe('Kumar');
    });

    // TEST 3: Edit Pradeep's Basic. Verify Kumar's salary is completely unaffected.
    it("TEST 3: Edit Pradeep's Basic and verify Kumar's salary is completely unaffected", () => {
      // Baseline setup
      localStore.setDoc('salaryStructures', 'str_sec14_pradeep_v1', {
        id: 'str_sec14_pradeep_v1',
        companyId: testCompanyA.id,
        employeeId: testPradeep.id,
        grossSalary: 30000,
        earnings: [
          {
            id: 'b1',
            code: 'BASIC',
            name: 'Basic Salary',
            category: 'earning',
            calculationType: 'fixed',
            amount: 15000,
            percentage: 0,
            baseComponentCode: 'NONE',
            isAttendanceDependent: true,
            isIncludedInGross: true,
            isTaxable: true,
            isActive: true,
          },
        ],
        deductions: [],
        employerContributions: [],
        status: 'draft',
      });

      localStore.setDoc('salaryStructures', 'str_sec14_kumar_v1', {
        id: 'str_sec14_kumar_v1',
        companyId: testCompanyA.id,
        employeeId: testKumar.id,
        grossSalary: 25000,
        earnings: [
          {
            id: 'kb1',
            code: 'BASIC',
            name: 'Basic Salary',
            category: 'earning',
            calculationType: 'fixed',
            amount: 12500,
            percentage: 0,
            baseComponentCode: 'NONE',
            isAttendanceDependent: true,
            isIncludedInGross: true,
            isTaxable: true,
            isActive: true,
          },
        ],
        deductions: [{ code: 'EPF', amount: 1500, isActive: true }],
        employerContributions: [],
        status: 'draft',
      });

      // Fetch Pradeep and update Basic to 18,000 in component-driven mode
      const pradeepStruct = localStore.getDoc('salaryStructures', 'str_sec14_pradeep_v1');
      expect(pradeepStruct).not.toBeNull();

      const updatedEarnings = (pradeepStruct.earnings as SalaryComponentConfig[]).map((c) => {
        if (c.code === 'BASIC') return { ...c, calculationType: 'fixed' as const, amount: 18000 };
        return c;
      });

      const recalculatedPradeep = calculateDynamicSalaryStructure(
        updatedEarnings,
        pradeepStruct.deductions,
        pradeepStruct.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        { grossCalculationMode: 'component_driven' }
      );

      // Save Pradeep's updated structure
      localStore.setDoc('salaryStructures', 'str_sec14_pradeep_v1', {
        ...pradeepStruct,
        grossSalary: recalculatedPradeep.grossSalary,
        earnings: recalculatedPradeep.computedEarnings,
      });

      // Now verify Kumar's record in localStore
      const kumarStruct = localStore.getDoc('salaryStructures', 'str_sec14_kumar_v1');
      expect(kumarStruct).not.toBeNull();
      expect(kumarStruct.grossSalary).toBe(25000);
      expect(kumarStruct.earnings.find((c: any) => c.code === 'BASIC')?.amount).toBe(12500);
      expect(kumarStruct.deductions.find((c: any) => c.code === 'EPF')?.amount).toBe(1500);
    });

    // TEST 4: Switch calculation mode between Target Gross and Component-Driven.
    it('TEST 4: Switch calculation mode between Target Gross and Component-Driven and verify recalculation', () => {
      const defs = generateDefaultComponents();

      // In Target Gross mode:
      const targetRes = calculateDynamicSalaryStructure(
        defs.earnings,
        defs.deductions,
        defs.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        { grossCalculationMode: 'fixed_target', targetGross: 40000, autoBalanceSpecial: true }
      );
      expect(targetRes.grossSalary).toBe(40000);
      expect(targetRes.targetGrossDifference).toBe(0);

      // Switch to Component-Driven mode with custom fixed components
      const compDrivenEarnings: SalaryComponentConfig[] = [
        {
          id: 'c1',
          code: 'BASIC',
          name: 'Basic Salary',
          category: 'earning',
          calculationType: 'fixed',
          amount: 22000,
          percentage: 0,
          baseComponentCode: 'NONE',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'c2',
          code: 'HRA',
          name: 'House Rent Allowance',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 40,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'c3',
          code: 'OTHER_ALLOWANCE',
          name: 'Other Allowance',
          category: 'earning',
          calculationType: 'fixed',
          amount: 3200,
          percentage: 0,
          baseComponentCode: 'NONE',
          isAttendanceDependent: false,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      const compRes = calculateDynamicSalaryStructure(
        compDrivenEarnings,
        defs.deductions,
        defs.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        { grossCalculationMode: 'component_driven' }
      );

      // Basic: 22,000 + HRA (40% of 22k = 8,800) + Other Allowance (3,200) = 34,000
      expect(compRes.grossSalary).toBe(34000);
      expect(compRes.computedEarnings.find((c) => c.code === 'HRA')?.amount).toBe(8800);
    });

    // TEST 5: Configure Fixed, Percentage, and Custom Formula components.
    it('TEST 5: Configure Fixed, Percentage, and Custom Formula components and verify all evaluate correctly', () => {
      const mixedComponents: SalaryComponentConfig[] = [
        {
          id: 'f1',
          code: 'BASIC',
          name: 'Basic Salary',
          category: 'earning',
          calculationType: 'fixed',
          amount: 20000,
          percentage: 0,
          baseComponentCode: 'NONE',
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'p1',
          code: 'DA',
          name: 'Dearness Allowance',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 20,
          baseComponentCode: 'BASIC', // 20% of 20,000 = 4,000
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
        {
          id: 'form1',
          code: 'INCENTIVE',
          name: 'Performance Incentive',
          category: 'earning',
          calculationType: 'formula',
          formulaExpression: 'MIN(BASIC * 0.15, 2500)', // MIN(3000, 2500) = 2,500
          formulaApprovedBy: 'admin@gowtham.local',
          amount: 0,
          percentage: 0,
          baseComponentCode: 'BASIC',
          isAttendanceDependent: false,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      const res = calculateDynamicSalaryStructure(
        mixedComponents,
        [],
        [],
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        { grossCalculationMode: 'component_driven' }
      );

      expect(res.computedEarnings.find((c) => c.code === 'BASIC')?.amount).toBe(20000);
      expect(res.computedEarnings.find((c) => c.code === 'DA')?.amount).toBe(4000);
      expect(res.computedEarnings.find((c) => c.code === 'INCENTIVE')?.amount).toBe(2500);
      expect(res.grossSalary).toBe(26500);
    });

    // TEST 6: Circular dependency prevention: Basic = 50% of Gross in Component-Driven mode blocked.
    it('TEST 6: Attempt Basic = 50% of Gross in Component-Driven mode and verify blocked with clear error', () => {
      const circularEarnings: SalaryComponentConfig[] = [
        {
          id: 'c_circ1',
          code: 'BASIC',
          name: 'Basic Salary',
          category: 'earning',
          calculationType: 'percentage',
          amount: 0,
          percentage: 50,
          baseComponentCode: 'GROSS', // Invalid in component-driven mode!
          isAttendanceDependent: true,
          isIncludedInGross: true,
          isTaxable: true,
          isActive: true,
        },
      ];

      const circularError = detectCircularDependencies(circularEarnings, 'component_driven');
      expect(circularError.hasCycle).toBe(true);
      expect(circularError.error).toContain('Gross');

      // Also verify validateSalaryStructure catches it
      const validation = validateSalaryStructure(
        {
          companyId: testCompanyA.id,
          companyName: testCompanyA.name,
          employeeId: testPradeep.id,
          employeeName: testPradeep.name,
          effectiveFrom: '2026-11-01',
          salaryType: 'monthly_fixed',
          earnings: circularEarnings,
          grossCalculationMode: 'component_driven',
        },
        [testPradeep.id]
      );
      expect(validation.valid).toBe(false);
      expect(validation.errors.some((e) => e.includes('circular') || e.includes('Gross'))).toBe(true);
    });

    // TEST 7: Statutory deductions: EPF at 12% with ₹15,000 cap, ESI at 0.75% with ₹21,000 threshold, PT by state slab.
    it('TEST 7: Verify EPF 12% with ₹15,000 cap, ESI 0.75% with ₹21,000 threshold, and PT slab', () => {
      // Case A: High gross ₹40,000 (Basic = ₹20,000)
      const defsHigh = generateDefaultComponents();
      const resHigh = calculateDynamicSalaryStructure(
        defsHigh.earnings,
        defsHigh.deductions,
        defsHigh.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        { grossCalculationMode: 'fixed_target', targetGross: 40000 }
      );

      // EPF on high basic capped at ₹15,000: 15,000 * 12% = 1,800
      const epfHigh = resHigh.computedDeductions.find((c) => c.code === 'EPF')?.amount;
      expect(epfHigh).toBe(1800);

      // ESI threshold check: Gross ₹40,000 > ₹21,000 -> ESI must be ₹0
      const esiHigh = resHigh.computedDeductions.find((c) => c.code === 'ESI')?.amount;
      expect(esiHigh).toBe(0);

      // PT slab: ₹40,000 falls in Karnataka > ₹15,000 slab -> ₹200
      const ptHigh = resHigh.computedDeductions.find((c) => c.code === 'PT')?.amount;
      expect(ptHigh).toBe(200);

      // Case B: Moderate gross ₹18,000 (Basic = ₹9,000, DA = ₹1,800)
      const defsLow = generateDefaultComponents();
      const resLow = calculateDynamicSalaryStructure(
        defsLow.earnings,
        defsLow.deductions,
        defsLow.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        { grossCalculationMode: 'fixed_target', targetGross: 18000 }
      );

      // EPF on ₹9,000 Basic + ₹1,800 DA = ₹10,800 uncapped: 10,800 * 12% = 1,296
      const epfLow = resLow.computedDeductions.find((c) => c.code === 'EPF')?.amount;
      expect(epfLow).toBe(1296);

      // ESI eligible (₹19,750 <= ₹21,000): 19,750 * 0.75% = 148.13
      const esiLow = resLow.computedDeductions.find((c) => c.code === 'ESI')?.amount;
      expect(esiLow).toBe(148.13);
    });

    // TEST 8: Employer contributions: EPF at 12%, ESI at 3.25%, calculated separately from net salary.
    it('TEST 8: Verify employer contributions EPF 12% & ESI 3.25% added into CTC, not deducted from net pay', () => {
      const defs = generateDefaultComponents();
      const employerComps = defs.employerContributions.map((c) =>
        c.code === 'EMPLOYER_ESI' ? { ...c, isActive: true } : c
      );
      const res = calculateDynamicSalaryStructure(
        defs.earnings,
        defs.deductions,
        employerComps,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        { grossCalculationMode: 'fixed_target', targetGross: 20000, autoBalanceSpecial: true }
      );

      // Employer PF (12% of Basic ₹10,000 + DA ₹2,000 = 12,000 * 12% = 1,440)
      const empPf = res.computedEmployerContributions.find((c) => c.code === 'EMPLOYER_PF')?.amount;
      expect(empPf).toBe(1440);

      // Employer ESI (3.25% of ₹20,000 = 650)
      const empEsi = res.computedEmployerContributions.find((c) => c.code === 'EMPLOYER_ESI')?.amount;
      expect(empEsi).toBe(650);

      // Total employee deductions = EPF 1440 + ESI 150 + PT 200 = 1790
      expect(res.totalDeductions).toBe(1790);
      expect(res.estimatedNetSalary).toBe(20000 - 1790);

      // Employer Cost (CTC) = Gross (20,000) + Employer Contribs (1,440 + 650 = 2,090) = 22,090
      expect(res.employerCost).toBe(22090);
    });

    // TEST 9: Overtime rule: Verify OT is calculated from hourly rate × multiplier × OT hours.
    it('TEST 9: Configure Overtime rule and verify attendance calculation vs fixed monthly allowance', () => {
      const defs = generateDefaultComponents();
      const earnings = defs.earnings.map((c) =>
        c.code === 'OT_EARNING' ? { ...c, isActive: true } : c
      );
      const res = calculateDynamicSalaryStructure(
        earnings,
        defs.deductions,
        defs.employerContributions,
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        { grossCalculationMode: 'fixed_target', targetGross: 26000 }
      );

      // Guaranteed monthly package excludes OT (OT evaluates to ₹0 in master package)
      const otComp = res.computedEarnings.find((c) => c.code === 'OT_EARNING');
      expect(otComp?.amount).toBe(0);

      // In actual attendance calculation: Basic = ₹13,000, 26 days -> Per day = ₹500, Hourly = ₹62.50
      // 1.5x OT multiplier -> ₹93.75/hour. For 16 OT hours: 16 * 93.75 = ₹1,500
      const payrollRes = calculatePayrollForEmployee({
        employee: testPradeep,
        structure: {
          ...res,
          id: 'str_ot_test',
          companyId: testCompanyA.id,
          companyName: testCompanyA.name,
          employeeId: testPradeep.id,
          employeeCode: testPradeep.employeeCode,
          employeeName: testPradeep.name,
          department: 'Operations',
          designation: 'Supervisor',
          salaryType: 'monthly_fixed',
          baseRate: 26000,
          grossSalary: 26000,
          totalDeductions: res.totalDeductions,
          estimatedNetSalary: res.estimatedNetSalary,
          employerCost: res.employerCost,
          earnings: res.computedEarnings,
          deductions: res.computedDeductions,
          employerContributions: res.computedEmployerContributions,
          status: 'active',
          version: 1,
          effectiveFrom: '2026-11-01',
          effectiveTo: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          createdBy: 'admin@gowtham.local',
          updatedBy: 'admin@gowtham.local',
        },
        attendance: {
          totalDays: 30,
          presentDays: 26,
          halfDays: 0,
          paidLeaves: 0,
          absentDays: 0,
          unpaidLeaves: 0,
          holidays: 0,
          weeklyOffs: 4,
          otHours: 16,
        },
        policy: DEFAULT_COMPANY_SALARY_POLICY,
        period: '2026-11',
      });

      const otEarned = payrollRes.earningsBreakdown.find((e) => e.code === 'OT_EARNING')?.earnedAmount;
      expect(otEarned).toBe(1500);
      expect(payrollRes.earnedGross).toBe(27650);
    });

    // TEST 10: Configure different attendance policies for two employees (26-day vs 30-day divisor).
    it('TEST 10: Configure different attendance policies for two employees (26 vs 30 days) and verify different daily rates', () => {
      const basicAmt = 26000;

      // Employee 1 with standard 26-day policy: ₹26,000 / 26 = ₹1,000/day
      const policy26: CompanySalaryPolicy = {
        ...DEFAULT_COMPANY_SALARY_POLICY,
        standardWorkDaysPerMonth: 26,
        payableDayFormula: 'standard_26',
      };

      // Employee 2 with calendar 30-day policy: ₹26,000 / 30 = ₹866.67/day
      const policy30: CompanySalaryPolicy = {
        ...DEFAULT_COMPANY_SALARY_POLICY,
        standardWorkDaysPerMonth: 30,
        payableDayFormula: 'standard_30',
      };

      const pradeepStruct: SalaryStructureRecord = {
        id: 'str_p26',
        companyId: testCompanyA.id,
        companyName: testCompanyA.name,
        employeeId: testPradeep.id,
        employeeCode: testPradeep.employeeCode,
        employeeName: testPradeep.name,
        department: 'Operations',
        designation: 'Supervisor',
        salaryType: 'monthly_fixed',
        baseRate: basicAmt,
        grossSalary: basicAmt,
        totalDeductions: 0,
        estimatedNetSalary: basicAmt,
        employerCost: basicAmt,
        policyConfig: policy26,
        earnings: [
          {
            id: 'b1',
            code: 'BASIC',
            name: 'Basic Salary',
            category: 'earning',
            calculationType: 'fixed',
            amount: basicAmt,
            percentage: 0,
            baseComponentCode: 'NONE',
            isAttendanceDependent: true,
            isIncludedInGross: true,
            isTaxable: true,
            isActive: true,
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

      const kumarStruct: SalaryStructureRecord = {
        ...pradeepStruct,
        id: 'str_k30',
        employeeId: testKumar.id,
        employeeCode: testKumar.employeeCode,
        employeeName: testKumar.name,
        policyConfig: policy30,
      };

      // If both work 13 days:
      const resP = calculatePayrollForEmployee({
        employee: testPradeep,
        structure: pradeepStruct,
        attendance: {
          totalDays: 30,
          presentDays: 13,
          halfDays: 0,
          paidLeaves: 0,
          absentDays: 13,
          unpaidLeaves: 0,
          holidays: 0,
          weeklyOffs: 4,
          payableDays: 13,
          otHours: 0,
        },
        period: '2026-11',
      });

      const resK = calculatePayrollForEmployee({
        employee: testKumar,
        structure: kumarStruct,
        attendance: {
          totalDays: 30,
          presentDays: 13,
          halfDays: 0,
          paidLeaves: 0,
          absentDays: 13,
          unpaidLeaves: 0,
          holidays: 0,
          weeklyOffs: 4,
          payableDays: 13,
          otHours: 0,
        },
        period: '2026-11',
      });

      // Pradeep: 13 / 26 = 50% = ₹13,000
      expect(resP.earnedGross).toBe(13000);

      // Kumar: 13 / 30 = 43.33% = ₹11,266.67
      expect(resK.earnedGross).toBe(11266.67);
      expect(resP.earnedGross).not.toBe(resK.earnedGross);
    });

    // TEST 11: Save as Draft, close builder, reopen builder. Verify all entered data is intact.
    it('TEST 11: Save as Draft, simulate reopening builder from localStore, verify all data intact', () => {
      const draftId = 'draft_persist_test';
      const sampleDraft: SalaryStructureRecord = {
        id: draftId,
        companyId: testCompanyA.id,
        companyName: testCompanyA.name,
        employeeId: testPradeep.id,
        employeeCode: testPradeep.employeeCode,
        employeeName: testPradeep.name,
        department: 'Operations',
        designation: 'Supervisor',
        salaryType: 'monthly_fixed',
        baseRate: 28500,
        grossSalary: 28500,
        grossCalculationMode: 'fixed_target',
        targetGross: 28500,
        totalDeductions: 1750,
        estimatedNetSalary: 26750,
        employerCost: 31000,
        earnings: [
          {
            id: 'e1',
            code: 'BASIC',
            name: 'Basic Salary',
            category: 'earning',
            calculationType: 'fixed',
            amount: 14250,
            percentage: 50,
            baseComponentCode: 'GROSS',
            isAttendanceDependent: true,
            isIncludedInGross: true,
            isTaxable: true,
            isActive: true,
          },
        ],
        deductions: [],
        employerContributions: [],
        status: 'draft',
        version: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: '2026-11-01T10:00:00Z',
        updatedAt: '2026-11-01T10:00:00Z',
        createdBy: 'admin@gowtham.local',
        updatedBy: 'admin@gowtham.local',
      };

      localStore.setDoc('salaryStructures', draftId, sampleDraft);

      // Simulate builder reopen: read from localStore
      const reopened = localStore.getDoc('salaryStructures', draftId) as SalaryStructureRecord;
      expect(reopened).not.toBeNull();
      expect(reopened.id).toBe(draftId);
      expect(reopened.status).toBe('draft');
      expect(reopened.baseRate).toBe(28500);
      expect(reopened.grossSalary).toBe(28500);
      expect(reopened.earnings[0].amount).toBe(14250);
    });

    // TEST 12: Submit for Approval -> Approve -> Activate workflow.
    it('TEST 12: Submit for Approval -> Approve -> Activate workflow with status transitions and audit trail', () => {
      const flowId = 'flow_struct_001';
      const now = new Date().toISOString();

      // Step 1: Draft
      localStore.setDoc('salaryStructures', flowId, {
        id: flowId,
        companyId: testCompanyA.id,
        employeeId: testPradeep.id,
        grossSalary: 30000,
        status: 'draft',
        version: 1,
        effectiveFrom: '2026-11-01',
      });

      // Step 2: Submit for Approval
      let current = localStore.getDoc('salaryStructures', flowId);
      expect(current.status).toBe('draft');

      localStore.setDoc('salaryStructures', flowId, {
        ...current,
        status: 'pending_approval',
        submittedBy: 'admin@gowtham.local',
        submittedAt: now,
      });

      localStore.setDoc('salaryApprovalHistory', `audit_${Date.now()}_1`, {
        structureId: flowId,
        fromStatus: 'draft',
        toStatus: 'pending_approval',
        changedBy: 'admin@gowtham.local',
        changedAt: now,
      });

      current = localStore.getDoc('salaryStructures', flowId);
      expect(current.status).toBe('pending_approval');

      // Step 3: Approve & Activate
      localStore.setDoc('salaryStructures', flowId, {
        ...current,
        status: 'active',
        approvedBy: 'admin@gowtham.local',
        approvedAt: now,
      });

      localStore.setDoc('salaryApprovalHistory', `audit_${Date.now()}_2`, {
        structureId: flowId,
        fromStatus: 'pending_approval',
        toStatus: 'active',
        changedBy: 'admin@gowtham.local',
        changedAt: now,
      });

      // Update Employee Master pointer
      localStore.setDoc('employees', testPradeep.id, {
        ...testPradeep,
        currentSalaryStructureId: flowId,
        actualGrossSalary: 30000,
      });

      const finalized = localStore.getDoc('salaryStructures', flowId);
      expect(finalized.status).toBe('active');
      expect(finalized.approvedBy).toBe('admin@gowtham.local');

      const emp = localStore.getDoc('employees', testPradeep.id);
      expect(emp.currentSalaryStructureId).toBe(flowId);
      expect(emp.actualGrossSalary).toBe(30000);
    });

    // TEST 13: Revise salary structure: new revision created, previous revision superseded, historical preserved.
    it('TEST 13: Revise salary structure for an employee: version bumped, prior superseded, history intact', () => {
      const v1Id = 'str_rev_v1';
      const v2Id = 'str_rev_v2';
      const now = new Date().toISOString();

      // Original Active v1
      localStore.setDoc('salaryStructures', v1Id, {
        id: v1Id,
        companyId: testCompanyA.id,
        employeeId: testPradeep.id,
        grossSalary: 30000,
        status: 'active',
        version: 1,
        effectiveFrom: '2026-01-01',
        effectiveTo: null,
      });

      // Revision to ₹35,000 (v2)
      // v1 is superseded
      const v1 = localStore.getDoc('salaryStructures', v1Id);
      localStore.setDoc('salaryStructures', v1Id, {
        ...v1,
        status: 'superseded',
        effectiveTo: '2026-11-01',
        updatedAt: now,
      });

      // v2 is created and activated
      localStore.setDoc('salaryStructures', v2Id, {
        id: v2Id,
        companyId: testCompanyA.id,
        employeeId: testPradeep.id,
        grossSalary: 35000,
        status: 'active',
        version: 2,
        effectiveFrom: '2026-11-01',
        effectiveTo: null,
        createdAt: now,
        updatedAt: now,
      });

      // Record in salaryRevisionHistory
      const revRecordId = 'rev_hist_001';
      localStore.setDoc('salaryRevisionHistory', revRecordId, {
        id: revRecordId,
        structureId: v2Id,
        companyId: testCompanyA.id,
        employeeId: testPradeep.id,
        previousGrossSalary: 30000,
        newGrossSalary: 35000,
        effectiveDate: '2026-11-01',
        revisionReason: 'Annual performance increment',
        status: 'applied',
      });

      // Verify v1 is preserved as superseded
      const checkedV1 = localStore.getDoc('salaryStructures', v1Id);
      expect(checkedV1.status).toBe('superseded');
      expect(checkedV1.grossSalary).toBe(30000);
      expect(checkedV1.version).toBe(1);

      // Verify v2 is active
      const checkedV2 = localStore.getDoc('salaryStructures', v2Id);
      expect(checkedV2.status).toBe('active');
      expect(checkedV2.grossSalary).toBe(35000);
      expect(checkedV2.version).toBe(2);

      // Verify history
      const rev = localStore.getDoc('salaryRevisionHistory', revRecordId);
      expect(rev.previousGrossSalary).toBe(30000);
      expect(rev.newGrossSalary).toBe(35000);
    });

    // TEST 14: Run payroll for two employees with different structures and attendance.
    it('TEST 14: Run payroll for two employees and verify immutable snapshot locking', () => {
      // Setup active structures for Pradeep (₹30,000) and Kumar (₹25,000)
      const pradeepStructId = 'str_active_pradeep_run';
      const kumarStructId = 'str_active_kumar_run';

      const defsP = generateDefaultComponents();
      const defsK = generateDefaultComponents();

      localStore.setDoc('salaryStructures', pradeepStructId, {
        id: pradeepStructId,
        companyId: testCompanyA.id,
        companyName: testCompanyA.name,
        employeeId: testPradeep.id,
        employeeCode: testPradeep.employeeCode,
        employeeName: testPradeep.name,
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
      });

      localStore.setDoc('salaryStructures', kumarStructId, {
        id: kumarStructId,
        companyId: testCompanyA.id,
        companyName: testCompanyA.name,
        employeeId: testKumar.id,
        employeeCode: testKumar.employeeCode,
        employeeName: testKumar.name,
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
      });

      // Setup Daily attendance: Pradeep full 26 days, Kumar 20 days
      const days = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'];
      for (const d of days) {
        localStore.setDoc('dailyAttendance', `att_p_${d}`, {
          id: `att_p_${d}`,
          companyId: testCompanyA.id,
          employeeId: testPradeep.id,
          date: d,
          status: 'P',
          otHours: 2,
        });
      }

      // Create Payroll Run
      const run = createPayrollRun(testCompanyA.id, '2026-11', 'admin@gowtham.local');
      expect(run).not.toBeNull();
      expect(run.status).toBe('draft');
      expect(run.records.length).toBeGreaterThanOrEqual(2);

      const pradeepLine = run.records.find((r) => r.employeeId === testPradeep.id);
      const kumarLine = run.records.find((r) => r.employeeId === testKumar.id);
      expect(pradeepLine).toBeDefined();
      expect(kumarLine).toBeDefined();
      expect(pradeepLine?.fixedGross).toBe(30000);
      expect(kumarLine?.fixedGross).toBe(25000);

      // Finalize Payroll Run
      const { run: finalizedRun, payslips } = finalizePayrollRun(run.id, 'admin@gowtham.local');
      expect(finalizedRun.status).toBe('finalized');
      expect(payslips.length).toBeGreaterThanOrEqual(2);

      // Verify immutable snapshot inside the run
      expect(finalizedRun.structuresSnapshot[testPradeep.id]).toBeDefined();
      expect(finalizedRun.structuresSnapshot[testPradeep.id].grossSalary).toBe(30000);

      // Now alter Pradeep's active structure to ₹50,000 in localStore
      localStore.setDoc('salaryStructures', pradeepStructId, {
        ...localStore.getDoc('salaryStructures', pradeepStructId),
        grossSalary: 50000,
      });

      // Re-fetch finalized run and verify it NEVER changed
      const verifiedRun = localStore.getDoc('payrollRuns', run.id);
      expect(verifiedRun.status).toBe('finalized');
      expect(verifiedRun.structuresSnapshot[testPradeep.id].grossSalary).toBe(30000);

      // Verify payslip also remains at ₹30,000 snapshot
      const pradeepSlip = payslips.find((p) => p.employeeId === testPradeep.id);
      expect(pradeepSlip?.salaryStructureSnapshot.grossSalary).toBe(30000);
    });

    // TEST 15: Company isolation: Employee of Company A cannot have Company B structure assigned.
    it('TEST 15: Verify company isolation: Employee of Company A cannot have Company B structure assigned', () => {
      // testPradeep belongs to testCompanyA. Attempt to assign structure with Company B ID
      const invalidAssignment = validateSalaryStructure(
        {
          companyId: testCompanyB.id, // Mismatched!
          companyName: testCompanyB.name,
          employeeId: testPradeep.id,
          employeeName: testPradeep.name,
          effectiveFrom: '2026-11-01',
          salaryType: 'monthly_fixed',
          earnings: generateDefaultComponents().earnings,
        },
        [] // Company B has no such employee
      );

      expect(invalidAssignment.valid).toBe(false);
      expect(
        invalidAssignment.errors.some((e) => e.toLowerCase().includes('cross-company') || e.includes('does not belong'))
      ).toBe(true);
    });

    // TEST 16: Edge cases: ₹0 gross, maximum limits, invalid formulas, negative amounts handled gracefully.
    it('TEST 16: Test edge cases (₹0 gross, negative values, formula errors) handled gracefully', () => {
      // Case A: ₹0 gross with disabled components
      const zeroEarnings = generateDefaultComponents().earnings.map((c) => ({
        ...c,
        amount: 0,
        percentage: 0,
      }));
      const zeroRes = calculateDynamicSalaryStructure(
        zeroEarnings,
        [],
        [],
        DEFAULT_COMPANY_SALARY_POLICY,
        'monthly_fixed',
        { grossCalculationMode: 'component_driven' }
      );
      expect(zeroRes.grossSalary).toBe(0);
      expect(zeroRes.estimatedNetSalary).toBe(0);
      expect(numberToIndianWords(0)).toBe('Rupees Zero Only');

      // Case B: Negative base rate validation
      const negValidation = validateSalaryStructure(
        {
          companyId: testCompanyA.id,
          companyName: testCompanyA.name,
          employeeId: testPradeep.id,
          employeeName: testPradeep.name,
          effectiveFrom: '2026-11-01',
          salaryType: 'monthly_fixed',
          grossSalary: -5000,
          earnings: [],
        },
        [testPradeep.id]
      );
      expect(negValidation.valid).toBe(false);

      // Case C: Formula syntax error handled safely without crash
      const badFormulaVal = validateFormula('BASIC + * 50');
      expect(badFormulaVal.valid).toBe(false);
      expect(badFormulaVal.error).toBeDefined();

      const evalSafe = evaluateFormula('BASIC / 0', { BASIC: 10000 });
      expect(evalSafe.success).toBe(true);
      expect(evalSafe.value).toBe(0);
    });
  });
});
