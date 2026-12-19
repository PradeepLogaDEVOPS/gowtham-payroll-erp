const AUTH_TOKEN = '4a2d49cb4350fb7a5086d0c35645aaaac78df1bf0c505ca31bdab7da5c987271';

async function testApi() {
  console.log('Testing GET /api/v1/salary/earnings?month=2026-09 ...');
  const res = await fetch('http://localhost:3000/api/v1/salary/earnings?month=2026-09', {
    headers: {
      'Authorization': `Bearer ${AUTH_TOKEN}`
    }
  });

  const data = await res.json();
  console.log('Response ok:', data.ok, 'Count:', data.results?.length);

  if (data.results && data.results.length > 0) {
    console.log('\nSample First 10 Employees Attendance from API:');
    for (const r of data.results.slice(0, 10)) {
      console.log(`[${r.employeeCode}] ${r.employeeName}: WorkingDays=${r.workingDays}, P=${r.presentDays}, PH=${r.publicHolidays}, PayableDays=${r.payableDays}, OT=${r.otHours}h`);
    }

    let sumP = 0;
    let sumPH = 0;
    let sumPayable = 0;
    let sumWD = 0;
    let sumOT = 0;

    for (const r of data.results) {
      sumP += r.presentDays || 0;
      sumPH += r.publicHolidays || 0;
      sumPayable += r.payableDays || 0;
      sumWD += r.workingDays || 0;
      sumOT += r.otHours || 0;
    }

    console.log('\nTotal Aggregates Across 156 Employees from API:');
    console.log(`Total Present (P): ${sumP}`);
    console.log(`Total Public Holidays (PH): ${sumPH}`);
    console.log(`Total Payable Days: ${sumPayable}`);
    console.log(`Total Working Days: ${sumWD}`);
    console.log(`Total OT Hours: ${sumOT}`);
  }
}

testApi().catch(console.error);
