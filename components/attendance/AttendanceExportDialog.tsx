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
import {
  FileSpreadsheet,
  Download,
  Calendar,
  Building2,
  UserX,
  CalendarOff,
  Clock,
  CheckCircle2,
} from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import type {
  DailyAttendanceRecord,
  MonthlyEmployeeAttendance,
  CompanyAttendanceSummary,
} from '@/lib/types/domain';
import {
  exportDailyAttendanceExcel,
  exportWeeklyAttendanceExcel,
  exportMonthlyAttendanceExcel,
  exportEmployeeDetailedGridExcel,
  exportCompanyWiseAttendanceExcel,
  exportAbsentReportExcel,
  exportLeaveReportExcel,
  exportOvertimeReportExcel,
  exportPresentReportExcel,
  exportHalfDayReportExcel,
} from '@/lib/excel/attendanceExport';

interface AttendanceExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dailyRecords: DailyAttendanceRecord[];
  monthlyData: MonthlyEmployeeAttendance[];
  companySummaries: CompanyAttendanceSummary[];
  selectedDate: string;
  year: number;
  month: number;
  selectedClientName: string;
}

export function AttendanceExportDialog({
  open,
  onOpenChange,
  dailyRecords,
  monthlyData,
  companySummaries,
  selectedDate,
  year,
  month,
  selectedClientName,
}: AttendanceExportDialogProps) {
  const { toast } = useToast();
  const [downloadingType, setDownloadingType] = useState<string | null>(null);

  const period = `${year}-${String(month).padStart(2, '0')}`;

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExport = async (type: string) => {
    setDownloadingType(type);
    try {
      if (type === 'daily') {
        const records = dailyRecords.filter((r) => r.date === selectedDate);
        const blob = await exportDailyAttendanceExcel(records, selectedDate, selectedClientName);
        triggerDownload(blob, `Gowtham_Daily_Attendance_${selectedDate}.xlsx`);
      } else if (type === 'weekly') {
        const endDateObj = new Date(selectedDate);
        const startDateObj = new Date(endDateObj);
        startDateObj.setDate(startDateObj.getDate() - 6);
        const startStr = startDateObj.toISOString().substring(0, 10);
        const records = dailyRecords.filter((r) => r.date >= startStr && r.date <= selectedDate);
        const blob = await exportWeeklyAttendanceExcel(records, startStr, selectedDate, selectedClientName);
        triggerDownload(blob, `Gowtham_Weekly_Attendance_${startStr}_to_${selectedDate}.xlsx`);
      } else if (type === 'all_companies_daily') {
        const records = dailyRecords.filter((r) => r.date === selectedDate);
        const blob = await exportDailyAttendanceExcel(records, selectedDate, 'All Companies');
        triggerDownload(blob, `Gowtham_All_Companies_Daily_${selectedDate}.xlsx`);
      } else if (type === 'present') {
        const records = dailyRecords.filter((r) => r.date === selectedDate);
        const blob = await exportPresentReportExcel(records, selectedDate);
        triggerDownload(blob, `Gowtham_Present_Report_${selectedDate}.xlsx`);
      } else if (type === 'halfday') {
        const records = dailyRecords.filter((r) => r.date === selectedDate);
        const blob = await exportHalfDayReportExcel(records, selectedDate);
        triggerDownload(blob, `Gowtham_HalfDay_Report_${selectedDate}.xlsx`);
      } else if (type === 'monthly') {
        const blob = await exportMonthlyAttendanceExcel(monthlyData, period, selectedClientName);
        triggerDownload(blob, `Gowtham_Monthly_Attendance_${period}.xlsx`);
      } else if (type === 'grid') {
        const blob = await exportEmployeeDetailedGridExcel(monthlyData, year, month);
        triggerDownload(blob, `Gowtham_Attendance_31Day_Grid_${period}.xlsx`);
      } else if (type === 'company') {
        const blob = await exportCompanyWiseAttendanceExcel(companySummaries, period);
        triggerDownload(blob, `Gowtham_Company_Attendance_${period}.xlsx`);
      } else if (type === 'absent') {
        const records = dailyRecords.filter((r) => r.date.startsWith(period));
        const blob = await exportAbsentReportExcel(records, period);
        triggerDownload(blob, `Gowtham_Absent_Report_${period}.xlsx`);
      } else if (type === 'leave') {
        const records = dailyRecords.filter((r) => r.date.startsWith(period));
        const blob = await exportLeaveReportExcel(records, period);
        triggerDownload(blob, `Gowtham_Leave_Report_${period}.xlsx`);
      } else if (type === 'ot') {
        const records = dailyRecords.filter((r) => r.date.startsWith(period));
        const blob = await exportOvertimeReportExcel(records, period);
        triggerDownload(blob, `Gowtham_Overtime_Report_${period}.xlsx`);
      }

      toast({
        title: 'Export Downloaded',
        description: 'Excel spreadsheet generated successfully.',
      });
    } catch (err) {
      toast({
        title: 'Export Error',
        description: err instanceof Error ? err.message : 'Failed to export Excel report',
        variant: 'destructive',
      });
    } finally {
      setDownloadingType(null);
    }
  };

  const exportOptions = [
    {
      id: 'daily',
      title: 'Selected Company Daily Attendance',
      description: `Complete attendance muster for date ${selectedDate} (${selectedClientName})`,
      icon: Calendar,
      color: 'text-blue-600',
      bgColor: 'bg-blue-50 dark:bg-blue-950/40',
    },
    {
      id: 'all_companies_daily',
      title: 'All Companies Daily Attendance',
      description: `Consolidated muster for date ${selectedDate} across all ~80 client companies`,
      icon: Building2,
      color: 'text-indigo-600',
      bgColor: 'bg-indigo-50 dark:bg-indigo-950/40',
    },
    {
      id: 'weekly',
      title: 'Weekly Attendance Report',
      description: `7-day rolling attendance breakdown ending on ${selectedDate} for ${selectedClientName}`,
      icon: Calendar,
      color: 'text-cyan-600',
      bgColor: 'bg-cyan-50 dark:bg-cyan-950/40',
    },
    {
      id: 'present',
      title: 'Present Employee Report',
      description: `List of active employees marked Present on ${selectedDate}`,
      icon: CheckCircle2,
      color: 'text-emerald-600',
      bgColor: 'bg-emerald-50 dark:bg-emerald-950/40',
    },
    {
      id: 'halfday',
      title: 'Half Day Report',
      description: `Employees on half-day shifts with logged in/out times for ${selectedDate}`,
      icon: Clock,
      color: 'text-amber-600',
      bgColor: 'bg-amber-50 dark:bg-amber-950/40',
    },
    {
      id: 'monthly',
      title: 'Monthly Summary Report',
      description: `Consolidated employee totals, present, leaves, OT, and payable days for ${period}`,
      icon: FileSpreadsheet,
      color: 'text-emerald-600',
      bgColor: 'bg-emerald-50 dark:bg-emerald-950/40',
    },
    {
      id: 'grid',
      title: 'Employee-wise 31-Day Grid',
      description: `Matrix view with 1st to 31st columns showing daily attendance codes per employee`,
      icon: FileSpreadsheet,
      color: 'text-indigo-600',
      bgColor: 'bg-indigo-50 dark:bg-indigo-950/40',
    },
    {
      id: 'company',
      title: 'Company-wise Summary Report',
      description: `Consolidated deployment and attendance figures across all client companies`,
      icon: Building2,
      color: 'text-purple-600',
      bgColor: 'bg-purple-50 dark:bg-purple-950/40',
    },
    {
      id: 'absent',
      title: 'Absent Employee Report',
      description: `List of unexcused absences and missing employees for supervisor follow-up`,
      icon: UserX,
      color: 'text-rose-600',
      bgColor: 'bg-rose-50 dark:bg-rose-950/40',
    },
    {
      id: 'leave',
      title: 'Leave Report (PL, SL, CL, LWP)',
      description: `Paid leaves, sick leaves, casual leaves, and leave without pay breakdown`,
      icon: CalendarOff,
      color: 'text-amber-600',
      bgColor: 'bg-amber-50 dark:bg-amber-950/40',
    },
    {
      id: 'ot',
      title: 'Overtime (OT) Report',
      description: `Employees with logged overtime hours, punch timings, and approved hours`,
      icon: Clock,
      color: 'text-teal-600',
      bgColor: 'bg-teal-50 dark:bg-teal-950/40',
    },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <Download className="h-5 w-5 text-blue-600" />
            Attendance Excel Exports
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Download formatted Excel (.xlsx) reports with column headers, formatted dates, readable codes, and accurate totals.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2.5 my-3 max-h-[60vh] overflow-y-auto pr-1">
          {exportOptions.map((opt) => {
            const Icon = opt.icon;
            const isDownloading = downloadingType === opt.id;

            return (
              <div
                key={opt.id}
                className="flex items-center justify-between p-3 border border-slate-200 dark:border-slate-800 rounded-xl hover:border-blue-300 dark:hover:border-blue-700 bg-white dark:bg-slate-900 transition-colors"
              >
                <div className="flex items-start gap-3">
                  <div className={`p-2 rounded-lg ${opt.bgColor} shrink-0 mt-0.5`}>
                    <Icon className={`h-4 w-4 ${opt.color}`} />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {opt.title}
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">{opt.description}</p>
                  </div>
                </div>

                <Button
                  size="sm"
                  variant="outline"
                  disabled={!!downloadingType}
                  onClick={() => handleExport(opt.id)}
                  className="text-xs h-8 ml-3 shrink-0"
                >
                  <Download className="h-3 w-3 mr-1" />
                  {isDownloading ? 'Exporting...' : 'Download'}
                </Button>
              </div>
            );
          })}
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
