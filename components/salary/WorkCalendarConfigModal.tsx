'use client';

import React, { useState, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Calendar, Check, RotateCcw, Sliders, Info, Building2 } from 'lucide-react';
import {
  WEEKDAY_NAMES,
  WEEKDAY_SHORT_NAMES,
  WEEKLY_OFF_PRESETS,
  calculateMonthCalendarMetrics,
} from '@/lib/attendance/workCalendarHelper';

interface WorkCalendarConfigModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedMonth: string;
  weeklyOffDays: number[];
  payrollSalaryDivisor?: number | null;
  manualScheduledWorkingDays?: number | null;
  onSave: (days: number[], payrollSalaryDivisor?: number | null, manualScheduledWorkingDays?: number | null) => void;
  clients?: Array<{ id: string; name: string }>;
}

export function WorkCalendarConfigModal({
  open,
  onOpenChange,
  selectedMonth,
  weeklyOffDays,
  payrollSalaryDivisor = null,
  manualScheduledWorkingDays = null,
  onSave,
  clients = [],
}: WorkCalendarConfigModalProps) {
  const [selectedDays, setSelectedDays] = useState<number[]>(weeklyOffDays || [0]);
  const [divisorInput, setDivisorInput] = useState<string>(
    payrollSalaryDivisor && payrollSalaryDivisor > 0 ? String(payrollSalaryDivisor) : ''
  );
  const [manualSchedInput, setManualSchedInput] = useState<string>(
    manualScheduledWorkingDays && manualScheduledWorkingDays > 0 ? String(manualScheduledWorkingDays) : ''
  );

  // Sync state when modal opens
  React.useEffect(() => {
    if (open) {
      setSelectedDays(weeklyOffDays && weeklyOffDays.length > 0 ? weeklyOffDays : [0]);
      setDivisorInput(
        payrollSalaryDivisor && payrollSalaryDivisor > 0 ? String(payrollSalaryDivisor) : ''
      );
      setManualSchedInput(
        manualScheduledWorkingDays && manualScheduledWorkingDays > 0 ? String(manualScheduledWorkingDays) : ''
      );
    }
  }, [open, weeklyOffDays, payrollSalaryDivisor, manualScheduledWorkingDays]);

  const parsedManualSched = useMemo(() => {
    const t = manualSchedInput.trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : NaN;
  }, [manualSchedInput]);

  // Live preview calculations
  const previewMetrics = useMemo(() => {
    return calculateMonthCalendarMetrics(selectedMonth, {
      policyType: 'weekday_pattern',
      weeklyOffWeekdays: selectedDays,
      manualScheduledWorkingDays:
        parsedManualSched !== null && !Number.isNaN(parsedManualSched) ? parsedManualSched : null,
    });
  }, [selectedMonth, selectedDays, parsedManualSched]);

  const manualSchedValidationError = useMemo(() => {
    if (parsedManualSched === null) return null;
    if (Number.isNaN(parsedManualSched) || parsedManualSched < 1 || parsedManualSched > previewMetrics.totalCalendarDays) {
      return `Must be between 1 and ${previewMetrics.totalCalendarDays} calendar days.`;
    }
    return null;
  }, [parsedManualSched, previewMetrics.totalCalendarDays]);

  const toggleDay = (dayIndex: number) => {
    setSelectedDays((prev) => {
      if (prev.includes(dayIndex)) {
        // Prevent deselecting all days; at least 1 weekly off is required
        if (prev.length === 1) return prev;
        return prev.filter((d) => d !== dayIndex);
      } else {
        return [...prev, dayIndex].sort();
      }
    });
  };

  const handleApply = () => {
    if (manualSchedValidationError) return;
    const trimmed = divisorInput.trim();
    const parsedDivisor = trimmed ? Number(trimmed) : null;
    const validDivisor =
      parsedDivisor !== null && Number.isFinite(parsedDivisor) && parsedDivisor > 0
        ? parsedDivisor
        : null;
    const validManualSched =
      parsedManualSched !== null &&
      !Number.isNaN(parsedManualSched) &&
      parsedManualSched >= 1 &&
      parsedManualSched <= previewMetrics.totalCalendarDays
        ? parsedManualSched
        : null;
    onSave(selectedDays, validDivisor, validManualSched);
    onOpenChange(false);
  };

  const handleResetDefault = () => {
    setSelectedDays([0]);
    setDivisorInput('');
    setManualSchedInput('');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md bg-white">
        <DialogHeader>
          <DialogTitle className="text-sm font-bold text-[#14263F] flex items-center gap-2">
            <Calendar className="h-4 w-4 text-[#C5A46D]" />
            Work Calendar & Weekly Off Configuration
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Configure weekly off days for payroll period <strong className="font-mono text-slate-700">{selectedMonth}</strong>.
            Scheduled Working Days are automatically calculated as Calendar Days − Weekly Off Days.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2 text-xs">
          {/* Quick Presets */}
          <div className="space-y-1.5">
            <Label className="text-[11px] font-semibold text-slate-700">Quick Presets</Label>
            <div className="flex flex-wrap gap-1.5">
              {WEEKLY_OFF_PRESETS.map((p) => {
                const isActive =
                  selectedDays.length === p.days.length &&
                  p.days.every((d) => selectedDays.includes(d));
                return (
                  <Button
                    key={p.id}
                    type="button"
                    variant={isActive ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setSelectedDays(p.days)}
                    className={`h-7 px-2 text-[10px] rounded-md transition-all ${
                      isActive
                        ? 'bg-[#14263F] text-white'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {isActive && <Check className="h-3 w-3 mr-1 text-[#C5A46D]" />}
                    {p.label}
                  </Button>
                );
              })}
            </div>
          </div>

          {/* Day-by-Day Selector */}
          <div className="space-y-1.5">
            <Label className="text-[11px] font-semibold text-slate-700">
              Select Weekly Off Weekday(s)
            </Label>
            <div className="grid grid-cols-7 gap-1">
              {WEEKDAY_SHORT_NAMES.map((name, idx) => {
                const isSelected = selectedDays.includes(idx);
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => toggleDay(idx)}
                    className={`py-2 px-1 text-center rounded-lg border text-xs font-semibold transition-all ${
                      isSelected
                        ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                    title={`${WEEKDAY_NAMES[idx]}${isSelected ? ' (Selected Weekly Off)' : ''}`}
                  >
                    <div>{name}</div>
                    <div className="text-[9px] mt-0.5 opacity-90">
                      {isSelected ? 'OFF' : 'WORK'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live Month Calculation Preview Card */}
          <div className="p-3 rounded-xl border border-indigo-100 bg-indigo-50/60 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-bold text-indigo-950 flex items-center gap-1.5">
                <Sliders className="h-3.5 w-3.5 text-indigo-600" />
                Automatic Calculation Preview ({selectedMonth})
              </span>
              <Badge className="bg-indigo-600 text-white text-[9px] px-1.5 py-0 font-mono">
                {previewMetrics.weeklyOffWeekdayNames.join(', ')}
              </Badge>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center pt-1">
              <div className="bg-white p-2 rounded-lg border border-indigo-100 shadow-2xs">
                <span className="text-[10px] text-slate-500 block">Calendar Days</span>
                <span className="font-black font-mono text-slate-900 text-sm">
                  {previewMetrics.totalCalendarDays}
                </span>
              </div>
              <div className="bg-white p-2 rounded-lg border border-indigo-100 shadow-2xs">
                <span className="text-[10px] text-amber-700 block font-semibold">Weekly Offs</span>
                <span className="font-black font-mono text-amber-900 text-sm">
                  {previewMetrics.weeklyOffDays}
                </span>
              </div>
              <div className="bg-white p-2 rounded-lg border border-indigo-200 shadow-2xs">
                <div className="flex items-center justify-center gap-1">
                  <span className="text-[10px] text-indigo-700 font-bold">Sched. Working Days</span>
                  <Badge
                    variant="outline"
                    className={`text-[9px] px-1 py-0 ${
                      previewMetrics.isScheduledWorkingDaysManual
                        ? 'bg-amber-50 text-amber-800 border-amber-300'
                        : 'bg-slate-50 text-slate-600 border-slate-200'
                    }`}
                  >
                    {previewMetrics.isScheduledWorkingDaysManual ? 'Manual' : 'Auto'}
                  </Badge>
                </div>
                <span className="font-black font-mono text-indigo-950 text-sm">
                  {previewMetrics.scheduledWorkingDays}
                </span>
              </div>
            </div>

            <div className="text-[10px] text-slate-500 pt-1 text-center font-mono">
              {previewMetrics.isScheduledWorkingDaysManual ? (
                <>
                  Manual Override: <strong className="text-amber-800">{previewMetrics.scheduledWorkingDays} days</strong>{' '}
                  (Auto was {previewMetrics.autoScheduledWorkingDays}; Weekly Offs remain {previewMetrics.weeklyOffDays})
                </>
              ) : (
                <>
                  Formula: {previewMetrics.totalCalendarDays} (Calendar) − {previewMetrics.weeklyOffDays} (Weekly Offs) ={' '}
                  <strong className="text-indigo-900">{previewMetrics.scheduledWorkingDays} Scheduled Working Days</strong>
                </>
              )}
            </div>
          </div>

          {/* Manual Scheduled Working Days Override */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="manual-scheduled-working-days" className="text-[11px] font-semibold text-slate-700 flex items-center gap-1.5">
                <span>Scheduled Working Days (Manual Override) — Optional</span>
                <Badge
                  variant="outline"
                  className={`text-[9px] px-1.5 py-0 ${
                    parsedManualSched !== null && !manualSchedValidationError
                      ? 'bg-amber-50 text-amber-800 border-amber-300'
                      : 'bg-slate-50 text-slate-500 border-slate-200'
                  }`}
                >
                  {parsedManualSched !== null && !manualSchedValidationError ? 'Manual' : 'Automatic'}
                </Badge>
              </Label>
              {manualSchedInput.trim() !== '' && (
                <button
                  type="button"
                  onClick={() => setManualSchedInput('')}
                  className="text-[10px] text-indigo-700 hover:underline font-semibold"
                >
                  Clear Override
                </button>
              )}
            </div>
            <Input
              id="manual-scheduled-working-days"
              type="number"
              min="1"
              max={previewMetrics.totalCalendarDays}
              step="1"
              placeholder={`Automatic (${previewMetrics.autoScheduledWorkingDays ?? previewMetrics.scheduledWorkingDays} days)`}
              value={manualSchedInput}
              onChange={(e) => setManualSchedInput(e.target.value)}
              className={`h-8 text-xs font-mono ${manualSchedValidationError ? 'border-rose-400' : ''}`}
            />
            {manualSchedValidationError ? (
              <p className="text-[10px] text-rose-600 font-medium">{manualSchedValidationError}</p>
            ) : (
              <p className="text-[10px] text-slate-500">
                Overrides Scheduled Working Days only for this company &amp; month without changing Weekly Offs ({previewMetrics.weeklyOffDays}) or Payroll Salary Divisor.
              </p>
            )}
          </div>

          {/* Payroll Salary Divisor (Monthly Proration Override) */}
          <div className="space-y-1.5">
            <Label htmlFor="payroll-salary-divisor" className="text-[11px] font-semibold text-slate-700">
              Payroll Salary Divisor (Days) — Optional
            </Label>
            <Input
              id="payroll-salary-divisor"
              type="number"
              min="1"
              step="any"
              placeholder={`Default (${previewMetrics.scheduledWorkingDays} Scheduled Working Days)`}
              value={divisorInput}
              onChange={(e) => setDivisorInput(e.target.value)}
              className="h-8 text-xs font-mono"
            />
            <p className="text-[10px] text-slate-500">
              Applies only to monthly Basic, DA &amp; HRA proration for this company &amp; month (e.g. 30). Scheduled Working Days remains {previewMetrics.scheduledWorkingDays}.
            </p>
          </div>

          {/* Statutory Note */}
          <div className="flex items-start gap-2 text-[10px] text-slate-500 bg-slate-50 p-2 rounded-lg border border-slate-200">
            <Info className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
            <span>
              Attendance rule: Pay Days = P + PH + (HD × 0.5). Weekly Offs are excluded from payable days. Public Holidays are kept separate from weekly off calculations.
            </span>
          </div>
        </div>

        <DialogFooter className="flex items-center justify-between gap-2 sm:justify-between pt-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleResetDefault}
            className="h-8 px-2 text-[11px] text-slate-500 hover:text-slate-800"
          >
            <RotateCcw className="h-3 w-3 mr-1" />
            Default (Sunday)
          </Button>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="h-8 text-xs border-slate-200"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={Boolean(manualSchedValidationError)}
              onClick={handleApply}
              className="h-8 text-xs font-semibold bg-[#14263F] text-white hover:bg-[#1b3252]"
            >
              Apply & Save Calendar
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
