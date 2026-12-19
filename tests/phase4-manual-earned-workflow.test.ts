import { describe, it, expect, beforeAll } from 'vitest';
import { createClient } from '@libsql/client';
import path from 'path';
import { EarningsEngine } from '@/lib/salary/earningsEngine';
import { initDatabase } from '@/lib/db/schema';

describe('Phase 4: Actual Salary vs Earned Salary Manual Input Workflow (September 2026)', () => {
  const dbPath = path.resolve(process.cwd(), 'data/gowtham_erp.sqlite');
  const client = createClient({
    url: `file:${dbPath.replace(/\\/g, '/')}`,
  });
  const month = '2026-09';
  const now = new Date().toISOString();

  beforeAll(async () => {
    await initDatabase(client);

    // 1. Ensure Clients
    const clientA = { id: 'cli_gis_01', code: 'GIS-01', name: 'Gowtham Industrial Services', contact_person: 'R. Gowtham', phone: '9840123456', email: 'gowtham@industrial.com' };
    const clientB = { id: 'cli_afs_02', code: 'AFS-02', name: 'Apex Facility Solutions', contact_person: 'S. Sundaram', phone: '9840654321', email: 'sundaram@apexfacility.com' };

    for (const c of [clientA, clientB]) {
      await client.execute({
        sql: `INSERT INTO client_companies (id, code, name, contact_person, phone, email, status, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
              ON CONFLICT(id) DO UPDATE SET name = excluded.name, code = excluded.code`,
        args: [c.id, c.code, c.name, c.contact_person, c.phone, c.email, now, now],
      });
    }

    // 2. Ensure Employees
    const emps = [
      { id: 'emp_001', code: 'EMP001', name: 'Arun Kumar', clientId: clientA.id, designation: 'Facility Supervisor', dept: 'Operations', mobile: '9876543210' },
      { id: 'emp_002', code: 'EMP002', name: 'Bala Murugan', clientId: clientA.id, designation: 'HVAC Technician', dept: 'Technical', mobile: '9876543211' },
      { id: 'emp_003', code: 'EMP003', name: 'Chitra Devi', clientId: clientB.id, designation: 'Security Executive', dept: 'Security', mobile: '9876543212' },
      { id: 'emp_004', code: 'EMP004', name: 'Dinesh Raja', clientId: clientB.id, designation: 'Maintenance Officer', dept: 'Maintenance', mobile: '9876543213' },
      { id: 'emp_005', code: 'EMP005', name: 'Elango Selvam', clientId: clientB.id, designation: 'Electrician', dept: 'Technical', mobile: '9876543214' },
    ];

    for (const e of emps) {
      await client.execute({
        sql: `INSERT INTO employees (
          id, employee_code, name, current_client_id, designation, department,
          mobile, date_of_joining, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, '2026-01-01', 'active', ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          employee_code = excluded.employee_code,
          name = excluded.name,
          current_client_id = excluded.current_client_id,
          designation = excluded.designation,
          department = excluded.department`,
        args: [e.id, e.code, e.name, e.clientId, e.designation, e.dept, e.mobile, now, now],
      });
    }

    // 3. Ensure Fixed Actual Salary Master (Tab B)
    await client.execute({
      sql: `DELETE FROM salary_structures WHERE employee_id IN ('emp_001', 'emp_002', 'emp_003', 'emp_004', 'emp_005')`,
    });

    // EMP001 matching exact user example: Basic 8000, DA 4000, HRA 2000, Other 1500, EL 500
    const masterStructures = [
      { empId: 'emp_001', clientId: clientA.id, basic: 8000, da: 4000, hra: 2000, other: 1500, el: 500 },
      { empId: 'emp_002', clientId: clientA.id, basic: 14000, da: 2800, hra: 4200, other: 1500, el: 1000 },
      { empId: 'emp_003', clientId: clientB.id, basic: 16000, da: 3200, hra: 4800, other: 1200, el: 1100 },
      { empId: 'emp_004', clientId: clientB.id, basic: 15000, da: 3000, hra: 4500, other: 1800, el: 900 },
      { empId: 'emp_005', clientId: clientB.id, basic: 15000, da: 3000, hra: 4500, other: 2000, el: 1300 },
    ];

    for (const s of masterStructures) {
      const totalActual = s.basic + s.da + s.hra + s.other + s.el;
      await client.execute({
        sql: `INSERT OR REPLACE INTO salary_structures (
          id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise,
          basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise, total_actual_earnings_paise,
          total_deductions_paise, net_salary_paise, employer_cost_paise, effective_from, effective_from_date,
          effective_to, status, is_active, version, remarks, approved_by, created_at, updated_at
        ) VALUES (?, ?, ?, 'monthly_fixed', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, '2026-09-01', '2026-09-01', NULL, 'active', 1, 1, 'Master Structure', 'admin-local', ?, ?)`,
        args: [
          `sal_${s.empId}_sep`,
          s.empId,
          s.clientId,
          totalActual * 100,
          totalActual * 100,
          s.basic * 100,
          s.da * 100,
          s.hra * 100,
          s.other * 100,
          s.el * 100,
          totalActual * 100,
          totalActual * 100,
          totalActual * 100,
          now,
          now,
        ],
      });
    }
  });

  it('manually saves September 2026 earned entries and retrieves ledger with 100% fidelity without altering master', async () => {
    const engine = new EarningsEngine(client);

    // 1. Enter September 2026 Earned Salary inputs manually
    const sepEntries = [
      {
        employeeId: 'emp_001',
        month: '2026-09',
        clientId: 'cli_gis_01',
        earnedBasic: 7500,
        earnedDa: 3800,
        earnedHra: 2000,
        earnedOtherAllowance: 1800,
        earnedElWages: 300,
        attendanceBonus: 1000,
        incentive: 1500,
        bonus: 500,
        status: 'submitted' as const,
        remarks: 'September 2026 Verified Payout',
      },
      {
        employeeId: 'emp_002',
        month: '2026-09',
        clientId: 'cli_gis_01',
        earnedBasic: 12600,
        earnedDa: 2500,
        earnedHra: 3800,
        earnedOtherAllowance: 1350,
        earnedElWages: 900,
        attendanceBonus: 0,
        incentive: 500,
        bonus: 1000,
        status: 'draft' as const,
        remarks: 'Draft entry pending attendance sign-off',
      },
      {
        employeeId: 'emp_003',
        month: '2026-09',
        clientId: 'cli_afs_02',
        earnedBasic: 16000,
        earnedDa: 3200,
        earnedHra: 4800,
        earnedOtherAllowance: 1200,
        earnedElWages: 1100,
        attendanceBonus: 1000,
        incentive: 0,
        bonus: 1500,
        status: 'submitted' as const,
      },
      {
        employeeId: 'emp_004',
        month: '2026-09',
        clientId: 'cli_afs_02',
        earnedBasic: 14500,
        earnedDa: 2900,
        earnedHra: 4350,
        earnedOtherAllowance: 1700,
        earnedElWages: 850,
        attendanceBonus: 0,
        incentive: 2000,
        bonus: 1200,
        status: 'submitted' as const,
      },
      {
        employeeId: 'emp_005',
        month: '2026-09',
        clientId: 'cli_afs_02',
        earnedBasic: 15000,
        earnedDa: 3000,
        earnedHra: 4500,
        earnedOtherAllowance: 2000,
        earnedElWages: 1300,
        attendanceBonus: 1000,
        incentive: 1200,
        bonus: 1400,
        status: 'draft' as const,
      },
    ];

    const saveRes = await engine.saveMonthlyEarnedEntries(sepEntries, 'hr-admin@gowtham.local');
    expect(saveRes.savedCount).toBe(5);

    // 2. Retrieve Ledger for September 2026
    const ledger = await engine.getMonthlyEarningsLedger({ month: '2026-09' });
    expect(ledger.results).toHaveLength(5);

    // 3. Validate EMP001 (Arun Kumar) exact user sample
    const arun = ledger.results.find((r) => r.employeeCode === 'EMP001')!;
    expect(arun).toBeDefined();

    // Actual Fixed Master preserved
    expect(arun.actualBasic).toBe(8000);
    expect(arun.actualDa).toBe(4000);
    expect(arun.actualHra).toBe(2000);
    expect(arun.actualOtherAllowance).toBe(1500);
    expect(arun.actualElWages).toBe(500);
    expect(arun.totalActualEarnings).toBe(16000);

    // Earned Monthly Entered exact
    expect(arun.earnedBasic).toBe(7500);
    expect(arun.earnedDa).toBe(3800);
    expect(arun.earnedHra).toBe(2000);
    expect(arun.earnedOtherAllowance).toBe(1800);
    expect(arun.earnedElWages).toBe(300);
    expect(arun.totalEarnedSalary).toBe(7500 + 3800 + 2000 + 1800 + 300); // 15,400

    // Additional Earnings
    expect(arun.attendanceBonus).toBe(1000);
    expect(arun.incentiveEarnings).toBe(1500);
    expect(arun.bonus).toBe(500);
    expect(arun.totalAdditionalEarnings).toBe(1000 + 1500 + 500); // 3,000

    // Grand Total Earned Earnings
    expect(arun.totalEarnings).toBe(15400 + 3000); // 18,400
    expect(arun.status).toBe('submitted');
    expect(arun.remarks).toBe('September 2026 Verified Payout');

    // 4. Validate EMP002 (Bala Murugan)
    const bala = ledger.results.find((r) => r.employeeCode === 'EMP002')!;
    expect(bala).toBeDefined();
    expect(bala.actualBasic).toBe(14000);
    expect(bala.earnedBasic).toBe(12600);
    expect(bala.totalEarnedSalary).toBe(12600 + 2500 + 3800 + 1350 + 900); // 21,150
    expect(bala.totalAdditionalEarnings).toBe(0 + 500 + 1000); // 1,500
    expect(bala.totalEarnings).toBe(21150 + 1500); // 22,650
    expect(bala.status).toBe('draft');

    // 5. Validate EMP003 (Chitra Devi)
    const chitra = ledger.results.find((r) => r.employeeCode === 'EMP003')!;
    expect(chitra.totalEarnedSalary).toBe(16000 + 3200 + 4800 + 1200 + 1100); // 26,300
    expect(chitra.totalEarnings).toBe(26300 + (1000 + 0 + 1500)); // 28,800

    // 6. Validate EMP004 (Dinesh Raja)
    const dinesh = ledger.results.find((r) => r.employeeCode === 'EMP004')!;
    expect(dinesh.totalEarnedSalary).toBe(14500 + 2900 + 4350 + 1700 + 850); // 24,300
    expect(dinesh.totalEarnings).toBe(24300 + (0 + 2000 + 1200)); // 27,500

    // 7. Validate EMP005 (Elango Selvam)
    const elango = ledger.results.find((r) => r.employeeCode === 'EMP005')!;
    expect(elango.totalEarnedSalary).toBe(15000 + 3000 + 4500 + 2000 + 1300); // 25,800
    expect(elango.totalEarnings).toBe(25800 + (1000 + 1200 + 1400)); // 29,400

    // 8. Verify Master Salary structure in database remains completely untouched
    const masterCheck = await client.execute({
      sql: 'SELECT basic_paise, total_actual_earnings_paise FROM salary_structures WHERE employee_id = ? AND is_active = 1',
      args: ['emp_001'],
    });
    expect(masterCheck.rows[0].basic_paise).toBe(8000 * 100);
    expect(masterCheck.rows[0].total_actual_earnings_paise).toBe(16000 * 100);
  });
});
