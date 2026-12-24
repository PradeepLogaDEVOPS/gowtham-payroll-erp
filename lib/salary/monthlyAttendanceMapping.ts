import type { Client } from '@libsql/client';
import { getDatabaseClient, queryAll, queryOne, execute } from '../db/sqlite';
import { getCompanyMonthCalendarMetrics, getCompanyYearCalendarMetrics } from '../attendance/calendarConfigRepo';
import { calculatePresentDays, calculateTotalWorkingDays, calculatePayableDays } from '../attendance/calculations';
import { calculateReferenceRates } from './rateCalculator';
import { FormulaExecutionEngine } from './formulaExecutionEngine';

export type MonthlyMappingStatus = 'Not Imported' | 'Matched' | 'Confirmed' | 'Warning' | 'Unmatched';

export interface MonthlyAttendanceMappingPreview {
  clientId: string;
  employeeId: string;
  sourceEmployeeId: string;
  erpEmployeeId: string;
  employeeName: string;
  year: number;
  month: number;
  period: string;
  calendarDays: number;
  weeklyOffScheduled: number;
  holidaysScheduled: number;
  scheduledWorkingDays: number;
  presentDays: number;
  absentDays: number;
  weeklyOffs: number;
  publicHolidays: number;
  halfDays: number;
  leaveDays: number;
  actualWorkingDays: number;
  payableDays: number;
  otHours: number;
  recordCount: number;
  importBatchId: string | null;
  importReference: string | null;
  lastUpdated: string | null;
  mappingStatus: MonthlyMappingStatus;
  confirmedBy: string | null;
  confirmedAt: string | null;
  payrollBlocked: boolean;
  warnings: string[];
  ratePerDay: number;
  incentiveRatePerHour: number;
}

