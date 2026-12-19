import { createClient } from '@libsql/client';
import { AttendanceRepository } from './lib/db/repositories/attendanceRepository.js';

const client = createClient({
  url: 'file:data/gowtham_erp.sqlite',
});

async function testRepo() {
  const repo = new AttendanceRepository(client);
  const summary = await repo.getComprehensiveMonthlySummary({
    month: '2026-09',
  });

  console.log(`Summary length: ${summary.length}`);

  let totalP = 0;
  let totalPH = 0;
  let totalWO = 0;
  let totalA = 0;
  let totalHD = 0;
  let totalPayable = 0;
  let totalWD = 0;
  let totalOT = 0;

  for (const s of summary) {
    totalP += s.presentDays;
    totalPH += (s.publicHolidays || 0);
    totalWO += s.weeklyOffs;
    totalA += s.absentDays;
    totalHD += s.halfDays;
    totalPayable += s.totalPayableDays;
    totalWD += s.totalWorkingDays;
    totalOT += (s.totalApprovedOtHours || 0);
  }

  console.log('\nAggregates across all 156 employees for 2026-09:');
  console.log(` - Present Days (P): ${totalP} (Expected: 3068)`);
  console.log(` - Public Holidays (PH): ${totalPH} (Expected: 147)`);
  console.log(` - Weekly Offs (WO): ${totalWO} (Expected: 585)`);
  console.log(` - Absent Days (A): ${totalA} (Expected: 575)`);
  console.log(` - Half Days (HD): ${totalHD} (Expected: 0)`);
  console.log(` - Calculated Payable Days: ${totalPayable} (Expected: 3215)`);
  console.log(` - Working Days: ${totalWD} (Expected: 3215)`);
  console.log(` - Approved OT Hours: ${totalOT}`);

  console.log('\nSample First 5 Employees:');
  for (const s of summary.slice(0, 5)) {
    console.log(`• [${s.employeeCode}] ${s.employeeName}: P=${s.presentDays}, PH=${s.publicHolidays||0}, A=${s.absentDays}, WO=${s.weeklyOffs}, HD=${s.halfDays} -> PayDays=${s.totalPayableDays}, W.Days=${s.totalWorkingDays}, OT=${s.totalApprovedOtHours}h`);
  }
}

testRepo().catch(console.error);
