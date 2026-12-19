'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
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
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  FileSpreadsheet,
  Upload,
  Download,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  FileDown,
  Loader2,
  RefreshCw,
  Calendar,
  Grid,
} from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import type { Employee, DailyAttendanceRecord, AttendanceCode } from '@/lib/types/domain';
import type { ParsedAttendanceImportRow } from '@/lib/validations/attendance';
import {
  generateAttendanceTemplate,
  generateMonthlyMatrixTemplate,
  parseAttendanceImportFile,
  generateImportErrorReport,
  MONTH_NAMES,
  type AttendanceImportResult,
} from '@/lib/excel/attendanceImport';
import { calculateMonthCalendarMetrics, type MonthCalendarMetrics } from '@/lib/attendance/workCalendarHelper';

const ERP_STANDARD_CODES: AttendanceCode[] = ['P', 'A', 'HD', 'WO', 'CO', 'PH', 'NH', 'FH', 'CHD', 'PL', 'SL', 'CL', 'L', 'H', 'LWP'];

interface AttendanceImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employees: Employee[];
  dailyRecords: DailyAttendanceRecord[];
  selectedCompanyId?: string;
  selectedCompanyName?: string;
  selectedDate?: string;
  initialYear?: number;
  initialMonth?: number;
  onCommitImport: (
    validRows: ParsedAttendanceImportRow[],
    overwriteExisting: boolean,
    period?: string
  ) => Promise<{ imported: number; overwritten: number; skipped: number }>;
}

