'use client';

import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Calendar,
  Clock,
  Building2,
  User,
  CheckCircle2,
  AlertCircle,
  FileText,
  ShieldCheck,
  Moon,
} from 'lucide-react';
import type { DailyAttendanceRecord, AttendanceCode } from '@/lib/types/domain';
import { ATTENDANCE_STATUSES } from '@/lib/attendance/calculations';

export interface SelectedCellDetail {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  companyName: string;
  department: string;
  designation: string;
  dateStr: string;
  statusCode?: AttendanceCode;
  record?: DailyAttendanceRecord | null;
}

interface DailyAttendanceCellModalProps {
  cellDetail: SelectedCellDetail | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DailyAttendanceCellModal({
  cellDetail,
  open,
  onOpenChange,
}: DailyAttendanceCellModalProps) {
  if (!cellDetail) return null;

  const {
    employeeCode,
    employeeName,
    companyName,
    department,
    designation,
    dateStr,
    statusCode,
    record,
  } = cellDetail;

  const dateObj = new Date(dateStr);
  const formattedDate = !isNaN(dateObj.getTime())
    ? dateObj.toLocaleDateString('en-IN', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : dateStr;

  const statusMeta = statusCode && statusCode !== 'UNMARKED' ? ATTENDANCE_STATUSES[statusCode] : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <DialogHeader>
          <div className="flex items-start justify-between gap-3">
            <div>
              <DialogTitle className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Calendar className="h-4 w-4 text-blue-600" />
                Daily Attendance Detail
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 mt-0.5">
                {formattedDate}
              </DialogDescription>
            </div>
            {statusMeta ? (
              <Badge
                variant="outline"
                className={`text-xs font-bold px-2.5 py-0.5 ${statusMeta.bgClass} ${statusMeta.colorClass} ${statusMeta.borderClass}`}
              >
                {statusMeta.code} - {statusMeta.label}
              </Badge>
            ) : (
              <Badge variant="outline" className="text-xs text-slate-500 bg-slate-100 border-slate-300">
                — Unmarked
              </Badge>
            )}
          </div>
        </DialogHeader>

        {/* Employee Info Card */}
        <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
              <User className="h-3.5 w-3.5 text-slate-400" />
              {employeeName}
            </span>
            <span className="font-mono text-slate-500 text-[11px] font-medium">{employeeCode}</span>
          </div>
          <div className="flex items-center justify-between text-slate-500 text-[11px]">
            <span className="flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5 text-slate-400" />
              {companyName}
            </span>
            <span>
              {department} • {designation}
            </span>
          </div>
        </div>

        {/* Record Details or Unmarked Notice */}
        {record ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-2.5 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
                <span className="text-[10px] text-slate-400 font-medium block">In Time</span>
                <span className="text-sm font-mono font-bold text-slate-800 dark:text-slate-100">
                  {record.inTime || '—'}
                </span>
              </div>
              <div className="p-2.5 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
                <span className="text-[10px] text-slate-400 font-medium block flex items-center gap-1">
                  Out Time {record.isNextDay && <span title="Overnight Shift (+1 Day)"><Moon className="h-2.5 w-2.5 text-indigo-500" /></span>}
                </span>
                <span className="text-sm font-mono font-bold text-slate-800 dark:text-slate-100">
                  {record.outTime || '—'} {record.isNextDay && <span className="text-[10px] text-indigo-500">(+1d)</span>}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-2.5 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
                <span className="text-[10px] text-slate-400 font-medium block">Working Hours</span>
                <span className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                  {record.workingHours ?? 0} hrs
                </span>
              </div>
              <div className="p-2.5 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
                <span className="text-[10px] text-slate-400 font-medium block">Overtime (OT)</span>
                <span className="text-sm font-bold text-blue-700 dark:text-blue-400">
                  {record.otHours ?? 0} hrs
                </span>
              </div>
            </div>

            {record.remarks ? (
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-amber-50/40 dark:bg-amber-950/20 text-slate-700 dark:text-slate-300">
                <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 block mb-0.5">
                  Remarks:
                </span>
                <p className="text-xs">{record.remarks}</p>
              </div>
            ) : null}

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
              <span className="flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                Verified in Local Database
              </span>
              <span>By {record.createdBy || 'Admin'}</span>
            </div>
          </div>
        ) : (
          <div className="py-6 text-center space-y-2 text-slate-500 text-xs">
            <AlertCircle className="h-8 w-8 mx-auto text-amber-500 opacity-60" />
            <p className="font-medium text-slate-700 dark:text-slate-300">
              No daily attendance record saved for this date.
            </p>
            <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
              This day is currently unmarked. To record attendance for this date, use the Daily Attendance entry tab.
            </p>
          </div>
        )}

        <div className="flex justify-end pt-2">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="text-xs h-8">
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
