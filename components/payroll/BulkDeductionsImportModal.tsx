'use client';

import React, { useState, useRef } from 'react';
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
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from '@/components/ui/table';
import {
  Upload,
  FileSpreadsheet,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Download,
  RefreshCw,
} from 'lucide-react';
import { formatINR } from '@/lib/salary/calculations';
import {
  parseDeductionsWorkbookBuffer,
  downloadDeductionsErrorReport,
  DEDUCTION_IMPORT_FIELDS,
} from '@/lib/excel/deductionsExcel';
import type { BulkDeductionsPreviewResult } from '@/lib/payroll/bulkDeductionsService';

interface BulkDeductionsImportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clientId: string;
  companyName: string;
  period: string;
  isLocked: boolean;
  onImported: () => Promise<void> | void;
}

export function BulkDeductionsImportModal({
  open,
  onOpenChange,
  clientId,
  companyName,
  period,
  isLocked,
  onImported,
}: BulkDeductionsImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fileName, setFileName] = useState<string>('');
  const [parsedRows, setParsedRows] = useState<ReturnType<typeof parseDeductionsWorkbookBuffer> | null>(null);
  const [preview, setPreview] = useState<BulkDeductionsPreviewResult | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState<string>('Bulk manual deductions Excel import');
  const [confirmedCheck, setConfirmedCheck] = useState<boolean>(false);
  const [filterMode, setFilterMode] = useState<'all' | 'valid' | 'rejected' | 'warnings'>('all');
  const [commitResult, setCommitResult] = useState<{
    savedCount: number;
    fieldsUpdatedCount: number;
    skippedInvalidCount: number;
    importHash: string;
  } | null>(null);

  const resetState = () => {
    setFileName('');
    setParsedRows(null);
    setPreview(null);
    setError(null);
    setConfirmedCheck(false);
    setFilterMode('all');
    setCommitResult(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen && !committing) {
      resetState();
    }
    onOpenChange(nextOpen);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    setPreview(null);
    setCommitResult(null);
    setConfirmedCheck(false);
    setFileName(file.name);

    const ext = file.name.toLowerCase();
    if (!ext.endsWith('.xlsx') && !ext.endsWith('.xls')) {
      setError('Please upload a valid Excel file (.xlsx or .xls).');
      return;
    }

    setLoadingPreview(true);
    try {
      const buffer = await file.arrayBuffer();
      const rows = parseDeductionsWorkbookBuffer(buffer);
      if (rows.length === 0) {
        setError('No data rows found in the uploaded Excel file.');
        setLoadingPreview(false);
        return;
      }
      setParsedRows(rows);

      const res = await fetch('/api/v1/payroll/deductions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bulk_import_preview',
          clientId,
          period,
          rows,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || 'Failed to validate Excel file against ERP records.');
      } else {
        setPreview(json.preview);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to parse Excel workbook.');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleDownloadErrors = () => {
    if (!preview) return;
    const rejected = preview.previewRows.filter((r) => r.status !== 'valid');
    if (rejected.length === 0) return;
    downloadDeductionsErrorReport(
      rejected.map((r) => ({
        rowNumber: r.rowNumber,
        employeeCode: r.employeeCode,
        excelEmployeeName: r.excelEmployeeName,
        status: r.status.toUpperCase(),
        errors: r.errors,
      })),
      period
    );
  };

  const handleCommit = async () => {
    if (!preview || !parsedRows || !confirmedCheck || isLocked) return;
    if (preview.validCount === 0) {
      setError('There are no valid rows to import.');
      return;
    }

    setCommitting(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/payroll/deductions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bulk_import_commit',
          clientId,
          period,
          rows: parsedRows,
          importHash: preview.importHash,
          reason: reason.trim() || 'Bulk manual deductions Excel import',
          explicitConfirmation: true,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || 'Bulk import failed.');
      } else {
        setCommitResult(json.result);
        await onImported();
      }
    } catch (err: any) {
      setError(err?.message || 'Network error while saving bulk deductions.');
    } finally {
      setCommitting(false);
    }
  };

  const visibleRows = (preview?.previewRows || []).filter((r) => {
    if (filterMode === 'valid') return r.status === 'valid';
    if (filterMode === 'rejected') return r.status !== 'valid';
    if (filterMode === 'warnings') return r.warnings.length > 0;
    return true;
  });

  const rejectedCount = (preview?.invalidCount || 0) + (preview?.duplicateCount || 0);

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-5xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[#14263F]">
            <FileSpreadsheet className="h-5 w-5 text-emerald-700" />
            Bulk Import Employee Deductions — {companyName} ({period})
          </DialogTitle>
          <DialogDescription>
            Upload the filled Excel template. Preview validates all rows without writing to the database.
            Blank cells preserve existing ERP values; explicit 0 updates the value to ₹0. Professional Tax (PT) is never imported and continues to calculate automatically.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto space-y-4 py-2 pr-1">
          {isLocked && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Payroll for {period} is locked/submitted. Bulk deduction imports are disabled.
            </div>
          )}

          {/* File Picker */}
          {!commitResult && (
            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <Label htmlFor="bulk-deductions-file" className="text-xs font-semibold text-slate-700">
                  Select Deductions Excel File (.xlsx / .xls)
                </Label>
                <div className="text-[11px] text-slate-500">
                  {fileName ? `Selected: ${fileName}` : 'Use the downloaded template with Employee ID as the matching key.'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  id="bulk-deductions-file"
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={handleFileChange}
                  disabled={loadingPreview || committing || isLocked}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={loadingPreview || committing || isLocked}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {loadingPreview ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                      Validating...
                    </>
                  ) : (
                    <>
                      <Upload className="h-3.5 w-3.5 mr-1.5" />
                      {fileName ? 'Choose Another File' : 'Choose Excel File'}
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700 flex items-start gap-2">
              <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Success Banner */}
          {commitResult && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 space-y-2">
              <div className="flex items-center gap-2 text-emerald-900 font-semibold text-sm">
                <CheckCircle2 className="h-5 w-5 text-emerald-700" />
                Bulk Deductions Import Completed
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs text-emerald-800 pt-1">
                <div>
                  <span className="text-emerald-600 block text-[11px]">Employees Updated</span>
                  <span className="font-mono font-semibold text-sm">{commitResult.savedCount}</span>
                </div>
                <div>
                  <span className="text-emerald-600 block text-[11px]">Fields Updated</span>
                  <span className="font-mono font-semibold text-sm">{commitResult.fieldsUpdatedCount}</span>
                </div>
                <div>
                  <span className="text-emerald-600 block text-[11px]">Rejected Rows Skipped</span>
                  <span className="font-mono font-semibold text-sm">{commitResult.skippedInvalidCount}</span>
                </div>
              </div>
            </div>
          )}

          {/* Preview Summary */}
          {preview && !commitResult && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                <div className="rounded-md border bg-white p-2.5">
                  <div className="text-[10px] uppercase text-slate-500">Total Rows</div>
                  <div className="text-base font-bold font-mono text-slate-800">{preview.totalRows}</div>
                </div>
                <div className="rounded-md border border-emerald-200 bg-emerald-50/50 p-2.5">
                  <div className="text-[10px] uppercase text-emerald-700">Valid</div>
                  <div className="text-base font-bold font-mono text-emerald-800">{preview.validCount}</div>
                </div>
                <div className="rounded-md border border-red-200 bg-red-50/50 p-2.5">
                  <div className="text-[10px] uppercase text-red-700">Invalid</div>
                  <div className="text-base font-bold font-mono text-red-800">{preview.invalidCount}</div>
                </div>
                <div className="rounded-md border border-orange-200 bg-orange-50/50 p-2.5">
                  <div className="text-[10px] uppercase text-orange-700">Duplicates</div>
                  <div className="text-base font-bold font-mono text-orange-800">{preview.duplicateCount}</div>
                </div>
                <div className="rounded-md border border-amber-200 bg-amber-50/50 p-2.5">
                  <div className="text-[10px] uppercase text-amber-700">Name Warnings</div>
                  <div className="text-base font-bold font-mono text-amber-800">{preview.nameWarningCount}</div>
                </div>
                <div className="rounded-md border border-blue-200 bg-blue-50/50 p-2.5">
                  <div className="text-[10px] uppercase text-blue-700">Fields to Update</div>
                  <div className="text-base font-bold font-mono text-blue-800">{preview.fieldsToUpdateCount}</div>
                </div>
              </div>

              {/* Filter & Error Report Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {(['all', 'valid', 'rejected', 'warnings'] as const).map((mode) => (
                    <Button
                      key={mode}
                      type="button"
                      size="sm"
                      variant={filterMode === mode ? 'default' : 'outline'}
                      className="h-7 text-xs capitalize"
                      onClick={() => setFilterMode(mode)}
                    >
                      {mode}
                    </Button>
                  ))}
                </div>
                {rejectedCount > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs text-red-700 border-red-200 hover:bg-red-50"
                    onClick={handleDownloadErrors}
                  >
                    <Download className="h-3.5 w-3.5 mr-1" />
                    Download Error Report ({rejectedCount})
                  </Button>
                )}
              </div>

              {/* Existing vs Proposed Preview Table */}
              <div className="border rounded-md max-h-72 overflow-auto">
                <Table>
                  <TableHeader className="bg-slate-50 sticky top-0 z-10">
                    <TableRow>
                      <TableHead className="text-[11px] w-12">Row</TableHead>
                      <TableHead className="text-[11px]">Employee ID & Name</TableHead>
                      <TableHead className="text-[11px]">Status</TableHead>
                      <TableHead className="text-[11px]">Existing → Proposed Changes</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleRows.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center text-xs text-slate-400 py-6">
                          No rows match the selected filter.
                        </TableCell>
                      </TableRow>
                    ) : (
                      visibleRows.map((row) => {
                        const changedFields = DEDUCTION_IMPORT_FIELDS.filter(
                          (f) => row.proposed[f.key] !== null
                        );
                        return (
                          <TableRow key={`${row.rowNumber}-${row.employeeCode}`}>
                            <TableCell className="text-xs font-mono text-slate-500">
                              {row.rowNumber}
                            </TableCell>
                            <TableCell className="text-xs">
                              <div className="font-mono font-medium">{row.employeeCode || '—'}</div>
                              <div className="text-[11px] text-slate-600">
                                {row.erpEmployeeName || row.excelEmployeeName || '—'}
                              </div>
                              {row.warnings.map((w, idx) => (
                                <div key={idx} className="text-[10px] text-amber-700 mt-0.5 flex items-center gap-1">
                                  <AlertTriangle className="h-3 w-3 shrink-0" />
                                  {w}
                                </div>
                              ))}
                              {row.errors.map((errMsg, idx) => (
                                <div key={idx} className="text-[10px] text-red-700 mt-0.5">
                                  {errMsg}
                                </div>
                              ))}
                            </TableCell>
                            <TableCell className="text-xs">
                              {row.status === 'valid' ? (
                                <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200">
                                  Valid ({row.fieldsToUpdateCount} {row.fieldsToUpdateCount === 1 ? 'field' : 'fields'})
                                </Badge>
                              ) : row.status === 'duplicate' ? (
                                <Badge variant="outline" className="text-[10px] bg-orange-50 text-orange-700 border-orange-200">
                                  Duplicate
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-[10px] bg-red-50 text-red-700 border-red-200">
                                  Invalid
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-[11px]">
                              {row.status !== 'valid' ? (
                                <span className="text-slate-400">Skipped</span>
                              ) : changedFields.length === 0 ? (
                                <span className="text-slate-400">All cells blank (existing values preserved)</span>
                              ) : (
                                <div className="flex flex-wrap gap-1.5">
                                  {changedFields.map((f) => {
                                    const prevVal = row.existing ? row.existing[f.key] : 0;
                                    const nextVal = row.resolved[f.key];
                                    return (
                                      <span
                                        key={f.key}
                                        className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px]"
                                      >
                                        <span className="font-sans font-medium text-slate-700">{f.label}:</span>
                                        <span className="text-slate-500">{formatINR(prevVal)}</span>
                                        <span>→</span>
                                        <span className="font-semibold text-[#14263F]">{formatINR(nextVal)}</span>
                                      </span>
                                    );
                                  })}
                                </div>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>

              {/* Confirmation Controls */}
              {preview.validCount > 0 && (
                <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                    <div>
                      <Label htmlFor="bulk-import-reason" className="text-xs font-medium">
                        Audit Reason (Recorded in Audit Log)
                      </Label>
                      <Input
                        id="bulk-import-reason"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="e.g., Monthly canteen & advance sheet import"
                        className="h-8 text-xs mt-1 bg-white"
                        disabled={committing}
                      />
                    </div>
                    <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer pb-1">
                      <input
                        type="checkbox"
                        checked={confirmedCheck}
                        onChange={(e) => setConfirmedCheck(e.target.checked)}
                        disabled={committing}
                        className="mt-0.5"
                      />
                      <span>
                        I confirm importing <strong>{preview.validCount}</strong> valid employee rows ({preview.fieldsToUpdateCount} field updates) for <strong>{period}</strong>.
                        {rejectedCount > 0 ? ` ${rejectedCount} rejected rows will be skipped.` : ''}
                      </span>
                    </label>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <DialogFooter className="border-t pt-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => handleClose(false)}
            disabled={committing}
          >
            {commitResult ? 'Close' : 'Cancel'}
          </Button>
          {!commitResult && preview && preview.validCount > 0 && (
            <Button
              type="button"
              size="sm"
              className="bg-[#14263F] hover:bg-[#1e3a5f]"
              disabled={!confirmedCheck || committing || isLocked}
              onClick={handleCommit}
            >
              {committing ? 'Importing...' : `Confirm & Import ${preview.validCount} Valid Rows`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
