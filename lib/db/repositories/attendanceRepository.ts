import type { Client, InStatement } from '@libsql/client';
import { execute, queryOne, queryAll, getDatabaseClient } from '../sqlite';
import type { AttendanceCode } from '@/lib/types/domain';
import { parseTimeToMinutes } from '@/lib/attendance/calculations';

export interface DailyAttendanceRow {
  id: string;
  employee_id: string;
  employee_name?: string;
  employee_code?: string;
  department?: string;
  designation?: string;
  work_location?: string;
  client_id: string;
  client_name?: string;
  date: string;
  status: AttendanceCode;
  in_time: string | null;
  out_time: string | null;
  is_next_day: number;
  break_minutes?: number;
  shift?: string | null;
  working_hours: number;
  regular_hours?: number;
  ot_hours: number;
  approved_ot_hours?: number;
  remarks: string | null;
  created_at: string;
  updated_at: string;
}

export interface AttendanceCorrectionRow {
  id: string;
  attendance_id: string;
  employee_id: string;
  employee_name?: string;
  employee_code?: string;
  date: string;
  old_status: string;
  new_status: string;
  reason: string;
  changed_by: string;
  changed_at: string;
}

export interface AttendanceDashboardStats {
  totalActiveEmployees: number;
  presentToday: number;
  absentToday: number;
  halfDayToday: number;
  onLeaveToday: number;
  weeklyOffToday: number;
  holidayToday: number;
  weeklySummary: Array<{
    date: string;
    present: number;
    absent: number;
    halfDay: number;
    leave: number;
    weeklyOff: number;
    holiday: number;
  }>;
  monthlySummary: {
    totalCalendarDays: number;
    totalPayableDays: number;
    totalWorkingHours: number;
    totalOvertimeHours: number;
    presentDays: number;
    absentDays: number;
    halfDays: number;
    leaveDays: number;
    weeklyOffs: number;
    holidays: number;
  };
}

export interface EmployeeMonthlySummary {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  clientId: string;
  clientName: string;
  department: string;
  designation: string;
  totalCalendarDays: number;
  totalWorkingDays: number;
  presentDays: number;
  absentDays: number;
  halfDays: number;
  paidLeaves: number;
  weeklyOffs: number;
  holidays: number;
  unpaidLeaves: number;
  leaveDays: number;
  totalPayableDays: number;
  totalWorkingHours: number;
  totalRegularHours: number;
  totalCalculatedOtHours: number;
  totalApprovedOtHours: number;
  totalOvertimeHours: number;
  lateArrivals: number;
  earlyDepartures: number;
  dailyStatuses: Record<string, string>;
}

export class AttendanceRepository {
  constructor(private client?: Client) {}

  private get c(): Client {
    return this.client || getDatabaseClient();
  }

  async getDailyRecords(options: {
    clientId?: string;
    date?: string;
    month?: string; // YYYY-MM
    employeeId?: string;
    limit?: number;
    offset?: number;
  }): Promise<DailyAttendanceRow[]> {
    let sql = `SELECT a.*, e.name as employee_name, e.employee_code, e.department, e.designation,
                      COALESCE(e.work_location, '') as work_location, c.name as client_name
               FROM daily_attendance a
               JOIN employees e ON a.employee_id = e.id
               JOIN client_companies c ON a.client_id = c.id
               WHERE 1=1`;
    const args: any[] = [];

    if (options.clientId && options.clientId !== 'all') {
      sql += ' AND a.client_id = ?';
      args.push(options.clientId);
    }

    if (options.date) {
      sql += ' AND a.date = ?';
      args.push(options.date);
    }

    if (options.month) {
      sql += ' AND a.date LIKE ?';
      args.push(`${options.month}%`);
    }

    if (options.employeeId) {
      sql += ' AND a.employee_id = ?';
      args.push(options.employeeId);
    }

    sql += ' ORDER BY a.date ASC, e.name ASC';

    if (options.limit !== undefined) {
      sql += ' LIMIT ?';
      args.push(options.limit);
      if (options.offset !== undefined) {
        sql += ' OFFSET ?';
        args.push(options.offset);
      }
    }

    return queryAll<DailyAttendanceRow>({ sql, args }, this.c);
  }

