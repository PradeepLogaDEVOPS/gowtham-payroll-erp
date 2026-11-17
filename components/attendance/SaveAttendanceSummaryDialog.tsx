'use client';

import React, { useState } from 'react';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertTriangle,
  CheckCircle2,
  Save,
  Building2,
  Calendar,
  Users,
  AlertCircle,
  Clock,
  History,
} from 'lucide-react';
import type { DailyAttendanceSummaryCounts } from '@/lib/attendance/calculations';

interface SaveAttendanceSummaryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyName: string;
  attendanceDate: string;
  summary: DailyAttendanceSummaryCounts;
  hasExistingRecords: boolean;
  onConfirmSave: (saveOnlyMarked: boolean, correctionReason?: string) => Promise<void>;
  isSaving: boolean;
}

export function SaveAttendanceSummaryDialog({
  open,
  onOpenChange,
  companyName,
  attendanceDate,
  summary,
  hasExistingRecords,
  onConfirmSave,
  isSaving,
}: SaveAttendanceSummaryDialogProps) {
  const [saveOnlyMarked, setSaveOnlyMarked] = useState(true);
  const [correctionReason, setCorrectionReason] = useState('');
  const [reasonError, setReasonError] = useState('');

  const markedCount = summary.totalEligibleEmployees - summary.unmarked;
  const isEditingExisting = hasExistingRecords && summary.unsavedCount > 0;

  const handleConfirm = async () => {
    if (isEditingExisting && !correctionReason.trim()) {
      setReasonError('Please provide a correction reason for modifying previously saved attendance.');
      return;
    }
    setReasonError('');
    await onConfirmSave(saveOnlyMarked, correctionReason.trim() || undefined);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl p-0 overflow-hidden">
        <DialogHeader className="p-5 pb-3 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300">
              <Save className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-slate-900 dark:text-white">
                Review & Confirm Daily Attendance
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Verify summary counts before committing attendance records to the database.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="p-5 space-y-4">
          {/* Company & Date Meta */}
          <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-blue-600 shrink-0" />
              <div>
                <span className="text-slate-400 block text-[10px] uppercase font-semibold">Company</span>
                <span className="font-semibold text-slate-900 dark:text-white truncate block max-w-[200px]">
                  {companyName}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-emerald-600 shrink-0" />
              <div>
                <span className="text-slate-400 block text-[10px] uppercase font-semibold">Attendance Date</span>
                <span className="font-semibold font-mono text-slate-900 dark:text-white">
                  {attendanceDate}
                </span>
              </div>
            </div>
          </div>

          {/* Breakdown Summary Grid */}
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
              Attendance Distribution Summary
            </span>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <span className="text-[10px] font-medium text-slate-500 block">Total Employees</span>
                <span className="text-lg font-bold text-slate-900 dark:text-white">
                  {summary.totalEligibleEmployees}
                </span>
              </div>
              <div className="p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20">
                <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400 block">Present (P)</span>
                <span className="text-lg font-bold text-emerald-700 dark:text-emerald-300">
                  {summary.present}
                </span>
              </div>
              <div className="p-2.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/50 dark:bg-rose-950/20">
                <span className="text-[10px] font-medium text-rose-700 dark:text-rose-400 block">Absent (A)</span>
                <span className="text-lg font-bold text-rose-700 dark:text-rose-300">
                  {summary.absent}
                </span>
              </div>
              <div className="p-2.5 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20">
                <span className="text-[10px] font-medium text-amber-700 dark:text-amber-400 block">Half Day (HD)</span>
                <span className="text-lg font-bold text-amber-700 dark:text-amber-300">
                  {summary.halfDay}
                </span>
              </div>
              <div className="p-2.5 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/20">
                <span className="text-[10px] font-medium text-blue-700 dark:text-blue-400 block">Weekly Off (WO)</span>
                <span className="text-lg font-bold text-blue-700 dark:text-blue-300">
                  {summary.weeklyOff}
                </span>
              </div>
              <div className="p-2.5 rounded-lg border border-purple-200 dark:border-purple-900 bg-purple-50/50 dark:bg-purple-950/20">
                <span className="text-[10px] font-medium text-purple-700 dark:text-purple-400 block">Leave (PL/SL/CL/LWP)</span>
                <span className="text-lg font-bold text-purple-700 dark:text-purple-300">
                  {summary.totalLeave}
                </span>
              </div>
              <div className="p-2.5 rounded-lg border border-cyan-200 dark:border-cyan-900 bg-cyan-50/50 dark:bg-cyan-950/20">
                <span className="text-[10px] font-medium text-cyan-700 dark:text-cyan-400 block">Holiday (H)</span>
                <span className="text-lg font-bold text-cyan-700 dark:text-cyan-300">
                  {summary.holiday}
                </span>
              </div>
              <div className={`p-2.5 rounded-lg border ${
                summary.unmarked > 0
                  ? 'border-amber-300 dark:border-amber-700 bg-amber-100/60 dark:bg-amber-950/40'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800'
              }`}>
                <span className="text-[10px] font-medium text-slate-600 dark:text-slate-400 block">Unmarked</span>
                <span className={`text-lg font-bold ${summary.unmarked > 0 ? 'text-amber-800 dark:text-amber-300' : 'text-slate-600'}`}>
                  {summary.unmarked}
                </span>
              </div>
            </div>
          </div>

          {/* Unmarked Notice & Choice */}
          {summary.unmarked > 0 && (
            <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 space-y-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs">
                  <span className="font-semibold text-amber-900 dark:text-amber-200 block">
                    Incomplete Attendance Detected
                  </span>
                  <p className="text-amber-800 dark:text-amber-300 text-[11px]">
                    <strong>{summary.unmarked} employee(s)</strong> have not been marked yet. The system will never silently save incomplete attendance.
                  </p>
                </div>
              </div>
              <div className="pt-1 flex items-center gap-2">
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveOnlyMarked}
                    onChange={(e) => setSaveOnlyMarked(e.target.checked)}
                    className="rounded text-blue-600 focus:ring-blue-500"
                  />
                  <span>Save only <strong>{markedCount} marked employee(s)</strong> (remaining {summary.unmarked} will stay unmarked)</span>
                </label>
              </div>
            </div>
          )}

          {/* Modification Reason Check if Editing Saved Data */}
          {isEditingExisting && (
            <div className="space-y-1.5 p-3 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/30">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-900 dark:text-blue-200">
                <History className="h-3.5 w-3.5 text-blue-600" />
                Audit Correction Reason Required
              </div>
              <p className="text-[11px] text-blue-800 dark:text-blue-300">
                You are modifying attendance that was previously saved. A reason is mandatory to preserve audit compliance.
              </p>
              <Textarea
                placeholder="Reason for correction (e.g. Biometric gate sync issue, supervisor adjustment)..."
                value={correctionReason}
                onChange={(e) => {
                  setCorrectionReason(e.target.value);
                  setReasonError('');
                }}
                className="text-xs bg-white dark:bg-slate-900"
                rows={2}
              />
              {reasonError && (
                <p className="text-[11px] text-rose-600 font-medium">{reasonError}</p>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="p-4 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={isSaving}
            className="text-xs"
          >
            Cancel & Review
          </Button>

          <Button
            size="sm"
            onClick={handleConfirm}
            disabled={isSaving || (summary.unmarked === summary.totalEligibleEmployees && !isEditingExisting)}
            className="text-xs bg-blue-600 hover:bg-blue-700 text-white shadow-sm"
          >
            {isSaving ? (
              'Saving Records...'
            ) : (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                Confirm & Save ({markedCount} Records)
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
