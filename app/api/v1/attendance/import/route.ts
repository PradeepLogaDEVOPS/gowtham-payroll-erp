import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { AttendanceRepository } from '@/lib/db/repositories/attendanceRepository';
import { EmployeeRepository } from '@/lib/db/repositories/employeeRepository';
import { ClientRepository } from '@/lib/db/repositories/clientRepository';
import { requireAuth, requireRole, requireClientAccess, resolveAuthorizedClientIds, handleApiError } from '@/lib/auth/serverAuth';
import type { AttendanceCode } from '@/lib/types/domain';
import { normalizeTime, createAttendanceEmployeeMatcher } from '@/lib/excel/attendanceImport';
import { calculateAttendanceHours } from '@/lib/attendance/calculations';
import { ATTENDANCE_CODE_ENUM } from '@/lib/validations/attendance';

const ALLOWED_STATUSES: AttendanceCode[] = [...ATTENDANCE_CODE_ENUM];

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    const { searchParams } = new URL(request.url);
    const clientId = searchParams.get('clientId') || undefined;

    const authorizedIds = resolveAuthorizedClientIds(user, clientId);
    const effectiveClientId =
      authorizedIds !== null && authorizedIds.length === 1 ? authorizedIds[0] : clientId !== 'all' ? clientId : undefined;

    const attendanceRepo = new AttendanceRepository();
    const allBatches = await attendanceRepo.getImportBatches({ clientId: effectiveClientId });
    const batches =
      authorizedIds !== null
        ? allBatches.filter((b) => authorizedIds.includes(b.client_id))
        : allBatches;
    return NextResponse.json({ ok: true, batches });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    requireRole(user, ['superAdmin', 'hrAdmin', 'operations']);

    const body = await request.json();
    const {
      clientId,
      period,
      fileName = 'attendance_import.xlsx',
      rows,
      commit = true,
      overwriteExisting = false,
      allowInactive = false,
    } = body;

    const authorizedIds = resolveAuthorizedClientIds(user, clientId);
    const scopedClientId =
      authorizedIds !== null && authorizedIds.length === 1
        ? authorizedIds[0]
        : clientId && clientId !== 'all'
        ? clientId
        : undefined;
    if (authorizedIds !== null && !scopedClientId) {
      return NextResponse.json(
        { ok: false, error: 'A specific authorized clientId is required for attendance import' },
        { status: 400 }
      );
    }

    if (!Array.isArray(rows) || rows.length === 0) {
      return NextResponse.json({ ok: false, error: 'A non-empty rows array is required' }, { status: 400 });
    }

    const empRepo = new EmployeeRepository();
    const attendanceRepo = new AttendanceRepository();

    // Ultra-slim employee lookup for matching only (no 5,000-row cap, no JOIN, no PII)
    const allEmployees = await empRepo.listForAttendanceMatching(scopedClientId);

    const employeeMatcher = createAttendanceEmployeeMatcher(allEmployees, scopedClientId);

    // Slim covering-index query for existing DB keys (avoids multi-MB full row join)
    const existingDbKeys = await attendanceRepo.getExistingDateKeys({
      clientId: scopedClientId,
      month: period || undefined,
    });

    const validRecords: any[] = [];
    const errorDetails: Array<{
      rowNumber: number;
      columnName?: string;
      rawValue?: string;
      errorMessage: string;
      severity: 'error' | 'warning';
    }> = [];

    const seenInFile = new Set<string>();
    const matchedEmployeeIds = new Set<string>();
    let duplicateCount = 0;

    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx];
      const rowNum = idx + 2; // header is row 1
      const empCode = String(row.employeeId || row.employeeCode || row['Employee ID'] || '').trim().toUpperCase();
      const empName = String(row.employeeName || row['Employee Name'] || '').trim();
      const date = String(row.date || row.attendanceDate || row['Attendance Date'] || '').trim();
      let status = String(row.status || row.attendanceStatus || row['Status'] || '').trim().toUpperCase() as AttendanceCode;
      const inTime = String(row.inTime || row.checkIn || row['Check-in'] || row['Check-in Time'] || row['In Time'] || '').trim() || null;
      const outTime = String(row.outTime || row.checkOut || row['Check-out'] || row['Check-out Time'] || row['Out Time'] || '').trim() || null;
      const breakDuration = row.breakDuration || row.breakMinutes || row['Break Duration'] || row['Break'] || 0;
      const shift = String(row.shift || row['Shift'] || 'General').trim();
      const remarks = String(row.remarks || row['Remarks'] || '').trim() || null;

      const rowErrors: string[] = [];

      // 1. Employee existence (ERP Employee ID -> Old Employee Code within selected client)
      const matchResult = employeeMatcher.match(empCode);
      const matchedEmp = matchResult.status === 'matched' ? matchResult.employee : undefined;
      if (!empCode) {
        rowErrors.push('Employee ID is missing');
      } else if (matchResult.status !== 'matched') {
        rowErrors.push(matchResult.error);
      } else if (matchedEmp) {
        matchedEmployeeIds.add(matchedEmp.id);
        // Historical attendance should not be blocked by current active/inactive status unless explicitly disallowed
        const canOverrideInactive = allowInactive !== false;
        if (['resigned', 'relieved', 'inactive', 'archived'].includes(matchedEmp.status) && !canOverrideInactive) {
          rowErrors.push(`Employee ${empCode} is marked as '${matchedEmp.status}'`);
        }
      }

      // 2. Date format
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        rowErrors.push(`Invalid Attendance Date format: '${date}'. Expected YYYY-MM-DD`);
      } else if (period && !date.startsWith(period)) {
        rowErrors.push(`Date '${date}' does not match selected period '${period}'`);
      }

      // 3. Status validation
      if (status && !ALLOWED_STATUSES.includes(status)) {
        rowErrors.push(`Invalid status code '${status}'. Allowed: ${ALLOWED_STATUSES.join(', ')}`);
      }

      // 4. Duplicate in file check
      const dupEmpKey = matchedEmp ? matchedEmp.id : empCode;
      const fileKey = `${dupEmpKey}_${date}`;
      if (seenInFile.has(fileKey)) {
        duplicateCount++;
        rowErrors.push(`Duplicate entry in file for Employee ${empCode} on date ${date}`);
      } else {
        seenInFile.add(fileKey);
      }

      // Check existing database duplicate
      if (matchedEmp && existingDbKeys.has(`${matchedEmp.id}_${date}`)) {
        duplicateCount++;
      }

      if (rowErrors.length > 0) {
        for (const err of rowErrors) {
          errorDetails.push({
            rowNumber: rowNum,
            columnName: 'Record',
            rawValue: `${empCode} - ${date} - ${status || 'N/A'}`,
            errorMessage: err,
            severity: 'error',
          });
        }
      } else if (matchedEmp) {
        // Automatic Working Hours & Overtime Calculation
        const hoursCalc = calculateAttendanceHours({
          inTime,
          outTime,
          breakDuration,
          status,
          isNextDay: Boolean(row.isNextDay),
          standardDailyHours: 8.0,
        });

        // Determine status if not provided or UNMARKED (never silently convert unknown/unmarked to Absent)
        let finalStatus = status;
        if (!finalStatus || finalStatus === 'UNMARKED') {
          if (hoursCalc.netWorkingHours >= 4.0) {
            finalStatus = 'P';
          } else if (hoursCalc.netWorkingHours > 0) {
            finalStatus = 'HD';
          } else {
            finalStatus = 'UNMARKED';
          }
        }

        const rowOt = row.otHours !== undefined ? Number(row.otHours) : undefined;
        const rowAppOt = row.approvedOtHours !== undefined ? Number(row.approvedOtHours) : undefined;
        const otHours =
          rowOt !== undefined && Number.isFinite(rowOt) && rowOt >= -200 && rowOt <= 300
            ? rowOt
            : hoursCalc.otHours;
        const approvedOtHours =
          rowAppOt !== undefined && Number.isFinite(rowAppOt) && rowAppOt >= -200 && rowAppOt <= 300
            ? rowAppOt
            : otHours;
        const regularHours = hoursCalc.regularHours > 0 ? hoursCalc.regularHours : (finalStatus === 'P' ? 8.0 : finalStatus === 'HD' ? 4.0 : 0);
        const workingHours = hoursCalc.netWorkingHours > 0 ? hoursCalc.netWorkingHours : Math.max(0, regularHours + otHours);
        const finalRemarks =
          otHours < 0
            ? [remarks, `Signed incentive/OT adjustment: ${otHours}h`].filter(Boolean).join(' | ')
            : remarks;

        validRecords.push({
          employeeId: matchedEmp.id,
          employeeCode: matchedEmp.employee_code,
          employeeName: matchedEmp.name,
          clientId: matchedEmp.current_client_id,
          date,
          status: finalStatus,
          inTime: inTime ? normalizeTime(inTime) : null,
          outTime: outTime ? normalizeTime(outTime) : null,
          isNextDay: hoursCalc.isNextDay,
          breakMinutes: hoursCalc.breakMinutes,
          shift,
          workingHours,
          regularHours,
          otHours,
          approvedOtHours,
          remarks: finalRemarks,
          isOverwrite: existingDbKeys.has(`${matchedEmp.id}_${date}`),
        });
      }
    }

    const batchId = `bat_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

    const recordsToPersist = overwriteExisting
      ? validRecords
      : validRecords.filter((r) => !r.isOverwrite);

    const overwrittenCount = validRecords.filter((r) => r.isOverwrite).length;
    const skippedExistingCount = overwriteExisting ? 0 : overwrittenCount;

    // If commit is requested and there are records to persist, save to database
    if (commit && recordsToPersist.length > 0) {
      await attendanceRepo.bulkUpsertDailyRecords(recordsToPersist);

      await attendanceRepo.recordImportBatch({
        id: batchId,
        clientId: clientId && clientId !== 'all' ? clientId : (validRecords[0]?.clientId || 'all'),
        period: period || (validRecords[0]?.date ? validRecords[0].date.substring(0, 7) : '2026-11'),
        fileName,
        filePath: 'local_upload',
        totalRows: rows.length,
        validRows: validRecords.length,
        errorRows: errorDetails.length,
        status: errorDetails.length === 0 ? 'committed' : 'validated',
        uploadedBy: user.id,
        errors: errorDetails,
      });
    }

    return NextResponse.json({
      ok: true,
      batchId,
      totalRows: rows.length,
      matchedEmployeesCount: matchedEmployeeIds.size,
      validRowsCount: validRecords.length,
      errorRowsCount: errorDetails.length,
      duplicateCount,
      overwrittenCount: overwriteExisting ? overwrittenCount : 0,
      skippedExistingCount,
      validRecords: commit ? undefined : validRecords,
      errors: errorDetails,
      message: `Validated ${rows.length} rows: ${validRecords.length} valid, ${errorDetails.length} errors.` +
               (commit ? ` Successfully persisted ${recordsToPersist.length} records.` : ''),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
