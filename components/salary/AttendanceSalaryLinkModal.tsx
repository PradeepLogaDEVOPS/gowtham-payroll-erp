'use client';

import React, { useState, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CalendarDays,
  Clock,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  Building2,
  TrendingUp,
} from 'lucide-react';
import {
  formatINR,
  calculateAttendanceImpact,
  DEFAULT_COMPANY_SALARY_POLICY,
} from '@/lib/salary/calculations';
import type {
  SalaryStructureRecord,
  CompanySalaryPolicy,
  DailyAttendanceRecord,
  Employee,
} from '@/lib/types/domain';

interface AttendanceSalaryLinkModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  structure: SalaryStructureRecord | null;
  policy: CompanySalaryPolicy;
  dailyAttendanceRecords: DailyAttendanceRecord[];
}

export function AttendanceSalaryLinkModal({
  open,
  onOpenChange,
  structure,
  policy = DEFAULT_COMPANY_SALARY_POLICY,
  dailyAttendanceRecords,
}: AttendanceSalaryLinkModalProps) {
  const currentMonthStr = new Date().toISOString().slice(0, 7); // YYYY-MM
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthStr);

  // Filter attendance records for this employee and month
  const monthlyRecords = useMemo(() => {
    if (!structure) return [];
    return dailyAttendanceRecords.filter(
      (r) => r.employeeId === structure.employeeId && r.date.startsWith(selectedMonth)
    );
  }, [structure, dailyAttendanceRecords, selectedMonth]);

  // Aggregate monthly counts
  const attendanceCounts = useMemo(() => {
    let presentDays = 0;
    let absentDays = 0;
    let halfDays = 0;
    let paidLeaveDays = 0;
    let sickLeaveDays = 0;
    let casualLeaveDays = 0;
    let weeklyOffDays = 0;
    let holidayDays = 0;
    let lwpDays = 0;
    let otHours = 0;

    for (const r of monthlyRecords) {
      if (r.status === 'P') presentDays++;
      else if (r.status === 'A') absentDays++;
      else if (r.status === 'HD') halfDays++;
      else if (r.status === 'PL') paidLeaveDays++;
      else if (r.status === 'SL') sickLeaveDays++;
      else if (r.status === 'CL') casualLeaveDays++;
      else if (r.status === 'WO') weeklyOffDays++;
      else if (r.status === 'H') holidayDays++;
      else if (r.status === 'LWP') lwpDays++;

      if (r.otHours) otHours += r.otHours;
    }

    return {
      presentDays,
      absentDays,
      halfDays,
      paidLeaveDays,
      sickLeaveDays,
      casualLeaveDays,
      weeklyOffDays,
      holidayDays,
      lwpDays,
      otHours,
    };
  }, [monthlyRecords]);

  // If no records in local db yet for this month, provide standard default counts so user can preview formula
  const effectiveCounts = useMemo(() => {
    if (monthlyRecords.length > 0) return attendanceCounts;
    return {
      presentDays: 22,
      absentDays: 1,
      halfDays: 1,
      paidLeaveDays: 1,
      sickLeaveDays: 0,
      casualLeaveDays: 0,
      weeklyOffDays: 4,
      holidayDays: 1,
      lwpDays: 0,
      otHours: 5,
    };
  }, [monthlyRecords.length, attendanceCounts]);

  // Compute attendance impact
  const impact = useMemo(() => {
    if (!structure) return null;
    return calculateAttendanceImpact(structure, policy, effectiveCounts, 30);
  }, [structure, policy, effectiveCounts]);

  if (!structure) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[88vh] flex flex-col p-0">
        <DialogHeader className="p-4 border-b bg-muted/20">
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-primary" />
            Attendance Linkage & Salary Impact: {structure.employeeName}
          </DialogTitle>
          <div className="text-xs text-muted-foreground">
            {structure.companyName} • {structure.designation} ({structure.employeeCode})
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {/* Month Selector */}
          <div className="flex items-center justify-between p-3 rounded-lg border bg-muted/20">
            <span className="font-semibold text-foreground">Selected Payroll Period:</span>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="h-8 px-2 border rounded text-xs bg-background"
            />
          </div>

          {monthlyRecords.length === 0 && (
            <div className="p-2.5 rounded bg-blue-50 dark:bg-blue-950/40 border border-blue-200 text-blue-800 dark:text-blue-300 text-[11px] flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                No daily attendance saved yet for {selectedMonth}. Showing simulation preview with standard sample days.
              </span>
            </div>
          )}

          {/* Monthly Attendance Counts Grid */}
          <div className="space-y-1.5">
            <div className="font-semibold text-foreground">Recorded Monthly Attendance:</div>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 text-center">
              <div className="p-2 rounded border bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200">
                <span className="text-[10px] text-muted-foreground block">Present (P)</span>
                <span className="text-sm font-bold text-emerald-700">{effectiveCounts.presentDays}</span>
              </div>
              <div className="p-2 rounded border bg-rose-50 dark:bg-rose-950/20 border-rose-200">
                <span className="text-[10px] text-muted-foreground block">Absent (A)</span>
                <span className="text-sm font-bold text-rose-700">{effectiveCounts.absentDays}</span>
              </div>
              <div className="p-2 rounded border bg-amber-50 dark:bg-amber-950/20 border-amber-200">
                <span className="text-[10px] text-muted-foreground block">Half Day (HD)</span>
                <span className="text-sm font-bold text-amber-700">{effectiveCounts.halfDays}</span>
              </div>
              <div className="p-2 rounded border bg-blue-50 dark:bg-blue-950/20 border-blue-200">
                <span className="text-[10px] text-muted-foreground block">Weekly Off (WO)</span>
                <span className="text-sm font-bold text-blue-700">{effectiveCounts.weeklyOffDays}</span>
              </div>
              <div className="p-2 rounded border bg-purple-50 dark:bg-purple-950/20 border-purple-200">
                <span className="text-[10px] text-muted-foreground block">Holidays (H)</span>
                <span className="text-sm font-bold text-purple-700">{effectiveCounts.holidayDays}</span>
              </div>
              <div className="p-2 rounded border bg-indigo-50 dark:bg-indigo-950/20 border-indigo-200">
                <span className="text-[10px] text-muted-foreground block">Paid Leave (PL)</span>
                <span className="text-sm font-bold text-indigo-700">{effectiveCounts.paidLeaveDays}</span>
              </div>
              <div className="p-2 rounded border bg-cyan-50 dark:bg-cyan-950/20 border-cyan-200">
                <span className="text-[10px] text-muted-foreground block">Sick Leave (SL)</span>
                <span className="text-sm font-bold text-cyan-700">{effectiveCounts.sickLeaveDays}</span>
              </div>
              <div className="p-2 rounded border bg-teal-50 dark:bg-teal-950/20 border-teal-200">
                <span className="text-[10px] text-muted-foreground block">Casual Leave (CL)</span>
                <span className="text-sm font-bold text-teal-700">{effectiveCounts.casualLeaveDays}</span>
              </div>
              <div className="p-2 rounded border bg-slate-50 dark:bg-slate-900 border-slate-200">
                <span className="text-[10px] text-muted-foreground block">LWP</span>
                <span className="text-sm font-bold text-slate-700">{effectiveCounts.lwpDays}</span>
              </div>
              <div className="p-2 rounded border bg-orange-50 dark:bg-orange-950/20 border-orange-200">
                <span className="text-[10px] text-muted-foreground block">OT Hours</span>
                <span className="text-sm font-bold text-orange-700">{effectiveCounts.otHours}h</span>
              </div>
            </div>
          </div>

          {/* Policy Application & Calculated Impact */}
          {impact && (
            <div className="space-y-3 p-3.5 rounded-lg border bg-card">
              <div className="font-semibold text-foreground flex items-center justify-between">
                <span>Calculated Attendance-Adjusted Earnings:</span>
                <Badge variant="outline" className="text-xs">
                  Divisor: {impact.divisorDays} Days ({policy.payableDayFormula})
                </Badge>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div className="p-2 rounded bg-muted/40 border">
                  <span className="text-[10px] text-muted-foreground block">Total Payable Days</span>
                  <span className="text-base font-bold text-foreground">{impact.payableDays} Days</span>
                </div>
                <div className="p-2 rounded bg-blue-50 dark:bg-blue-950/20 border border-blue-200">
                  <span className="text-[10px] text-blue-700 block">Earned Gross</span>
                  <span className="text-base font-bold text-blue-800 dark:text-blue-200">
                    {formatINR(impact.earnedGross)}
                  </span>
                </div>
                <div className="p-2 rounded bg-orange-50 dark:bg-orange-950/20 border border-orange-200">
                  <span className="text-[10px] text-orange-700 block">OT Earnings</span>
                  <span className="text-base font-bold text-orange-800 dark:text-orange-200">
                    +{formatINR(impact.otEarnings)}
                  </span>
                </div>
                <div className="p-2 rounded bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200">
                  <span className="text-[10px] text-emerald-700 block">Est. Take-Home</span>
                  <span className="text-base font-bold text-emerald-800 dark:text-emerald-200">
                    {formatINR(impact.attendanceAdjustedNet)}
                  </span>
                </div>
              </div>

              <div className="p-2 rounded bg-muted/30 text-[11px] text-muted-foreground space-y-0.5">
                <div>• Standard Base Gross: {formatINR(structure.grossSalary)} / month</div>
                <div>
                  • Payable Days: {impact.payableDays} out of {impact.divisorDays} standard days
                  (WO & Holidays included per company policy)
                </div>
                <div>• Overtime Multiplier: {policy.otRateMultiplier}x normal hourly rate</div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="p-3 border-t bg-muted/20">
          <Button size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
