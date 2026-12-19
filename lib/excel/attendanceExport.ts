import type {
  DailyAttendanceRecord,
  MonthlyEmployeeAttendance,
  CompanyAttendanceSummary,
} from '@/lib/types/domain';
import {
  ATTENDANCE_STATUSES,
  calculatePresentDays,
  calculatePayableDays,
  calculateTotalWorkingDays,
} from '@/lib/attendance/calculations';
import { calculateMonthCalendarMetrics } from '@/lib/attendance/workCalendarHelper';

/**
 * 1. Export Daily Attendance to Excel
 */
export async function exportDailyAttendanceExcel(
  records: DailyAttendanceRecord[],
  date: string,
  clientNameFilter = 'All Companies'
): Promise<Blob> {
  const XLSX = await import('xlsx');

  const headers = [
    'Sl No',
    'Employee ID',
    'Old Code',
    'Employee Name',
    'Company Name',
    'Department',
    'Designation',
    'Attendance Date',
    'Attendance Status',
    'Status Description',
    'In Time',
    'Out Time',
    'Working Hours',
    'OT Hours',
    'Remarks',
  ];

  const rows = records.map((r, idx) => [
    idx + 1,
    r.employeeCode,
    r.oldCode || '',
    r.employeeName,
    r.companyName,
    r.department || '',
    r.designation || '',
    r.date,
    r.status,
    ATTENDANCE_STATUSES[r.status]?.label || r.status,
    r.inTime || '-',
    r.outTime || '-',
    r.workingHours,
    r.otHours,
    r.remarks || '',
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = [
    { wch: 8 },
    { wch: 15 },
    { wch: 12 },
    { wch: 22 },
    { wch: 32 },
    { wch: 18 },
    { wch: 20 },
    { wch: 15 },
    { wch: 12 },
    { wch: 18 },
    { wch: 10 },
    { wch: 10 },
    { wch: 14 },
    { wch: 10 },
    { wch: 25 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `Daily_${date}`);

  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/**
 * 2. Export Weekly Attendance to Excel (7-day window)
 */
export async function exportWeeklyAttendanceExcel(
  records: DailyAttendanceRecord[],
  startDate: string,
  endDate: string,
  clientNameFilter = 'All Companies'
): Promise<Blob> {
  const XLSX = await import('xlsx');

  const headers = [
    'Sl No',
    'Employee ID',
    'Old Code',
    'Employee Name',
    'Company Name',
    'Department',
    'Designation',
    'Attendance Date',
    'Attendance Status',
    'In Time',
    'Out Time',
    'Working Hours',
    'OT Hours',
    'Remarks',
  ];

  const rows = records.map((r, idx) => [
    idx + 1,
    r.employeeCode,
    r.oldCode || '',
    r.employeeName,
    r.companyName,
    r.department || '',
    r.designation || '',
    r.date,
    r.status,
    r.inTime || '-',
    r.outTime || '-',
    r.workingHours,
    r.otHours,
    r.remarks || '',
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = [
    { wch: 8 },
    { wch: 15 },
    { wch: 12 },
    { wch: 22 },
    { wch: 30 },
    { wch: 18 },
    { wch: 18 },
    { wch: 15 },
    { wch: 12 },
    { wch: 10 },
    { wch: 10 },
    { wch: 14 },
    { wch: 10 },
    { wch: 25 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `Weekly_${startDate}_to_${endDate}`);

  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/**
 * 3. Export Individual Employee Attendance History to Excel
 */
export async function exportIndividualEmployeeAttendanceExcel(
  employee: { employeeCode: string; name: string; currentClientName?: string; department?: string; designation?: string },
  records: DailyAttendanceRecord[],
  period: string
): Promise<Blob> {
  const XLSX = await import('xlsx');

  let purePresentDays = 0, compensatoryOffs = 0, casualLeaves = 0, absentDays = 0, halfDays = 0, leaveDays = 0, weeklyOffs = 0, holidays = 0, nationalHolidays = 0, festivalHolidays = 0, compensatoryHolidays = 0, totalHours = 0, totalOt = 0;
  for (const r of records) {
    totalHours += r.workingHours || 0;
    totalOt += r.otHours || 0;
    if (r.status === 'P') purePresentDays++;
    else if (r.status === 'CO') compensatoryOffs++;
    else if (r.status === 'CL') { casualLeaves++; leaveDays++; }
    else if (r.status === 'A') absentDays++;
    else if (r.status === 'HD') halfDays++;
    else if (['PL', 'SL', 'LWP', 'L'].includes(r.status)) leaveDays++;
    else if (r.status === 'WO') weeklyOffs++;
    else if (r.status === 'NH') nationalHolidays++;
    else if (r.status === 'FH') festivalHolidays++;
    else if (r.status === 'CHD') compensatoryHolidays++;
    else if (['H', 'PH'].includes(r.status)) holidays++;
  }
  const presentDays = calculatePresentDays({
    presentDays: purePresentDays,
    compensatoryOffs,
    casualLeaves,
    halfDays,
    compensatoryHolidays,
    nationalHolidays,
    festivalHolidays,
  });
  // FINAL PAYABLE DAYS BUSINESS RULE: Present Days + PH (WO, Absent & LWP excluded)
  const totalPayable = calculatePayableDays({
    presentDays: purePresentDays,
    compensatoryOffs,
    casualLeaves,
    publicHolidays: holidays,
    nationalHolidays,
    festivalHolidays,
    compensatoryHolidays,
    halfDays,
  });

  const summaryHeader = ['EMPLOYEE ATTENDANCE STATEMENT', '', '', '', '', ''];
  const empInfo = [
    ['Employee ID:', employee.employeeCode, 'Employee Name:', employee.name, 'Month/Period:', period],
    ['Company:', employee.currentClientName || 'Unassigned', 'Department:', employee.department || '', 'Designation:', employee.designation || ''],
    ['Present Days:', presentDays, 'Comp Off (CO):', compensatoryOffs, 'Casual Leave (CL):', casualLeaves],
    ['Half Days:', halfDays, 'Absent Days:', absentDays, 'Paid/Other Leaves:', leaveDays],
    ['Weekly Offs:', weeklyOffs, 'Holidays:', holidays, 'Total Payable Days:', totalPayable],
    ['Total Working Hours:', Math.round(totalHours * 10) / 10, 'Total OT Hours:', Math.round(totalOt * 10) / 10, '', ''],
    [],
  ];

  const tableHeaders = [
    'Sl No',
    'Attendance Date',
    'Status',
    'In Time',
    'Out Time',
    'Working Hours',
    'OT Hours',
    'Remarks',
  ];

  const tableRows = records.map((r, idx) => [
    idx + 1,
    r.date,
    r.status,
    r.inTime || '-',
    r.outTime || '-',
    r.workingHours,
    r.otHours,
    r.remarks || '',
  ]);

  const allRows = [summaryHeader, ...empInfo, tableHeaders, ...tableRows];
  const ws = XLSX.utils.aoa_to_sheet(allRows);
  ws['!cols'] = [
    { wch: 8 },
    { wch: 18 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 16 },
    { wch: 14 },
    { wch: 30 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `Employee_${employee.employeeCode}`);

  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/**
 * 4. Export Monthly Attendance Summary to Excel
 */
export async function exportMonthlyAttendanceExcel(
  monthlyData: MonthlyEmployeeAttendance[],
  period: string,
  clientNameFilter = 'All Companies'
): Promise<Blob> {
  const XLSX = await import('xlsx');

  const headers = [
    'Sl No',
    'Employee ID',
    'Old Code',
    'Employee Name',
    'Company Name',
    'Department',
    'Designation',
    'Status',
    'Total Working Days (W/D)',
    'P',
    'CO',
    'CL',
    'WO',
    'A',
    'HD',
    'PH',
    'NH',
    'FH',
    'CHD',
    'Paid Leave (PL)',
    'Sick Leave (SL)',
    'General Leave (L)',
    'Leave Without Pay (LWP)',
    'Leaves',
    'OT Hours',
    'Present Days',
    'Calendar Days',
    'Payable Days',
    'Missing Records',
  ];

  const rows = monthlyData.map((m, idx) => [
    idx + 1,
    m.employeeCode,
    m.oldCode || '',
    m.employeeName,
    m.companyName,
    m.department,
    m.designation,
    m.status.toUpperCase(),
    m.totalWorkingDays ?? (m.presentDays + (m.publicHolidays || 0) + m.halfDays * 0.5),
    m.purePresentDays ?? m.presentDays,
    m.compensatoryOffs || 0,
    m.casualLeave,
    m.weeklyOff,
    m.absentDays,
    m.halfDays,
    m.publicHolidays || 0,
    m.nationalHolidays || 0,
    m.festivalHolidays || 0,
    m.compensatoryHolidays || 0,
    m.paidLeave,
    m.sickLeave,
    m.generalLeaves || 0,
    m.leaveWithoutPay,
    m.leaveDays ?? (m.paidLeave + m.sickLeave + m.casualLeave + m.leaveWithoutPay + (m.generalLeaves || 0)),
    m.otHours,
    m.presentDays,
    m.totalCalendarDays,
    m.totalPayableDays,
    m.missingDays,
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = [
    { wch: 8 },
    { wch: 15 },
    { wch: 12 },
    { wch: 22 },
    { wch: 32 },
    { wch: 16 },
    { wch: 18 },
    { wch: 12 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 22 },
    { wch: 12 },
    { wch: 14 },
    { wch: 18 },
    { wch: 16 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `Monthly_${period}`);

  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/**
 * 5. Export Employee-wise Detailed Monthly Grid (1 to 31 day breakdown)
 */
export async function exportEmployeeDetailedGridExcel(
  monthlyData: MonthlyEmployeeAttendance[],
  year: number,
  month: number
): Promise<Blob> {
  const XLSX = await import('xlsx');
  const daysInMonth = new Date(year, month, 0).getDate();
  const monthStr = `${year}-${String(month).padStart(2, '0')}`;
  const calMetrics = calculateMonthCalendarMetrics(monthStr, [0]);

  const dayHeaders: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    dayHeaders.push(`Day ${String(d).padStart(2, '0')}`);
  }

  const headers = [
    'Sl No',
    'Employee ID',
    'Employee Name',
    'Department',
    'Designation',
    ...dayHeaders,
    'Scheduled Working Days',
    'Actual Working Days (W.D.)',
    'P',
    'CO',
    'CL',
    'WO',
    'A',
    'HD',
    'PH',
    'NH',
    'FH',
    'CHD',
    'Leaves',
    'OT Hours',
    'Present Days',
    'Payable Days',
  ];

  const rows = monthlyData.map((emp, idx) => {
    const dayCells: string[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const dayStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const code = emp.dailyStatuses[dayStr] || '—';
      dayCells.push(code);
    }

    const leaves = emp.leaveDays ?? ((emp.paidLeave || 0) + (emp.sickLeave || 0) + (emp.casualLeave || 0) + (emp.leaveWithoutPay || 0) + (emp.generalLeaves || 0));
    const otHours = (emp.totalApprovedOtHours && emp.totalApprovedOtHours > 0)
      ? emp.totalApprovedOtHours
      : (emp.totalCalculatedOtHours || emp.otHours || 0);

    return [
      idx + 1,
      emp.employeeCode,
      emp.employeeName,
      emp.department,
      emp.designation,
      ...dayCells,
      emp.scheduledWorkingDays || calMetrics.scheduledWorkingDays,
      emp.totalWorkingDays ?? (emp.presentDays + (emp.publicHolidays || 0) + emp.halfDays * 0.5),
      emp.purePresentDays ?? emp.presentDays,
      emp.compensatoryOffs || 0,
      emp.casualLeave || 0,
      emp.weeklyOff,
      emp.absentDays,
      emp.halfDays,
      emp.publicHolidays || emp.holidays || 0,
      emp.nationalHolidays || 0,
      emp.festivalHolidays || 0,
      emp.compensatoryHolidays || 0,
      leaves,
      Math.round(otHours * 10) / 10,
      emp.presentDays,
      emp.totalPayableDays,
    ];
  });

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `Attendance_Register_${year}_${month}`);

  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/**
 * 6. Export Company-wise Attendance Report
 */
export async function exportCompanyWiseAttendanceExcel(
  summaries: CompanyAttendanceSummary[],
  period: string
): Promise<Blob> {
  const XLSX = await import('xlsx');

  const headers = [
    'Sl No',
    'Company Code',
    'Company Name',
    'Total Employees',
    'Active Employees',
    'Total Present Days',
    'Total Absent Days',
    'Total Half Days',
    'Total Leave Days',
    'Total OT Hours',
    'Avg Attendance Rate (%)',
  ];

  const rows = summaries.map((s, idx) => [
    idx + 1,
    s.companyCode,
    s.companyName,
    s.totalEmployees,
    s.activeEmployees,
    s.totalPresentDays,
    s.totalAbsentDays,
    s.totalHalfDays,
    s.totalLeaveDays,
    s.totalOTHours,
    `${s.averageAttendanceRate}%`,
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = [
    { wch: 8 },
    { wch: 15 },
    { wch: 35 },
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 16 },
    { wch: 22 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `Companies_${period}`);

  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/**
 * 7. Export Absent Employee Report
 */
export async function exportAbsentReportExcel(
  records: DailyAttendanceRecord[],
  periodOrDate: string
): Promise<Blob> {
  const XLSX = await import('xlsx');

  const absentList = records.filter((r) => r.status === 'A');

  const headers = [
    'Sl No',
    'Employee ID',
    'Old Code',
    'Employee Name',
    'Company Name',
    'Department',
    'Designation',
    'Date of Absence',
    'Remarks',
  ];

  const rows = absentList.map((r, idx) => [
    idx + 1,
    r.employeeCode,
    r.oldCode || '',
    r.employeeName,
    r.companyName,
    r.department || '',
    r.designation || '',
    r.date,
    r.remarks || 'Absent without leave note',
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = [
    { wch: 8 },
    { wch: 15 },
    { wch: 12 },
    { wch: 22 },
    { wch: 32 },
    { wch: 18 },
    { wch: 20 },
    { wch: 16 },
    { wch: 30 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Absent_Report');

  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/**
 * 8. Export Leave Report
 */
export async function exportLeaveReportExcel(
  records: DailyAttendanceRecord[],
  periodOrDate: string
): Promise<Blob> {
  const XLSX = await import('xlsx');

  const leaveList = records.filter((r) => ['PL', 'SL', 'CL', 'LWP'].includes(r.status));

  const headers = [
    'Sl No',
    'Employee ID',
    'Old Code',
    'Employee Name',
    'Company Name',
    'Department',
    'Leave Date',
    'Leave Code',
    'Leave Type',
    'Remarks',
  ];

  const rows = leaveList.map((r, idx) => [
    idx + 1,
    r.employeeCode,
    r.oldCode || '',
    r.employeeName,
    r.companyName,
    r.department || '',
    r.date,
    r.status,
    ATTENDANCE_STATUSES[r.status]?.label || r.status,
    r.remarks || '',
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = [
    { wch: 8 },
    { wch: 15 },
    { wch: 12 },
    { wch: 22 },
    { wch: 32 },
    { wch: 18 },
    { wch: 16 },
    { wch: 12 },
    { wch: 20 },
    { wch: 30 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Leave_Report');

  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/**
 * 9. Export Overtime (OT) Report
 */
export async function exportOvertimeReportExcel(
  records: DailyAttendanceRecord[],
  periodOrDate: string
): Promise<Blob> {
  const XLSX = await import('xlsx');

  const otList = records.filter((r) => (r.otHours || 0) > 0);

  const headers = [
    'Sl No',
    'Employee ID',
    'Old Code',
    'Employee Name',
    'Company Name',
    'Department',
    'Designation',
    'Date',
    'In Time',
    'Out Time',
    'Working Hours',
    'OT Hours',
    'Remarks',
  ];

  const rows = otList.map((r, idx) => [
    idx + 1,
    r.employeeCode,
    r.oldCode || '',
    r.employeeName,
    r.companyName,
    r.department || '',
    r.designation || '',
    r.date,
    r.inTime || '-',
    r.outTime || '-',
    r.workingHours,
    r.otHours,
    r.remarks || '',
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = [
    { wch: 8 },
    { wch: 15 },
    { wch: 12 },
    { wch: 22 },
    { wch: 32 },
    { wch: 18 },
    { wch: 20 },
    { wch: 16 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 12 },
    { wch: 30 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Overtime_Report');

  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/**
 * 10. Export Present Employees Report
 */
export async function exportPresentReportExcel(
  records: DailyAttendanceRecord[],
  periodOrDate: string
): Promise<Blob> {
  const XLSX = await import('xlsx');

  const presentList = records.filter((r) => r.status === 'P');

  const headers = [
    'Sl No',
    'Employee ID',
    'Old Code',
    'Employee Name',
    'Company Name',
    'Department',
    'Designation',
    'Date',
    'In Time',
    'Out Time',
    'Working Hours',
    'OT Hours',
    'Remarks',
  ];

  const rows = presentList.map((r, idx) => [
    idx + 1,
    r.employeeCode,
    r.oldCode || '',
    r.employeeName,
    r.companyName,
    r.department || '',
    r.designation || '',
    r.date,
    r.inTime || '-',
    r.outTime || '-',
    r.workingHours,
    r.otHours,
    r.remarks || '',
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = [
    { wch: 8 },
    { wch: 15 },
    { wch: 12 },
    { wch: 22 },
    { wch: 32 },
    { wch: 18 },
    { wch: 20 },
    { wch: 16 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 12 },
    { wch: 30 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Present_Report');

  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/**
 * 11. Export Half Day Employees Report
 */
export async function exportHalfDayReportExcel(
  records: DailyAttendanceRecord[],
  periodOrDate: string
): Promise<Blob> {
  const XLSX = await import('xlsx');

  const halfDayList = records.filter((r) => r.status === 'HD');

  const headers = [
    'Sl No',
    'Employee ID',
    'Old Code',
    'Employee Name',
    'Company Name',
    'Department',
    'Designation',
    'Date',
    'In Time',
    'Out Time',
    'Working Hours',
    'Remarks',
  ];

  const rows = halfDayList.map((r, idx) => [
    idx + 1,
    r.employeeCode,
    r.oldCode || '',
    r.employeeName,
    r.companyName,
    r.department || '',
    r.designation || '',
    r.date,
    r.inTime || '-',
    r.outTime || '-',
    r.workingHours,
    r.remarks || 'Half day shift',
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = [
    { wch: 8 },
    { wch: 15 },
    { wch: 12 },
    { wch: 22 },
    { wch: 32 },
    { wch: 18 },
    { wch: 20 },
    { wch: 16 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 30 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'HalfDay_Report');

  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/**
 * 12. Export Unmarked Employees Report
 */
export async function exportUnmarkedReportExcel(
  employees: { employeeCode: string; oldCode?: string; name: string; currentClientName: string; department?: string; designation?: string; workLocation?: string }[],
  date: string,
  companyName = 'All Companies'
): Promise<Blob> {
  const XLSX = await import('xlsx');

  const headers = [
    'Sl No',
    'Employee ID',
    'Old Code',
    'Employee Name',
    'Company Name',
    'Department',
    'Designation',
    'Location',
    'Date',
    'Status',
  ];

  const rows = employees.map((emp, idx) => [
    idx + 1,
    emp.employeeCode,
    emp.oldCode || '',
    emp.name,
    emp.currentClientName,
    emp.department || '',
    emp.designation || '',
    emp.workLocation || '',
    date,
    'UNMARKED',
  ]);

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  ws['!cols'] = [
    { wch: 8 },
    { wch: 15 },
    { wch: 12 },
    { wch: 22 },
    { wch: 32 },
    { wch: 18 },
    { wch: 20 },
    { wch: 16 },
    { wch: 16 },
    { wch: 14 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Unmarked_Report');

  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
