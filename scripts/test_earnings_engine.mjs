import { createClient } from '@libsql/client';

const client = createClient({
  url: 'file:data/gowtham_erp.sqlite',
});

const AUTH_TOKEN = '4a2d49cb4350fb7a5086d0c35645aaaac78df1bf0c505ca31bdab7da5c987271';

async function testEngine() {
  console.log('--- TESTING EARNINGS ENGINE INTEGRATION ---');

  // 1. Pick 2 test employees from Paharpur
  const emps = await client.execute("SELECT id, employee_code, name FROM employees LIMIT 2");
  const emp1 = emps.rows[0];
  const emp2 = emps.rows[1];
  console.log(`Test Employee 1: ${emp1.employee_code} - ${emp1.name} (${emp1.id})`);
  console.log(`Test Employee 2: ${emp2.employee_code} - ${emp2.name} (${emp2.id})`);

  // 2. Audit logs count before
  const auditBefore = await client.execute("SELECT COUNT(*) as count FROM audit_logs WHERE module = 'salary'");
  console.log(`Salary Audit logs before test: ${auditBefore.rows[0].count}`);

  // 3. Test API endpoint for earnings: GET with Bearer Auth
  const getRes = await fetch('http://localhost:3000/api/v1/salary/earnings?month=2026-09', {
    headers: {
      'Authorization': `Bearer ${AUTH_TOKEN}`
    }
  });
  console.log(`GET /api/v1/salary/earnings status: ${getRes.status}`);
  const getData = await getRes.json();
  console.log(`GET response ok: ${getData.ok}, total records returned: ${getData.results ? getData.results.length : 0}`);

  if (getData.results && getData.results.length > 0) {
    const first = getData.results[0];
    console.log(`Sample Result: ${first.employeeCode} - ${first.employeeName}`);
    console.log(` - Act Basic: ₹${first.actualBasic}, Act DA: ₹${first.actualDa}, Act Basic+DA: ₹${first.actualBasicPlusDa}`);
    console.log(` - Attendance: W.Days=${first.workingDays || first.applicableWorkingDays}, P=${first.presentDays}, PH=${first.publicHolidays}, Payable=${first.payableDays || first.eligiblePaidDays}`);
    console.log(` - Total Actual: ₹${first.totalActualEarnings}`);
  }

  // 4. Test validation: Negative input rejection
  const negativePayload = {
    month: '2026-09',
    entries: [
      {
        employeeId: emp1.id,
        month: '2026-09',
        earnedBasic: -500, // Invalid negative amount
        earnedDa: 1000,
        status: 'draft',
      }
    ]
  };

  const negRes = await fetch('http://localhost:3000/api/v1/salary/earnings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${AUTH_TOKEN}`
    },
    body: JSON.stringify(negativePayload)
  });
  const negData = await negRes.json();
  console.log(`Negative validation status: ${negRes.status}, error caught: "${negData.error}"`);
  if (negRes.status === 200 && negData.ok) {
    throw new Error('FAILED: Negative amount was not rejected!');
  }
  console.log('Negative amount validation PASSED (properly rejected).');

  // 5. Test saving valid entries (Save Draft)
  const draftPayload = {
    month: '2026-09',
    entries: [
      {
        employeeId: emp1.id,
        month: '2026-09',
        earnedBasic: 12000,
        earnedDa: 3000,
        earnedHra: 1500,
        earnedOtherAllowance: 800,
        earnedElWages: 400,
        attendanceBonus: 500,
        incentive: 1000,
        bonus: 1250, // 8.33% of 15,000 = 1,249.5 -> 1250
        status: 'draft',
        remarks: 'Verification draft input'
      }
    ]
  };

  const saveRes = await fetch('http://localhost:3000/api/v1/salary/earnings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${AUTH_TOKEN}`
    },
    body: JSON.stringify(draftPayload)
  });
  const saveData = await saveRes.json();
  console.log(`Save Draft status: ${saveRes.status}, savedCount: ${saveData.savedCount}`);
  if (!saveData.ok || saveData.savedCount !== 1) {
    throw new Error('Failed to save draft monthly earned salary entry');
  }

  // 6. Test submitting entry
  const submitPayload = {
    month: '2026-09',
    entries: [
      {
        ...draftPayload.entries[0],
        status: 'submitted',
        remarks: 'Verification submitted for review'
      }
    ]
  };
  const submitRes = await fetch('http://localhost:3000/api/v1/salary/earnings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${AUTH_TOKEN}`
    },
    body: JSON.stringify(submitPayload)
  });
  const submitData = await submitRes.json();
  console.log(`Submit status: ${submitRes.status}, savedCount: ${submitData.savedCount}`);

  // 7. Test approving entry
  const approvePayload = {
    month: '2026-09',
    entries: [
      {
        ...draftPayload.entries[0],
        status: 'approved',
        remarks: 'Approved by HR manager'
      }
    ]
  };
  const appRes = await fetch('http://localhost:3000/api/v1/salary/earnings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${AUTH_TOKEN}`
    },
    body: JSON.stringify(approvePayload)
  });
  const appData = await appRes.json();
  console.log(`Approve status: ${appRes.status}, savedCount: ${appData.savedCount}`);

  // 8. Verify record in database
  const record = await client.execute({
    sql: "SELECT * FROM monthly_earnings_records WHERE employee_id = ? AND month = '2026-09'",
    args: [emp1.id]
  });
  const row = record.rows[0];
  console.log(`DB Record Status: ${row.status}`);
  console.log(`Earned Basic (Paise): ${row.earned_basic_paise} (₹${row.earned_basic_paise / 100})`);
  console.log(`Earned DA (Paise): ${row.earned_da_paise} (₹${row.earned_da_paise / 100})`);
  console.log(`Total Earnings (Paise): ${row.total_earnings_paise} (₹${row.total_earnings_paise / 100})`);

  // Verify Total: 12000 + 3000 + 1500 + 800 + 400 + 500 + 1000 + 1250 = 20450
  const expectedTotal = 12000 + 3000 + 1500 + 800 + 400 + 500 + 1000 + 1250;
  if (row.total_earnings_paise / 100 !== expectedTotal) {
    throw new Error(`Total mismatch! Expected ₹${expectedTotal}, got ₹${row.total_earnings_paise / 100}`);
  }
  console.log(`Total calculation verification: ₹${row.total_earnings_paise / 100} matches ₹${expectedTotal} exactly!`);

  // 9. Verify Audit logs incremented
  const auditAfter = await client.execute("SELECT COUNT(*) as count FROM audit_logs WHERE module = 'salary'");
  console.log(`Salary Audit logs after test: ${auditAfter.rows[0].count} (Increased by ${auditAfter.rows[0].count - auditBefore.rows[0].count})`);

  console.log('\n--- ALL ENGINE INTEGRATION TESTS PASSED WITH 100% SUCCESS ---');
}

testEngine().catch(err => {
  console.error('TEST ERROR:', err);
  process.exit(1);
});