  async upsertDailyRecord(data: {
    employeeId: string;
    clientId: string;
    date: string;
    status: AttendanceCode;
    inTime?: string | null;
    outTime?: string | null;
    isNextDay?: boolean;
    breakMinutes?: number;
    shift?: string | null;
    workingHours?: number;
    regularHours?: number;
    otHours?: number;
    approvedOtHours?: number;
    remarks?: string | null;
  }): Promise<DailyAttendanceRow> {
    const now = new Date().toISOString();
    const id = `att_${data.employeeId}_${data.date.replace(/-/g, '')}`;

    await execute(
      {
        sql: `INSERT INTO daily_attendance (
          id, employee_id, client_id, date, status, in_time, out_time,
          is_next_day, break_minutes, shift, working_hours, regular_hours, ot_hours, approved_ot_hours,
          remarks, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(employee_id, date) DO UPDATE SET
          client_id = excluded.client_id,
          status = excluded.status,
          in_time = excluded.in_time,
          out_time = excluded.out_time,
          is_next_day = excluded.is_next_day,
          break_minutes = excluded.break_minutes,
          shift = excluded.shift,
          working_hours = excluded.working_hours,
          regular_hours = excluded.regular_hours,
          ot_hours = excluded.ot_hours,
          approved_ot_hours = excluded.approved_ot_hours,
          remarks = excluded.remarks,
          updated_at = excluded.updated_at`,
        args: [
          id,
          data.employeeId,
          data.clientId,
          data.date,
          data.status,
          data.inTime || null,
          data.outTime || null,
          data.isNextDay ? 1 : 0,
          data.breakMinutes || 0,
          data.shift || null,
          data.workingHours || 0.0,
          data.regularHours ?? Math.min(data.workingHours || 0.0, 8.0),
          data.otHours || 0.0,
          data.approvedOtHours ?? data.otHours ?? 0.0,
          data.remarks || null,
          now,
          now,
        ],
      },
      this.c
    );

    const record = await queryOne<DailyAttendanceRow>(
      {
        sql: `SELECT a.*, e.name as employee_name, e.employee_code, e.department, e.designation,
                     c.name as client_name
              FROM daily_attendance a
              JOIN employees e ON a.employee_id = e.id
              JOIN client_companies c ON a.client_id = c.id
              WHERE a.id = ?`,
        args: [id],
      },
      this.c
    );

    if (!record) throw new Error('Failed to upsert attendance record');
    return record;
  }

  async bulkUpsertDailyRecords(
    records: Array<{
      employeeId: string;
      clientId: string;
      date: string;
      status: AttendanceCode;
      inTime?: string | null;
      outTime?: string | null;
      isNextDay?: boolean;
      breakMinutes?: number;
      shift?: string | null;
      workingHours?: number;
      regularHours?: number;
      otHours?: number;
      approvedOtHours?: number;
      remarks?: string | null;
    }>
  ): Promise<{ processed: number }> {
    if (records.length === 0) return { processed: 0 };

    const now = new Date().toISOString();
    const statements: InStatement[] = records.map((data) => {
      const id = `att_${data.employeeId}_${data.date.replace(/-/g, '')}`;
      return {
        sql: `INSERT INTO daily_attendance (
          id, employee_id, client_id, date, status, in_time, out_time,
          is_next_day, break_minutes, shift, working_hours, regular_hours, ot_hours, approved_ot_hours,
          remarks, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(employee_id, date) DO UPDATE SET
          client_id = excluded.client_id,
          status = excluded.status,
          in_time = excluded.in_time,
          out_time = excluded.out_time,
          is_next_day = excluded.is_next_day,
          break_minutes = excluded.break_minutes,
          shift = excluded.shift,
          working_hours = excluded.working_hours,
          regular_hours = excluded.regular_hours,
          ot_hours = excluded.ot_hours,
          approved_ot_hours = excluded.approved_ot_hours,
          remarks = excluded.remarks,
          updated_at = excluded.updated_at`,
        args: [
          id,
          data.employeeId,
          data.clientId,
          data.date,
          data.status,
          data.inTime || null,
          data.outTime || null,
          data.isNextDay ? 1 : 0,
          data.breakMinutes || 0,
          data.shift || null,
          data.workingHours || 0.0,
          data.regularHours ?? Math.min(data.workingHours || 0.0, 8.0),
          data.otHours || 0.0,
          data.approvedOtHours ?? data.otHours ?? 0.0,
          data.remarks || null,
          now,
          now,
        ],
      };
    });

    // Process in chunks of 500 to keep memory low and prevent SQLite statement limit issues
    const BATCH_SIZE = 500;
    for (let i = 0; i < statements.length; i += BATCH_SIZE) {
      const chunk = statements.slice(i, i + BATCH_SIZE);
      await this.c.batch(chunk, 'write');
    }
    return { processed: records.length };
  }