export function AttendanceImportDialog({
  open,
  onOpenChange,
  employees,
  dailyRecords,
  selectedCompanyId,
  selectedCompanyName,
  selectedDate,
  initialYear,
  initialMonth,
  onCommitImport,
}: AttendanceImportDialogProps) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [parseResult, setParseResult] = useState<AttendanceImportResult | null>(null);
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [allowInactive, setAllowInactive] = useState(true);
  const [selectedSheetName, setSelectedSheetName] = useState<string | undefined>(undefined);
  const [headerRowOverride, setHeaderRowOverride] = useState<number | undefined>(undefined);
  const [clearMappingsMode, setClearMappingsMode] = useState(false);
  const [columnMappingOverrides, setColumnMappingOverrides] = useState<Record<string, string>>({});
  const [matrixDayOverrides, setMatrixDayOverrides] = useState<Record<number, number>>({});
  const [manualEmployeeOverrides, setManualEmployeeOverrides] = useState<Record<string, string>>({});
  const [companyCodeMappings, setCompanyCodeMappings] = useState<Record<string, AttendanceCode>>({});
  const [calendarMetrics, setCalendarMetrics] = useState<MonthCalendarMetrics | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [monthMismatchOverride, setMonthMismatchOverride] = useState(false);

  // Strict client-scoped employee list for manual matching dropdowns
  const scopedCompanyEmployees = useMemo(() => {
    if (!selectedCompanyId || selectedCompanyId === 'all') return employees;
    return employees.filter(
      (e) => (e.currentClientId || (e as any).clientId || (e as any).current_client_id) === selectedCompanyId
    );
  }, [employees, selectedCompanyId]);

  // Month and Year state: defaults to currently selected Attendance module period (never hardcoded)
  const currentDate = new Date();
  const [selectedYear, setSelectedYear] = useState<number>(() => {
    if (initialYear) return initialYear;
    if (selectedDate && /^\d{4}/.test(selectedDate)) {
      return parseInt(selectedDate.substring(0, 4), 10);
    }
    return currentDate.getFullYear();
  });
  const [selectedMonth, setSelectedMonth] = useState<number>(() => {
    if (initialMonth && initialMonth >= 1 && initialMonth <= 12) return initialMonth;
    if (selectedDate && /^\d{4}-\d{2}/.test(selectedDate)) {
      return parseInt(selectedDate.substring(5, 7), 10);
    }
    return currentDate.getMonth() + 1;
  });

  useEffect(() => {
    if (open && !file) {
      if (initialYear) setSelectedYear(initialYear);
      if (initialMonth && initialMonth >= 1 && initialMonth <= 12) setSelectedMonth(initialMonth);
    }
  }, [open, file, initialYear, initialMonth]);

  const [importSummary, setImportSummary] = useState<{
    totalRows: number;
    imported: number;
    overwritten: number;
    failedRows: number;
    duplicateCount: number;
    skippedCount: number;
  } | null>(null);

  // Fetch saved company mapping profiles, code mappings, and work calendar when dialog opens or company/month changes
  useEffect(() => {
    if (!open) return;
    const monthStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
    const clientParam =
      selectedCompanyId && selectedCompanyId !== 'all'
        ? `&clientId=${encodeURIComponent(selectedCompanyId)}`
        : '';

    fetch(`/api/v1/attendance/calendar?month=${encodeURIComponent(monthStr)}${clientParam}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.metrics) {
          setCalendarMetrics(data.metrics);
        } else {
          setCalendarMetrics(calculateMonthCalendarMetrics(monthStr));
        }
      })
      .catch(() => {
        setCalendarMetrics(calculateMonthCalendarMetrics(monthStr));
      });

    if (selectedCompanyId && selectedCompanyId !== 'all') {
      fetch(`/api/v1/attendance/mapping-profiles?clientId=${encodeURIComponent(selectedCompanyId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data?.ok) return;
          const map: Record<string, AttendanceCode> = {};
          for (const cm of data.codeMappings || []) {
            if (cm.source_code && cm.target_code) {
              map[String(cm.source_code).toUpperCase()] = cm.target_code as AttendanceCode;
            }
          }
          setCompanyCodeMappings(map);
          const firstProfile = (data.profiles || [])[0];
          if (firstProfile) {
            const profMap: Record<string, string> = {};
            if (firstProfile.employee_id_col) profMap.employeeId = firstProfile.employee_id_col;
            if (firstProfile.date_col) profMap.date = firstProfile.date_col;
            if (firstProfile.status_col) profMap.status = firstProfile.status_col;
            if (firstProfile.in_time_col) profMap.inTime = firstProfile.in_time_col;
            if (firstProfile.out_time_col) profMap.outTime = firstProfile.out_time_col;
            if (firstProfile.ot_hours_col) profMap.otHours = firstProfile.ot_hours_col;
            if (Object.keys(profMap).length > 0) setColumnMappingOverrides(profMap);
          }
        })
        .catch(() => {});
    }
  }, [open, selectedCompanyId, selectedYear, selectedMonth]);

  // Reset state on close or restart
  const handleReset = () => {
    setFile(null);
    setParseResult(null);
    setImportSummary(null);
    setOverwriteExisting(false);
    setAllowInactive(false);
    setSelectedSheetName(undefined);
    setHeaderRowOverride(undefined);
    setClearMappingsMode(false);
    setMatrixDayOverrides({});
    setManualEmployeeOverrides({});
    setMonthMismatchOverride(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const executeParse = async (
    targetFile: File,
    overrideYear?: number,
    overrideMonth?: number,
    overrideSheet?: string,
    overrideColMap?: Record<string, string>,
    overrideCodeMap?: Record<string, AttendanceCode>,
    overrideHeaderRow?: number,
    overrideClearMappings?: boolean,
    overrideMatrixDays?: Record<number, number>,
    overrideManualEmps?: Record<string, string>,
    alignToDetectedPeriod = false
  ) => {
    setIsProcessing(true);
    try {
      const yearToUse = overrideYear ?? selectedYear;
      const monthToUse = overrideMonth ?? selectedMonth;

      const result = await parseAttendanceImportFile(targetFile, {
        existingEmployees: employees,
        existingRecords: dailyRecords,
        allowInactive,
        selectedCompanyId:
          selectedCompanyId && selectedCompanyId !== 'all' ? selectedCompanyId : undefined,
        selectedCompanyName:
          selectedCompanyName && selectedCompanyName !== 'All Companies'
            ? selectedCompanyName
            : undefined,
        selectedYear: yearToUse,
        selectedMonth: monthToUse,
        sheetName: overrideSheet ?? selectedSheetName,
        headerRowIndex: overrideHeaderRow !== undefined ? overrideHeaderRow : headerRowOverride,
        clearColumnMappings: overrideClearMappings !== undefined ? overrideClearMappings : clearMappingsMode,
        columnMapping: overrideColMap ?? columnMappingOverrides,
        matrixDayOverrides: overrideMatrixDays ?? matrixDayOverrides,
        manualEmployeeOverrides: overrideManualEmps ?? manualEmployeeOverrides,
        companyCodeMappings: overrideCodeMap ?? companyCodeMappings,
      });

      if (result.selectedSheetName) {
        setSelectedSheetName(result.selectedSheetName);
      }

      setParseResult(result);
    } catch (err) {
      toast({
        title: 'Spreadsheet Parsing Error',
        description: err instanceof Error ? err.message : 'Could not parse attendance sheet',
        variant: 'destructive',
      });
      setFile(null);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReuseSavedMapping = async () => {
    if (!selectedCompanyId || selectedCompanyId === 'all') return;
    try {
      const res = await fetch(`/api/v1/attendance/mapping-profiles?clientId=${encodeURIComponent(selectedCompanyId)}`);
      const data = await res.json();
      if (!data?.ok) return;
      const codeMap: Record<string, AttendanceCode> = {};
      for (const cm of data.codeMappings || []) {
        if (cm.source_code && cm.target_code) {
          codeMap[String(cm.source_code).toUpperCase()] = cm.target_code as AttendanceCode;
        }
      }
      const firstProfile = (data.profiles || [])[0];
      const profMap: Record<string, string> = {};
      if (firstProfile) {
        if (firstProfile.employee_id_col) profMap.employeeId = firstProfile.employee_id_col;
        if (firstProfile.date_col) profMap.date = firstProfile.date_col;
        if (firstProfile.status_col) profMap.status = firstProfile.status_col;
        if (firstProfile.in_time_col) profMap.inTime = firstProfile.in_time_col;
        if (firstProfile.out_time_col) profMap.outTime = firstProfile.out_time_col;
        if (firstProfile.ot_hours_col) profMap.otHours = firstProfile.ot_hours_col;
      }
      setClearMappingsMode(false);
      setColumnMappingOverrides(profMap);
      setCompanyCodeMappings(codeMap);
      if (file) {
        await executeParse(file, selectedYear, selectedMonth, firstProfile?.sheet_name || selectedSheetName, profMap, codeMap, undefined, false);
      }
      toast({ title: 'Saved Mapping Loaded', description: 'Applied saved company mapping profile.' });
    } catch {
      toast({ title: 'Load Failed', description: 'Could not load saved mapping profile.', variant: 'destructive' });
    }
  };

  const handleSaveCompanyProfile = async () => {
    if (!selectedCompanyId || selectedCompanyId === 'all') {
      toast({
        title: 'Select a Client Company',
        description: 'Please select a specific client company before saving a mapping profile.',
        variant: 'destructive',
      });
      return;
    }
    setSavingProfile(true);
    try {
      const res = await fetch('/api/v1/attendance/mapping-profiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: selectedCompanyId,
          templateName: `${selectedCompanyName || selectedCompanyId} Profile`,
          sheetName: selectedSheetName || parseResult?.selectedSheetName,
          dateMode: parseResult?.formatDetected || 'rowwise',
          columnMapping: {
            ...(parseResult?.columnMapping || {}),
            ...columnMappingOverrides,
          },
          codeMappings: companyCodeMappings,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error || 'Failed to save mapping profile');
      }
      toast({
        title: 'Mapping Profile Saved',
        description: `Saved column & attendance code mappings for ${selectedCompanyName || selectedCompanyId}.`,
      });
    } catch (err) {
      toast({
        title: 'Save Failed',
        description: err instanceof Error ? err.message : 'Could not save mapping profile',
        variant: 'destructive',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDownloadRowwiseTemplate = async () => {
    try {
      const blob = await generateAttendanceTemplate();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Gowtham_Attendance_RowWise_Template.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      toast({
        title: 'Error generating template',
        description: err instanceof Error ? err.message : 'Failed to download template',
        variant: 'destructive',
      });
    }
  };

  const handleDownloadMatrixTemplate = async () => {
    try {
      const blob = await generateMonthlyMatrixTemplate(selectedYear, selectedMonth);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Gowtham_Monthly_Attendance_Matrix_${MONTH_NAMES[selectedMonth - 1]}_${selectedYear}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      toast({
        title: 'Error generating matrix template',
        description: err instanceof Error ? err.message : 'Failed to download matrix template',
        variant: 'destructive',
      });
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    const validExtensions = ['.xlsx', '.xls', '.csv'];
    const hasValidExt = validExtensions.some((ext) =>
      selected.name.toLowerCase().endsWith(ext)
    );
    if (!hasValidExt) {
      toast({
        title: 'Unsupported File Format',
        description: 'Please upload an Excel (.xlsx, .xls) or CSV (.csv) spreadsheet.',
        variant: 'destructive',
      });
      return;
    }

    setFile(selected);
    setParseResult(null);
    setImportSummary(null);

    await executeParse(
      selected,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      true
    );
  };

  const handlePeriodChange = async (newYear: number, newMonth: number) => {
    setSelectedYear(newYear);
    setSelectedMonth(newMonth);
    setMonthMismatchOverride(false);
    if (file) {
      await executeParse(file, newYear, newMonth);
    }
  };

  const hasMonthMismatch = Boolean(
    parseResult?.detectedMonthYear &&
      (parseResult.detectedMonthYear.year !== selectedYear ||
        parseResult.detectedMonthYear.month !== selectedMonth)
  );

  const handleDownloadErrorReport = async () => {
    if (!parseResult || parseResult.invalidRows.length === 0) return;
    try {
      const blob = await generateImportErrorReport(parseResult.invalidRows);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Attendance_Import_Errors_${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      toast({
        title: 'Failed to generate error report',
        description: err instanceof Error ? err.message : 'Error downloading report',
        variant: 'destructive',
      });
    }
  };

  const handleCommit = async () => {
    if (!parseResult || parseResult.validRows.length === 0) return;

    setIsCommitting(true);
    try {
      const periodStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
      const stats = await onCommitImport(parseResult.validRows, overwriteExisting, periodStr);
      setImportSummary({
        totalRows: parseResult.totalRows,
        imported: stats.imported,
        overwritten: stats.overwritten,
        failedRows: parseResult.invalidRows.length,
        duplicateCount: parseResult.duplicateCount,
        skippedCount: stats.skipped,
      });

      toast({
        title: 'Import Complete',
        description: `Imported ${stats.imported} records, updated ${stats.overwritten}, skipped ${stats.skipped}.`,
      });
    } catch (err) {
      toast({
        title: 'Import Failed',
        description: err instanceof Error ? err.message : 'Failed to save imported records',
        variant: 'destructive',
      });
    } finally {
      setIsCommitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(val) => {
        if (!val) handleReset();
        onOpenChange(val);
      }}
    >
      <DialogContent className="w-[calc(100vw-2rem)] max-w-4xl max-h-[90vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-blue-600" />
            Excel Bulk Attendance Import
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Upload attendance records using either the official row-wise template or the monthly matrix format (Day columns 1 to 31). Matches Employee IDs, validates calendar dates, and flags errors before importing.
          </DialogDescription>
        </DialogHeader>

        {/* Step 1: Upload or Download Template */}
        {!importSummary ? (
          <div className="space-y-4 my-2 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-800">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                  Need an Excel Template?
                </span>
                <span className="text-[11px] text-slate-500">
                  Download sample templates for row-wise or monthly matrix formats.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadRowwiseTemplate}
                  className="text-xs h-8 text-blue-600 border-blue-200 hover:bg-blue-50"
                >
                  <Download className="h-3.5 w-3.5 mr-1.5" />
                  Row-Wise Template
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadMatrixTemplate}
                  className="text-xs h-8 text-indigo-600 border-indigo-200 hover:bg-indigo-50"
                >
                  <Grid className="h-3.5 w-3.5 mr-1.5" />
                  Monthly Matrix (1..31)
                </Button>
              </div>
            </div>

            {/* Dropzone */}
            <div
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 rounded-xl p-6 text-center cursor-pointer transition-colors bg-white dark:bg-slate-900"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileChange}
                className="hidden"
              />
              <Upload className="h-8 w-8 text-blue-500 mx-auto mb-2" />
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {file ? file.name : 'Click to select or drag and drop Attendance Excel/CSV'}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Supports .xlsx, .xls, and .csv files (Both 11-column row-wise and Monthly Matrix 1..31 formats)
              </div>
            </div>

            {isProcessing && (
              <div className="flex items-center justify-center gap-2 py-4 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                Parsing attendance sheet, checking Employee Master and calendar dates...
              </div>
            )}

            {/* Matrix Format Month & Year Picker */}
            {parseResult && parseResult.formatDetected === 'matrix' && (
              <div className="p-3 bg-indigo-50/70 dark:bg-indigo-950/30 rounded-xl border border-indigo-200 dark:border-indigo-800/60 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Grid className="h-4 w-4 text-indigo-600" />
                    <span className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
                      Monthly Attendance Matrix Format (1 to 31 Day Columns)
                    </span>
                  </div>
                  {parseResult.detectedMonthYear ? (
                    <Badge variant="outline" className="text-[11px] bg-indigo-100/60 text-indigo-800 border-indigo-300">
                      Auto-detected: {parseResult.detectedMonthYear.label}
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-[11px] bg-amber-100 text-amber-800 border-amber-300">
                      Month not in file – Please confirm below
                    </Badge>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <div className="flex items-center gap-2">
                    <label htmlFor="importMonth" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Attendance Month:
                    </label>
                    <select
                      id="importMonth"
                      value={selectedMonth}
                      onChange={(e) => handlePeriodChange(selectedYear, parseInt(e.target.value, 10))}
                      className="text-xs rounded-md border border-slate-300 bg-white px-2 py-1 dark:bg-slate-800 dark:border-slate-700"
                    >
                      {MONTH_NAMES.map((name, idx) => (
                        <option key={name} value={idx + 1}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-2">
                    <label htmlFor="importYear" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Year:
                    </label>
                    <select
                      id="importYear"
                      value={selectedYear}
                      onChange={(e) => handlePeriodChange(parseInt(e.target.value, 10), selectedMonth)}
                      className="text-xs rounded-md border border-slate-300 bg-white px-2 py-1 dark:bg-slate-800 dark:border-slate-700"
                    >
                      {[2024, 2025, 2026, 2027, 2028, 2029, 2030].map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>

                  <span className="text-[11px] text-slate-500">
                    Days in {MONTH_NAMES[selectedMonth - 1]}: {new Date(selectedYear, selectedMonth, 0).getDate()} days
                  </span>
                </div>
              </div>
            )}

            {/* Row-wise format badge */}
            {parseResult && parseResult.formatDetected === 'rowwise' && (
              <div className="p-2.5 bg-blue-50/70 dark:bg-blue-950/30 rounded-lg border border-blue-200 dark:border-blue-800/60 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-blue-600" />
                  <span className="text-xs font-semibold text-blue-900 dark:text-blue-200">
                    Row-Wise Attendance Format Detected
                  </span>
                </div>
                <Badge variant="outline" className="text-[10px] text-blue-700 border-blue-300">
                  Standard Template
                </Badge>
              </div>
            )}

            {/* Company & Work Calendar Context Banner */}
            <div className="bg-[#14263F]/5 border border-[#14263F]/15 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <div>
                  <span className="text-[10px] uppercase tracking-wide text-slate-500 block">Client Company</span>
                  <span className="font-bold text-[#14263F]">{selectedCompanyName || 'All Companies'}</span>
                </div>
                <div className="h-6 w-px bg-slate-200 hidden sm:block" />
                <div className="flex flex-wrap items-center gap-2">
                  <div>
                    <label htmlFor="bannerImportMonth" className="text-[10px] uppercase tracking-wide text-slate-500 block">
                      Attendance Month
                    </label>
                    <select
                      id="bannerImportMonth"
                      value={selectedMonth}
                      onChange={(e) => handlePeriodChange(selectedYear, parseInt(e.target.value, 10))}
                      className="h-7 rounded border border-slate-300 bg-white px-2 text-xs font-semibold text-[#14263F]"
                    >
                      {MONTH_NAMES.map((name, idx) => (
                        <option key={name} value={idx + 1}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="bannerImportYear" className="text-[10px] uppercase tracking-wide text-slate-500 block">
                      Year
                    </label>
                    <select
                      id="bannerImportYear"
                      value={selectedYear}
                      onChange={(e) => handlePeriodChange(parseInt(e.target.value, 10), selectedMonth)}
                      className="h-7 rounded border border-slate-300 bg-white px-2 text-xs font-semibold text-[#14263F]"
                    >
                      {Array.from({ length: 11 }, (_, i) => new Date().getFullYear() - 4 + i).map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
              {calendarMetrics && (
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <Badge variant="outline" className="bg-white">
                    Calendar: {calendarMetrics.totalCalendarDays}d
                  </Badge>
                  <Badge variant="outline" className="bg-white">
                    Weekly Offs: {calendarMetrics.weeklyOffDays}d ({calendarMetrics.weeklyOffWeekdayNames.join(', ')})
                  </Badge>
                  {calendarMetrics.holidayDays > 0 && (
                    <Badge variant="outline" className="bg-white">
                      Holidays: {calendarMetrics.holidayDays}d
                    </Badge>
                  )}
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 font-semibold">
                    Scheduled Working: {calendarMetrics.scheduledWorkingDays}d
                  </Badge>
                </div>
              )}
            </div>

            {/* Month Mismatch Warning Banner */}
            {hasMonthMismatch && parseResult?.detectedMonthYear && (
              <div className="bg-amber-50 border border-amber-300 rounded-lg p-3 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-amber-900 font-semibold">
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                    <span>
                      Month Mismatch: Worksheet indicates <strong>{parseResult.detectedMonthYear.label}</strong>, but selected Attendance Month is{' '}
                      <strong>
                        {MONTH_NAMES[selectedMonth - 1]} {selectedYear}
                      </strong>
                      .
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-[11px] bg-white border-amber-300 text-amber-900 hover:bg-amber-100"
                    onClick={() =>
                      handlePeriodChange(
                        parseResult.detectedMonthYear!.year,
                        parseResult.detectedMonthYear!.month
                      )
                    }
                  >
                    Use Detected Month ({parseResult.detectedMonthYear.label})
                  </Button>
                </div>
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="monthMismatchOverride"
                    checked={monthMismatchOverride}
                    onCheckedChange={(c) => setMonthMismatchOverride(!!c)}
                  />
                  <label htmlFor="monthMismatchOverride" className="text-[11px] text-amber-900 cursor-pointer">
                    Override: I explicitly confirm importing these records into {MONTH_NAMES[selectedMonth - 1]} {selectedYear}.
                  </label>
                </div>
              </div>
            )}

            {/* Preview Results */}
            {parseResult && !parseResult.needsMonthYearSelection && (
              <div className="space-y-3">
                {/* STEP 1 — SELECT WORKSHEET & HEADER ROW */}
                <div className="bg-white border rounded-lg p-3 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#14263F]">
                      Step 1 — Select Worksheet &amp; Header Row
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="bg-[#14263F] text-white border-[#14263F]">
                        Format: {parseResult.formatDetected === 'matrix' ? 'Monthly Matrix' : 'Row-Wise'}
                      </Badge>
                      <Badge variant="outline" className="bg-slate-100 text-slate-700 border-slate-300">
                        Header Row: Row {(parseResult.headerRowIndex ?? 0) + 1}
                      </Badge>
                      {parseResult.detectedMonthYear && (
                        <Badge variant="outline" className="bg-blue-50 text-blue-800 border-blue-200">
                          Detected: {parseResult.detectedMonthYear.label}
                        </Badge>
                      )}
                      {parseResult.mappingConfidence && (
                        <Badge
                          variant="outline"
                          className={
                            parseResult.mappingConfidence === 'high'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : parseResult.mappingConfidence === 'medium'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-rose-50 text-rose-800 border-rose-200'
                          }
                        >
                          Confidence: {parseResult.mappingConfidence.toUpperCase()}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] font-medium text-slate-500 block mb-1">Worksheet</label>
                      <select
                        value={selectedSheetName || parseResult.selectedSheetName || ''}
                        onChange={(e) => {
                          const nextSheet = e.target.value;
                          setSelectedSheetName(nextSheet);
                          setHeaderRowOverride(undefined);
                          if (file) executeParse(file, selectedYear, selectedMonth, nextSheet, columnMappingOverrides, companyCodeMappings, undefined);
                        }}
                        className="w-full h-7 rounded border bg-slate-50 px-2 text-xs"
                      >
                        {(parseResult.sheetNames || [parseResult.selectedSheetName || 'Sheet1']).map((sn) => (
                          <option key={sn} value={sn}>
                            {sn}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] font-medium text-slate-500 block mb-1">Header Row</label>
                      <select
                        value={headerRowOverride ?? parseResult.headerRowIndex ?? 0}
                        onChange={(e) => {
                          const nextIdx = Number(e.target.value);
                          setHeaderRowOverride(nextIdx);
                          if (file) executeParse(file, selectedYear, selectedMonth, selectedSheetName, columnMappingOverrides, companyCodeMappings, nextIdx);
                        }}
                        className="w-full h-7 rounded border bg-slate-50 px-2 text-xs"
                      >
                        {(parseResult.previewRawRows || []).map((_, rIdx) => (
                          <option key={rIdx} value={rIdx}>
                            Row {rIdx + 1}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  {parseResult.previewRawRows && parseResult.previewRawRows.length > 0 && (
                    <div className="max-h-28 overflow-auto border rounded bg-slate-50 p-1.5 text-[10px] font-mono">
                      {parseResult.previewRawRows.slice(0, 5).map((rawR, rIdx) => (
                        <div
                          key={rIdx}
                          className={`truncate py-0.5 px-1 rounded ${
                            (headerRowOverride ?? parseResult.headerRowIndex ?? 0) === rIdx
                              ? 'bg-[#14263F]/10 font-bold text-[#14263F]'
                              : 'text-slate-600'
                          }`}
                        >
                          R{rIdx + 1}: {Array.isArray(rawR) ? rawR.slice(0, 8).map((c) => String(c ?? '')).join(' | ') : ''}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* STEP 2 — MANUAL COLUMN MAPPING */}
                <div className="bg-white border rounded-lg p-3 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#14263F]">
                      Step 2 — Manual Column Mapping
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px]"
                        onClick={() => {
                          setClearMappingsMode(false);
                          setColumnMappingOverrides({});
                          setMatrixDayOverrides({});
                          if (file) executeParse(file, selectedYear, selectedMonth, selectedSheetName, {}, companyCodeMappings, headerRowOverride, false, {});
                        }}
                      >
                        Auto Detect
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px]"
                        onClick={() => {
                          setClearMappingsMode(true);
                          setColumnMappingOverrides({});
                          if (file) executeParse(file, selectedYear, selectedMonth, selectedSheetName, {}, companyCodeMappings, headerRowOverride, true);
                        }}
                      >
                        Clear Mapping
                      </Button>
                      {selectedCompanyId && selectedCompanyId !== 'all' && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px]"
                            onClick={handleReuseSavedMapping}
                          >
                            Reuse Saved Mapping
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={handleSaveCompanyProfile}
                            disabled={savingProfile}
                            className="h-7 text-[11px]"
                          >
                            {savingProfile ? 'Saving...' : 'Save Mapping Profile'}
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  {parseResult.formatDetected === 'rowwise' &&
                  parseResult.detectedHeaders &&
                  parseResult.detectedHeaders.length > 0 ? (
                    <div className="max-h-52 overflow-auto border rounded">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-slate-50 border-b text-slate-500 sticky top-0">
                          <tr>
                            <th className="p-2">Excel Column</th>
                            <th className="p-2">Sample Values</th>
                            <th className="p-2">ERP Field</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {parseResult.detectedHeaders.map((excelCol) => {
                            const currentMap = { ...(parseResult.columnMapping || {}), ...columnMappingOverrides };
                            const assignedField =
                              Object.entries(currentMap).find(([, colName]) => colName === excelCol)?.[0] || '';
                            const samples = parseResult.sampleValuesByHeader?.[excelCol] || [];
                            return (
                              <tr key={excelCol} className="hover:bg-slate-50">
                                <td className="p-2 font-medium text-slate-800">{excelCol}</td>
                                <td className="p-2 text-slate-500 truncate max-w-[180px]">
                                  {samples.join(', ') || '—'}
                                </td>
                                <td className="p-2">
                                  <select
                                    value={assignedField}
                                    onChange={(e) => {
                                      const targetField = e.target.value;
                                      setClearMappingsMode(false);
                                      setColumnMappingOverrides((prev) => {
                                        const next = { ...currentMap, ...prev };
                                        for (const [k, v] of Object.entries(next)) {
                                          if (v === excelCol) delete next[k];
                                        }
                                        if (targetField) next[targetField] = excelCol;
                                        return next;
                                      });
                                    }}
                                    className="w-full h-7 rounded border bg-white px-1.5 text-[11px]"
                                  >
                                    <option value="">-- Ignore Column --</option>
                                    <option value="employeeId">Employee ID *</option>
                                    <option value="employeeName">Employee Name</option>
                                    <option value="date">Attendance Date *</option>
                                    <option value="status">Attendance Status *</option>
                                    <option value="otHours">OT Hours</option>
                                    <option value="incentiveHours">Incentive Hours</option>
                                    <option value="remarks">Remarks</option>
                                    <option value="inTime">Check-in Time</option>
                                    <option value="outTime">Check-out Time</option>
                                    <option value="breakDuration">Break Duration</option>
                                    <option value="shift">Shift</option>
                                    <option value="companyName">Company Name</option>
                                  </select>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : parseResult.formatDetected === 'matrix' && parseResult.matrixDayMapping ? (
                    <div className="space-y-2">
                      <p className="text-[11px] text-slate-500">
                        Monthly Matrix Day Columns (1–31) — dates generated for {MONTH_NAMES[selectedMonth - 1]} {selectedYear}:
                      </p>
                      <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5 max-h-36 overflow-y-auto p-1 border rounded bg-slate-50">
                        {parseResult.matrixDayMapping.map((dm) => (
                          <div key={dm.day} className="bg-white border rounded p-1 text-[10px]">
                            <span className="font-bold text-[#14263F] block">Day {dm.day}</span>
                            <span className="text-slate-500 truncate block">Col: {dm.headerLabel}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* STEP 3 — EMPLOYEE MATCHING EDITOR */}
                {parseResult.employeeMatchSummary && parseResult.employeeMatchSummary.length > 0 && (
                  <div className="bg-white border rounded-lg p-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#14263F]">
                        Step 3 — Employee Matching Editor ({parseResult.employeeMatchSummary.length} employees)
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Client: {selectedCompanyName || 'All Companies'}
                      </span>
                    </div>
                    <div className="max-h-44 overflow-auto border rounded">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-slate-50 border-b text-slate-500 sticky top-0">
                          <tr>
                            <th className="p-2">Excel Employee ID</th>
                            <th className="p-2">Matched ERP ID</th>
                            <th className="p-2">Employee Name</th>
                            <th className="p-2">Status</th>
                            <th className="p-2">Manual Match (Selected Company Only)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {parseResult.employeeMatchSummary.slice(0, 50).map((em) => (
                            <tr key={em.excelCode} className="hover:bg-slate-50">
                              <td className="p-2 font-mono font-medium">{em.excelCode}</td>
                              <td className="p-2 font-mono text-[#14263F]">{em.matchedErpCode || '—'}</td>
                              <td className="p-2">{em.matchedName || em.excelName || '—'}</td>
                              <td className="p-2">
                                <Badge
                                  variant="outline"
                                  className={
                                    em.matchedEmployeeId
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 text-[10px]'
                                      : 'bg-rose-50 text-rose-700 border-rose-200 text-[10px]'
                                  }
                                >
                                  {em.mappingStatus}
                                </Badge>
                              </td>
                              <td className="p-2">
                                <select
                                  value={manualEmployeeOverrides[em.excelCode] ?? em.matchedEmployeeId ?? ''}
                                  onChange={(e) => {
                                    const empId = e.target.value;
                                    setManualEmployeeOverrides((prev) => ({
                                      ...prev,
                                      [em.excelCode]: empId,
                                    }));
                                  }}
                                  className="w-full h-7 rounded border bg-white px-1.5 text-[11px]"
                                >
                                  <option value="">-- Unmatched --</option>
                                  {scopedCompanyEmployees.map((emp) => (
                                    <option key={emp.id} value={emp.id}>
                                      {emp.employeeCode} — {emp.name}
                                    </option>
                                  ))}
                                </select>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* STEP 4 — ATTENDANCE CODE MAPPING EDITOR */}
                {parseResult.detectedStatusCodes && parseResult.detectedStatusCodes.length > 0 && (
                  <div
                    className={`border rounded-lg p-3 space-y-2 text-xs ${
                      parseResult.unknownCodes && parseResult.unknownCodes.length > 0
                        ? 'bg-amber-50 border-amber-200'
                        : 'bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#14263F]">
                        Step 4 — Attendance Code Mapping Editor ({parseResult.detectedStatusCodes.length} codes found)
                      </span>
                      {parseResult.unknownCodes && parseResult.unknownCodes.length > 0 && (
                        <Badge variant="outline" className="bg-amber-100 text-amber-900 border-amber-300 text-[10px]">
                          {parseResult.unknownCodes.length} Unknown Code(s) Require Mapping
                        </Badge>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {parseResult.detectedStatusCodes.map((code) => {
                        const isStandard = ERP_STANDARD_CODES.includes(code as AttendanceCode);
                        const mappedVal = companyCodeMappings[code] || (isStandard ? (code as AttendanceCode) : '');
                        return (
                          <div key={code} className="flex items-center gap-1.5 bg-white p-1.5 rounded border">
                            <span className="font-mono font-bold text-[#14263F] text-[11px]">{code}</span>
                            <span className="text-slate-400">→</span>
                            <select
                              value={mappedVal}
                              onChange={(e) => {
                                const val = e.target.value as AttendanceCode;
                                setCompanyCodeMappings((prev) => ({ ...prev, [code]: val }));
                              }}
                              className="flex-1 h-6 rounded border px-1 text-[11px]"
                            >
                              <option value="">Unmapped...</option>
                              {ERP_STANDARD_CODES.map((sc) => (
                                <option key={sc} value={sc}>
                                  {sc}
                                </option>
                              ))}
                            </select>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* STEP 5 — REVALIDATE & LIVE SUMMARY */}
                <div className="flex items-center justify-between bg-[#14263F]/5 border border-[#14263F]/15 rounded-lg p-2.5">
                  <span className="text-xs font-semibold text-[#14263F]">
                    Step 5 — Live Preview &amp; Validation
                  </span>
                  <Button
                    size="sm"
                    onClick={() => {
                      if (file) {
                        executeParse(
                          file,
                          selectedYear,
                          selectedMonth,
                          selectedSheetName,
                          columnMappingOverrides,
                          companyCodeMappings,
                          headerRowOverride,
                          clearMappingsMode,
                          matrixDayOverrides,
                          manualEmployeeOverrides
                        );
                      }
                    }}
                    disabled={isProcessing}
                    className="h-7 text-xs bg-[#14263F] text-white hover:bg-[#1e3a5f]"
                  >
                    <RefreshCw className={`h-3 w-3 mr-1.5 ${isProcessing ? 'animate-spin' : ''}`} />
                    Revalidate Preview
                  </Button>
                </div>

                {/* Stats row */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-center text-xs">
                  <div className="bg-slate-50 dark:bg-slate-800 p-2 rounded-lg border">
                    <span className="text-[10px] text-slate-400 block">Source Rows</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      {parseResult.reconciliation?.sourceEmployeeRows ?? parseResult.employeeMatchSummary?.length ?? 0}
                    </span>
                  </div>
                  <div className="bg-indigo-50 p-2 rounded-lg border border-indigo-200">
                    <span className="text-[10px] text-indigo-600 block">Unique Source IDs</span>
                    <span className="font-bold text-indigo-800">
                      {parseResult.reconciliation?.uniqueSourceEmployeeIds ?? parseResult.employeeMatchSummary?.length ?? 0}
                    </span>
                  </div>
                  <div className="bg-blue-50 dark:bg-blue-950/40 p-2 rounded-lg border border-blue-200">
                    <span className="text-[10px] text-blue-600 block">Matched Employees</span>
                    <span className="font-bold text-blue-700 dark:text-blue-400">
                      {parseResult.reconciliation?.matchedEmployeesCount ?? parseResult.matchedEmployeesCount ?? 0}
                    </span>
                  </div>
                  <div className="bg-orange-50 p-2 rounded-lg border border-orange-200">
                    <span className="text-[10px] text-orange-600 block">Unmatched Emps</span>
                    <span className="font-bold text-orange-700">
                      {parseResult.reconciliation?.unmatchedEmployeesCount ?? parseResult.unmatchedEmployeesCount ?? 0}
                    </span>
                  </div>
                  <div className="bg-amber-50 dark:bg-amber-950/40 p-2 rounded-lg border border-amber-200">
                    <span className="text-[10px] text-amber-600 block">Duplicate IDs</span>
                    <span className="font-bold text-amber-700 dark:text-amber-400">
                      {parseResult.reconciliation?.duplicateIdsInFileCount ?? parseResult.duplicateCount}
                    </span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-800 p-2 rounded-lg border">
                    <span className="text-[10px] text-slate-500 block">Blank Rows Skipped</span>
                    <span className="font-bold text-slate-700 dark:text-slate-300">
                      {parseResult.reconciliation?.blankRowsSkipped ?? 0}
                    </span>
                  </div>
                  <div className="bg-rose-50 dark:bg-rose-950/40 p-2 rounded-lg border border-rose-200">
                    <span className="text-[10px] text-rose-600 block">Invalid Codes / Rows</span>
                    <span className="font-bold text-rose-700 dark:text-rose-400">
                      {parseResult.reconciliation?.invalidAttendanceCodesCount ?? parseResult.unknownCodes?.length ?? 0} / {parseResult.invalidRows.length}
                    </span>
                  </div>
                </div>

                {/* Reconciliation Summary Before Saving */}
                {parseResult.reconciliation && (
                  <div className="bg-slate-50 dark:bg-slate-900/60 p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        Pre-Import Reconciliation Summary
                      </span>
                      <div className="flex flex-wrap gap-2 text-[11px]">
                        <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border">
                          Scheduled W/D: <strong>{calendarMetrics?.scheduledWorkingDays ?? '—'}</strong>
                        </span>
                        <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border">
                          Present Days: <strong>{parseResult.reconciliation.totalPresentDays}</strong>
                        </span>
                        <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border">
                          Actual W/D: <strong>{parseResult.reconciliation.totalActualWorkingDays}</strong>
                        </span>
                        <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border">
                          Payable Days: <strong>{parseResult.reconciliation.totalPayableDays}</strong>
                        </span>
                        <span className={`px-2 py-0.5 rounded border ${parseResult.reconciliation.otReconciled ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-rose-50 border-rose-200 text-rose-700'}`}>
                          Source OT: <strong>{parseResult.reconciliation.totalSourceOtHours}h</strong> | Mapped OT: <strong>{parseResult.reconciliation.totalMappedOtHours}h</strong>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      {Object.entries(parseResult.reconciliation.attendanceCodeTotals).map(([code, count]) => (
                        <span key={code} className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono">
                          {code}: <strong>{count}</strong>
                        </span>
                      ))}
                    </div>

                    {parseResult.reconciliation.otWarnings.length > 0 && (
                      <div className="text-[11px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded p-2 space-y-1 break-words">
                        {parseResult.reconciliation.otWarnings.map((w, i) => (
                          <div key={i}>{w}</div>
                        ))}
                      </div>
                    )}

                    {(parseResult.invalidRows.length > 0 ||
                      (parseResult.unmatchedEmployeesCount ?? 0) > 0 ||
                      (parseResult.unknownCodes?.length ?? 0) > 0 ||
                      parseResult.reconciliation.duplicateIdsInFileCount > 0 ||
                      !parseResult.reconciliation.otReconciled) && (
                      <div className="text-[11px] text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded p-2 font-medium">
                        Import blocked: Resolve all unmatched employees, duplicate IDs, unknown attendance codes, invalid rows, or OT mismatches before committing so no records are silently dropped.
                      </div>
                    )}
                  </div>
                )}

                {/* Overwrite & Inactive Options */}
                <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="overwriteExisting"
                      checked={overwriteExisting}
                      onCheckedChange={(c) => setOverwriteExisting(!!c)}
                    />
                    <label
                      htmlFor="overwriteExisting"
                      className="text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      Overwrite existing saved attendance records for matching Employee ID and Date
                    </label>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="allowInactive"
                      checked={allowInactive}
                      onCheckedChange={(c) => {
                        setAllowInactive(!!c);
                        if (file) {
                          executeParse(file);
                        }
                      }}
                    />
                    <label
                      htmlFor="allowInactive"
                      className="text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      Allow attendance for inactive/resigned/relieved personnel (Admin override)
                    </label>
                  </div>
                </div>

                {/* Tabs of Valid vs Invalid Rows */}
                <Tabs defaultValue={parseResult.invalidRows.length > 0 ? 'invalid' : 'valid'}>
                  <div className="flex items-center justify-between mb-2">
                    <TabsList className="h-8">
                      <TabsTrigger value="valid" className="text-xs">
                        Valid Records ({parseResult.validRows.length})
                      </TabsTrigger>
                      <TabsTrigger value="invalid" className="text-xs">
                        Invalid Records ({parseResult.invalidRows.length})
                      </TabsTrigger>
                    </TabsList>

                    {parseResult.invalidRows.length > 0 && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleDownloadErrorReport}
                        className="text-xs h-7 text-rose-600 border-rose-200 hover:bg-rose-50"
                      >
                        <FileDown className="h-3 w-3 mr-1" />
                        Download Error Report (.xlsx)
                      </Button>
                    )}
                  </div>

                  <TabsContent value="valid" className="m-0 min-w-0">
                    <div className="max-h-56 overflow-auto border rounded-lg text-xs">
                      <table className="w-full text-left whitespace-nowrap">
                        <thead className="bg-slate-50 dark:bg-slate-800 sticky top-0">
                          <tr className="border-b text-slate-500">
                            <th className="p-2">Row</th>
                            <th className="p-2">Excel Code</th>
                            <th className="p-2">Matched ERP ID</th>
                            <th className="p-2">Employee Name</th>
                            <th className="p-2">Date</th>
                            <th className="p-2">Orig Code</th>
                            <th className="p-2">ERP Code</th>
                            <th className="p-2">Mapping</th>
                            <th className="p-2 text-right">OT</th>
                            <th className="p-2 text-right">Inc Hrs</th>
                            <th className="p-2">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {parseResult.validRows.slice(0, 50).map((r, idx) => (
                            <tr key={`${r.employeeCode}_${r.attendanceDate}_${idx}`} className="hover:bg-slate-50">
                              <td className="p-2 font-mono text-slate-400">{r.rowNumber}</td>
                              <td className="p-2 font-mono text-slate-600">{r.excelEmployeeCode || r.employeeCode}</td>
                              <td className="p-2 font-mono font-medium text-[#14263F]">{r.matchedEmployeeCode || r.employeeCode}</td>
                              <td className="p-2">{r.employeeName}</td>
                              <td className="p-2 font-mono">{r.attendanceDate}</td>
                              <td className="p-2 font-mono text-slate-500">{r.originalStatusCode || r.status}</td>
                              <td className="p-2">
                                <Badge variant="outline" className="font-bold">
                                  {r.status}
                                </Badge>
                              </td>
                              <td className="p-2">
                                <Badge
                                  variant="outline"
                                  className={
                                    r.matchedBy === 'Old Employee Code' || r.matchedBy === 'Manual Match'
                                      ? 'bg-amber-50 text-amber-800 border-amber-200 text-[10px]'
                                      : 'bg-emerald-50 text-emerald-800 border-emerald-200 text-[10px]'
                                  }
                                >
                                  {r.matchedBy || 'ERP Employee ID'}
                                </Badge>
                              </td>
                              <td className="p-2 text-right font-mono font-bold text-amber-600">{r.otHours ? `${r.otHours}h` : '-'}</td>
                              <td className="p-2 text-right font-mono text-slate-600">{r.incentiveHours ? `${r.incentiveHours}h` : '-'}</td>
                              <td className="p-2">
                                <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]">
                                  Valid
                                </Badge>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {parseResult.validRows.length > 50 && (
                        <div className="p-2 text-center text-[11px] text-slate-500 bg-slate-50 dark:bg-slate-800 border-t">
                          Showing first 50 of {parseResult.validRows.length.toLocaleString()} valid records
                        </div>
                      )}
                    </div>
                  </TabsContent>

                  <TabsContent value="invalid" className="m-0 min-w-0">
                    <div className="max-h-48 overflow-auto border rounded-lg text-xs">
                      <table className="w-full text-left">
                        <thead className="bg-slate-50 dark:bg-slate-800 sticky top-0">
                          <tr className="border-b text-slate-500">
                            <th className="p-2">Row</th>
                            <th className="p-2">Excel Code</th>
                            <th className="p-2">Matched ERP ID</th>
                            <th className="p-2">Employee Name</th>
                            <th className="p-2">Date</th>
                            <th className="p-2">Status</th>
                            <th className="p-2">Mapping</th>
                            <th className="p-2">Errors / Reasons</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {parseResult.invalidRows.slice(0, 50).map((r, idx) => (
                            <tr key={`${r.employeeCode}_${r.attendanceDate}_${idx}`} className="hover:bg-rose-50/40">
                              <td className="p-2 font-mono text-slate-400">{r.rowNumber}</td>
                              <td className="p-2 font-mono font-medium text-rose-600">
                                {r.excelEmployeeCode || r.employeeCode || '(blank)'}
                              </td>
                              <td className="p-2 font-mono text-slate-600">
                                {r.matchedEmployeeCode || '—'}
                              </td>
                              <td className="p-2">{r.employeeName || '—'}</td>
                              <td className="p-2 font-mono">{r.attendanceDate || '(blank)'}</td>
                              <td className="p-2 font-mono">{r.status || '—'}</td>
                              <td className="p-2">
                                <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-200 text-[10px]">
                                  {r.mappingStatus || 'Unmatched'}
                                </Badge>
                              </td>
                              <td className="p-2 text-rose-700 dark:text-rose-400">
                                {r.errors.join(' • ')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {parseResult.invalidRows.length > 50 && (
                        <div className="p-2 text-center text-[11px] text-rose-600 bg-rose-50 dark:bg-rose-950/40 border-t">
                          Showing first 50 of {parseResult.invalidRows.length.toLocaleString()} invalid records (download error report for full list)
                        </div>
                      )}
                    </div>
                  </TabsContent>
                </Tabs>
              </div>
            )}
          </div>
        ) : (
          /* Final Import Summary */
          <div className="py-4 space-y-4">
            <div className="flex items-center gap-3 p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl">
              <CheckCircle2 className="h-8 w-8 text-emerald-600 shrink-0" />
              <div>
                <h4 className="text-sm font-bold text-emerald-900 dark:text-emerald-100">
                  Attendance Import Completed
                </h4>
                <p className="text-xs text-emerald-700 dark:text-emerald-300">
                  The valid records have been saved to the attendance registry and are available in the daily and monthly reports.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center text-xs">
              <div className="bg-slate-50 dark:bg-slate-800 p-2.5 rounded-lg border">
                <span className="text-[10px] text-slate-400 block">Total Processed</span>
                <span className="font-bold text-slate-900 dark:text-white text-sm">
                  {importSummary.totalRows}
                </span>
              </div>
              <div className="bg-emerald-50 dark:bg-emerald-950/40 p-2.5 rounded-lg border border-emerald-200">
                <span className="text-[10px] text-emerald-600 block">New Imported</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-400 text-sm">
                  {importSummary.imported}
                </span>
              </div>
              <div className="bg-blue-50 dark:bg-blue-950/40 p-2.5 rounded-lg border border-blue-200">
                <span className="text-[10px] text-blue-600 block">Overwritten</span>
                <span className="font-bold text-blue-700 dark:text-blue-400 text-sm">
                  {importSummary.overwritten}
                </span>
              </div>
              <div className="bg-rose-50 dark:bg-rose-950/40 p-2.5 rounded-lg border border-rose-200">
                <span className="text-[10px] text-rose-600 block">Failed Records</span>
                <span className="font-bold text-rose-700 dark:text-rose-400 text-sm">
                  {importSummary.failedRows}
                </span>
              </div>
              <div className="bg-amber-50 dark:bg-amber-950/40 p-2.5 rounded-lg border border-amber-200">
                <span className="text-[10px] text-amber-600 block">Duplicates</span>
                <span className="font-bold text-amber-700 dark:text-amber-400 text-sm">
                  {importSummary.duplicateCount}
                </span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800 p-2.5 rounded-lg border">
                <span className="text-[10px] text-slate-400 block">Skipped</span>
                <span className="font-bold text-slate-600 text-sm">
                  {importSummary.skippedCount}
                </span>
              </div>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2">
          {!importSummary ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
                disabled={isCommitting}
              >
                Cancel
              </Button>
              {parseResult && parseResult.validRows.length > 0 && (
                <Button
                  size="sm"
                  onClick={handleCommit}
                  disabled={
                    isCommitting ||
                    (hasMonthMismatch && !monthMismatchOverride) ||
                    parseResult.invalidRows.length > 0 ||
                    (parseResult.unmatchedEmployeesCount ?? 0) > 0 ||
                    (parseResult.unknownCodes?.length ?? 0) > 0 ||
                    (parseResult.reconciliation?.duplicateIdsInFileCount ?? 0) > 0 ||
                    Boolean(parseResult.reconciliation && !parseResult.reconciliation.otReconciled)
                  }
                  className="bg-blue-600 hover:bg-blue-700 text-white"
                >
                  {isCommitting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                      Saving Records...
                    </>
                  ) : (
                    `Commit ${parseResult.validRows.length} Valid Records`
                  )}
                </Button>
              )}
            </>
          ) : (
            <Button
              size="sm"
              onClick={() => {
                handleReset();
                onOpenChange(false);
              }}
              className="bg-blue-600 hover:bg-blue-700 text-white"
            >
              Done
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
