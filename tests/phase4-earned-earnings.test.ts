import { describe, it, expect, beforeAll } from 'vitest';
import { createClient } from '@libsql/client';
import path from 'path';
import { EarningsEngine } from '@/lib/salary/earningsEngine';
import { initDatabase } from '@/lib/db/schema';

describe('Phase 4: Earned Earnings & Total Earnings 5-Employee Verification', () => {
  const dbPath = path.resolve(process.cwd(), 'data/gowtham_erp.sqlite');
  const client = createClient({
    url: `file:${dbPath.replace(/\\/g, '/')}`,
  });
  const month = '2026-10';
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

    // 3. Ensure Master Salary Structures
    const testStructures = [
      { empId: 'emp_001', clientId: clientA.id, basic: 18000, da: 3600, hra: 5400, other: 1000, el: 1200 },
      { empId: 'emp_002', clientId: clientA.id, basic: 14000, da: 2800, hra: 4200, other: 1500, el: 1000 },
      { empId: 'emp_003', clientId: clientB.id, basic: 16000, da: 3200, hra: 4800, other: 1200, el: 1100 },
      { empId: 'emp_004', clientId: clientB.id, basic: 15000, da: 3000, hra: 4500, other: 1800, el: 900 }, // revised v2
      { empId: 'emp_005', clientId: clientB.id, basic: 15000, da: 3000, hra: 4500, other: 2000, el: 1300 },
    ];

    for (const s of testStructures) {
      const totalActual = s.basic + s.da + s.hra + s.other + s.el;
      await client.execute({
        sql: `INSERT OR REPLACE INTO salary_structures (
          id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise,
          basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise, total_actual_earnings_paise,
          total_deductions_paise, net_salary_paise, employer_cost_paise, effective_from, effective_from_date,
          effective_to, status, is_active, version, remarks, approved_by, created_at, updated_at
        ) VALUES (?, ?, ?, 'monthly_fixed', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, '2026-10-01', '2026-10-01', NULL, 'active', 1, 1, 'Verified Structure', 'admin-local', ?, ?)`,
        args: [
          `sal_${s.empId}_oct`,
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

    // 4. Generate Attendance for October 2026 (31 Days)
    await client.execute({ sql: `DELETE FROM daily_attendance WHERE date LIKE '2026-10%'` });

    const generateAttendance = async (empId: string, clientId: string, pattern: string) => {
      for (let day = 1; day <= 31; day++) {
        const dateStr = `2026-10-${String(day).padStart(2, '0')}`;
        const dayOfWeek = new Date(2026, 9, day).getDay();

        let status = 'P';
        let wHours = 8.0;

        if (dayOfWeek === 0) {
          status = 'WO';
          wHours = 0;
        } else if (day === 2) {
          status = 'H';
          wHours = 0;
        } else if (pattern === 'lwp_absent' && (day === 12 || day === 13)) {
          status = 'LWP';
          wHours = 0;
        } else if (pattern === 'lwp_absent' && day === 14) {
          status = 'A';
          wHours = 0;
        } else if (pattern === 'half_day' && day === 15) {
          status = 'HD';
          wHours = 4.0;
        } else if (pattern === 'paid_leave' && (day === 20 || day === 21)) {
          status = 'PL';
          wHours = 0;
        }

        await client.execute({
          sql: `INSERT INTO daily_attendance (
            id, employee_id, client_id, date, status, in_time, out_time, is_next_day,
            working_hours, ot_hours, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, '09:00', '18:00', 0, ?, 0, ?, ?)`,
          args: [`att_${empId}_${dateStr}`, empId, clientId, dateStr, status, wHours, now, now],
        });
      }
    };

    await generateAttendance('emp_001', 'cli_gis_01', 'full');
    await generateAttendance('emp_002', 'cli_gis_01', 'lwp_absent');
    await generateAttendance('emp_003', 'cli_afs_02', 'full');
    await generateAttendance('emp_004', 'cli_afs_02', 'half_day');
    await generateAttendance('emp_005', 'cli_afs_02', 'paid_leave');

    // 5. Seed Monthly Variable Inputs (Other Allowance override & Incentives)
    await client.execute({ sql: `DELETE FROM monthly_salary_inputs WHERE month = '2026-10'` });

    const monthlyInputs = [
      { empId: 'emp_001', client: 'cli_gis_01', comp: 'other_allowance', amount: 2000, remarks: 'Arun Oct Variable Allowance' },
      { empId: 'emp_001', client: 'cli_gis_01', comp: 'incentive', amount: 1500, remarks: 'Site Operations Incentive' },
      { empId: 'emp_002', client: 'cli_gis_01', comp: 'el_wages', amount: 1800, remarks: 'Bala Oct EL Wages Adjustment' },
      { empId: 'emp_002', client: 'cli_gis_01', comp: 'incentive', amount: 500, remarks: 'HVAC Maintenance Incentive' },
      { empId: 'emp_004', client: 'cli_afs_02', comp: 'incentive', amount: 2000, remarks: 'Facility Safety Incentive' },
      { empId: 'emp_005', client: 'cli_afs_02', comp: 'incentive', amount: 1200, remarks: 'Electrical Overhaul Incentive' },
    ];

    for (const item of monthlyInputs) {
      await client.execute({
        sql: `INSERT INTO monthly_salary_inputs (
          id, month, employee_id, client_id, component_code, master_amount_paise,
          override_amount_paise, remarks, created_by, created_at, updated_at
        ) VALUES (?, '2026-10', ?, ?, ?, 0, ?, ?, 'admin-local', ?, ?)`,
        args: [
          `msi_${item.empId}_${item.comp}_2026-10`,
          item.empId,
          item.client,
          item.comp,
          item.amount * 100,
          item.remarks,
          now,
          now,
        ],
      });
    }
  });

  it('calculates complete monthly earnings across all 5 employees with 100% precision', async () => {
    const engine = new EarningsEngine(client);

    // 1. Verify Client A (GIS-01) separation
    const clientARes = await engine.calculateMonthlyEarnings({ month: '2026-10', clientId: 'cli_gis_01' });
    expect(clientARes.results).toHaveLength(2);

    // 2. Verify Client B (AFS-02) separation
    const clientBRes = await engine.calculateMonthlyEarnings({ month: '2026-10', clientId: 'cli_afs_02' });
    expect(clientBRes.results).toHaveLength(3);

    // Combined 5 test employees
    const results = [...clientARes.results, ...clientBRes.results];
    expect(results).toHaveLength(5);

    // 1. EMP001 (Arun Kumar): 31/31 days, Other Allowance overridden to ₹2,000, Incentive ₹1,500
    const arun = results.find((r) => r.employeeCode === 'EMP001')!;
    expect(arun).toBeDefined();
    expect(arun.eligiblePaidDays).toBe(31);
    expect(arun.actualBasic).toBe(18000);
    expect(arun.actualDa).toBe(3600);
    expect(arun.actualHra).toBe(5400);
    expect(arun.actualOtherAllowance).toBe(2000); // overridden
    expect(arun.actualElWages).toBe(1200);
    expect(arun.totalActualEarnings).toBe(30200);

    // Pro-rata earned = 100%
    expect(arun.earnedBasic).toBe(18000);
    expect(arun.earnedDa).toBe(3600);
    expect(arun.earnedHra).toBe(5400);
    expect(arun.earnedOtherAllowance).toBe(2000);
    expect(arun.earnedElWages).toBe(1200);
    expect(arun.totalEarnedSalary).toBe(30200);

    // Additional earnings
    expect(arun.attendanceBonus).toBe(1000); // 100% attendance
    expect(arun.incentiveEarnings).toBe(1500); // approved monthly incentive
    expect(arun.bonus).toBe(1799); // 8.33% of (18000 + 3600) = 1799
    expect(arun.totalAdditionalEarnings).toBe(1000 + 1500 + 1799); // 4299
    expect(arun.totalEarnings).toBe(30200 + 4299); // 34,499

    // 2. EMP002 (Bala Murugan): 28/31 days, EL Wages adjusted to ₹1,800, Incentive ₹500
    const bala = results.find((r) => r.employeeCode === 'EMP002')!;
    expect(bala).toBeDefined();
    expect(bala.eligiblePaidDays).toBe(28);
    expect(bala.actualBasic).toBe(14000);
    expect(bala.actualElWages).toBe(1800); // adjusted
    expect(bala.earnedBasic).toBe(Math.round((14000 * 28) / 31)); // 12645
    expect(bala.earnedDa).toBe(Math.round((2800 * 28) / 31)); // 2529
    expect(bala.earnedHra).toBe(Math.round((4200 * 28) / 31)); // 3794
    expect(bala.earnedOtherAllowance).toBe(Math.round((1500 * 28) / 31)); // 1355
    expect(bala.earnedElWages).toBe(Math.round((1800 * 28) / 31)); // 1626
    expect(bala.attendanceBonus).toBe(0); // Absent/LWP -> 0 bonus
    expect(bala.incentiveEarnings).toBe(500);
    expect(bala.bonus).toBe(Math.round((bala.earnedBasic + bala.earnedDa) * 0.0833)); // 1264
    expect(bala.totalEarnings).toBe(bala.totalEarnedSalary + bala.totalAdditionalEarnings);

    // 3. EMP004 (Dinesh Raja): 30.5/31 days (1 half day)
    const dinesh = results.find((r) => r.employeeCode === 'EMP004')!;
    expect(dinesh).toBeDefined();
    expect(dinesh.eligiblePaidDays).toBe(30.5);
    expect(dinesh.earnedBasic).toBe(Math.round((15000 * 30.5) / 31)); // 14758
    expect(dinesh.incentiveEarnings).toBe(2000);
    expect(dinesh.attendanceBonus).toBe(0); // Half day disqualifies full attendance bonus
    expect(dinesh.totalEarnings).toBe(dinesh.totalEarnedSalary + dinesh.totalAdditionalEarnings);

    // Summary totals
    const totalEarningsAcrossAll = results.reduce((acc, r) => acc + r.totalEarnings, 0);
    expect(clientARes.summary.totalEarnings + clientBRes.summary.totalEarnings).toBe(totalEarningsAcrossAll);

    // Clean up mock test data
    const testEmpIds = "('emp_001', 'emp_002', 'emp_003', 'emp_004', 'emp_005')";
    await client.execute(`DELETE FROM salary_structures WHERE employee_id IN ${testEmpIds}`);
    await client.execute(`DELETE FROM daily_attendance WHERE employee_id IN ${testEmpIds}`);
    await client.execute(`DELETE FROM monthly_salary_inputs WHERE employee_id IN ${testEmpIds}`);
    await client.execute(`DELETE FROM employees WHERE id IN ${testEmpIds}`);
    await client.execute("DELETE FROM client_companies WHERE id IN ('cli_gis_01', 'cli_afs_02')");
  });
});
