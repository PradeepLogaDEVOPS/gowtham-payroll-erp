import { AttendanceRepository } from '../lib/db/repositories/attendanceRepository.js';
import { getDatabaseClient } from '../lib/db/sqlite.js';

async function main() {
  const repo = new AttendanceRepository();
  const summary10 = await repo.getComprehensiveMonthlySummary({ month: '2026-10' });
  console.log(`October 2026 summary count: ${summary10.length}`);
  if (summary10.length > 0) {
    console.log('Sample October 2026 attendance:', {
      emp: summary10[0].employeeCode,
      name: summary10[0].employeeName,
      calendarDays: summary10[0].totalCalendarDays,
      workingDays: summary10[0].totalWorkingDays,
      presentDays: summary10[0].presentDays,
      publicHolidays: summary10[0].publicHolidays,
      payableDays: summary10[0].totalPayableDays,
      otHours: summary10[0].totalApprovedOtHours,
    });
  }

  const summary09 = await repo.getComprehensiveMonthlySummary({ month: '2026-09' });
  console.log(`September 2026 summary count: ${summary09.length}`);
  if (summary09.length > 0) {
    console.log('Sample September 2026 attendance:', {
      emp: summary09[0].employeeCode,
      name: summary09[0].employeeName,
      calendarDays: summary09[0].totalCalendarDays,
      workingDays: summary09[0].totalWorkingDays,
      presentDays: summary09[0].presentDays,
      publicHolidays: summary09[0].publicHolidays,
      payableDays: summary09[0].totalPayableDays,
      otHours: summary09[0].totalApprovedOtHours,
    });
  }
}

main().catch(console.error);
