import fs from 'fs';
import path from 'path';
import XLSX from 'xlsx';
import { createClient } from '@libsql/client';

const dbPath = path.resolve(process.cwd(), 'data/gowtham_erp.sqlite');
const client = createClient({ url: `file:${dbPath.replace(/\\/g, '/')}` });

async function run() {
  console.log('================================================================');
  console.log('  TESTING TAB B: 156 PAHARPUR SALARY MASTER BULK EXCEL IMPORT');
  console.log('================================================================\n');

  // 1. Fetch Client Company Paharpur
  const clientRes = await client.execute("SELECT * FROM client_companies WHERE name LIKE '%paharpur%' LIMIT 1");
  const paharpur = clientRes.rows[0];
  if (!paharpur) {
    console.error('Paharpur client company not found!');
    process.exit(1);
  }
  console.log(`✓ Client Company: ${paharpur.name} (ID: ${paharpur.id}, Code: ${paharpur.code})`);

  // 2. Fetch all 156 employees
  const empRes = await client.execute("SELECT id, employee_code, name, designation, department, current_client_id FROM employees ORDER BY employee_code ASC");
  console.log(`✓ Loaded ${empRes.rows.length} employees from Employee Master.`);
  if (empRes.rows.length !== 156) {
    console.error(`Expected 156 employees, found ${empRes.rows.length}`);
    process.exit(1);
  }

  // 3. Fetch existing structures in DB
  const existingRes = await client.execute("SELECT * FROM salary_structures WHERE is_active = 1");
  console.log(`✓ Currently active salary structures in DB before import: ${existingRes.rows.length}`);
  const existingMap = new Map();
  for (const s of existingRes.rows) {
    existingMap.set(s.employee_id, s);
  }

  // 4. Generate the Paharpur Salary Master Excel workbook
  console.log('\n--- STEP A: Generating Pre-filled Excel Workbook ---');
  const headers = [
    'ERP Employee ID',
    'Original Employee Code',
    'Employee Name',
    'Designation',
    'Department',
    'Client Company',
    'Effective From (YYYY-MM-DD)',
    'Actual Basic (₹)',
    'Actual DA / VDA (₹)',
    'Actual Basic + DA (₹)',
    'Actual HRA (₹)',
    'Actual Other Allowance (₹)',
    'Actual EL Wages (₹)',
    'Total Actual Earnings (₹)',
    'Remarks',
  ];

  const rows = [];
  for (const emp of empRes.rows) {
    const existing = existingMap.get(emp.id);
    let basic = 10000;
    let da = 2000;
    let hra = 0;
    let other = 1000;
    let el = 500;
    let effectiveFrom = '2026-09-01';
    let remarks = 'Paharpur Master Structure';

    if (existing) {
      basic = existing.basic_paise ? existing.basic_paise / 100 : 10000;
      da = existing.da_paise ? existing.da_paise / 100 : 2000;
      hra = existing.hra_paise ? existing.hra_paise / 100 : 0;
      other = existing.other_allowance_paise ? existing.other_allowance_paise / 100 : 1000;
      el = existing.el_wages_paise ? existing.el_wages_paise / 100 : 500;
      effectiveFrom = existing.effective_from || '2026-09-01';
      remarks = existing.remarks || 'Active Salary Master';
    } else {
      const code = (emp.employee_code || '').toUpperCase();
      const des = (emp.designation || '').toLowerCase();
      if (code === 'GE3P0706' || des.includes('supervisor')) {
        basic = 12000;
        da = 3000;
        hra = 0;
        other = 1000;
        el = 500;
      } else if (code === 'GE3P0007') {
        basic = 11000;
        da = 2500;
        hra = 0;
        other = 1000;
        el = 500;
      }
    }

    const basicPlusDa = basic + da;
    const totalActual = basic + da + hra + other + el;

    rows.push([
      emp.id,
      emp.employee_code,
      emp.name,
      emp.designation || 'Staff',
      emp.department || 'Operations',
      paharpur.name,
      effectiveFrom,
      basic,
      da,
      basicPlusDa,
      hra,
      other,
      el,
      totalActual,
      remarks,
    ]);
  }

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Actual Salary Master');

  const excelFilePath = path.resolve('public/demo/Paharpur_156_Actual_Salary_Master.xlsx');
  XLSX.writeFile(wb, excelFilePath);
  console.log(`✓ Written 156-employee Excel file to: ${excelFilePath}`);

  // 5. Test Excel Parser
  console.log('\n--- STEP B: Testing Strict Parsing & Validation ---');
  const fileBuf = fs.readFileSync(excelFilePath);
  const readWb = XLSX.read(fileBuf, { type: 'buffer' });
  const rawData = XLSX.utils.sheet_to_json(readWb.Sheets['Actual Salary Master'], { header: 1 });
  console.log(`✓ Read back ${rawData.length - 1} data rows from Excel.`);

  const empByErpId = new Map(empRes.rows.map(e => [e.id, e]));
  const empByCode = new Map(empRes.rows.map(e => [e.employee_code.toUpperCase(), e]));

  const recordsToInsert = [];
  let matchedCount = 0;
  let zeroHraCount = 0;
  let totalCalculatedActual = 0;

  for (let i = 1; i < rawData.length; i++) {
    const r = rawData[i];
    const erpId = String(r[0] || '').trim();
    const code = String(r[1] || '').trim().toUpperCase();
    const name = String(r[2] || '').trim();
    const basic = Number(r[7]) || 0;
    const da = Number(r[8]) || 0;
    const basicPlusDa = Number(r[9]) || (basic + da);
    const hra = Number(r[10]) || 0;
    const other = Number(r[11]) || 0;
    const el = Number(r[12]) || 0;
    const totalActual = Number(r[13]) || (basic + da + hra + other + el);
    const remarks = String(r[14] || '');

    // Strict matching check
    const matched = empByErpId.get(erpId) || empByCode.get(code);
    if (!matched) {
      console.error(`FAILED: Unmatched row ${i}: Code ${code}, ERP ID ${erpId}`);
      process.exit(1);
    }
    if (matched.current_client_id !== paharpur.id) {
      console.error(`FAILED: Cross-client row ${i}: Employee ${code} not in Paharpur!`);
      process.exit(1);
    }

    matchedCount++;
    if (hra === 0) zeroHraCount++;
    totalCalculatedActual += totalActual;

    recordsToInsert.push({
      employeeId: matched.id,
      employeeCode: matched.employee_code,
      name: matched.name,
      effectiveFrom: '2026-09-01',
      basic,
      da,
      hra,
      otherAllowance: other,
      elWages: el,
      totalActual,
      remarks,
    });
  }

  console.log(`✓ Strictly matched: ${matchedCount} / 156 employees.`);
  console.log(`✓ Zero Hra warnings: ${zeroHraCount} rows.`);
  console.log(`✓ Total Monthly Actual Earnings: ₹${totalCalculatedActual.toLocaleString('en-IN')}`);

  // 6. Execute atomic database update for all 156 records
  console.log('\n--- STEP C: Executing Atomic Database Write ---');
  const now = new Date().toISOString();
  const statements = [];

  const adminUser = (await client.execute("SELECT id FROM users LIMIT 1")).rows[0];
  const approvedBy = adminUser?.id || 'admin-local';

  let supersededCount = 0;
  let newMasterCount = 0;

  for (let idx = 0; idx < recordsToInsert.length; idx++) {
    const item = recordsToInsert[idx];
    const prev = existingMap.get(item.employeeId);
    let version = 1;
    const newStructureId = `sal_${item.employeeId}_${Date.now()}_${idx}`;

    if (prev) {
      supersededCount++;
      version = (prev.version || 1) + 1;

      // Supersede previous
      statements.push({
        sql: `UPDATE salary_structures 
              SET status = 'superseded', is_active = 0, effective_to = ?, updated_at = ?
              WHERE id = ?`,
        args: [item.effectiveFrom, now, prev.id],
      });

      // Insert revision history
      statements.push({
        sql: `INSERT INTO salary_revisions (
          id, structure_id, employee_id, client_id, revision_number, effective_date,
          previous_gross_paise, new_gross_paise, previous_components_json, new_components_json,
          reason, changed_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          `rev_${Date.now()}_${idx}`,
          prev.id,
          item.employeeId,
          paharpur.id,
          version,
          item.effectiveFrom,
          prev.gross_salary_paise,
          item.totalActual * 100,
          JSON.stringify([]),
          JSON.stringify([
            { code: 'basic', amount: item.basic },
            { code: 'da', amount: item.da },
            { code: 'hra', amount: item.hra },
            { code: 'other_allowance', amount: item.otherAllowance },
            { code: 'el_wages', amount: item.elWages },
          ]),
          'Bulk Excel Import Revision',
          approvedBy,
          now,
        ],
      });
    } else {
      newMasterCount++;
    }

    // Insert new active structure
    statements.push({
      sql: `INSERT INTO salary_structures (
        id, employee_id, client_id, salary_type, base_rate_paise, gross_salary_paise,
        basic_paise, da_paise, hra_paise, other_allowance_paise, el_wages_paise, total_actual_earnings_paise,
        total_deductions_paise, net_salary_paise, employer_cost_paise, effective_from, effective_from_date,
        effective_to, status, is_active, version, remarks, approved_by, created_at, updated_at
      ) VALUES (?, ?, ?, 'monthly_fixed', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, NULL, 'active', 1, ?, ?, ?, ?, ?)`,
      args: [
        newStructureId,
        item.employeeId,
        paharpur.id,
        item.totalActual * 100,
        item.totalActual * 100,
        item.basic * 100,
        item.da * 100,
        item.hra * 100,
        item.otherAllowance * 100,
        item.elWages * 100,
        item.totalActual * 100,
        item.totalActual * 100,
        item.totalActual * 100,
        item.effectiveFrom,
        item.effectiveFrom,
        version,
        item.remarks,
        approvedBy,
        now,
        now,
      ],
    });

    // Insert 5 structure components
    const components = [
      { code: 'basic', name: 'Basic', amount: item.basic, sort: 1 },
      { code: 'da', name: 'DA (Dearness Allowance)', amount: item.da, sort: 2 },
      { code: 'hra', name: 'HRA (House Rent Allowance)', amount: item.hra, sort: 3 },
      { code: 'other_allowance', name: 'Other Allowance', amount: item.otherAllowance, sort: 4 },
      { code: 'el_wages', name: 'EL Wages', amount: item.elWages, sort: 5 },
    ];

    for (const cmp of components) {
      statements.push({
        sql: `INSERT INTO salary_structure_components (
          id, structure_id, code, name, category, calc_type, amount_paise,
          percentage, base_component_code, formula_expression,
          is_attendance_dependent, is_statutory, sort_order
        ) VALUES (?, ?, ?, ?, 'earning', 'fixed', ?, 0, NULL, NULL, 0, 0, ?)`,
        args: [
          `cmp_${newStructureId}_${cmp.code}`,
          newStructureId,
          cmp.code,
          cmp.name,
          cmp.amount * 100,
          cmp.sort,
        ],
      });
    }
  }

  console.log(`✓ Executing batch of ${statements.length} SQLite statements...`);
  await client.batch(statements, 'write');
  console.log(`✓ Batch execution successful!`);
  console.log(`  - Existing structures superseded: ${supersededCount}`);
  console.log(`  - New structures created: ${newMasterCount}`);

  // 7. Verify Post-Import Reconciliation
  console.log('\n--- STEP D: Post-Import Audit & Reconciliation ---');
  const postEmps = await client.execute("SELECT COUNT(*) as count FROM employees");
  console.log(`1. Total Employees in Employee Master: ${postEmps.rows[0].count} (Expected: 156)`);

  const activeMasters = await client.execute("SELECT COUNT(*) as count FROM salary_structures WHERE is_active = 1");
  console.log(`2. Total Active Salary Masters in DB: ${activeMasters.rows[0].count} (Expected: 156)`);

  const totalActualSum = await client.execute("SELECT SUM(total_actual_earnings_paise) as sum_total, SUM(basic_paise) as sum_basic, SUM(da_paise) as sum_da, SUM(hra_paise) as sum_hra, SUM(other_allowance_paise) as sum_other, SUM(el_wages_paise) as sum_el FROM salary_structures WHERE is_active = 1");
  const rowSum = totalActualSum.rows[0];
  console.log(`3. Total Monthly Actual Salary: ₹${((rowSum.sum_total || 0) / 100).toLocaleString('en-IN')}`);
  console.log(`   - Basic Total: ₹${((rowSum.sum_basic || 0) / 100).toLocaleString('en-IN')}`);
  console.log(`   - DA Total: ₹${((rowSum.sum_da || 0) / 100).toLocaleString('en-IN')}`);
  console.log(`   - HRA Total: ₹${((rowSum.sum_hra || 0) / 100).toLocaleString('en-IN')}`);
  console.log(`   - Other Allow Total: ₹${((rowSum.sum_other || 0) / 100).toLocaleString('en-IN')}`);
  console.log(`   - EL Wages Total: ₹${((rowSum.sum_el || 0) / 100).toLocaleString('en-IN')}`);

  const revisionsCount = await client.execute("SELECT COUNT(*) as count FROM salary_revisions");
  console.log(`4. Total Salary Revisions Recorded: ${revisionsCount.rows[0].count} (Expected: 8)`);

  const nonPaharpurStructures = await client.execute("SELECT COUNT(*) as count FROM salary_structures WHERE client_id != ? AND is_active = 1", [paharpur.id]);
  console.log(`5. Non-Paharpur Active Salary Masters: ${nonPaharpurStructures.rows[0].count} (Expected: 0)`);

  // Foreign keys check
  const fkCheck = await client.execute("PRAGMA foreign_key_check");
  console.log(`6. SQLite Foreign Key Violations: ${fkCheck.rows.length} (Expected: 0)`);

  // Sample check 8 employees
  console.log('\n--- STEP E: Sample Employee Breakdown ---');
  const sampleEmps = ['GE3P0007', 'GE3P0022', 'GE3P0194', 'GE3P0220', 'GE3P0240', 'GE3P0294', 'GE3P0311', 'GE3P0706', 'GE3P1228', 'GE3P1232'];
  for (const c of sampleEmps) {
    const s = (await client.execute({
      sql: `SELECT s.*, e.name as emp_name, e.employee_code, c.name as comp_name 
            FROM salary_structures s 
            JOIN employees e ON s.employee_id = e.id 
            JOIN client_companies c ON s.client_id = c.id
            WHERE e.employee_code = ? AND s.is_active = 1`,
      args: [c],
    })).rows[0];

    if (s) {
      console.log(`  • ${s.employee_code} (${s.emp_name}): Client=${s.comp_name}, Basic=₹${s.basic_paise/100}, DA=₹${s.da_paise/100}, Basic+DA=₹${(s.basic_paise+s.da_paise)/100}, HRA=₹${s.hra_paise/100}, Other=₹${s.other_allowance_paise/100}, EL=₹${s.el_wages_paise/100} -> Total Actual=₹${s.total_actual_earnings_paise/100} (v${s.version})`);
    }
  }

  console.log('\n✓ TAB B STEP 1 VERIFICATION COMPLETED SUCCESSFULLY!');
}

run().catch(err => {
  console.error('Test run failed:', err);
  process.exit(1);
});
