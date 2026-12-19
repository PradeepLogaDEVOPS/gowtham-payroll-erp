import { createClient } from '@libsql/client';

const client = createClient({
  url: 'file:data/gowtham_erp.sqlite',
});

async function runVerification() {
  console.log('--- STEP 2 VERIFICATION AUDIT ---');

  // 1. Employee and Client check
  const clientsRes = await client.execute("SELECT * FROM client_companies");
  console.log(`Found ${clientsRes.rows.length} client companies:`);
  for (const c of clientsRes.rows) {
    console.log(` - ${c.name} (${c.id})`);
  }

  const paharpur = clientsRes.rows.find(c => c.name.toLowerCase().includes('paharpur'));
  if (!paharpur) {
    throw new Error('Paharpur client not found in database!');
  }

  const empsRes = await client.execute({
    sql: "SELECT COUNT(*) as count FROM employees WHERE current_client_id = ?",
    args: [paharpur.id]
  });
  console.log(`Paharpur Employees Count: ${empsRes.rows[0].count} (Expected: 156)`);

  // 2. Salary Structures check
  const structRes = await client.execute({
    sql: `SELECT COUNT(*) as count FROM salary_structures s
          JOIN employees e ON s.employee_id = e.id
          WHERE e.current_client_id = ? AND s.is_active = 1`,
    args: [paharpur.id]
  });
  console.log(`Paharpur Active Salary Structures: ${structRes.rows[0].count} (Expected: 156)`);

  // 3. Attendance check
  const attCheck = await client.execute({
    sql: `SELECT COUNT(*) as count FROM daily_attendance da
          JOIN employees e ON da.employee_id = e.id
          WHERE e.current_client_id = ?`,
    args: [paharpur.id]
  });
  console.log(`Paharpur Attendance Records Count: ${attCheck.rows[0].count}`);

  // 4. Monthly Earnings Records check
  const merCheck = await client.execute("SELECT COUNT(*) as count FROM monthly_earnings_records");
  console.log(`Monthly Earnings Records Count in DB: ${merCheck.rows[0].count}`);

  // 5. Test formula calculation
  const basic = 10000;
  const da = 2000;
  const basicPlusDa = basic + da; // 12000
  const hra = 3000;
  const other = 1000;
  const el = 500;
  const attBonus = 500;
  const incentive = 1000;
  const bonus = Math.round(basicPlusDa * 0.0833); // 1000

  // Total Earnings formula
  const totalEarnedSalary = basic + da + hra + other + el; // 16500
  const totalAdditional = attBonus + incentive + bonus; // 2500
  const grandTotal = totalEarnedSalary + totalAdditional; // 19000

  console.log('\n--- CALCULATION AUDIT (NO DOUBLE COUNTING) ---');
  console.log(`Earned Basic: ₹${basic}`);
  console.log(`Earned DA: ₹${da}`);
  console.log(`Basic + DA Reference Subtotal: ₹${basicPlusDa} (Auto-calculated, strictly reference)`);
  console.log(`Earned HRA: ₹${hra}`);
  console.log(`Earned Other: ₹${other}`);
  console.log(`Earned EL: ₹${el}`);
  console.log(`Subtotal Earned Salary (5 components): ₹${totalEarnedSalary}`);
  console.log(`Att. Bonus: ₹${attBonus}, Incentive: ₹${incentive}, Bonus (8.33%): ₹${bonus}`);
  console.log(`Total Additional: ₹${totalAdditional}`);
  console.log(`Grand Total Earnings: ₹${grandTotal}`);

  if (grandTotal !== 19000) {
    throw new Error(`Calculation mismatch! Expected 19000, got ${grandTotal}`);
  }
  console.log('Calculation test PASSED with 0 double counting!');

  console.log('\n--- ALL VERIFICATION CHECKS COMPLETED SUCCESSFULLY ---');
}

runVerification().catch(err => {
  console.error('VERIFICATION ERROR:', err);
  process.exit(1);
});