export interface YearMonthTrackingRow {
  year: number;
  month: number;
  period: string;
  monthLabel: string;
  importStatus: 'Imported' | 'Not Imported';
  matchedEmployeeStatus: 'Matched' | 'Not Matched';
  scheduledWorkingDays: number;
  actualWorkingDays: number;
  payableDays: number;
  otHours: number;
  mappingStatus: MonthlyMappingStatus;
  importBatchId: string | null;
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export async function getEmployeeMonthlyAttendanceMapping(options: {
  clientId: string;
  employeeId: string;
  year: number;
  month: number;
  salaryStructureId?: string | null;
  totalActual?: number;
  basicPlusDa?: number;
  customDb?: Client;
}): Promise<{
  preview: MonthlyAttendanceMappingPreview;
  yearTracking: YearMonthTrackingRow[];
}> {
  const db = options.customDb || getDatabaseClient();
  const { clientId, employeeId, year, month } = options;
  const period = `${year}-${String(month).padStart(2, '0')}`;

  // 1. Strict client + internal employee ID lookup (never match by name)
  const emp = await queryOne<{
    id: string;
    employee_code: string;
    old_code: string | null;
    name: string;
    current_client_id: string;
  }>(
    {
      sql: `SELECT id, employee_code, old_code, name, current_client_id
            FROM employees
            WHERE id = ? AND current_client_id = ?
            LIMIT 1`,
      args: [employeeId, clientId],
    },
    db
  );

  if (!emp) {
    throw new Error(`Employee '${employeeId}' does not belong to selected client company '${clientId}'.`);
  }

  // 2. Fetch 12-month calendar metrics for the selected company & year
  const yearCalendar = await getCompanyYearCalendarMetrics(year, clientId, db);
  const selectedCal = yearCalendar[month - 1] || (await getCompanyMonthCalendarMetrics(period, clientId, db));

  // 3. Fetch all daily_attendance rows for this exact (clientId, employeeId, year)
  const yearDailyRows = await queryAll<{
    date: string;
    status: string;
    ot_hours: number;
    approved_ot_hours: number | null;
    updated_at: string;
  }>(
    {
      sql: `SELECT date, status, COALESCE(ot_hours, 0) as ot_hours, approved_ot_hours, updated_at
            FROM daily_attendance
            WHERE client_id = ? AND employee_id = ? AND date LIKE ?
            ORDER BY date ASC`,
      args: [clientId, employeeId, `${year}-%`],
    },
    db
  );

  // 4. Fetch import batches for (clientId, year)
  const yearBatches = await queryAll<{
    id: string;
    period: string;
    file_name: string;
    status: string;
    uploaded_at: string;
  }>(
    {
      sql: `SELECT id, period, file_name, status, uploaded_at
            FROM attendance_import_batches
            WHERE client_id = ? AND period LIKE ?
            ORDER BY uploaded_at DESC`,
      args: [clientId, `${year}-%`],
    },
    db
  );

  const latestBatchByPeriod = new Map<string, (typeof yearBatches)[0]>();
  for (const b of yearBatches) {
    if (!latestBatchByPeriod.has(b.period)) {
      latestBatchByPeriod.set(b.period, b);
    }
  }

  // 5. Fetch saved monthly_attendance_mappings for (clientId, employeeId, year)
  let savedMappings: Array<{
    period: string;
    mapping_status: MonthlyMappingStatus;
    source_employee_id: string | null;
    import_batch_id: string | null;
    confirmed_by: string | null;
    confirmed_at: string | null;
  }> = [];
  try {
    savedMappings = await queryAll(
      {
        sql: `SELECT period, mapping_status, source_employee_id, import_batch_id, confirmed_by, confirmed_at
              FROM monthly_attendance_mappings
              WHERE client_id = ? AND employee_id = ? AND year = ?`,
        args: [clientId, employeeId, year],
      },
      db
    );
  } catch {}
  const savedMapByPeriod = new Map(savedMappings.map((m) => [m.period, m]));

  // Group daily rows by YYYY-MM
  const rowsByPeriod = new Map<string, typeof yearDailyRows>();
  for (const r of yearDailyRows) {
    const p = r.date.slice(0, 7);
    const arr = rowsByPeriod.get(p) || [];
    arr.push(r);
    rowsByPeriod.set(p, arr);
  }

  const summarizePeriod = (pStr: string, recs: typeof yearDailyRows) => {
    let presentDays = 0;
    let compensatoryOffs = 0;
    let casualLeaves = 0;
    let absentDays = 0;
    let weeklyOffs = 0;
    let publicHolidays = 0;
    let nationalHolidays = 0;
    let festivalHolidays = 0;
    let compensatoryHolidays = 0;
    let halfDays = 0;
    let leaveDays = 0;
    let otHours = 0;
    let lastUpdated: string | null = null;
    const seenDates = new Set<string>();
    let duplicateDateCount = 0;

    for (const r of recs) {
      if (seenDates.has(r.date)) duplicateDateCount += 1;
      seenDates.add(r.date);
      if (!lastUpdated || r.updated_at > lastUpdated) lastUpdated = r.updated_at;
      const recOt = r.approved_ot_hours !== null && r.approved_ot_hours > 0 ? r.approved_ot_hours : Number(r.ot_hours || 0);
      otHours += recOt;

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
        case 'A':
          absentDays += 1;
          break;
        case 'WO':
          weeklyOffs += 1;
          break;
        case 'PH':
        case 'H':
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
        case 'HD':
          halfDays += 1;
          break;
        case 'PL':
        case 'SL':
        case 'LWP':
        case 'L':
          leaveDays += 1;
          break;
      }
    }

    const actualWorkingDays = calculateTotalWorkingDays({
      presentDays,
      compensatoryOffs,
      casualLeaves,
      publicHolidays,
      nationalHolidays,
      festivalHolidays,
      compensatoryHolidays,
      halfDays,
    });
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
      presentDays: effectivePresentDays,
      absentDays,
      weeklyOffs,
      publicHolidays,
      halfDays,
      leaveDays,
      actualWorkingDays,
      payableDays,
      otHours: Math.round(otHours * 100) / 100,
      lastUpdated,
      duplicateDateCount,
    };
  };

  // Build 12-month tracking
  const yearTracking: YearMonthTrackingRow[] = yearCalendar.map((cal, idx) => {
    const mNum = idx + 1;
    const pStr = `${year}-${String(mNum).padStart(2, '0')}`;
    const recs = rowsByPeriod.get(pStr) || [];
    const batch = latestBatchByPeriod.get(pStr);
    const savedMap = savedMapByPeriod.get(pStr);
    const sum = summarizePeriod(pStr, recs);

    const hasAttendance = recs.length > 0;
    let mappingStatus: MonthlyMappingStatus = 'Not Imported';
    if (hasAttendance) {
      mappingStatus =
        savedMap?.mapping_status === 'Confirmed'
          ? 'Confirmed'
          : sum.duplicateDateCount > 0
          ? 'Warning'
          : 'Matched';
    }

    return {
      year,
      month: mNum,
      period: pStr,
      monthLabel: `${MONTH_LABELS[idx]} ${year}`,
      importStatus: hasAttendance ? 'Imported' : 'Not Imported',
      matchedEmployeeStatus: hasAttendance ? 'Matched' : 'Not Matched',
      scheduledWorkingDays: cal.scheduledWorkingDays,
      actualWorkingDays: sum.actualWorkingDays,
      payableDays: sum.payableDays,
      otHours: sum.otHours,
      mappingStatus,
      importBatchId: batch?.id || savedMap?.import_batch_id || null,
    };
  });

  // Build detailed preview for the selected (year, month)
  const selectedRecs = rowsByPeriod.get(period) || [];
  const selectedSum = summarizePeriod(period, selectedRecs);
  const selectedBatch = latestBatchByPeriod.get(period);
  const selectedSaved = savedMapByPeriod.get(period);

  const warnings: string[] = [];
  if (selectedRecs.length === 0) {
    warnings.push(`No attendance uploaded for ${period}. Payroll calculations are blocked until attendance is imported.`);
  } else {
    if (selectedRecs.length < selectedCal.totalCalendarDays) {
      warnings.push(`Partial attendance: ${selectedRecs.length} of ${selectedCal.totalCalendarDays} calendar days recorded.`);
    }
    if (selectedSum.duplicateDateCount > 0) {
      warnings.push(`Detected ${selectedSum.duplicateDateCount} duplicate date records in ${period}.`);
    }
  }

  let mappingStatus: MonthlyMappingStatus = 'Not Imported';
  if (selectedRecs.length > 0) {
    if (selectedSaved?.mapping_status === 'Confirmed') {
      mappingStatus = 'Confirmed';
    } else if (warnings.length > 0) {
      mappingStatus = 'Warning';
    } else {
      mappingStatus = 'Matched';
    }
  }

  // Reference rates for this exact month using salary inputs (or active structure)
  let totalActual = options.totalActual;
  let basicPlusDa = options.basicPlusDa;
  if (totalActual === undefined || basicPlusDa === undefined) {
    const struct = await queryOne<{
      basic_paise: number;
      da_paise: number;
      total_actual_earnings_paise: number;
    }>(
      {
        sql: `SELECT basic_paise, da_paise, total_actual_earnings_paise
              FROM salary_structures
              WHERE employee_id = ? AND is_active = 1
              ORDER BY version DESC, effective_from DESC
              LIMIT 1`,
        args: [employeeId],
      },
      db
    );
    if (struct) {
      basicPlusDa = basicPlusDa ?? (struct.basic_paise + struct.da_paise) / 100;
      totalActual = totalActual ?? struct.total_actual_earnings_paise / 100;
    }
  }

  const formulaEngine = new FormulaExecutionEngine(db);
  await formulaEngine.preloadActiveFormulas(period);
  const rateFormula = await formulaEngine.getActiveFormula('rate_per_day', period, clientId);
  const incFormula = await formulaEngine.getActiveFormula('incentive_rate_per_hour', period, clientId);

  const rates = calculateReferenceRates({
    actualBasic: basicPlusDa || 0,
    actualDa: 0,
    actualBasicPlusDa: basicPlusDa || 0,
    totalActual: totalActual || 0,
    scheduledWorkingDays: selectedCal.scheduledWorkingDays,
    ratePerDayFormula: rateFormula?.formulaText,
    incentiveRateFormula: incFormula?.formulaText,
  });

  return {
    preview: {
      clientId,
      employeeId: emp.id,
      sourceEmployeeId: selectedSaved?.source_employee_id || emp.old_code || emp.employee_code,
      erpEmployeeId: emp.employee_code,
      employeeName: emp.name,
      year,
      month,
      period,
      calendarDays: selectedCal.totalCalendarDays,
      weeklyOffScheduled: selectedCal.weeklyOffDays,
      holidaysScheduled: selectedCal.holidayDays,
      scheduledWorkingDays: selectedCal.scheduledWorkingDays,
      presentDays: selectedSum.presentDays,
      absentDays: selectedSum.absentDays,
      weeklyOffs: selectedSum.weeklyOffs,
      publicHolidays: selectedSum.publicHolidays,
      halfDays: selectedSum.halfDays,
      leaveDays: selectedSum.leaveDays,
      actualWorkingDays: selectedSum.actualWorkingDays,
      payableDays: selectedSum.payableDays,
      otHours: selectedSum.otHours,
      recordCount: selectedRecs.length,
      importBatchId: selectedBatch?.id || selectedSaved?.import_batch_id || null,
      importReference: selectedBatch
        ? `${selectedBatch.file_name} (${selectedBatch.id})`
        : selectedRecs.length > 0
        ? `Direct/Imported (${selectedRecs.length} days)`
        : null,
      lastUpdated: selectedSum.lastUpdated,
      mappingStatus,
      confirmedBy: selectedSaved?.confirmed_by || null,
      confirmedAt: selectedSaved?.confirmed_at || null,
      payrollBlocked: selectedRecs.length === 0,
      warnings,
      ratePerDay: rates.ratePerDay,
      incentiveRatePerHour: rates.incentiveRatePerHour,
    },
    yearTracking,
  };
}

