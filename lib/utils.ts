import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { format } from 'date-fns';
import { toZonedTime } from 'date-fns-tz';
export type DateInput = Date | string | number | { toDate?: () => Date; seconds?: number; nanoseconds?: number; _seconds?: number; _nanoseconds?: number } | null | undefined;
import { TIMEZONE } from '@/lib/types/domain';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(
  value: DateInput,
  fmt = 'dd MMM yyyy'
): string {
  if (!value) return '—';
  let date: Date;

  if (value instanceof Date) {
    date = value;
  } else if (typeof (value as any)?.toDate === 'function') {
    date = (value as any).toDate();
  } else if (typeof value === 'object' && ('seconds' in value || '_seconds' in value)) {
    const val = value as any;
    const s = val.seconds ?? val._seconds ?? 0;
    const ns = val.nanoseconds ?? val._nanoseconds ?? 0;
    date = new Date(s * 1000 + Math.floor(ns / 1e6));
  } else if (typeof value === 'string' || typeof value === 'number') {
    date = new Date(value);
  } else {
    return '—';
  }

  if (!date || isNaN(date.getTime())) {
    return '—';
  }

  try {
    const zoned = toZonedTime(date, TIMEZONE);
    return format(zoned, fmt);
  } catch {
    return '—';
  }
}

export function formatDateTime(
  value: DateInput
): string {
  return formatDate(value, 'dd MMM yyyy, hh:mm a');
}

/** Format integer paise as INR. */
export function formatCurrency(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return '₹0.00';
  const rupees = paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

export function rupeesToPaise(rupees: number | string): number {
  const parsed = typeof rupees === 'string' ? parseFloat(rupees) : rupees;
  if (Number.isNaN(parsed)) return 0;
  return Math.round(parsed * 100);
}

export function paiseToRupees(paise: number): number {
  return paise / 100;
}

export function formatPayrollPeriod(yearMonth: string | null | undefined): string {
  if (!yearMonth || typeof yearMonth !== 'string') return '—';
  const [year, month] = yearMonth.split('-');
  if (!year || !month) return yearMonth;
  const date = new Date(Number(year), Number(month) - 1, 1);
  if (isNaN(date.getTime())) return yearMonth;
  return format(date, 'MMMM yyyy');
}

export function getCurrentPeriod(): string {
  const now = toZonedTime(new Date(), TIMEZONE);
  return format(now, 'yyyy-MM');
}

/**
 * Format employee-wise OT Hours preserving decimal precision (e.g. 12.5, 18.75).
 * - If attendance data is missing/unavailable (hasAttendance is false or otHours is null/undefined): returns '—'.
 * - If attendance is available and OT is zero: returns '0.00'.
 * - If attendance is available and OT > 0: returns exact value preserving decimals up to 2 decimal places.
 */
export function formatOtHours(otHours: number | null | undefined, hasAttendance = true): string {
  if (!hasAttendance || otHours === undefined || otHours === null) {
    return '—';
  }
  const num = Number(otHours);
  if (isNaN(num)) return '—';
  const rounded = Math.round(num * 100) / 100;
  if (rounded === 0) return '0.00';
  return String(rounded);
}