  async deleteDailyRecord(id: string): Promise<boolean> {
    const res = await execute(
      {
        sql: `DELETE FROM daily_attendance WHERE id = ?`,
        args: [id],
      },
      this.c
    );
    return res.rowsAffected > 0;
  }

  async deleteDailyRecordByEmployeeAndDate(employeeId: string, date: string): Promise<boolean> {
    const res = await execute(
      {
        sql: `DELETE FROM daily_attendance WHERE employee_id = ? AND date = ?`,
        args: [employeeId, date],
      },
      this.c
    );
    return res.rowsAffected > 0;
  }

  async logCorrection(data: {
    attendanceId: string;
    employeeId: string;
    date: string;
    oldStatus: string;
    newStatus: string;
    reason: string;
    changedBy: string;
  }): Promise<void> {
    const now = new Date().toISOString();
    await execute(
      {
        sql: `INSERT INTO attendance_corrections (
          id, attendance_id, employee_id, date, old_status, new_status, reason, changed_by, changed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          `cor_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          data.attendanceId,
          data.employeeId,
          data.date,
          data.oldStatus,
          data.newStatus,
          data.reason,
          data.changedBy,
          now,
        ],
      },
      this.c
    );
  }

  async getCorrections(options: { clientId?: string; employeeId?: string; month?: string } = {}): Promise<AttendanceCorrectionRow[]> {
    let sql = `SELECT c.*, e.name as employee_name, e.employee_code
               FROM attendance_corrections c
               JOIN employees e ON c.employee_id = e.id
               WHERE 1=1`;
    const args: any[] = [];

    if (options.employeeId) {
      sql += ' AND c.employee_id = ?';
      args.push(options.employeeId);
    }
    if (options.clientId && options.clientId !== 'all') {
      sql += ' AND e.current_client_id = ?';
      args.push(options.clientId);
    }
    if (options.month) {
      sql += ' AND c.date LIKE ?';
      args.push(`${options.month}%`);
    }

    sql += ' ORDER BY c.changed_at DESC';
    return queryAll<AttendanceCorrectionRow>({ sql, args }, this.c);
  }

  async getAttendanceDashboardStats(options: {
    clientId?: string;
    date?: string;
    month?: string;
  }): Promise<AttendanceDashboardStats> {
    const selectedDate = options.date || new Date().toISOString().substring(0, 10);
    const selectedMonth = options.month || selectedDate.substring(0, 7);
    const filterCompany = options.clientId && options.clientId !== 'all';

    // 1. Total Active Employees (Fast indexed count)
    let empSql = `SELECT COUNT(*) as count FROM employees WHERE status = 'active'`;
    const empArgs: any[] = [];
    if (filterCompany) {
      empSql += ' AND current_client_id = ?';
      empArgs.push(options.clientId);
    }
    const empCountRow = await queryOne<{ count: number }>({ sql: empSql, args: empArgs }, this.c);
    const totalActiveEmployees = empCountRow?.count || 0;

    // 2. Today's records (Aggregated in 1 query)
    let todaySql = `SELECT 
                      COUNT(CASE WHEN status = 'P' THEN 1 END) as presentToday,
                      COUNT(CASE WHEN status = 'A' THEN 1 END) as absentToday,
                      COUNT(CASE WHEN status = 'HD' THEN 1 END) as halfDayToday,
                      COUNT(CASE WHEN status IN ('PL', 'SL', 'CL', 'LWP') THEN 1 END) as onLeaveToday,
                      COUNT(CASE WHEN status = 'WO' THEN 1 END) as weeklyOffToday,
                      COUNT(CASE WHEN status IN ('H', 'PH', 'NH') THEN 1 END) as holidayToday
                    FROM daily_attendance
                    WHERE date = ?`;
    const todayArgs: any[] = [selectedDate];
    if (filterCompany) {
      todaySql += ' AND client_id = ?';
      todayArgs.push(options.clientId);
    }
    const todayRow = await queryOne<{
      presentToday: number;
      absentToday: number;
      halfDayToday: number;
      onLeaveToday: number;
      weeklyOffToday: number;
      holidayToday: number;
    }>({ sql: todaySql, args: todayArgs }, this.c);

    // 3. Weekly summary (Single SQL query for 7 days ending at selectedDate)
    const baseDate = new Date(selectedDate);
    const startDateObj = new Date(baseDate);
    startDateObj.setDate(startDateObj.getDate() - 6);
    const startDateStr = startDateObj.toISOString().substring(0, 10);

    let weekSql = `SELECT date,
                          COUNT(CASE WHEN status = 'P' THEN 1 END) as present,
                          COUNT(CASE WHEN status = 'A' THEN 1 END) as absent,
                          COUNT(CASE WHEN status = 'HD' THEN 1 END) as halfDay,
                          COUNT(CASE WHEN status IN ('PL', 'SL', 'CL', 'LWP') THEN 1 END) as leave,
                          COUNT(CASE WHEN status = 'WO' THEN 1 END) as weeklyOff,
                          COUNT(CASE WHEN status IN ('H', 'PH', 'NH') THEN 1 END) as holiday
                   FROM daily_attendance
                   WHERE date >= ? AND date <= ?`;
    const weekArgs: any[] = [startDateStr, selectedDate];
    if (filterCompany) {
      weekSql += ' AND client_id = ?';
      weekArgs.push(options.clientId);
    }
    weekSql += ' GROUP BY date ORDER BY date ASC';

    const weekRows = await queryAll<{
      date: string;
      present: number;
      absent: number;
      halfDay: number;
      leave: number;
      weeklyOff: number;
      holiday: number;
    }>({ sql: weekSql, args: weekArgs }, this.c);

    const weekRowMap = new Map(weekRows.map((r) => [r.date, r]));
    const weeklySummary: AttendanceDashboardStats['weeklySummary'] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(baseDate);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().substring(0, 10);
      const row = weekRowMap.get(dateStr);
      weeklySummary.push({
        date: dateStr,
        present: row?.present || 0,
        absent: row?.absent || 0,
        halfDay: row?.halfDay || 0,
        leave: row?.leave || 0,
        weeklyOff: row?.weeklyOff || 0,
        holiday: row?.holiday || 0,
      });
    }

    // 4. Monthly summary (Single fast aggregation query)
    let monthSql = `SELECT 
                      COUNT(CASE WHEN status = 'P' THEN 1 END) as presentDays,
                      COUNT(CASE WHEN status = 'A' THEN 1 END) as absentDays,
                      COUNT(CASE WHEN status = 'HD' THEN 1 END) as halfDays,
                      COUNT(CASE WHEN status IN ('PL', 'SL', 'CL', 'LWP') THEN 1 END) as leaveDays,
                      COUNT(CASE WHEN status = 'WO' THEN 1 END) as weeklyOffs,
                      COUNT(CASE WHEN status IN ('H', 'PH', 'NH') THEN 1 END) as holidays,
                      COALESCE(SUM(working_hours), 0) as totalWorkingHours,
                      COALESCE(SUM(ot_hours), 0) as totalOvertimeHours
                    FROM daily_attendance
                    WHERE date LIKE ?`;
    const monthArgs: any[] = [`${selectedMonth}%`];
    if (filterCompany) {
      monthSql += ' AND client_id = ?';
      monthArgs.push(options.clientId);
    }
    const monthRow = await queryOne<{
      presentDays: number;
      absentDays: number;
      halfDays: number;
      leaveDays: number;
      weeklyOffs: number;
      holidays: number;
      totalWorkingHours: number;
      totalOvertimeHours: number;
    }>({ sql: monthSql, args: monthArgs }, this.c);

    const [yStr, mStr] = selectedMonth.split('-');
    const daysInMonth = new Date(parseInt(yStr, 10), parseInt(mStr, 10), 0).getDate();
    const pDays = monthRow?.presentDays || 0;
    const hdDays = monthRow?.halfDays || 0;
    const lDays = monthRow?.leaveDays || 0;
    const woDays = monthRow?.weeklyOffs || 0;
    const hDays = monthRow?.holidays || 0;
    const totalPayableDays = pDays + hdDays * 0.5 + lDays + woDays + hDays;

    return {
      totalActiveEmployees,
      presentToday: todayRow?.presentToday || 0,
      absentToday: todayRow?.absentToday || 0,
      halfDayToday: todayRow?.halfDayToday || 0,
      onLeaveToday: todayRow?.onLeaveToday || 0,
      weeklyOffToday: todayRow?.weeklyOffToday || 0,
      holidayToday: todayRow?.holidayToday || 0,
      weeklySummary,
      monthlySummary: {
        totalCalendarDays: daysInMonth,
        totalPayableDays: Math.round(totalPayableDays * 10) / 10,
        totalWorkingHours: Math.round((monthRow?.totalWorkingHours || 0) * 10) / 10,
        totalOvertimeHours: Math.round((monthRow?.totalOvertimeHours || 0) * 10) / 10,
        presentDays: pDays,
        absentDays: monthRow?.absentDays || 0,
        halfDays: hdDays,
        leaveDays: lDays,
        weeklyOffs: woDays,
        holidays: hDays,
      },
    };
  }

  async getComprehensiveMonthlySummary(options: {
    month: string;
    clientId?: string;
    employeeId?: string;
  }): Promise<EmployeeMonthlySummary[]> {
    const [yStr, mStr] = options.month.split('-');
    const year = parseInt(yStr, 10);
    const month = parseInt(mStr, 10);
    const daysInMonth = new Date(year, month, 0).getDate();

    // Query employees
    let empSql = `SELECT e.*, c.name as client_name
                  FROM employees e
                  JOIN client_companies c ON e.current_client_id = c.id
                  WHERE 1=1`;
    const empArgs: any[] = [];
    if (options.clientId && options.clientId !== 'all') {
      empSql += ' AND e.current_client_id = ?';
      empArgs.push(options.clientId);
    }
    if (options.employeeId) {
      empSql += ' AND e.id = ?';
      empArgs.push(options.employeeId);
    }
    empSql += ' ORDER BY e.name ASC';

    const employees = await queryAll<{
      id: string;
      employee_code: string;
      name: string;
      current_client_id: string;
      client_name: string;
      department: string;
      designation: string;
    }>({ sql: empSql, args: empArgs }, this.c);

    // Query lightweight attendance records for this month (avoids duplicate joins and payload overhead)
    let recSql = `SELECT a.employee_id, a.date, a.status, a.in_time, a.out_time, a.is_next_day,
                         a.working_hours, a.regular_hours, a.ot_hours, a.approved_ot_hours
                  FROM daily_attendance a
                  WHERE a.date LIKE ?`;
    const recArgs: any[] = [`${options.month}%`];
    if (options.clientId && options.clientId !== 'all') {
      recSql += ' AND a.client_id = ?';
      recArgs.push(options.clientId);
    }
    if (options.employeeId) {
      recSql += ' AND a.employee_id = ?';
      recArgs.push(options.employeeId);
    }
    const records = await queryAll<{
      employee_id: string;
      date: string;
      status: AttendanceCode;
      in_time: string | null;
      out_time: string | null;
      is_next_day: number;
      working_hours: number;
      regular_hours: number | null;
      ot_hours: number;
      approved_ot_hours: number | null;
    }>({ sql: recSql, args: recArgs }, this.c);

    const recsByEmp = new Map<string, typeof records>();
    for (const r of records) {
      const list = recsByEmp.get(r.employee_id) || [];
      list.push(r);
      recsByEmp.set(r.employee_id, list);
    }

    const summaries: EmployeeMonthlySummary[] = [];

    for (const emp of employees) {
      const empRecs = recsByEmp.get(emp.id) || [];
      let presentDays = 0;
      let absentDays = 0;
      let halfDays = 0;
      let paidLeaves = 0;
      let weeklyOffs = 0;
      let holidays = 0;
      let unpaidLeaves = 0;
      let totalWorkingHours = 0;
      let totalRegularHours = 0;
      let totalCalculatedOtHours = 0;
      let totalApprovedOtHours = 0;
      let lateArrivals = 0;
      let earlyDepartures = 0;
      const dailyStatuses: Record<string, string> = {};

      for (const r of empRecs) {
        dailyStatuses[r.date] = r.status;
        const wHrs = r.working_hours || 0;
        const regHrs = r.regular_hours !== undefined && r.regular_hours !== null ? r.regular_hours : Math.min(wHrs, 8.0);
        const calcOt = r.ot_hours || 0;
        const appOt =
          r.approved_ot_hours !== undefined && r.approved_ot_hours !== null && r.approved_ot_hours > 0
            ? r.approved_ot_hours
            : calcOt;

        totalWorkingHours += wHrs;
        totalRegularHours += regHrs;
        totalCalculatedOtHours += calcOt;
        totalApprovedOtHours += appOt;

        if (r.in_time) {
          const inMin = parseTimeToMinutes(r.in_time);
          if (inMin !== null && inMin > (9 * 60 + 15)) {
            lateArrivals += 1;
          }
        }
        if (r.out_time && !r.is_next_day) {
          const outMin = parseTimeToMinutes(r.out_time);
          if (outMin !== null && outMin < (17 * 60 + 45)) {
            earlyDepartures += 1;
          }
        }

        switch (r.status) {
          case 'P':
            presentDays += 1;
            break;
          case 'HD':
            halfDays += 1;
            break;
          case 'A':
            absentDays += 1;
            break;
          case 'WO':
            weeklyOffs += 1;
            break;
          case 'PL':
          case 'SL':
          case 'CL':
            paidLeaves += 1;
            break;
          case 'H':
          case 'PH':
          case 'NH':
            holidays += 1;
            break;
          case 'LWP':
            unpaidLeaves += 1;
            break;
        }
      }

      // Total payable days formula:
      // P (1.0) + HD (0.5) + PaidLeaves (1.0) + WO (1.0) + Holidays (1.0)
      const totalPayableDays =
        presentDays + halfDays * 0.5 + paidLeaves + weeklyOffs + holidays;
      const totalWorkingDays = presentDays + halfDays * 0.5;
      const leaveDays = paidLeaves + unpaidLeaves;

      summaries.push({
        employeeId: emp.id,
        employeeCode: emp.employee_code,
        employeeName: emp.name,
        clientId: emp.current_client_id,
        clientName: emp.client_name,
        department: emp.department || 'Operations',
        designation: emp.designation || 'Staff',
        totalCalendarDays: daysInMonth,
        totalWorkingDays: Math.round(totalWorkingDays * 10) / 10,
        presentDays,
        absentDays,
        halfDays,
        paidLeaves,
        weeklyOffs,
        holidays,
        unpaidLeaves,
        leaveDays,
        totalPayableDays: Math.round(totalPayableDays * 10) / 10,
        totalWorkingHours: Math.round(totalWorkingHours * 10) / 10,
        totalRegularHours: Math.round(totalRegularHours * 10) / 10,
        totalCalculatedOtHours: Math.round(totalCalculatedOtHours * 10) / 10,
        totalApprovedOtHours: Math.round(totalApprovedOtHours * 10) / 10,
        totalOvertimeHours: Math.round(totalCalculatedOtHours * 10) / 10,
        lateArrivals,
        earlyDepartures,
        dailyStatuses,
      });
    }

    return summaries;
  }

  async recordImportBatch(data: {
    id: string;
    clientId: string;
    period: string;
    fileName: string;
    filePath: string;
    totalRows: number;
    validRows: number;
    errorRows: number;
    status: 'uploaded' | 'validated' | 'committed' | 'rejected';
    uploadedBy: string;
    errors?: Array<{
      rowNumber: number;
      columnName?: string;
      rawValue?: string;
      errorMessage: string;
      severity?: 'warning' | 'error';
    }>;
  }): Promise<void> {
    const now = new Date().toISOString();
    await execute(
      {
        sql: `INSERT INTO attendance_import_batches (
          id, client_id, period, file_name, file_path, total_rows, valid_rows,
          error_rows, status, uploaded_by, uploaded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          data.id,
          data.clientId,
          data.period,
          data.fileName,
          data.filePath,
          data.totalRows,
          data.validRows,
          data.errorRows,
          data.status,
          data.uploadedBy,
          now,
        ],
      },
      this.c
    );

    if (data.errors && data.errors.length > 0) {
      const errStatements: InStatement[] = data.errors.map((err, idx) => ({
        sql: `INSERT INTO attendance_import_errors (
          id, batch_id, row_number, column_name, raw_value, error_message, severity
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args: [
          `err_${data.id}_${idx + 1}`,
          data.id,
          err.rowNumber,
          err.columnName || null,
          err.rawValue || null,
          err.errorMessage,
          err.severity || 'error',
        ],
      }));
      await this.c.batch(errStatements, 'write');
    }
  }

  async getImportBatches(options: { clientId?: string } = {}): Promise<any[]> {
    let sql = `SELECT b.*, c.name as client_name, u.email as uploaded_by_email
               FROM attendance_import_batches b
               JOIN client_companies c ON b.client_id = c.id
               LEFT JOIN users u ON b.uploaded_by = u.id
               WHERE 1=1`;
    const args: any[] = [];
    if (options.clientId && options.clientId !== 'all') {
      sql += ' AND b.client_id = ?';
      args.push(options.clientId);
    }
    sql += ' ORDER BY b.uploaded_at DESC';
    return queryAll({ sql, args }, this.c);
  }

  async getMonthlySummaryForEmployee(employeeId: string, month: string): Promise<{
    totalDays: number;
    presentDays: number;
    halfDays: number;
    absentDays: number;
    weeklyOffs: number;
    paidLeaves: number;
    holidays: number;
    otHours: number;
  }> {
    const records = await this.getDailyRecords({ employeeId, month });
    let presentDays = 0;
    let halfDays = 0;
    let absentDays = 0;
    let weeklyOffs = 0;
    let paidLeaves = 0;
    let holidays = 0;
    let otHours = 0;

    for (const r of records) {
      otHours += r.ot_hours || 0;
      switch (r.status) {
        case 'P':
          presentDays += 1;
          break;
        case 'HD':
          halfDays += 1;
          break;
        case 'A':
          absentDays += 1;
          break;
        case 'WO':
          weeklyOffs += 1;
          break;
        case 'PL':
        case 'SL':
        case 'CL':
          paidLeaves += 1;
          break;
        case 'H':
        case 'PH':
        case 'NH':
          holidays += 1;
          break;
        default:
          break;
      }
    }

    return {
      totalDays: records.length,
      presentDays,
      halfDays,
      absentDays,
      weeklyOffs,
      paidLeaves,
      holidays,
      otHours,
    };
  }
}
