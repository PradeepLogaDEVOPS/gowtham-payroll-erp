import type { Client, InStatement } from '@libsql/client';
import { execute, queryOne, queryAll, getDatabaseClient } from '../sqlite';
import type { AttendanceCode } from '@/lib/types/domain';
import {
  parseTimeToMinutes,
  calculatePresentDays,
  calculatePayableDays,
  calculateTotalWorkingDays,
} from '@/lib/attendance/calculations';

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
  totalCompanies?: number;
  totalActiveEmployees: number;
  presentToday: number;
  absentToday: number;
  halfDayToday: number;
  onLeaveToday: number;
  weeklyOffToday: number;
  holidayToday: number;
  unmarkedToday?: number;
  weeklyAttendanceRate?: number;
  weeklyPresentDays?: number;
  weeklyTotalDays?: number;
  monthlyAttendanceRate?: number;
  monthlyTotalWorkdays?: number;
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
  purePresentDays?: number;
  presentDays: number;
  absentDays: number;
  halfDays: number;
  paidLeaves: number;
  weeklyOffs: number;
  holidays: number;
  publicHolidays?: number; // PH (1.0 Working Day)
  nationalHolidays?: number; // NH (1.0 Present Day)
  festivalHolidays?: number; // FH (1.0 Present Day)
  compensatoryHolidays?: number; // CHD (0.5 Present Day)
  compensatoryOffs?: number; // CO (1.0 Working Day)
  casualLeave?: number; // CL (1.0 Working Day)
  generalLeaves?: number; // L (General Leave)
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

function buildClientScopeClause(
  column: string,
  clientId?: string | null,
  allowedClientIds?: string[]
): { clause: string; args: any[] } {
  if (clientId && clientId !== 'all') {
    return { clause: ` AND ${column} = ?`, args: [clientId] };
  }
  if (allowedClientIds !== undefined) {
    if (allowedClientIds.length === 0) {
      return { clause: ' AND 1 = 0', args: [] };
    }
    const placeholders = allowedClientIds.map(() => '?').join(', ');
    return { clause: ` AND ${column} IN (${placeholders})`, args: [...allowedClientIds] };
  }
  return { clause: '', args: [] };
}

export class AttendanceRepository {
  constructor(private client?: Client) {}

  private get c(): Client {
    return this.client || getDatabaseClient();
  }

