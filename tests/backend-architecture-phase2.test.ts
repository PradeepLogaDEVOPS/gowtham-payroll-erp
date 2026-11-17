import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import path from 'path';
import fs from 'fs';
import { initDatabase } from '../lib/db/schema';
import { runMigrations } from '../lib/db/migrationRunner';
import { SessionService } from '../lib/auth/session';
import { LocalStorageService } from '../lib/storage/localStorage';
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
} from '../lib/db/repositories';

describe('PHASE 2: BACKEND ARCHITECTURE & DATA INTEGRITY TEST SUITE', () => {
  let client: Client;
  const testDbFile = path.resolve(__dirname, 'test_phase2_backend.sqlite');
  const testStorageDir = path.resolve(__dirname, 'test_storage_sandbox');

  let sessionService: SessionService;
  let storageService: LocalStorageService;
  let userRepo: UserRepository;
  let clientRepo: ClientRepository;
  let employeeRepo: EmployeeRepository;
  let deploymentRepo: DeploymentRepository;
  let attendanceRepo: AttendanceRepository;
  let salaryRepo: SalaryRepository;
  let payrollRepo: PayrollRepository;
  let billingRepo: ContractBillingRepository;
  let paymentRepo: PaymentRepository;

  beforeAll(async () => {
    if (fs.existsSync(testDbFile)) fs.unlinkSync(testDbFile);
    if (fs.existsSync(testStorageDir)) fs.rmSync(testStorageDir, { recursive: true, force: true });

    client = createClient({ url: `file:${testDbFile}` });
    await initDatabase(client);
    await runMigrations(client);

    userRepo = new UserRepository(client);
    // Seed initial admin user so foreign keys (uploaded_by, received_by, finalized_by) are valid
    await userRepo.create({
      id: 'admin-local',
      email: 'admin@gowtham.local',
      password: 'Gowtham@123',
      displayName: 'Gowtham Admin',
      role: 'superAdmin',
    });

    sessionService = new SessionService(client);
    storageService = new LocalStorageService(testStorageDir);
    clientRepo = new ClientRepository(client);
    employeeRepo = new EmployeeRepository(client);
    deploymentRepo = new DeploymentRepository(client);
    attendanceRepo = new AttendanceRepository(client);
    salaryRepo = new SalaryRepository(client);
    payrollRepo = new PayrollRepository(client);
    billingRepo = new ContractBillingRepository(client);
    paymentRepo = new PaymentRepository(client);
  });

  afterAll(async () => {
    client.close();
    if (fs.existsSync(testDbFile)) {
      try { fs.unlinkSync(testDbFile); } catch {}
    }
    if (fs.existsSync(testStorageDir)) {
      try { fs.rmSync(testStorageDir, { recursive: true, force: true }); } catch {}
    }
  });

  describe('A. Migration Runner & Schema Integrity', () => {
    it('should have applied all migrations and tracked history', async () => {
      const history = await client.execute('SELECT * FROM database_migration_history ORDER BY version ASC');
      expect(history.rows.length).toBeGreaterThanOrEqual(3);

      const tableList = await client.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
      expect(tableList.rows.length).toBeGreaterThanOrEqual(30);
    });

    it('should enforce SQLite foreign key constraints', async () => {
      let threw = false;
      try {
        await client.execute({
          sql: `INSERT INTO employees (
            id, employee_code, current_client_id, name, date_of_joining, designation, department, mobile, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: ['e_bad', 'BAD-01', 'non_existent_client', 'Ghost', '2025-01-01', 'Ghost', 'Ghost', '9999999999', 'active', '2025-01-01', '2025-01-01'],
        });
      } catch (err: any) {
        threw = true;
        expect(err.message).toContain('FOREIGN KEY constraint failed');
      }
      expect(threw).toBe(true);
    });

    it('should enforce unique constraint on employee code', async () => {
      const comp = await clientRepo.create({
        id: 'comp_test_uniq',
        code: 'UNIQ_CO',
        name: 'Unique Test Co',
        contactPerson: 'Manager',
        phone: '9840111111',
        email: 'test@unique.com',
      });

      await employeeRepo.create({
        id: 'emp_u1',
        employee_code: 'GE-DUP-01',
        current_client_id: comp.id,
        name: 'Employee One',
        date_of_joining: '2025-01-01',
        designation: 'Staff',
        department: 'Operations',
        mobile: '9840111222',
      });

      let dupThrew = false;
      try {
        await employeeRepo.create({
          id: 'emp_u2',
          employee_code: 'GE-DUP-01', // Duplicate!
          current_client_id: comp.id,
          name: 'Employee Two',
          date_of_joining: '2025-01-01',
          designation: 'Staff',
          department: 'Operations',
          mobile: '9840111333',
        });
      } catch (err: any) {
        dupThrew = true;
        expect(err.message).toContain('UNIQUE constraint failed');
      }
      expect(dupThrew).toBe(true);
    });
  });

  describe('B. Local Authentication & Session Service', () => {
    let testUserId: string;

    it('should create users with bcrypt password hash and 4-role support', async () => {
      const hrUser = await userRepo.create({
        email: 'hr@gowtham.local',
        password: 'Password@HR123',
        displayName: 'HR Admin User',
        role: 'hrAdmin',
      });

      expect(hrUser.id).toBeDefined();
      expect(hrUser.password_hash).not.toBe('Password@HR123');
      testUserId = hrUser.id;

      const valid = await userRepo.verifyCredentials('hr@gowtham.local', 'Password@HR123');
      expect(valid).not.toBeNull();
      expect(valid?.role).toBe('hrAdmin');

      const invalid = await userRepo.verifyCredentials('hr@gowtham.local', 'WrongPassword');
      expect(invalid).toBeNull();
    });

    it('should generate secure server session tokens and validate them', async () => {
      const token = await sessionService.createSession(testUserId, 7);
      expect(token).toBeDefined();
      expect(token.length).toBe(64); // 32 bytes hex

      const authUser = await sessionService.validateSession(token);
      expect(authUser).not.toBeNull();
      expect(authUser?.email).toBe('hr@gowtham.local');
      expect(authUser?.role).toBe('hrAdmin');

      // Test revocation on logout
      await sessionService.revokeSession(token);
      const afterRevoke = await sessionService.validateSession(token);
      expect(afterRevoke).toBeNull();
    });

    it('should handle expired sessions gracefully', async () => {
      const expiredToken = await sessionService.createSession(testUserId, -1); // expired yesterday
      const authUser = await sessionService.validateSession(expiredToken);
      expect(authUser).toBeNull();
    });
  });

  describe('C. Local File Storage & Security', () => {
    it('should save file securely and store metadata in database', async () => {
      const testBuffer = Buffer.from('PDF Mock Content for Payslip');
      const record = await storageService.saveFile({
        buffer: testBuffer,
        originalName: 'payslip_november_2026.pdf',
        mimeType: 'application/pdf',
        category: 'payslip_pdf',
        uploadedBy: 'admin-local',
        relatedEntityType: 'payroll_run',
        relatedEntityId: 'pr_001',
        client,
      });

      expect(record.id).toBeDefined();
      expect(record.mime_type).toBe('application/pdf');
      expect(fs.existsSync(record.disk_path)).toBe(true);

      const retrieved = await storageService.getFile(record.id, client);
      expect(retrieved.buffer.toString()).toBe('PDF Mock Content for Payslip');
    });

    it('should reject unpermitted file extensions and dangerous MIME types', async () => {
      const badBuffer = Buffer.from('malicious script');
      let rejected = false;
      try {
        await storageService.saveFile({
          buffer: badBuffer,
          originalName: 'exploit.exe',
          mimeType: 'application/x-msdownload',
          category: 'other',
          uploadedBy: 'admin-local',
          client,
        });
      } catch (err: any) {
        rejected = true;
        expect(err.message).toContain('not permitted');
      }
      expect(rejected).toBe(true);
    });
  });

  describe('D. Financial Separation & Business Integrity', () => {
    it('should strictly isolate Employee Salary Payments from Client Invoices & Receipts', async () => {
      // 1. Client Company
      const clientCo = await clientRepo.create({
        code: 'SEP_CO',
        name: 'Separation Facility Co',
        contactPerson: 'Manager',
        phone: '9840111222',
        email: 'mgr@sepco.com',
      });

      // 2. Client Contract
      const contract = await billingRepo.createContract({
        clientId: clientCo.id,
        contractNumber: 'CNT-SEP-2026',
        billingModel: 'per_employee',
        serviceChargePercent: 12.0,
        startDate: '2026-01-01',
      });

      // 3. Employee & Salary Structure
      const emp = await employeeRepo.create({
        employee_code: 'GE-SEP-001',
        current_client_id: clientCo.id,
        name: 'Ravi Kumar',
        date_of_joining: '2026-01-01',
        designation: 'Electrician',
        department: 'Engineering',
        mobile: '9840999888',
      });

      const struct = await salaryRepo.createStructure({
        employeeId: emp.id,
        clientId: clientCo.id,
        salaryType: 'monthly_fixed',
        baseRatePaise: 2000000,
        grossSalaryPaise: 2000000,
        totalDeductionsPaise: 200000,
        netSalaryPaise: 1800000,
        employerCostPaise: 2240000,
        effectiveFrom: '2026-11-01',
        components: [
          { code: 'BASIC', name: 'Basic', category: 'earning', calcType: 'fixed', amountPaise: 2000000 },
          { code: 'PF', name: 'PF', category: 'deduction', calcType: 'fixed', amountPaise: 200000 },
        ],
      });

      // 4. Run Payroll (Internal Liability)
      await payrollRepo.createOrUpdateRun({
        id: 'pr_sep_2026_11',
        payrollPeriod: '2026-11',
        clientId: clientCo.id,
        status: 'finalized',
        totalGrossPaise: 2000000,
        totalEarnedGrossPaise: 2000000,
        totalDeductionsPaise: 200000,
        totalNetPayablePaise: 1800000,
        totalEmployerCostPaise: 2240000,
        employeeCount: 1,
        details: [
          {
            employeeId: emp.id,
            structureId: struct.id,
            fixedGrossPaise: 2000000,
            earnedGrossPaise: 2000000,
            totalDeductionsPaise: 200000,
            netPayablePaise: 1800000,
            employerCostPaise: 2240000,
            presentDays: 26,
            absentDays: 0,
            halfDays: 0,
            paidLeaves: 0,
            weeklyOffs: 4,
            holidays: 0,
            payableDays: 26,
            otHours: 0,
            snapshot: {},
          },
        ],
      });

      // 5. Employee Payment Disbursement
      const salaryPayment = await paymentRepo.recordDisbursement({
        runId: 'pr_sep_2026_11',
        employeeId: emp.id,
        amountPaidPaise: 1800000,
        paymentMethod: 'bank_transfer',
        transactionReference: 'NEFT_SALARY_123',
        paymentDate: '2026-11-05',
      });
      expect(salaryPayment.payment_status).toBe('paid');
      expect(salaryPayment.pending_amount_paise).toBe(0);

      // 6. Client Billing Invoice (External Revenue - Completely Independent)
      const invoice = await billingRepo.createInvoice({
        clientId: clientCo.id,
        contractId: contract.id,
        billingPeriod: '2026-11',
        invoiceDate: '2026-11-05',
        dueDate: '2026-11-25',
        cgstRate: 9.0,
        sgstRate: 9.0,
        items: [
          {
            description: 'Manpower Supply (Electrician) + Service Charges',
            headcount: 1,
            quantity: 1,
            unitRatePaise: 2800000, // ₹28,000 (Commercial Rate > ₹18,000 Salary)
          },
        ],
      });

      expect(invoice.subtotal_paise).toBe(2800000);
      expect(invoice.total_amount_paise).toBe(3304000); // with 18% GST = ₹33,040

      // 7. Client Receipt
      const receipt = await billingRepo.recordReceipt({
        invoiceId: invoice.id,
        clientId: clientCo.id,
        amountPaise: 3304000,
        paymentDate: '2026-11-20',
        paymentMode: 'bank_transfer',
        referenceNumber: 'AXIS_CLIENT_PAYMENT_999',
        receivedBy: 'admin-local',
      });

      expect(receipt.amount_paise).toBe(3304000);

      const finalInvoice = await billingRepo.findInvoiceById(invoice.id);
      expect(finalInvoice?.status).toBe('paid');
      expect(finalInvoice?.outstanding_balance_paise).toBe(0);

      // Verify records are stored in completely separate tables
      const paymentsCount = await client.execute({
        sql: 'SELECT COUNT(*) as c FROM employee_salary_payments WHERE payroll_run_id = ?',
        args: ['pr_sep_2026_11'],
      });
      const receiptsCount = await client.execute({
        sql: 'SELECT COUNT(*) as c FROM client_receipts WHERE invoice_id = ?',
        args: [invoice.id],
      });

      expect(paymentsCount.rows[0].c).toBe(1);
      expect(receiptsCount.rows[0].c).toBe(1);
    });
  });
});
