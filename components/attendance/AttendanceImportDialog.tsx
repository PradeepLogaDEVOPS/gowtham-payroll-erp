'use client';

import React, { useState, useRef, useEffect } from 'react';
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
import type { Employee, DailyAttendanceRecord } from '@/lib/types/domain';
import type { ParsedAttendanceImportRow } from '@/lib/validations/attendance';
import {
  generateAttendanceTemplate,
  generateMonthlyMatrixTemplate,
  parseAttendanceImportFile,
  generateImportErrorReport,
  MONTH_NAMES,
  type AttendanceImportResult,
} from '@/lib/excel/attendanceImport';

interface AttendanceImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employees: Employee[];
  dailyRecords: DailyAttendanceRecord[];
  selectedCompanyId?: string;
  selectedCompanyName?: string;
  selectedDate?: string;
  onCommitImport: (
    validRows: ParsedAttendanceImportRow[],
    overwriteExisting: boolean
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
  onCommitImport,
}: AttendanceImportDialogProps) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [parseResult, setParseResult] = useState<AttendanceImportResult | null>(null);
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [allowInactive, setAllowInactive] = useState(false);

  // Month and Year state for monthly matrix sheets
  const currentDate = new Date();
  const [selectedYear, setSelectedYear] = useState<number>(() => {
    if (selectedDate && /^\d{4}/.test(selectedDate)) {
      return parseInt(selectedDate.substring(0, 4), 10);
    }
    return currentDate.getFullYear();
  });
  const [selectedMonth, setSelectedMonth] = useState<number>(() => {
    if (selectedDate && /^\d{4}-\d{2}/.test(selectedDate)) {
      return parseInt(selectedDate.substring(5, 7), 10);
    }
    return currentDate.getMonth() + 1;
  });

  const [importSummary, setImportSummary] = useState<{
    totalRows: number;
    imported: number;
    overwritten: number;
    failedRows: number;
    duplicateCount: number;
    skippedCount: number;
  } | null>(null);

  // Reset state on close or restart
  const handleReset = () => {
    setFile(null);
    setParseResult(null);
    setImportSummary(null);
    setOverwriteExisting(false);
    setAllowInactive(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const executeParse = async (
    targetFile: File,
    overrideYear?: number,
    overrideMonth?: number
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
        selectedDate,
        selectedYear: yearToUse,
        selectedMonth: monthToUse,
      });

      // If detected from sheet, align state
      if (result.detectedMonthYear) {
        setSelectedYear(result.detectedMonthYear.year);
        setSelectedMonth(result.detectedMonthYear.month);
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

    await executeParse(selected);
  };

  const handlePeriodChange = async (newYear: number, newMonth: number) => {
    setSelectedYear(newYear);
    setSelectedMonth(newMonth);
    if (file) {
      await executeParse(file, newYear, newMonth);
    }
  };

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
      const stats = await onCommitImport(parseResult.validRows, overwriteExisting);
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
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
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
          <div className="space-y-4 my-2">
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

            {/* Preview Results */}
            {parseResult && !parseResult.needsMonthYearSelection && (
              <div className="space-y-3">
                {/* Stats row */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center text-xs">
                  <div className="bg-slate-50 dark:bg-slate-800 p-2 rounded-lg border">
                    <span className="text-[10px] text-slate-400 block">Total Rows</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      {parseResult.totalRows}
                    </span>
                  </div>
                  <div className="bg-blue-50 dark:bg-blue-950/40 p-2 rounded-lg border border-blue-200">
                    <span className="text-[10px] text-blue-600 block">Matched Employees</span>
                    <span className="font-bold text-blue-700 dark:text-blue-400">
                      {parseResult.matchedEmployeesCount ?? 0}
                    </span>
                  </div>
                  <div className="bg-emerald-50 dark:bg-emerald-950/40 p-2 rounded-lg border border-emerald-200">
                    <span className="text-[10px] text-emerald-600 block">Valid Records</span>
                    <span className="font-bold text-emerald-700 dark:text-emerald-400">
                      {parseResult.validRows.length}
                    </span>
                  </div>
                  <div className="bg-amber-50 dark:bg-amber-950/40 p-2 rounded-lg border border-amber-200">
                    <span className="text-[10px] text-amber-600 block">Duplicate Records</span>
                    <span className="font-bold text-amber-700 dark:text-amber-400">
                      {parseResult.duplicateCount}
                    </span>
                  </div>
                  <div className="bg-rose-50 dark:bg-rose-950/40 p-2 rounded-lg border border-rose-200">
                    <span className="text-[10px] text-rose-600 block">Invalid Records</span>
                    <span className="font-bold text-rose-700 dark:text-rose-400">
                      {parseResult.invalidRows.length}
                    </span>
                  </div>
                </div>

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

                  <TabsContent value="valid" className="m-0">
                    <div className="max-h-56 overflow-y-auto border rounded-lg text-xs">
                      <table className="w-full text-left whitespace-nowrap">
                        <thead className="bg-slate-50 dark:bg-slate-800 sticky top-0">
                          <tr className="border-b text-slate-500">
                            <th className="p-2">Row</th>
                            <th className="p-2">Emp ID</th>
                            <th className="p-2">Name</th>
                            <th className="p-2">Date</th>
                            <th className="p-2">Shift</th>
                            <th className="p-2">Status</th>
                            <th className="p-2">In</th>
                            <th className="p-2">Out</th>
                            <th className="p-2">Break</th>
                            <th className="p-2 text-right">Work Hrs</th>
                            <th className="p-2 text-right">Regular</th>
                            <th className="p-2 text-right">OT</th>
                            <th className="p-2">Remarks</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {parseResult.validRows.slice(0, 50).map((r, idx) => (
                            <tr key={`${r.employeeCode}_${r.attendanceDate}_${idx}`} className="hover:bg-slate-50">
                              <td className="p-2 font-mono text-slate-400">{r.rowNumber}</td>
                              <td className="p-2 font-mono font-medium">{r.employeeCode}</td>
                              <td className="p-2">{r.employeeName}</td>
                              <td className="p-2 font-mono">{r.attendanceDate}</td>
                              <td className="p-2 text-slate-600">{r.shift || 'General'}</td>
                              <td className="p-2">
                                <Badge variant="outline" className="font-bold">
                                  {r.status}
                                </Badge>
                              </td>
                              <td className="p-2 font-mono text-[11px]">{r.inTime || '-'}</td>
                              <td className="p-2 font-mono text-[11px]">{r.outTime || '-'}</td>
                              <td className="p-2 text-[11px] text-slate-500">{r.breakDuration || (r.breakMinutes ? `${r.breakMinutes}m` : '0m')}</td>
                              <td className="p-2 text-right font-mono font-medium">{r.workingHours ? `${r.workingHours}h` : '-'}</td>
                              <td className="p-2 text-right font-mono text-slate-600">{r.regularHours !== undefined ? `${r.regularHours}h` : '-'}</td>
                              <td className="p-2 text-right font-mono font-bold text-amber-600">{r.otHours ? `${r.otHours}h` : '-'}</td>
                              <td className="p-2 text-slate-500 truncate max-w-[120px]">{r.remarks || '-'}</td>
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

                  <TabsContent value="invalid" className="m-0">
                    <div className="max-h-48 overflow-y-auto border rounded-lg text-xs">
                      <table className="w-full text-left">
                        <thead className="bg-slate-50 dark:bg-slate-800 sticky top-0">
                          <tr className="border-b text-slate-500">
                            <th className="p-2">Row</th>
                            <th className="p-2">Emp ID</th>
                            <th className="p-2">Date</th>
                            <th className="p-2">Errors / Reasons</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {parseResult.invalidRows.slice(0, 50).map((r, idx) => (
                            <tr key={`${r.employeeCode}_${r.attendanceDate}_${idx}`} className="hover:bg-rose-50/40">
                              <td className="p-2 font-mono text-slate-400">{r.rowNumber}</td>
                              <td className="p-2 font-mono font-medium text-rose-600">
                                {r.employeeCode || '(blank)'}
                              </td>
                              <td className="p-2 font-mono">{r.attendanceDate || '(blank)'}</td>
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
                  disabled={isCommitting}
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
