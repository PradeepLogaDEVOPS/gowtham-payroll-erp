import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import { initDatabase } from '../lib/db/schema';
import { seedInitialAdmin } from '../lib/db/seed';
import {
  UserRepository,
  ClientRepository,
  EmployeeRepository,
  DeploymentRepository,
  AttendanceRepository,
  SalaryRepository,
  PayrollRepository,
  ContractBillingRepository,
  PaymentRepository,
  AuditRepository,
} from '../lib/db/repositories';

describe('SQLITE RELATIONAL DATABASE & REPOSITORY FOUNDATION TEST SUITE', () => {
  let client: Client;
  const testDbFile = path.resolve(__dirname, 'test_sqlite_foundation.sqlite');

  let userRepo: UserRepository;
  let clientRepo: ClientRepository;
  let employeeRepo: EmployeeRepository;
  let deploymentRepo: DeploymentRepository;
  let attendanceRepo: AttendanceRepository;
  let salaryRepo: SalaryRepository;
  let payrollRepo: PayrollRepository;
  let billingRepo: ContractBillingRepository;
  let paymentRepo: PaymentRepository;
  let auditRepo: AuditRepository;

  beforeAll(async () => {
    if (fs.existsSync(testDbFile)) {
      fs.unlinkSync(testDbFile);
    }

    client = createClient({ url: `file:${testDbFile}` });
    await initDatabase(client);

    userRepo = new UserRepository(client);
    clientRepo = new ClientRepository(client);
    employeeRepo = new EmployeeRepository(client);
    deploymentRepo = new DeploymentRepository(client);
    attendanceRepo = new AttendanceRepository(client);
    salaryRepo = new SalaryRepository(client);
    payrollRepo = new PayrollRepository(client);
    billingRepo = new ContractBillingRepository(client);
    paymentRepo = new PaymentRepository(client);
    auditRepo = new AuditRepository(client);
  });

  afterAll(async () => {
    client.close();
    if (fs.existsSync(testDbFile)) {
      try {
        fs.unlinkSync(testDbFile);
      } catch {
        // ignore
      }
    }
  });

  it('1. should seed the Super Admin user with bcrypt password hash', async () => {
    const seedRes = await seedInitialAdmin(client);
    expect(seedRes.created).toBe(true);

    const admin = await userRepo.findByEmail('admin@gowtham.local');
    expect(admin).not.toBeNull();
    expect(admin?.role).toBe('superAdmin');
    expect(admin?.password_hash).not.toBe('Gowtham@123'); // must be hashed!

    const validLogin = await userRepo.verifyCredentials('admin@gowtham.local', 'Gowtham@123');
    expect(validLogin).not.toBeNull();
    expect(validLogin?.email).toBe('admin@gowtham.local');

    const invalidLogin = await userRepo.verifyCredentials('admin@gowtham.local', 'WrongPassword');
    expect(invalidLogin).toBeNull();
  });

  it('2. should manage Client Companies and compute dynamic headcounts', async () => {
    const company = await clientRepo.create({
      id: 'comp_paharpur',
      code: 'PAH',
      name: 'Paharpur Cooling Towers Ltd',
      contactPerson: 'Mr. S. Banerjee',
      phone: '9840111222',
      email: 'banerjee@paharpur.example.com',
      contractStartDate: '2025-01-01',
      status: 'active',
    });

    expect(company.id).toBe('comp_paharpur');
    expect(company.code).toBe('PAH');
    expect(company.employee_count).toBe(0);

    const fetched = await clientRepo.findByCode('pah');
    expect(fetched?.name).toBe('Paharpur Cooling Towers Ltd');
  });

  it('3. should create Employee with sequential ID and 36 client fields', async () => {
    const code = await employeeRepo.generateNextCode();
    expect(code).toBe('GE-EMP-0001');

    const emp = await employeeRepo.create({
      id: 'emp_01',
      employee_code: code,
      old_code: 'OLD-101',
      current_client_id: 'comp_paharpur',
      name: 'Pradeep Sharma',
      gender: 'male',
      date_of_birth: '1988-06-12',
      date_of_joining: '2024-01-01',
      father_name: 'Ram Sharma',
      designation: 'Senior Cooling Tower Technician',
      department: 'Maintenance',
      work_location: 'Chennai Site',
      mobile: '9840001111',
      pan: 'ABCPS1234K',
      aadhar_card: '987654321012',
      bank_account_no: '918273645012',
      ifsc_code: 'HDFC0001234',
      bank_name: 'HDFC Bank',
      esi_number: '3100112233',
      uan: '100011223344',
      pf_number: 'TN/MAS/1009876/0001',
      status: 'active',
      actual_gross_salary_paise: 2500000,
    });

    expect(emp.employee_code).toBe('GE-EMP-0001');
    expect(emp.name).toBe('Pradeep Sharma');
    expect(emp.current_client_id).toBe('comp_paharpur');
    expect(emp.current_client_name).toBe('Paharpur Cooling Towers Ltd');

    // Headcount check on client
    const updatedCompany = await clientRepo.findById('comp_paharpur');
    expect(updatedCompany?.employee_count).toBe(1);
    expect(updatedCompany?.active_employee_count).toBe(1);
  });

  it('4. should transfer Employee to another client preserving historical deployment trail', async () => {
    const company2 = await clientRepo.create({
      id: 'comp_apex',
      code: 'APX',
      name: 'Apex Logistics Parks Pvt Ltd',
      contactPerson: 'Ms. Meenakshi',
      phone: '9840333444',
      email: 'meena@apexlogistics.example.com',
      contractStartDate: '2025-01-01',
      status: 'active',
    });

    const transfer = await deploymentRepo.transferEmployee({
      employeeId: 'emp_01',
      newClientId: company2.id,
      newLocation: 'Oragadam Warehouse',
      newDesignation: 'Lead Maintenance Engineer',
      effectiveDate: '2026-11-01',
      reason: 'Site promotion & client requirement',
    });

    expect(transfer.client_id).toBe('comp_apex');
    expect(transfer.location).toBe('Oragadam Warehouse');

    const empAfter = await employeeRepo.findById('emp_01');
    expect(empAfter?.current_client_id).toBe('comp_apex');
    expect(empAfter?.current_client_name).toBe('Apex Logistics Parks Pvt Ltd');
    expect(empAfter?.designation).toBe('Lead Maintenance Engineer');

    const history = await deploymentRepo.getHistoryForEmployee('emp_01');
    expect(history.length).toBe(2);
    expect(history[0].status).toBe('active'); // Apex
    expect(history[1].status).toBe('transferred'); // Paharpur
  });

  it('5. should record daily attendance, shifts, OT hours, and monthly summaries', async () => {
    await attendanceRepo.upsertDailyRecord({
      employeeId: 'emp_01',
      clientId: 'comp_apex',
      date: '2026-11-01',
      status: 'P',
      inTime: '09:00',
      outTime: '18:00',
      workingHours: 9.0,
      otHours: 1.0,
      remarks: 'On time with 1h OT',
    });

    await attendanceRepo.upsertDailyRecord({
      employeeId: 'emp_01',
      clientId: 'comp_apex',
      date: '2026-11-02',
      status: 'HD',
      workingHours: 4.5,
      otHours: 0,
    });

    await attendanceRepo.upsertDailyRecord({
      employeeId: 'emp_01',
      clientId: 'comp_apex',
      date: '2026-11-03',
      status: 'WO',
      workingHours: 0,
      otHours: 0,
    });

    const summary = await attendanceRepo.getMonthlySummaryForEmployee('emp_01', '2026-11');
    expect(summary.totalDays).toBe(3);
    expect(summary.presentDays).toBe(1);
    expect(summary.halfDays).toBe(1);
    expect(summary.weeklyOffs).toBe(1);
    expect(summary.otHours).toBe(1.0);
  });

  let createdStructureId: string;

  it('6. should maintain independent versioned Salary Structures with normalized components', async () => {
    const structure = await salaryRepo.createStructure({
      employeeId: 'emp_01',
      clientId: 'comp_apex',
      salaryType: 'monthly_fixed',
      baseRatePaise: 2500000,
      grossSalaryPaise: 2500000,
      totalDeductionsPaise: 200000,
      netSalaryPaise: 2300000,
      employerCostPaise: 2750000,
      effectiveFrom: '2026-11-01',
      components: [
        {
          code: 'BASIC',
          name: 'Basic Salary',
          category: 'earning',
          calcType: 'percentage',
          amountPaise: 1250000,
          percentage: 50,
          isAttendanceDependent: true,
        },
        {
          code: 'HRA',
          name: 'House Rent Allowance',
          category: 'earning',
          calcType: 'percentage',
          amountPaise: 500000,
          percentage: 20,
          isAttendanceDependent: true,
        },
        {
          code: 'PF',
          name: 'Employee Provident Fund',
          category: 'deduction',
          calcType: 'formula',
          amountPaise: 150000,
          formulaExpression: 'MIN(BASIC, 15000) * 0.12',
          isStatutory: true,
        },
        {
          code: 'ER_PF',
          name: 'Employer Provident Fund',
          category: 'employer_contribution',
          calcType: 'formula',
          amountPaise: 150000,
          formulaExpression: 'MIN(BASIC, 15000) * 0.12',
          isStatutory: true,
        },
      ],
    });

    createdStructureId = structure.id;
    expect(structure.version).toBe(1);
    expect(structure.components?.length).toBe(4);

    const effective = await salaryRepo.findEffectiveForEmployee('emp_01', '2026-11');
    expect(effective?.id).toBe(structure.id);
  });

  it('7. should create Payroll Run and auto-initialize Salary Payment records', async () => {
    const run = await payrollRepo.createOrUpdateRun({
      id: 'pr_apex_2026_11',
      payrollPeriod: '2026-11',
      clientId: 'comp_apex',
      status: 'finalized',
      totalGrossPaise: 2500000,
      totalEarnedGrossPaise: 2400000,
      totalDeductionsPaise: 200000,
      totalNetPayablePaise: 2200000,
      totalEmployerCostPaise: 2650000,
      employeeCount: 1,
      finalizedBy: 'admin-local',
      finalizedAt: new Date().toISOString(),
      details: [
        {
          employeeId: 'emp_01',
          structureId: createdStructureId,
          fixedGrossPaise: 2500000,
          earnedGrossPaise: 2400000,
          totalDeductionsPaise: 200000,
          netPayablePaise: 2200000,
          employerCostPaise: 2650000,
          presentDays: 20,
          absentDays: 2,
          halfDays: 1,
          paidLeaves: 2,
          weeklyOffs: 4,
          holidays: 1,
          payableDays: 26.5,
          otHours: 5,
          snapshot: { note: 'Finalized calculation test' },
        },
      ],
    });

    expect(run.status).toBe('finalized');
    expect(run.total_net_payable_paise).toBe(2200000);

    // Verify payment records initialized
    const payments = await paymentRepo.listPaymentsForRun('pr_apex_2026_11');
    expect(payments.length).toBe(1);
    expect(payments[0].employee_id).toBe('emp_01');
    expect(payments[0].net_salary_paise).toBe(2200000);
    expect(payments[0].payment_status).toBe('pending');
    expect(payments[0].pending_amount_paise).toBe(2200000);
  });

  it('8. should record Employee Salary Disbursement with UTR reference and partial tracking', async () => {
    const updatedPayment = await paymentRepo.recordDisbursement({
      runId: 'pr_apex_2026_11',
      employeeId: 'emp_01',
      amountPaidPaise: 1200000, // Partial ₹12,000 paid out of ₹22,000
      paymentMethod: 'bank_transfer',
      transactionReference: 'HDFCUTR9988776655',
      paymentDate: '2026-11-05',
      notes: 'First tranche salary payment',
    });

    expect(updatedPayment.payment_status).toBe('partial');
    expect(updatedPayment.amount_paid_paise).toBe(1200000);
    expect(updatedPayment.pending_amount_paise).toBe(1000000);
    expect(updatedPayment.transaction_reference).toBe('HDFCUTR9988776655');

    // Pay remaining ₹10,000
    const finalPayment = await paymentRepo.recordDisbursement({
      runId: 'pr_apex_2026_11',
      employeeId: 'emp_01',
      amountPaidPaise: 1000000,
      paymentMethod: 'bank_transfer',
      transactionReference: 'HDFCUTR9988776656',
      paymentDate: '2026-11-06',
    });

    expect(finalPayment.payment_status).toBe('paid');
    expect(finalPayment.amount_paid_paise).toBe(2200000);
    expect(finalPayment.pending_amount_paise).toBe(0);
  });

  it('9. should manage Client Contracts, Invoices (GST), and Receipts', async () => {
    // 1. Contract
    const contract = await billingRepo.createContract({
      clientId: 'comp_apex',
      contractNumber: 'CNT-APX-2025-01',
      billingModel: 'per_employee',
      fixedMonthlyAmountPaise: 0,
      serviceChargePercent: 10.0,
      startDate: '2025-01-01',
    });
    expect(contract.contract_number).toBe('CNT-APX-2025-01');

    // 2. Invoice with 9% CGST + 9% SGST (18% total)
    const invoice = await billingRepo.createInvoice({
      clientId: 'comp_apex',
      contractId: contract.id,
      billingPeriod: '2026-11',
      invoiceDate: '2026-11-05',
      dueDate: '2026-11-20',
      cgstRate: 9.0,
      sgstRate: 9.0,
      items: [
        {
          description: 'Manpower Supply - Maintenance Technicians (1 Person)',
          headcount: 1,
          quantity: 1,
          unitRatePaise: 3000000, // ₹30,000
        },
      ],
    });

    expect(invoice.subtotal_paise).toBe(3000000); // ₹30,000
    expect(invoice.cgst_amount_paise).toBe(270000); // ₹2,700 (9%)
    expect(invoice.sgst_amount_paise).toBe(270000); // ₹2,700 (9%)
    expect(invoice.total_amount_paise).toBe(3540000); // ₹35,400
    expect(invoice.outstanding_balance_paise).toBe(3540000);
    expect(invoice.status).toBe('draft');

    // 3. Receipt logging
    const receipt = await billingRepo.recordReceipt({
      invoiceId: invoice.id,
      clientId: 'comp_apex',
      amountPaise: 2000000, // Partial payment ₹20,000
      paymentDate: '2026-11-10',
      paymentMode: 'neft_rtgs',
      referenceNumber: 'AXISNEFT12345678',
      receivedBy: 'admin-local',
    });

    expect(receipt.amount_paise).toBe(2000000);

    const updatedInvoice = await billingRepo.findInvoiceById(invoice.id);
    expect(updatedInvoice?.paid_amount_paise).toBe(2000000);
    expect(updatedInvoice?.outstanding_balance_paise).toBe(1540000);
    expect(updatedInvoice?.status).toBe('partially_paid');
  });

  it('10. should log immutable audit records', async () => {
    await auditRepo.log({
      userId: 'admin-local',
      userEmail: 'admin@gowtham.local',
      action: 'UPDATE_SALARY',
      module: 'salary',
      recordId: 'sal_emp_01_v1',
      previousValue: { gross: 25000 },
      newValue: { gross: 28000 },
      reason: 'Annual performance revision',
    });

    const logs = await auditRepo.list({ module: 'salary' });
    expect(logs.length).toBeGreaterThan(0);
    expect(logs[0].action).toBe('UPDATE_SALARY');
    expect(logs[0].reason).toBe('Annual performance revision');
  });
});
