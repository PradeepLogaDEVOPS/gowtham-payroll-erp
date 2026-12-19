'use client';

import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { History, AlertTriangle, ShieldAlert } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import type { Employee, DailyAttendanceRecord, AttendanceCode } from '@/lib/types/domain';
import type { AttendanceCorrectionInput } from '@/lib/validations/attendance';
import { ATTENDANCE_STATUSES, calculateAttendanceHours, calculateWorkingHours } from '@/lib/attendance/calculations';

interface AttendanceCorrectionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialRecord?: DailyAttendanceRecord | null;
  employees: Employee[];
  dailyRecords: DailyAttendanceRecord[];
  onSaveCorrection: (correction: AttendanceCorrectionInput) => Promise<void>;
  userEmail?: string;
}

export function AttendanceCorrectionDialog({
  open,
  onOpenChange,
  initialRecord,
  employees,
  dailyRecords,
  onSaveCorrection,
  userEmail = 'admin@gowtham.local',
}: AttendanceCorrectionDialogProps) {
  const { toast } = useToast();

  const [selectedEmpId, setSelectedEmpId] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [existingRecord, setExistingRecord] = useState<DailyAttendanceRecord | null>(null);

  const [newStatus, setNewStatus] = useState<AttendanceCode>('P');
  const [newInTime, setNewInTime] = useState<string>('09:00');
  const [newOutTime, setNewOutTime] = useState<string>('18:00');
  const [newBreakMinutes, setNewBreakMinutes] = useState<number>(0);
  const [newShift, setNewShift] = useState<string>('General');
  const [newIsNextDay, setNewIsNextDay] = useState<boolean>(false);
  const [newOtHours, setNewOtHours] = useState<number>(0);
  const [manualOtOverride, setManualOtOverride] = useState<boolean>(false);
  const [reason, setReason] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // When initialRecord is provided, pre-populate
  useEffect(() => {
    if (initialRecord) {
      setSelectedEmpId(initialRecord.employeeId);
      setSelectedDate(initialRecord.date);
      setExistingRecord(initialRecord);
      setNewStatus(initialRecord.status);
      setNewInTime(initialRecord.inTime || '');
      setNewOutTime(initialRecord.outTime || '');
      setNewBreakMinutes(initialRecord.breakMinutes || 0);
      setNewShift(initialRecord.shift || 'General');
      setNewIsNextDay(initialRecord.isNextDay ?? false);
      setNewOtHours(initialRecord.otHours || 0);
      setManualOtOverride(false);
      setReason('');
    } else if (open) {
      if (employees.length > 0 && !selectedEmpId) {
        setSelectedEmpId(employees[0].id);
      }
      if (!selectedDate) {
        setSelectedDate(new Date().toISOString().slice(0, 10));
      }
    }
  }, [initialRecord, open, employees, selectedEmpId, selectedDate]);

  // When selectedEmpId or selectedDate changes manually
  useEffect(() => {
    if (!initialRecord && selectedEmpId && selectedDate) {
      const rec = dailyRecords.find(
        (r) => r.employeeId === selectedEmpId && r.date === selectedDate
      );
      if (rec) {
        setExistingRecord(rec);
        setNewStatus(rec.status);
        setNewInTime(rec.inTime || '');
        setNewOutTime(rec.outTime || '');
        setNewBreakMinutes(rec.breakMinutes || 0);
        setNewShift(rec.shift || 'General');
        setNewIsNextDay(rec.isNextDay ?? false);
        setNewOtHours(rec.otHours || 0);
        setManualOtOverride(false);
      } else {
        setExistingRecord(null);
        setNewStatus('P');
        setNewInTime('09:00');
        setNewOutTime('18:00');
        setNewBreakMinutes(0);
        setNewShift('General');
        setNewIsNextDay(false);
        setNewOtHours(0);
        setManualOtOverride(false);
      }
    }
  }, [selectedEmpId, selectedDate, dailyRecords, initialRecord]);

  const selectedEmployee = employees.find((e) => e.id === selectedEmpId);

  // Automatic calculation of hours
  const hoursCalc = calculateAttendanceHours({
    inTime: newInTime,
    outTime: newOutTime,
    breakDuration: newBreakMinutes,
    status: newStatus,
    isNextDay: newIsNextDay,
    standardDailyHours: 8.0,
  });

  // Keep OT hours in sync unless user manually overrode it
  useEffect(() => {
    if (!manualOtOverride) {
      setNewOtHours(hoursCalc.otHours);
    }
  }, [hoursCalc.otHours, manualOtOverride]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedEmployee) {
      toast({ title: 'Select an employee', variant: 'destructive' });
      return;
    }

    if (!selectedDate) {
      toast({ title: 'Select an attendance date', variant: 'destructive' });
      return;
    }

    if (!reason || reason.trim().length < 5) {
      toast({
        title: 'Correction Reason Required',
        description: 'Please provide a justification (min 5 characters) for audit trail compliance.',
        variant: 'destructive',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const attendanceId =
        existingRecord?.id || `att_${selectedEmployee.id}_${selectedDate.replace(/-/g, '')}`;

      const correctionPayload: AttendanceCorrectionInput = {
        attendanceId,
        employeeId: selectedEmployee.id,
        employeeCode: selectedEmployee.employeeCode || selectedEmployee.employeeId || '',
        employeeName: selectedEmployee.name,
        companyId: selectedEmployee.currentClientId,
        companyName: selectedEmployee.currentClientName,
        date: selectedDate,
        oldStatus: existingRecord?.status || 'A',
        newStatus,
        oldInTime: existingRecord?.inTime,
        newInTime: newInTime || undefined,
        oldOutTime: existingRecord?.outTime,
        newOutTime: newOutTime || undefined,
        oldIsNextDay: existingRecord?.isNextDay,
        newIsNextDay: newIsNextDay ?? hoursCalc.isNextDay,
        oldBreakMinutes: existingRecord?.breakMinutes,
        newBreakMinutes,
        oldShift: existingRecord?.shift,
        newShift,
        oldWorkingHours: existingRecord?.workingHours || 0,
        newWorkingHours: hoursCalc.netWorkingHours,
        oldRegularHours: existingRecord?.regularHours,
        newRegularHours: hoursCalc.regularHours,
        oldOtHours: existingRecord?.otHours || 0,
        newOtHours,
        oldApprovedOtHours: existingRecord?.approvedOtHours,
        newApprovedOtHours: newOtHours,
        reason: reason.trim(),
        changedBy: userEmail,
      };

      await onSaveCorrection(correctionPayload);

      toast({
        title: 'Correction Recorded',
        description: `Successfully updated attendance for ${selectedEmployee.name} on ${selectedDate} with audit trail.`,
      });

      onOpenChange(false);
    } catch (err) {
      toast({
        title: 'Correction Failed',
        description: err instanceof Error ? err.message : 'Failed to record correction',
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <History className="h-5 w-5 text-amber-600" />
              Attendance Record Correction
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Modify an existing attendance record. All changes are logged into the permanent audit history with author and timestamp.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 my-4">
            {/* Employee Selector */}
            <div className="space-y-1">
              <Label className="text-xs">Employee</Label>
              <Select
                value={selectedEmpId}
                onValueChange={setSelectedEmpId}
                disabled={!!initialRecord}
              >
                <SelectTrigger className="text-xs h-9">
                  <SelectValue placeholder="Select employee..." />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  {employees.map((emp) => (
                    <SelectItem key={emp.id} value={emp.id}>
                      {emp.name} ({emp.employeeCode}) - {emp.currentClientName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Attendance Date */}
            <div className="space-y-1">
              <Label className="text-xs">Attendance Date</Label>
              <Input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                disabled={!!initialRecord}
                className="text-xs h-9"
              />
            </div>

            {/* Current vs New comparison banner */}
            <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
              <div className="flex justify-between items-center text-slate-500">
                <span>Existing Saved Record:</span>
                {existingRecord ? (
                  <Badge variant="outline" className="font-semibold text-xs">
                    {existingRecord.status} ({ATTENDANCE_STATUSES[existingRecord.status]?.label})
                    {existingRecord.inTime && ` • ${existingRecord.inTime} - ${existingRecord.outTime}`}
                    {existingRecord.breakMinutes ? ` • ${existingRecord.breakMinutes}m break` : ''}
                    {existingRecord.otHours ? ` • ${existingRecord.otHours}h OT` : ''}
                  </Badge>
                ) : (
                  <span className="text-amber-600 font-medium italic">No record currently saved</span>
                )}
              </div>
            </div>

            {/* Status & Shift */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">New Status</Label>
                <Select
                  value={newStatus}
                  onValueChange={(val) => setNewStatus(val as AttendanceCode)}
                >
                  <SelectTrigger className="text-xs h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.values(ATTENDANCE_STATUSES).map((s) => (
                      <SelectItem key={s.code} value={s.code}>
                        {s.code} - {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold">Shift</Label>
                <Input
                  type="text"
                  placeholder="e.g. General, Night"
                  value={newShift}
                  onChange={(e) => setNewShift(e.target.value)}
                  className="text-xs h-9"
                />
              </div>
            </div>

            {/* In Time, Out Time, Overnight Toggle */}
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">In Time</Label>
                <Input
                  type="time"
                  value={newInTime}
                  onChange={(e) => setNewInTime(e.target.value)}
                  className="text-xs h-9 font-mono"
                  disabled={['A', 'WO', 'CO', 'PL', 'SL', 'CL', 'H', 'LWP'].includes(newStatus)}
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <Label className="text-xs">Out Time</Label>
                  <button
                    type="button"
                    onClick={() => setNewIsNextDay(!newIsNextDay)}
                    className={`text-[10px] px-1 py-0.5 rounded border font-mono font-bold ${
                      newIsNextDay
                        ? 'bg-blue-600 text-white border-blue-700'
                        : 'bg-slate-100 text-slate-600 border-slate-300'
                    }`}
                    title="Toggle overnight shift (+1 day)"
                  >
                    +1d
                  </button>
                </div>
                <Input
                  type="time"
                  value={newOutTime}
                  onChange={(e) => setNewOutTime(e.target.value)}
                  className="text-xs h-9 font-mono"
                  disabled={['A', 'WO', 'CO', 'PL', 'SL', 'CL', 'H', 'LWP'].includes(newStatus)}
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Break (Mins)</Label>
                <Input
                  type="number"
                  min="0"
                  max="240"
                  step="5"
                  value={newBreakMinutes}
                  onChange={(e) => setNewBreakMinutes(parseInt(e.target.value, 10) || 0)}
                  className="text-xs h-9 font-mono"
                  disabled={['A', 'WO', 'CO', 'PL', 'SL', 'CL', 'H', 'LWP'].includes(newStatus)}
                />
              </div>
            </div>

            {/* Auto-Calculated Hours Summary Grid */}
            <div className="grid grid-cols-3 gap-2 p-2.5 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200 dark:border-slate-800 text-center">
              <div>
                <span className="text-[10px] text-slate-500 block">Working Hrs</span>
                <span className="font-mono font-bold text-sm text-slate-900 dark:text-white">
                  {hoursCalc.netWorkingHours}h
                </span>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 block">Regular (max 8h)</span>
                <span className="font-mono font-semibold text-sm text-slate-700 dark:text-slate-300">
                  {hoursCalc.regularHours}h
                </span>
              </div>
              <div>
                <span className="text-[10px] text-amber-600 block">Calc OT</span>
                <span className="font-mono font-bold text-sm text-amber-600">
                  {hoursCalc.otHours}h
                </span>
              </div>
            </div>

            {/* Approved OT Hours */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">Approved OT Hours</Label>
                {manualOtOverride && (
                  <button
                    type="button"
                    onClick={() => {
                      setManualOtOverride(false);
                      setNewOtHours(hoursCalc.otHours);
                    }}
                    className="text-[10px] text-blue-600 hover:underline"
                  >
                    Reset to auto ({hoursCalc.otHours}h)
                  </button>
                )}
              </div>
              <Input
                type="number"
                min="0"
                max="16"
                step="0.5"
                value={newOtHours}
                onChange={(e) => {
                  setManualOtOverride(true);
                  setNewOtHours(parseFloat(e.target.value) || 0);
                }}
                className="text-xs h-9 font-mono"
              />
            </div>

            {/* Mandatory Reason */}
            <div className="space-y-1">
              <Label className="text-xs font-semibold flex items-center justify-between">
                <span>Correction Reason *</span>
                <span className="text-[10px] text-slate-400 font-normal">Mandatory for audit trail</span>
              </Label>
              <Textarea
                placeholder="State why this record is being modified (e.g. Biometric sync issue, manual supervisor approval, slip attached)..."
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="text-xs resize-none"
                required
              />
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isSubmitting}
              className="bg-amber-600 hover:bg-amber-700 text-white"
            >
              {isSubmitting ? 'Saving...' : 'Save & Record Audit Log'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
