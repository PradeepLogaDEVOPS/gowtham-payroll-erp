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
import { Calendar, Clock, Building2, User, CheckCircle2, AlertCircle } from 'lucide-react';
import type { MonthlyEmployeeAttendance, AttendanceCode } from '@/lib/types/domain';
import { ATTENDANCE_STATUSES, getDaysInMonth } from '@/lib/attendance/calculations';

interface EmployeeDailyDetailModalProps {
  employeeMonthly: MonthlyEmployeeAttendance | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function EmployeeDailyDetailModal({
  employeeMonthly,
  open,
  onOpenChange,
}: EmployeeDailyDetailModalProps) {
  if (!employeeMonthly) return null;

  const { year, month } = employeeMonthly;
  const daysInMonth = getDaysInMonth(year, month);
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  const monthTitle = `${monthNames[month - 1]} ${year}`;

  const daysArray = Array.from({ length: daysInMonth }, (_, i) => i + 1);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center justify-between">
            <div>
              <DialogTitle className="text-lg font-bold flex items-center gap-2">
                <User className="h-5 w-5 text-blue-600" />
                {employeeMonthly.employeeName}
                <span className="font-mono text-sm text-slate-500 font-normal">
                  ({employeeMonthly.employeeCode})
                </span>
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 mt-0.5">
                {employeeMonthly.companyName} • {employeeMonthly.department} • {employeeMonthly.designation}
              </DialogDescription>
            </div>
            <div className="text-right">
              <span className="text-xs text-slate-400 font-medium">Monthly Period</span>
              <div className="text-sm font-bold text-slate-800 dark:text-slate-100">{monthTitle}</div>
            </div>
          </div>
        </DialogHeader>

        {/* Monthly Key Metrics Banner */}
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2 my-2 bg-slate-50 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
          <div>
            <span className="text-slate-500 text-[11px] block">Total W/D</span>
            <span className="text-base font-bold text-slate-800 dark:text-slate-100">
              {employeeMonthly.totalWorkingDays ?? (employeeMonthly.presentDays + (employeeMonthly.publicHolidays || 0) + employeeMonthly.halfDays * 0.5)}
            </span>
          </div>
          <div>
            <span className="text-slate-500 text-[11px] block">Present (P)</span>
            <span className="text-base font-bold text-emerald-600">{employeeMonthly.presentDays}</span>
          </div>
          <div>
            <span className="text-slate-500 text-[11px] block">Public Holiday (PH)</span>
            <span className="text-base font-bold text-cyan-600">{employeeMonthly.publicHolidays || 0}</span>
          </div>
          <div>
            <span className="text-slate-500 text-[11px] block">Weekly Off (WO)</span>
            <span className="text-base font-bold text-blue-600">{employeeMonthly.weeklyOff}</span>
          </div>
          <div>
            <span className="text-slate-500 text-[11px] block">Absent (A)</span>
            <span className="text-base font-bold text-rose-600">{employeeMonthly.absentDays}</span>
          </div>
          <div>
            <span className="text-slate-500 text-[11px] block">OT Hours</span>
            <span className="text-base font-bold text-amber-600">{employeeMonthly.otHours}h</span>
          </div>
          <div>
            <span className="text-slate-500 text-[11px] block">Payable Days</span>
            <span className="text-base font-bold text-indigo-700 dark:text-indigo-300">
              {employeeMonthly.totalPayableDays}
            </span>
          </div>
        </div>

        {/* Payable Days Breakdown Card */}
        <div className="p-3 bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-900/50 rounded-xl text-xs space-y-1.5">
          <div className="flex items-center justify-between font-semibold text-indigo-950 dark:text-indigo-200">
            <span>Payable Days Calculation Breakdown (Paharpur Policy)</span>
            <span className="font-mono text-sm font-bold text-indigo-700 dark:text-indigo-300">
              {employeeMonthly.totalPayableDays} Payable Days
            </span>
          </div>
          <div className="text-[11px] font-mono text-indigo-900 dark:text-indigo-300 bg-white/80 dark:bg-slate-900/80 p-2 rounded border border-indigo-100 dark:border-indigo-900">
            Payable Days = Present ({employeeMonthly.presentDays}) + PH ({employeeMonthly.publicHolidays || 0}) + (HD × 0.5 = {employeeMonthly.halfDays * 0.5}) = <span className="font-bold">{employeeMonthly.totalPayableDays} Days</span>
          </div>
          <div className="text-[10px] text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>• <strong>Excluded from Pay:</strong> Weekly Off ({employeeMonthly.weeklyOff} days), Absent ({employeeMonthly.absentDays} days), LWP ({employeeMonthly.leaveWithoutPay || 0} days)</span>
            <span>• <strong>Total W/D:</strong> {employeeMonthly.totalWorkingDays} days (tracked separately)</span>
          </div>
        </div>

        {/* 1st to 31st Day-by-Day Calendar Matrix */}
        <div className="space-y-2 mt-2">
          <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
            Day-by-Day Attendance Record
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-2">
            {daysArray.map((day) => {
              const dayStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
              const record = employeeMonthly.dailyRecords[dayStr];
              const statusCode = employeeMonthly.dailyStatuses[dayStr];
              const statusMeta = statusCode ? ATTENDANCE_STATUSES[statusCode] : null;

              const dateObj = new Date(year, month - 1, day);
              const dayName = dateObj.toLocaleDateString('en-US', { weekday: 'short' });
              const isSunday = dateObj.getDay() === 0;

              return (
                <div
                  key={day}
                  className={`border rounded-lg p-2 flex flex-col justify-between text-xs transition-shadow ${
                    statusMeta
                      ? `${statusMeta.bgClass} ${statusMeta.borderClass}`
                      : isSunday
                      ? 'bg-blue-50/30 border-blue-100 dark:border-blue-900/40'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      {day}{' '}
                      <span className="text-[10px] font-normal text-slate-400">
                        ({dayName})
                      </span>
                    </span>
                    {statusMeta ? (
                      <Badge
                        variant="outline"
                        className={`text-[10px] py-0 px-1 font-bold ${statusMeta.borderClass} ${statusMeta.colorClass}`}
                      >
                        {statusMeta.code}
                      </Badge>
                    ) : (
                      <span className="text-[10px] text-amber-500 font-medium italic">Unrecorded</span>
                    )}
                  </div>

                  <div className="text-[11px] text-slate-600 dark:text-slate-400">
                    {record?.inTime && record?.outTime ? (
                      <div className="font-mono text-[10px] flex items-center justify-between">
                        <span>{record.inTime} - {record.outTime}</span>
                        <span className="font-bold">{record.workingHours}h</span>
                      </div>
                    ) : statusMeta ? (
                      <span className="text-[10px] text-slate-500">{statusMeta.label}</span>
                    ) : (
                      <span className="text-[10px] text-slate-400">-</span>
                    )}
                  </div>

                  {(record?.otHours ?? 0) > 0 && (
                    <div className="mt-1 text-[10px] font-semibold text-blue-600">
                      +{record?.otHours}h OT
                    </div>
                  )}

                  {record?.remarks && (
                    <div className="text-[10px] text-slate-500 truncate mt-0.5" title={record.remarks}>
                      {record.remarks}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-800">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