  async getDailyRecords(options: {
    clientId?: string;
    allowedClientIds?: string[];
    date?: string;
    month?: string; // YYYY-MM
    employeeId?: string;
    status?: string;
    search?: string;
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

    const scope = buildClientScopeClause('a.client_id', options.clientId, options.allowedClientIds);
    sql += scope.clause;
    args.push(...scope.args);

    if (options.date) {
      sql += ' AND a.date = ?';
      args.push(options.date);
    }

    if (options.month) {
      sql += ' AND a.date >= ? AND a.date <= ?';
      args.push(`${options.month}-01`, `${options.month}-31`);
    }

    if (options.employeeId) {
      sql += ' AND a.employee_id = ?';
      args.push(options.employeeId);
    }

    if (options.status && options.status !== 'all') {
      sql += ' AND a.status = ?';
      args.push(options.status);
    }

    if (options.search && options.search.trim()) {
      const term = `%${options.search.trim()}%`;
      sql += ' AND (e.name LIKE ? OR e.employee_code LIKE ?)';
      args.push(term, term);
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

  async listDailyRecordsPaginated(options: {
    clientId?: string;
    allowedClientIds?: string[];
    date?: string;
    month?: string;
    employeeId?: string;
    status?: string;
    search?: string;
    limit: number;
    offset: number;
  }): Promise<{ records: DailyAttendanceRow[]; total: number; limit: number; offset: number; hasMore: boolean }> {
    let countSql = `SELECT COUNT(*) as total
                    FROM daily_attendance a
                    JOIN employees e ON a.employee_id = e.id
                    WHERE 1=1`;
    const countArgs: any[] = [];

    const scope = buildClientScopeClause('a.client_id', options.clientId, options.allowedClientIds);
    countSql += scope.clause;
    countArgs.push(...scope.args);
    if (options.date) {
      countSql += ' AND a.date = ?';
      countArgs.push(options.date);
    }
    if (options.month) {
      countSql += ' AND a.date >= ? AND a.date <= ?';
      countArgs.push(`${options.month}-01`, `${options.month}-31`);
    }
    if (options.employeeId) {
      countSql += ' AND a.employee_id = ?';
      countArgs.push(options.employeeId);
    }
    if (options.status && options.status !== 'all') {
      countSql += ' AND a.status = ?';
      countArgs.push(options.status);
    }
    if (options.search && options.search.trim()) {
      const term = `%${options.search.trim()}%`;
      countSql += ' AND (e.name LIKE ? OR e.employee_code LIKE ?)';
      countArgs.push(term, term);
    }

    const [totalRow, records] = await Promise.all([
      queryOne<{ total: number }>({ sql: countSql, args: countArgs }, this.c),
      this.getDailyRecords(options),
    ]);
    const total = Number(totalRow?.total || 0);
    return {
      records,
      total,
      limit: options.limit,
      offset: options.offset,
      hasMore: options.offset + records.length < total,
    };
  }

  /**
   * Slim covering-index lookup for duplicate detection during large attendance imports.
   */
  async getExistingDateKeys(options: {
    clientId?: string;
    month?: string;
  }): Promise<Set<string>> {
    let sql = `SELECT employee_id, date FROM daily_attendance WHERE 1=1`;
    const args: any[] = [];

    if (options.clientId && options.clientId !== 'all') {
      sql += ' AND client_id = ?';
      args.push(options.clientId);
    }
    if (options.month) {
      sql += ' AND date >= ? AND date <= ?';
      args.push(`${options.month}-01`, `${options.month}-31`);
    }

    const rows = await queryAll<{ employee_id: string; date: string }>({ sql, args }, this.c);
    const keys = new Set<string>();
    for (const r of rows) {
      keys.add(`${r.employee_id}_${r.date}`);
    }
    return keys;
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
      sql += ' AND c.date >= ? AND c.date <= ?';
      args.push(`${options.month}-01`, `${options.month}-31`);
    }

    sql += ' ORDER BY c.changed_at DESC';
    return queryAll<AttendanceCorrectionRow>({ sql, args }, this.c);
  }

  async getAttendanceDashboardStats(options: {
    clientId?: string;
    allowedClientIds?: string[];
    date?: string;
    month?: string;
  }): Promise<AttendanceDashboardStats> {
    const selectedDate = options.date || new Date().toISOString().substring(0, 10);
    const selectedMonth = options.month || selectedDate.substring(0, 7);
    const filterCompany = options.clientId && options.clientId !== 'all';
    const empScope = buildClientScopeClause('current_client_id', options.clientId, options.allowedClientIds);
    const attScope = buildClientScopeClause('client_id', options.clientId, options.allowedClientIds);

    // 1. Total Active Employees & distinct companies
    const empSql = `SELECT COUNT(*) as count, COUNT(DISTINCT current_client_id) as totalCompanies FROM employees WHERE status = 'active'${empScope.clause}`;

    // 2. Today's records (Aggregated in 1 query)
    const todaySql = `SELECT 
                      COUNT(CASE WHEN status IN ('P', 'CO', 'CL') THEN 1 END) as presentToday,
                      COUNT(CASE WHEN status = 'A' THEN 1 END) as absentToday,
                      COUNT(CASE WHEN status = 'HD' THEN 1 END) as halfDayToday,
                      COUNT(CASE WHEN status IN ('PL', 'SL', 'LWP', 'L') THEN 1 END) as onLeaveToday,
                      COUNT(CASE WHEN status = 'WO' THEN 1 END) as weeklyOffToday,
                      COUNT(CASE WHEN status IN ('H', 'PH', 'NH', 'FH', 'CHD') THEN 1 END) as holidayToday
                    FROM daily_attendance
                    WHERE date = ?${attScope.clause}`;
    const todayArgs: any[] = [selectedDate, ...attScope.args];

    // 3. Weekly summary (Single SQL query for 7 days ending at selectedDate)
    const baseDate = new Date(selectedDate);
    const startDateObj = new Date(baseDate);
    startDateObj.setDate(startDateObj.getDate() - 6);
    const startDateStr = startDateObj.toISOString().substring(0, 10);

    let weekSql = `SELECT date,
                          COUNT(CASE WHEN status IN ('P', 'CO', 'CL') THEN 1 END) as present,
                          COUNT(CASE WHEN status = 'A' THEN 1 END) as absent,
                          COUNT(CASE WHEN status = 'HD' THEN 1 END) as halfDay,
                          COUNT(CASE WHEN status IN ('PL', 'SL', 'LWP', 'L') THEN 1 END) as leave,
                          COUNT(CASE WHEN status = 'WO' THEN 1 END) as weeklyOff,
                          COUNT(CASE WHEN status IN ('H', 'PH', 'NH', 'FH', 'CHD') THEN 1 END) as holiday
                   FROM daily_attendance
                   WHERE date >= ? AND date <= ?${attScope.clause}`;
    const weekArgs: any[] = [startDateStr, selectedDate, ...attScope.args];
    weekSql += ' GROUP BY date ORDER BY date ASC';

    // 4. Monthly summary (Single fast aggregation query)
    const monthSql = `SELECT 
                      COUNT(CASE WHEN status IN ('P', 'CO', 'CL') THEN 1 END) as presentDays,
                      COUNT(CASE WHEN status = 'A' THEN 1 END) as absentDays,
                      COUNT(CASE WHEN status = 'HD' THEN 1 END) as halfDays,
                      COUNT(CASE WHEN status = 'CHD' THEN 1 END) as compensatoryHolidays,
                      COUNT(CASE WHEN status IN ('PL', 'SL', 'LWP', 'L') THEN 1 END) as leaveDays,
                      COUNT(CASE WHEN status = 'WO' THEN 1 END) as weeklyOffs,
                      COUNT(CASE WHEN status IN ('H', 'PH', 'NH', 'FH') THEN 1 END) as holidays,
                      COALESCE(SUM(working_hours), 0) as totalWorkingHours,
                      COALESCE(SUM(ot_hours), 0) as totalOvertimeHours
                    FROM daily_attendance
                    WHERE date >= ? AND date <= ?${attScope.clause}`;
    const monthArgs: any[] = [`${selectedMonth}-01`, `${selectedMonth}-31`, ...attScope.args];

    const [empCountRow, todayRow, weekRows, monthRow] = await Promise.all([
      queryOne<{ count: number; totalCompanies: number }>({ sql: empSql, args: empScope.args }, this.c),
      queryOne<{
        presentToday: number;
        absentToday: number;
        halfDayToday: number;
        onLeaveToday: number;
        weeklyOffToday: number;
        holidayToday: number;
      }>({ sql: todaySql, args: todayArgs }, this.c),
      queryAll<{
        date: string;
        present: number;
        absent: number;
        halfDay: number;
        leave: number;
        weeklyOff: number;
        holiday: number;
      }>({ sql: weekSql, args: weekArgs }, this.c),
      queryOne<{
        presentDays: number;
        absentDays: number;
        halfDays: number;
        compensatoryHolidays: number;
        leaveDays: number;
        weeklyOffs: number;
        holidays: number;
        totalWorkingHours: number;
        totalOvertimeHours: number;
      }>({ sql: monthSql, args: monthArgs }, this.c),
    ]);

    const totalActiveEmployees = Number(empCountRow?.count || 0);
    const totalCompanies = filterCompany ? 1 : Number(empCountRow?.totalCompanies || 0);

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

    const [yStr, mStr] = selectedMonth.split('-');
    const daysInMonth = new Date(parseInt(yStr, 10), parseInt(mStr, 10), 0).getDate();
    const pDays = monthRow?.presentDays || 0;
    const hdDays = monthRow?.halfDays || 0;
    const chdDays = monthRow?.compensatoryHolidays || 0;
    const lDays = monthRow?.leaveDays || 0;
    const woDays = monthRow?.weeklyOffs || 0;
    const hDays = monthRow?.holidays || 0;
    // FINAL PAYABLE DAYS BUSINESS RULE: Present + (Half Days * 0.5) + (CHD * 0.5) + Holidays
    // Exclude: Weekly Off (woDays), Absent, L, and LWP
    const totalPayableDays = calculatePayableDays({
      presentDays: pDays,
      halfDays: hdDays,
      compensatoryHolidays: chdDays,
      publicHolidays: hDays,
    });

    const presentToday = Number(todayRow?.presentToday || 0);
    const absentToday = Number(todayRow?.absentToday || 0);
    const halfDayToday = Number(todayRow?.halfDayToday || 0);
    const onLeaveToday = Number(todayRow?.onLeaveToday || 0);
    const weeklyOffToday = Number(todayRow?.weeklyOffToday || 0);
    const holidayToday = Number(todayRow?.holidayToday || 0);
    const markedToday = presentToday + absentToday + halfDayToday + onLeaveToday + weeklyOffToday + holidayToday;
    const unmarkedToday = Math.max(0, totalActiveEmployees - markedToday);

    const weeklyPresentDays = weeklySummary.reduce((sum, d) => sum + d.present + d.halfDay, 0);
    const weeklyTotalDays = weeklySummary.reduce(
      (sum, d) => sum + d.present + d.absent + d.halfDay + d.leave + d.weeklyOff + d.holiday,
      0
    );
    const weeklyAttendanceRate = weeklyTotalDays > 0 ? Math.round((weeklyPresentDays / weeklyTotalDays) * 100) : 0;

    const absentDays = Number(monthRow?.absentDays || 0);
    const monthTotal = pDays + absentDays + hdDays + lDays + woDays + hDays;
    const monthlyAttendanceRate = monthTotal > 0 ? Math.round(((pDays + hdDays) / monthTotal) * 100) : 0;

    return {
      totalCompanies,
      totalActiveEmployees,
      presentToday,
      absentToday,
      halfDayToday,
      onLeaveToday,
      weeklyOffToday,
      holidayToday,
      unmarkedToday,
      weeklyAttendanceRate,
      weeklyPresentDays,
      weeklyTotalDays,
      monthlyAttendanceRate,
      monthlyTotalWorkdays: monthTotal,
      weeklySummary,
      monthlySummary: {
        totalCalendarDays: daysInMonth,
        totalPayableDays: Math.round(totalPayableDays * 10) / 10,
        totalWorkingHours: Math.round((monthRow?.totalWorkingHours || 0) * 10) / 10,
        totalOvertimeHours: Math.round((monthRow?.totalOvertimeHours || 0) * 10) / 10,
        presentDays: pDays,
        absentDays,
        halfDays: hdDays,
        leaveDays: lDays,
        weeklyOffs: woDays,
        holidays: hDays,
      },
    };
  }

  /**
   * Scalable server-side SQL aggregation for MonthlyAttendanceOverviewKPIs.
   * Returns exact company/month totals in 2 fast SQL queries regardless of employee count (10,000+).
   */
  async getMonthlyOverviewKPIs(options: {
    clientId?: string;
    allowedClientIds?: string[];
    month: string;
  }) {
    const [yStr, mStr] = options.month.split('-');
    const year = parseInt(yStr, 10);
    const month = parseInt(mStr, 10);
    const daysInMonth = new Date(year, month, 0).getDate();
    const filterCompany = Boolean(options.clientId && options.clientId !== 'all');
    const empScope = buildClientScopeClause('current_client_id', options.clientId, options.allowedClientIds);
    const attScope = buildClientScopeClause('client_id', options.clientId, options.allowedClientIds);

    const empSql = `SELECT
                    COUNT(*) as totalEligibleEmployees,
                    COUNT(CASE WHEN status = 'active' THEN 1 END) as totalActiveEmployees,
                    COUNT(DISTINCT current_client_id) as totalCompanies
                  FROM employees
                  WHERE 1=1${empScope.clause}`;

    const startDate = `${options.month}-01`;
    const endDate = `${options.month}-31`;
    let aggSql = `SELECT
                    COUNT(*) as employeesWithAttendance,
                    COALESCE(SUM(p), 0) as presentDays,
                    COALESCE(SUM(a), 0) as absentDays,
                    COALESCE(SUM(hd), 0) as halfDays,
                    COALESCE(SUM(wo), 0) as weeklyOffDays,
                    COALESCE(SUM(pl), 0) as paidLeaveDays,
                    COALESCE(SUM(sl), 0) as sickLeaveDays,
                    COALESCE(SUM(cl), 0) as casualLeaveDays,
                    COALESCE(SUM(hol), 0) as holidayDays,
                    COALESCE(SUM(lwp), 0) as leaveWithoutPayDays,
                    COALESCE(SUM(gl), 0) as generalLeaveDays,
                    COALESCE(SUM(chd), 0) as compensatoryHolidayDays,
                    COALESCE(SUM(unm), 0) as explicitUnmarkedDays,
                    COALESCE(SUM(w_days), 0) as totalWorkingDays,
                    COALESCE(SUM(pay_days), 0) as totalPayableDays,
                    COALESCE(SUM(ot_hrs), 0) as totalOtHours,
                    COALESCE(SUM(CASE WHEN p > 0 THEN 1 ELSE 0 END), 0) as employeesWithPresent,
                    COALESCE(SUM(CASE WHEN a > 0 THEN 1 ELSE 0 END), 0) as employeesWithAbsent,
                    COALESCE(SUM(CASE WHEN hd > 0 THEN 1 ELSE 0 END), 0) as employeesWithHalfDay,
                    COALESCE(SUM(CASE WHEN wo > 0 THEN 1 ELSE 0 END), 0) as employeesWithWeeklyOff,
                    COALESCE(SUM(CASE WHEN pl > 0 THEN 1 ELSE 0 END), 0) as employeesWithPaidLeave,
                    COALESCE(SUM(CASE WHEN sl > 0 THEN 1 ELSE 0 END), 0) as employeesWithSickLeave,
                    COALESCE(SUM(CASE WHEN cl > 0 THEN 1 ELSE 0 END), 0) as employeesWithCasualLeave,
                    COALESCE(SUM(CASE WHEN hol > 0 THEN 1 ELSE 0 END), 0) as employeesWithHoliday,
                    COALESCE(SUM(CASE WHEN (lwp + gl) > 0 THEN 1 ELSE 0 END), 0) as employeesWithLwp,
                    COALESCE(SUM(CASE WHEN marked < ? THEN 1 ELSE 0 END), 0) as employeesWithUnmarkedFromAtt
                  FROM (
                    SELECT
                      employee_id,
                      COUNT(CASE WHEN status IN ('P', 'CO', 'CL') THEN 1 END) as p,
                      COUNT(CASE WHEN status = 'A' THEN 1 END) as a,
                      COUNT(CASE WHEN status = 'HD' THEN 1 END) as hd,
                      COUNT(CASE WHEN status = 'WO' THEN 1 END) as wo,
                      COUNT(CASE WHEN status = 'PL' THEN 1 END) as pl,
                      COUNT(CASE WHEN status = 'SL' THEN 1 END) as sl,
                      COUNT(CASE WHEN status = 'CL' THEN 1 END) as cl,
                      COUNT(CASE WHEN status IN ('H', 'PH', 'NH', 'FH') THEN 1 END) as hol,
                      COUNT(CASE WHEN status = 'LWP' THEN 1 END) as lwp,
                      COUNT(CASE WHEN status = 'L' THEN 1 END) as gl,
                      COUNT(CASE WHEN status = 'CHD' THEN 1 END) as chd,
                      COUNT(CASE WHEN status = 'UNMARKED' THEN 1 END) as unm,
                      COUNT(CASE WHEN status != 'UNMARKED' THEN 1 END) as marked,
                      COALESCE(SUM(CASE WHEN status IN ('P', 'OT', 'PH', 'H', 'NH', 'FH', 'CO', 'CL') THEN 1.0 WHEN status IN ('HD', 'CHD') THEN 0.5 ELSE 0.0 END), 0) as w_days,
                      COALESCE(SUM(CASE WHEN status IN ('P', 'OT', 'PH', 'H', 'NH', 'FH', 'CO', 'CL') THEN 1.0 WHEN status IN ('HD', 'CHD') THEN 0.5 ELSE 0.0 END), 0) as pay_days,
                      COALESCE(SUM(ot_hours), 0) as ot_hrs
                    FROM daily_attendance
                    WHERE date >= ? AND date <= ?${attScope.clause}`;
    const aggArgs: any[] = [daysInMonth, startDate, endDate, ...attScope.args];
    aggSql += ' GROUP BY employee_id ) sub';

    const [empRow, aggRow] = await Promise.all([
      queryOne<{
        totalEligibleEmployees: number;
        totalActiveEmployees: number;
        totalCompanies: number;
      }>({ sql: empSql, args: empScope.args }, this.c),
      queryOne<Record<string, number>>({ sql: aggSql, args: aggArgs }, this.c),
    ]);

    const totalEligibleEmployees = Number(empRow?.totalEligibleEmployees || 0);
    const totalActiveEmployees = Number(empRow?.totalActiveEmployees || 0);
    const totalCompanies = filterCompany ? 1 : Number(empRow?.totalCompanies || 0);
    const employeesWithAttendance = Number(aggRow?.employeesWithAttendance || 0);
    const employeesWithZeroAttendance = Math.max(0, totalEligibleEmployees - employeesWithAttendance);

    const presentDays = Number(aggRow?.presentDays || 0);
    const absentDays = Number(aggRow?.absentDays || 0);
    const halfDays = Number(aggRow?.halfDays || 0);
    const weeklyOffDays = Number(aggRow?.weeklyOffDays || 0);
    const paidLeaveDays = Number(aggRow?.paidLeaveDays || 0);
    const sickLeaveDays = Number(aggRow?.sickLeaveDays || 0);
    const casualLeaveDays = Number(aggRow?.casualLeaveDays || 0);
    const holidayDays = Number(aggRow?.holidayDays || 0);
    const leaveWithoutPayDays = Number(aggRow?.leaveWithoutPayDays || 0);
    const generalLeaveDays = Number(aggRow?.generalLeaveDays || 0);
    const compensatoryHolidayDays = Number(aggRow?.compensatoryHolidayDays || 0);
    const totalLeaveDays = paidLeaveDays + sickLeaveDays + casualLeaveDays + leaveWithoutPayDays + generalLeaveDays;
    const totalTracked = presentDays + absentDays + halfDays + totalLeaveDays;
    const attendancePercentage =
      totalTracked > 0 ? Math.round(((presentDays + halfDays * 0.5) / totalTracked) * 100) : 0;

    const totalMarkedAcrossAtt =
      presentDays + absentDays + halfDays + weeklyOffDays + totalLeaveDays + holidayDays + compensatoryHolidayDays;
    const unmarkedDays = Math.max(0, totalEligibleEmployees * daysInMonth - totalMarkedAcrossAtt);

    return {
      year,
      month,
      period: options.month,
      totalActiveEmployees,
      totalEligibleEmployees,
      employeesWithAttendance,
      employeesWithZeroAttendance,
      totalCompanies,
      presentDays,
      absentDays,
      halfDays,
      weeklyOffDays,
      paidLeaveDays,
      sickLeaveDays,
      casualLeaveDays,
      holidayDays,
      leaveWithoutPayDays,
      totalLeaveDays,
      unmarkedDays,
      totalWorkingDays: Math.round(Number(aggRow?.totalWorkingDays || 0) * 10) / 10,
      totalPayableDays: Math.round(Number(aggRow?.totalPayableDays || 0) * 10) / 10,
      totalOtHours: Math.round(Number(aggRow?.totalOtHours || 0) * 10) / 10,
      attendancePercentage,
      employeesWithPresent: Number(aggRow?.employeesWithPresent || 0),
      employeesWithAbsent: Number(aggRow?.employeesWithAbsent || 0),
      employeesWithHalfDay: Number(aggRow?.employeesWithHalfDay || 0),
      employeesWithWeeklyOff: Number(aggRow?.employeesWithWeeklyOff || 0),
      employeesWithPaidLeave: Number(aggRow?.employeesWithPaidLeave || 0),
      employeesWithSickLeave: Number(aggRow?.employeesWithSickLeave || 0),
      employeesWithCasualLeave: Number(aggRow?.employeesWithCasualLeave || 0),
      employeesWithHoliday: Number(aggRow?.employeesWithHoliday || 0),
      employeesWithLwp: Number(aggRow?.employeesWithLwp || 0),
      employeesWithUnmarked:
        Number(aggRow?.employeesWithUnmarkedFromAtt || 0) + employeesWithZeroAttendance,
    };
  }


  async getComprehensiveMonthlySummary(options: {
    month: string;
    clientId?: string;
    allowedClientIds?: string[];
    employeeId?: string;
  }): Promise<EmployeeMonthlySummary[]> {
    const [yStr, mStr] = options.month.split('-');
    const year = parseInt(yStr, 10);
    const month = parseInt(mStr, 10);
    const daysInMonth = new Date(year, month, 0).getDate();
    const empScope = buildClientScopeClause('e.current_client_id', options.clientId, options.allowedClientIds);
    const attScope = buildClientScopeClause('a.client_id', options.clientId, options.allowedClientIds);

    // Query employees (summary projection only — avoids fetching unused PII columns)
    let empSql = `SELECT e.id, e.employee_code, e.name, e.current_client_id, e.department, e.designation, c.name as client_name
                  FROM employees e
                  JOIN client_companies c ON e.current_client_id = c.id
                  WHERE 1=1${empScope.clause}`;
    const empArgs: any[] = [...empScope.args];
    if (options.employeeId) {
      empSql += ' AND e.id = ?';
      empArgs.push(options.employeeId);
    }
    empSql += ' ORDER BY e.name ASC';

    // Query lightweight attendance records for this month (avoids duplicate joins and payload overhead)
    let recSql = `SELECT a.employee_id, a.date, a.status, a.in_time, a.out_time, a.is_next_day,
                         a.working_hours, a.regular_hours, a.ot_hours, a.approved_ot_hours
                  FROM daily_attendance a
                  WHERE a.date >= ? AND a.date <= ?${attScope.clause}`;
    const recArgs: any[] = [`${options.month}-01`, `${options.month}-31`, ...attScope.args];
    if (options.employeeId) {
      recSql += ' AND a.employee_id = ?';
      recArgs.push(options.employeeId);
    }

    const [employees, records] = await Promise.all([
      queryAll<{
        id: string;
        employee_code: string;
        name: string;
        current_client_id: string;
        client_name: string;
        department: string;
        designation: string;
      }>({ sql: empSql, args: empArgs }, this.c),
      queryAll<{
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
      }>({ sql: recSql, args: recArgs }, this.c),
    ]);

    const recsByEmp = new Map<string, typeof records>();
    for (const r of records) {
      const list = recsByEmp.get(r.employee_id) || [];
      list.push(r);
      recsByEmp.set(r.employee_id, list);
    }

    const summaries: EmployeeMonthlySummary[] = [];

    for (const emp of employees) {
      const empRecs = recsByEmp.get(emp.id) || [];
      if (empRecs.length === 0) continue;
      let presentDays = 0;
      let absentDays = 0;
      let halfDays = 0;
      let publicHolidays = 0; // PH (1.0 Working Day)
      let nationalHolidays = 0; // NH (1.0 Present Day)
      let festivalHolidays = 0; // FH (1.0 Present Day)
      let compensatoryHolidays = 0; // CHD (0.5 Present Day)
      let compensatoryOffs = 0; // CO (1.0 Working Day)
      let paidLeaves = 0;
      let casualLeave = 0;
      let generalLeaves = 0;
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
          case 'PH':
            publicHolidays += 1;
            break;
          case 'NH':
            nationalHolidays += 1;
            break;
          case 'FH':
            festivalHolidays += 1;
            break;
          case 'CHD':
            compensatoryHolidays += 1;
            break;
          case 'CO':
            compensatoryOffs += 1;
            break;
          case 'WO':
            weeklyOffs += 1;
            break;
          case 'CL':
            casualLeave += 1;
            break;
          case 'L':
            generalLeaves += 1;
            break;
          case 'PL':
          case 'SL':
            paidLeaves += 1;
            break;
          case 'H':
            holidays += 1;
            break;
          case 'LWP':
            unpaidLeaves += 1;
            break;
        }
      }

      const purePresentDays = presentDays;
      const effectivePresentDays = calculatePresentDays({
        presentDays: purePresentDays,
        compensatoryOffs,
        casualLeaves: casualLeave,
        halfDays,
        compensatoryHolidays,
        nationalHolidays,
        festivalHolidays,
      });

      // Total Working Days calculation (separate field)
      const totalWorkingDays = calculateTotalWorkingDays({
        presentDays: purePresentDays,
        publicHolidays,
        nationalHolidays,
        festivalHolidays,
        compensatoryHolidays,
        compensatoryOffs,
        casualLeaves: casualLeave,
        halfDays,
        holidays,
      });

      // FINAL PAYABLE DAYS BUSINESS RULE:
      // Payable Days = Present Days + PH (Weekly Off, Absent, and LWP strictly excluded)
      const totalPayableDays = calculatePayableDays({
        presentDays: purePresentDays,
        publicHolidays,
        nationalHolidays,
        festivalHolidays,
        compensatoryHolidays,
        compensatoryOffs,
        casualLeaves: casualLeave,
        halfDays,
        holidays,
      });
      presentDays = effectivePresentDays;
      const leaveDays = paidLeaves + casualLeave + unpaidLeaves + generalLeaves;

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
        purePresentDays,
        presentDays,
        publicHolidays,
        nationalHolidays,
        festivalHolidays,
        compensatoryHolidays,
        compensatoryOffs,
        casualLeave,
        generalLeaves,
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
        totalCalculatedOtHours: Math.round(totalCalculatedOtHours * 100) / 100,
        totalApprovedOtHours: Math.round(totalApprovedOtHours * 100) / 100,
        totalOvertimeHours: Math.round(totalCalculatedOtHours * 100) / 100,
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
    publicHolidays: number;
    payableDays: number;
    totalWorkingDays: number;
    otHours: number;
  }> {
    const records = await this.getDailyRecords({ employeeId, month });
    let presentDays = 0;
    let compensatoryOffs = 0;
    let casualLeaves = 0;
    let generalLeaves = 0;
    let halfDays = 0;
    let absentDays = 0;
    let weeklyOffs = 0;
    let paidLeaves = 0;
    let holidays = 0;
    let publicHolidays = 0;
    let nationalHolidays = 0;
    let festivalHolidays = 0;
    let compensatoryHolidays = 0;
    let otHours = 0;

    for (const r of records) {
      otHours += r.ot_hours || 0;
      switch (r.status) {
        case 'P':
          presentDays += 1;
          break;
        case 'CO':
          compensatoryOffs += 1;
          break;
        case 'CL':
          casualLeaves += 1;
          break;
        case 'L':
          generalLeaves += 1;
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
          paidLeaves += 1;
          break;
        case 'PH':
          publicHolidays += 1;
          holidays += 1;
          break;
        case 'NH':
          nationalHolidays += 1;
          holidays += 1;
          break;
        case 'FH':
          festivalHolidays += 1;
          holidays += 1;
          break;
        case 'CHD':
          compensatoryHolidays += 1;
          holidays += 1;
          break;
        case 'H':
          holidays += 1;
          break;
        default:
          break;
      }
    }

    const payableDays = calculatePayableDays({
      presentDays,
      compensatoryOffs,
      casualLeaves,
      publicHolidays,
      nationalHolidays,
      festivalHolidays,
      compensatoryHolidays,
      halfDays,
    });
    const totalWorkingDays = calculateTotalWorkingDays({
      presentDays,
      compensatoryOffs,
      casualLeaves,
      publicHolidays,
      nationalHolidays,
      festivalHolidays,
      compensatoryHolidays,
      halfDays,
    });
    const effectivePresentDays = calculatePresentDays({
      presentDays,
      compensatoryOffs,
      casualLeaves,
      halfDays,
      compensatoryHolidays,
      nationalHolidays,
      festivalHolidays,
    });

    return {
      totalDays: records.length,
      presentDays: effectivePresentDays,
      halfDays,
      absentDays,
      weeklyOffs,
      paidLeaves,
      holidays,
      publicHolidays,
      payableDays,
      totalWorkingDays,
      otHours: Math.round(otHours * 100) / 100,
    };
  }
}
