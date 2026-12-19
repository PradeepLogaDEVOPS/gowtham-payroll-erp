import { createClient } from '@libsql/client';
import path from 'path';

const dbPath = path.resolve(process.cwd(), 'data/gowtham_erp.sqlite');
const client = createClient({
  url: `file:${dbPath.replace(/\\/g, '/')}`,
});

async function run() {
  const now = new Date().toISOString();

  // 1. Ensure Client Companies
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

  // 3. Ensure Master Salary Structures in salary_structures
  // EMP001 matching exact user prompt: Basic 8000, DA 4000, HRA 2000, Other 1500, EL 500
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
        `sal_${s.empId}_master`,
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

  // 4. Seed Attendance for September 2026 (30 Days) as reference
  for (let day = 1; day <= 30; day++) {
    const dateStr = `2026-09-${String(day).padStart(2, '0')}`;
    const dayOfWeek = new Date(2026, 8, day).getDay();
    const status = dayOfWeek === 0 ? 'WO' : 'P';

    for (const e of emps) {
      await client.execute({
        sql: `INSERT OR REPLACE INTO daily_attendance (
          id, employee_id, client_id, date, status, in_time, out_time, is_next_day,
          working_hours, ot_hours, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, '09:00', '18:00', 0, 8.0, 0, ?, ?)`,
        args: [`att_${e.id}_${dateStr}`, e.id, e.clientId, dateStr, status, now, now],
      });
    }
  }

  // 5. Seed September 2026 Monthly Earned Entries (exact user example)
  const sepEarnedEntries = [
    {
      employeeId: 'emp_001',
      clientId: clientA.id,
      actual: { basic: 8000, da: 4000, hra: 2000, other: 1500, el: 500, total: 16000 },
      earned: { basic: 7500, da: 3800, hra: 2000, other: 1800, el: 300 },
      additional: { attBonus: 1000, incentive: 1500, bonus: 500 },
      status: 'submitted',
      remarks: 'September 2026 Verified Payout (Arun Kumar sample)',
    },
    {
      employeeId: 'emp_002',
      clientId: clientA.id,
      actual: { basic: 14000, da: 2800, hra: 4200, other: 1500, el: 1000, total: 23500 },
      earned: { basic: 12600, da: 2500, hra: 3800, other: 1350, el: 900 },
      additional: { attBonus: 0, incentive: 500, bonus: 1000 },
      status: 'draft',
      remarks: 'Draft entry for Bala Murugan',
    },
    {
      employeeId: 'emp_003',
      clientId: clientB.id,
      actual: { basic: 16000, da: 3200, hra: 4800, other: 1200, el: 1100, total: 26300 },
      earned: { basic: 16000, da: 3200, hra: 4800, other: 1200, el: 1100 },
      additional: { attBonus: 1000, incentive: 0, bonus: 1500 },
      status: 'submitted',
      remarks: 'Full month earned payout',
    },
    {
      employeeId: 'emp_004',
      clientId: clientB.id,
      actual: { basic: 15000, da: 3000, hra: 4500, other: 1800, el: 900, total: 25200 },
      earned: { basic: 14500, da: 2900, hra: 4350, other: 1700, el: 850 },
      additional: { attBonus: 0, incentive: 2000, bonus: 1200 },
      status: 'submitted',
      remarks: 'Submitted with safety incentive',
    },
    {
      employeeId: 'emp_005',
      clientId: clientB.id,
      actual: { basic: 15000, da: 3000, hra: 4500, other: 2000, el: 1300, total: 25800 },
      earned: { basic: 15000, da: 3000, hra: 4500, other: 2000, el: 1300 },
      additional: { attBonus: 1000, incentive: 1200, bonus: 1400 },
      status: 'draft',
      remarks: 'Draft pending final review',
    },
  ];

  for (const item of sepEarnedEntries) {
    const totalEarnedSalary =
      item.earned.basic + item.earned.da + item.earned.hra + item.earned.other + item.earned.el;
    const totalAdditional =
      item.additional.attBonus + item.additional.incentive + item.additional.bonus;
    const totalEarnings = totalEarnedSalary + totalAdditional;

    await client.execute({
      sql: `INSERT OR REPLACE INTO monthly_earnings_records (
        id, month, employee_id, client_id, actual_basic_paise, actual_da_paise,
        actual_hra_paise, actual_other_allowance_paise, actual_el_wages_paise,
        total_actual_earnings_paise, applicable_working_days, eligible_paid_days,
        earned_basic_paise, earned_da_paise, earned_hra_paise, earned_other_allowance_paise,
        earned_el_wages_paise, attendance_bonus_paise, incentive_paise, bonus_paise,
        total_earnings_paise, status, remarks, created_by, created_at, updated_at
      ) VALUES (?, '2026-09', ?, ?, ?, ?, ?, ?, ?, ?, 30, 30, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'admin-local', ?, ?)`,
      args: [
        `mer_2026-09_${item.employeeId}`,
        item.employeeId,
        item.clientId,
        item.actual.basic * 100,
        item.actual.da * 100,
        item.actual.hra * 100,
        item.actual.other * 100,
        item.actual.el * 100,
        item.actual.total * 100,
        item.earned.basic * 100,
        item.earned.da * 100,
        item.earned.hra * 100,
        item.earned.other * 100,
        item.earned.el * 100,
        item.additional.attBonus * 100,
        item.additional.incentive * 100,
        item.additional.bonus * 100,
        totalEarnings * 100,
        item.status,
        item.remarks,
        now,
        now,
      ],
    });
  }

  console.log('Seeded September 2026 manual earned sample successfully!');
}

run();
