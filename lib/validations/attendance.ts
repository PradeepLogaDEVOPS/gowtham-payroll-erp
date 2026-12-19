import { z } from 'zod';
import type { AttendanceCode } from '@/lib/types/domain';

export const ATTENDANCE_CODE_ENUM = [
  'UNMARKED',
  'P',
  'A',
  'HD',
  'WO',
  'PL',
  'SL',
  'CL',
  'L',
  'H',
  'LWP',
  'PH',
  'NH',
  'FH',
  'CHD',
  'CO',
] as const;

export const attendanceCodeSchema = z.enum(ATTENDANCE_CODE_ENUM);

export const timeFormatRegex = /^([01]?\d|2[0-3]):([0-5]\d)$/;
export const dateFormatRegex = /^\d{4}-\d{2}-\d{2}$/;

export const dailyAttendanceSchema = z.object({
  employeeId: z.string().min(1, 'Employee ID is required'),
  employeeCode: z.string().min(1, 'Employee code is required'),
  oldCode: z.string().optional(),
  employeeName: z.string().min(1, 'Employee name is required'),
  companyId: z.string().min(1, 'Company ID is required'),
  companyName: z.string().min(1, 'Company name is required'),
  department: z.string().optional().default('General'),
  designation: z.string().optional().default('Staff'),
  location: z.string().optional().default(''),
  date: z.string().regex(dateFormatRegex, 'Date must be in YYYY-MM-DD format'),
  status: attendanceCodeSchema,
  inTime: z
    .string()
    .regex(timeFormatRegex, 'In time must be in HH:mm format')
    .or(z.literal(''))
    .optional(),
  outTime: z
    .string()
    .regex(timeFormatRegex, 'Out time must be in HH:mm format')
    .or(z.literal(''))
    .optional(),
  isNextDay: z.boolean().optional().default(false),
  workingHours: z.number().min(0).max(24).default(0),
  otHours: z.number().min(0).max(24).default(0),
  remarks: z.string().optional().default(''),
});

export type DailyAttendanceFormValues = z.infer<typeof dailyAttendanceSchema>;

export const attendanceCorrectionSchema = z.object({
  attendanceId: z.string().min(1, 'Attendance ID is required'),
  employeeId: z.string().min(1, 'Employee ID is required'),
  employeeCode: z.string().min(1, 'Employee code is required'),
  employeeName: z.string().min(1, 'Employee name is required'),
  companyId: z.string().min(1, 'Company ID is required'),
  companyName: z.string().min(1, 'Company name is required'),
  date: z.string().regex(dateFormatRegex, 'Date must be in YYYY-MM-DD format'),
  oldStatus: attendanceCodeSchema,
  newStatus: attendanceCodeSchema,
  oldInTime: z.string().optional(),
  newInTime: z.string().optional(),
  oldOutTime: z.string().optional(),
  newOutTime: z.string().optional(),
  oldIsNextDay: z.boolean().optional(),
  newIsNextDay: z.boolean().optional(),
  oldBreakMinutes: z.number().optional(),
  newBreakMinutes: z.number().optional(),
  oldShift: z.string().optional(),
  newShift: z.string().optional(),
  oldWorkingHours: z.number().optional(),
  newWorkingHours: z.number().optional(),
  oldRegularHours: z.number().optional(),
  newRegularHours: z.number().optional(),
  oldOtHours: z.number().optional(),
  newOtHours: z.number().optional(),
  oldApprovedOtHours: z.number().optional(),
  newApprovedOtHours: z.number().optional(),
  reason: z
    .string()
    .min(5, 'Correction reason is mandatory (minimum 5 characters)'),
  changedBy: z.string().min(1, 'User email or name is required'),
});

export type AttendanceCorrectionInput = z.infer<typeof attendanceCorrectionSchema>;

/**
 * Columns for Attendance Excel Import Template
 */
export const ATTENDANCE_IMPORT_COLUMNS = [
  'Sl No',
  'Employee ID',
  'Old Code',
  'Company Name',
  'Employee Name',
  'Attendance Date',
  'Attendance Status',
  'In Time',
  'Out Time',
  'OT Hours',
  'Remarks',
] as const;

export const ATTENDANCE_TEMPLATE_STANDARD_COLUMNS = [
  'Employee ID',
  'Employee Name',
  'Attendance Date',
  'Check-in Time',
  'Check-out Time',
  'Break Duration',
  'Shift',
  'Status',
  'Remarks',
] as const;

export const ATTENDANCE_TEMPLATE_7_COLUMNS = [
  'Employee ID',
  'Employee Name',
  'Attendance Date',
  'Check-in',
  'Check-out',
  'Status',
  'Remarks',
] as const;

export const ATTENDANCE_TEMPLATE_10_COLUMNS = [
  'Employee ID',
  'Old Code',
  'Company Name',
  'Employee Name',
  'Attendance Date',
  'Attendance Status',
  'In Time',
  'Out Time',
  'OT Hours',
  'Remarks',
] as const;

export interface AttendanceImportRowRaw {
  [key: string]: any;
}

export interface ParsedAttendanceImportRow {
  rowNumber: number;
  slNo?: number;
  employeeCode: string;
  oldCode?: string;
  companyName: string;
  employeeName: string;
  attendanceDate: string;
  status: AttendanceCode;
  originalStatusCode?: string;
  suggestedCorrection?: string;
  inTime?: string;
  outTime?: string;
  isNextDay?: boolean;
  breakDuration?: string | number;
  breakMinutes?: number;
  shift?: string;
  workingHours?: number;
  regularHours?: number;
  otHours: number;
  approvedOtHours?: number;
  incentiveHours?: number;
  remarks?: string;
  matchedEmployeeId?: string;
  matchedEmployeeCode?: string;
  excelEmployeeCode?: string;
  matchedBy?: 'ERP Employee ID' | 'Old Employee Code' | 'Manual Match';
  mappingStatus?: 'Matched (ERP ID)' | 'Matched (Old Code)' | 'Manual Match' | 'Unmatched' | 'Ambiguous' | 'Cross-Company';
  matchedCompanyId?: string;
  isValid: boolean;
  errors: string[];
}