export async function confirmEmployeeMonthlyAttendanceMapping(options: {
  clientId: string;
  employeeId: string;
  salaryStructureId?: string | null;
  year: number;
  month: number;
  sourceEmployeeId?: string;
  confirmOverwrite?: boolean;
  userEmail: string;
  notes?: string;
  customDb?: Client;
}): Promise<MonthlyAttendanceMappingPreview> {
  const db = options.customDb || getDatabaseClient();
  const period = `${options.year}-${String(options.month).padStart(2, '0')}`;

  const { preview } = await getEmployeeMonthlyAttendanceMapping({
    clientId: options.clientId,
    employeeId: options.employeeId,
    year: options.year,
    month: options.month,
    salaryStructureId: options.salaryStructureId,
    customDb: db,
  });

  if (preview.recordCount === 0) {
    throw new Error(`Cannot confirm mapping for ${period}: attendance is Not Imported.`);
  }

  const existing = await queryOne<{ id: string; mapping_status: string }>(
    {
      sql: `SELECT id, mapping_status FROM monthly_attendance_mappings
            WHERE client_id = ? AND employee_id = ? AND period = ? LIMIT 1`,
      args: [options.clientId, options.employeeId, period],
    },
    db
  );

  if (existing && existing.mapping_status === 'Confirmed' && !options.confirmOverwrite) {
    throw new Error(
      `Monthly attendance mapping for ${period} is already Confirmed. Pass confirmOverwrite=true to update.`
    );
  }

  const now = new Date().toISOString();
  const id = existing?.id || `map_${options.clientId}_${options.employeeId}_${period}`;
  const sourceId = (options.sourceEmployeeId || preview.sourceEmployeeId).trim();

  await execute(
    {
      sql: `INSERT INTO monthly_attendance_mappings (
              id, client_id, employee_id, salary_structure_id, year, month, period,
              import_batch_id, source_employee_id, mapping_status, confirmed_by, confirmed_at,
              notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Confirmed', ?, ?, ?, ?, ?)
            ON CONFLICT(client_id, employee_id, period) DO UPDATE SET
              salary_structure_id = excluded.salary_structure_id,
              import_batch_id = excluded.import_batch_id,
              source_employee_id = excluded.source_employee_id,
              mapping_status = 'Confirmed',
              confirmed_by = excluded.confirmed_by,
              confirmed_at = excluded.confirmed_at,
              notes = excluded.notes,
              updated_at = excluded.updated_at`,
      args: [
        id,
        options.clientId,
        options.employeeId,
        options.salaryStructureId || null,
        options.year,
        options.month,
        period,
        preview.importBatchId,
        sourceId,
        options.userEmail,
        now,
        options.notes || null,
        now,
        now,
      ],
    },
    db
  );

  await execute(
    {
      sql: `INSERT INTO audit_logs (
              id, user_id, user_email, action, module, record_id, client_id,
              previous_value_json, new_value_json, reason, timestamp
            ) VALUES (?, ?, ?, 'CONFIRM_ATTENDANCE_MAPPING', 'salary_master', ?, ?, ?, ?, ?, ?)`,
      args: [
        `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        options.userEmail,
        options.userEmail,
        id,
        options.clientId,
        existing ? JSON.stringify(existing) : null,
        JSON.stringify({ period, sourceEmployeeId: sourceId, payableDays: preview.payableDays, otHours: preview.otHours }),
        options.notes || `Confirmed monthly attendance mapping for ${period}`,
        now,
      ],
    },
    db
  );

  const updated = await getEmployeeMonthlyAttendanceMapping({
    clientId: options.clientId,
    employeeId: options.employeeId,
    year: options.year,
    month: options.month,
    salaryStructureId: options.salaryStructureId,
    customDb: db,
  });

  return updated.preview;
}
