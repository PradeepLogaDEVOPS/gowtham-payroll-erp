'use client';

import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/lib/hooks/useAuth';
import {
  ERP_IMPORT_FIELDS,
  generateEmployeeTemplate,
  generateImportErrorsExcel,
  parseEmployeeImportFile,
  type ExistingEmployeeIdentity,
} from '@/lib/excel/employeeImport';
import type { ClientCompany } from '@/lib/types/domain';
import type {
  ColumnMappingEntry,
  DuplicateConflictRow,
  ErpImportFieldKey,
  ParsedImportRow,
  RowImportError,
  RowImportWarning,
} from '@/lib/validations/import';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/use-toast';
import { showEmployeeSuccessToast } from '@/components/employees/employeeToast';
import {
  Upload,
  Download,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  FileSpreadsheet,
  Building2,
  CopyCheck,
  Columns,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

interface ImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clients: ClientCompany[];
  defaultClientId?: string;
  onImported?: () => void;
}

type ImportState = 'idle' | 'parsing' | 'previewing' | 'importing' | 'done';

export function ImportDialog({
  open,
  onOpenChange,
  clients,
  defaultClientId,
  onImported,
}: ImportDialogProps) {
  const { user } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<ImportState>('idle');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState('');
  const [targetClientId, setTargetClientId] = useState<string>(defaultClientId || 'all');

  const [valid, setValid] = useState<ParsedImportRow[]>([]);
  const [errors, setErrors] = useState<RowImportError[]>([]);
  const [warnings, setWarnings] = useState<RowImportWarning[]>([]);
  const [duplicates, setDuplicates] = useState<DuplicateConflictRow[]>([]);
  const [columnMappings, setColumnMappings] = useState<ColumnMappingEntry[]>([]);
  const [customMapping, setCustomMapping] = useState<Record<string, ErpImportFieldKey | ''>>({});
  const [showMappingReview, setShowMappingReview] = useState(true);

  const [mappedClients, setMappedClients] = useState<
    Array<{ id: string; code: string; name: string; count: number }>
  >([]);
  const [detectedCompanyNames, setDetectedCompanyNames] = useState<string[]>([]);
  const [hasCompanyMismatch, setHasCompanyMismatch] = useState(false);
  const [confirmCompanyMismatch, setConfirmCompanyMismatch] = useState(false);

  const [detectedHeaderRow, setDetectedHeaderRow] = useState(1);
  const [detectedSheetName, setDetectedSheetName] = useState('');
  const [totalRows, setTotalRows] = useState(0);

  const [confirmPartialImport, setConfirmPartialImport] = useState(false);
  const [duplicateAction, setDuplicateAction] = useState<'skip' | 'update'>('skip');
  const [importedCount, setImportedCount] = useState(0);
  const [importErrors, setImportErrors] = useState<string[]>([]);

  useEffect(() => {
    if (open) {
      setTargetClientId(defaultClientId || 'all');
    }
  }, [open, defaultClientId]);

  function reset() {
    setState('idle');
    setSelectedFile(null);
    setFileName('');
    setValid([]);
    setErrors([]);
    setWarnings([]);
    setDuplicates([]);
    setColumnMappings([]);
    setCustomMapping({});
    setShowMappingReview(true);
    setMappedClients([]);
    setDetectedCompanyNames([]);
    setHasCompanyMismatch(false);
    setConfirmCompanyMismatch(false);
    setDetectedHeaderRow(1);
    setDetectedSheetName('');
    setTotalRows(0);
    setConfirmPartialImport(false);
    setDuplicateAction('skip');
    setImportedCount(0);
    setImportErrors([]);
  }

  async function fetchExistingIdentities(): Promise<ExistingEmployeeIdentity[]> {
    try {
      const res = await fetch('/api/v1/employees?codesOnly=true');
      const result = await res.json().catch(() => null);
      if (res.ok && result?.ok && Array.isArray(result.identities)) {
        return result.identities;
      }
      if (res.ok && result?.ok && Array.isArray(result.employeeCodes)) {
        return result.employeeCodes.map((code: string) => ({ employee_code: code }));
      }
    } catch {
      // Fallback handled on server during import
    }
    return [];
  }

  async function runParse(
    file: File,
    clientFilterId: string,
    mappingOverride?: Record<string, ErpImportFieldKey | ''>,
    mismatchConfirmed = false
  ) {
    setState('parsing');
    setConfirmPartialImport(false);
    try {
      const existingEmployees = await fetchExistingIdentities();
      const result = await parseEmployeeImportFile(file, {
        clients,
        defaultClientId: clientFilterId !== 'all' ? clientFilterId : undefined,
        existingEmployees,
        customColumnMapping: mappingOverride,
        confirmCompanyMismatch: mismatchConfirmed,
      });
      setValid(result.valid);
      setErrors(result.errors);
      setWarnings(result.warnings);
      setDuplicates(result.duplicates);
      setColumnMappings(result.columnMappings);
      setMappedClients(result.mappedClients);
      setDetectedCompanyNames(result.detectedCompanyNames);
      setHasCompanyMismatch(result.hasCompanyMismatch);
      setDetectedHeaderRow(result.detectedHeaderRow);
      setDetectedSheetName(result.detectedSheetName);
      setTotalRows(result.totalRows);
      setState('previewing');
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Parse error',
        description: err instanceof Error ? err.message : 'Could not read the file.',
      });
      setState('idle');
    }
  }

  async function handleFile(file: File) {
    setSelectedFile(file);
    setFileName(file.name);
    setCustomMapping({});
    setConfirmCompanyMismatch(false);
    await runParse(file, targetClientId, undefined, false);
  }

  async function handleTargetClientChange(newClientId: string) {
    setTargetClientId(newClientId);
    setConfirmCompanyMismatch(false);
    if (selectedFile && state === 'previewing') {
      await runParse(
        selectedFile,
        newClientId,
        Object.keys(customMapping).length > 0 ? customMapping : undefined,
        false
      );
    }
  }

  async function handleMappingChange(excelHeader: string, newErpField: string) {
    const resolvedVal = (newErpField === '__unmapped__' ? '' : newErpField) as ErpImportFieldKey | '';
    const nextMap = { ...customMapping, [excelHeader]: resolvedVal };
    setCustomMapping(nextMap);
    if (selectedFile) {
      await runParse(selectedFile, targetClientId, nextMap, confirmCompanyMismatch);
    }
  }

  async function handleDownloadErrorExcel() {
    if (errors.length === 0) return;
    const blob = await generateImportErrorsExcel(errors);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName.replace(/\.[^.]+$/, '') || 'employee-import'}-errors.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImport() {
    const rowsToSubmit =
      duplicateAction === 'update'
        ? [...valid, ...duplicates.map((d) => d.parsedRow)]
        : valid;

    if (!user || rowsToSubmit.length === 0) return;
    if (errors.length > 0 && !confirmPartialImport) {
      toast({
        variant: 'destructive',
        title: 'Confirmation required',
        description: 'Please confirm that you want to import only the valid rows and skip invalid rows.',
      });
      return;
    }
    if (hasCompanyMismatch && !confirmCompanyMismatch) {
      toast({
        variant: 'destructive',
        title: 'Company Mismatch Confirmation Required',
        description: 'Please confirm assigning mismatched workbook rows to the selected target client company.',
      });
      return;
    }

    setState('importing');
    const errs: string[] = [];
    let count = 0;

    const payloadEmployees = rowsToSubmit.map((row) => {
      const d = row.data as any;
      return {
        rowNumber: row.rowNumber,
        oldCode: row.externalEmployeeId || d.employeeId || d.oldCode || '',
        clientCode: row.resolvedClient?.code || d.clientCode || '',
        companyName: row.resolvedClient?.name || d.companyName || '',
        currentClientId: row.resolvedClient?.id || (targetClientId !== 'all' ? targetClientId : undefined),
        name: d.name,
        gender: d.gender || '',
        dateOfBirth: d.dob || '',
        dateOfJoining: d.doj,
        fatherName: d.fatherName || '',
        husbandName: d.husbandName || '',
        designation: d.designation,
        department: d.department,
        workLocation: d.location || '',
        status: d.status || 'active',
        actualGrossSalary: d.actualGrossSalary || '',
        noticeGivenDate: d.noticeGivenDate || '',
        spotResignationDate: d.spotResignationDate || '',
        relievingDate: d.relievingDate || '',
        qualification: d.qualification || '',
        mobile: d.mobile,
        email: d.email || '',
        pan: d.pan || '',
        aadharCard: d.aadharCard || '',
        bloodGroup: d.bloodGroup || '',
        bankAccountNo: d.bankAccountNo || '',
        ifscCode: d.ifscCode || '',
        bankName: d.bankName || '',
        esiNumber: d.esiNo || '',
        uan: d.uanNo || '',
        pfNo: d.pfNo || '',
        presentAddress: d.presentAddress || '',
        permanentAddress: d.permanentAddress || '',
        reportingHead: d.reportingHead || '',
        remarks: d.remarks || '',
      };
    });

    try {
      const res = await fetch('/api/v1/employees/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employees: payloadEmployees,
          defaultClientId: targetClientId !== 'all' ? targetClientId : undefined,
          duplicateMode: duplicateAction,
        }),
      });

      const json = await res.json().catch(() => null);
      if (res.ok && json?.ok) {
        count = json.count ?? 0;
        if (Array.isArray(json.errors) && json.errors.length > 0) {
          errs.push(...json.errors);
        }
      } else {
        errs.push(json?.error || `Server returned ${res.status}`);
      }
    } catch (apiErr) {
      errs.push(`Network error saving to database: ${apiErr instanceof Error ? apiErr.message : 'Unknown'}`);
    }

    const { invalidateEmployeesCache } = await import('@/lib/hooks/useEmployees');
    invalidateEmployeesCache();

    setImportedCount(count);
    setImportErrors(errs);
    setState('done');

    if (count > 0) {
      showEmployeeSuccessToast({
        title: 'Import completed',
        description: `Successfully imported ${count} employees into the ERP database.`,
      });
      onImported?.();
    }
  }

  async function downloadTemplate() {
    const selectedClientObj =
      targetClientId !== 'all' ? clients.find((c) => c.id === targetClientId) : undefined;
    const blob = await generateEmployeeTemplate({
      clientCode: selectedClientObj?.code,
      companyName: selectedClientObj?.name,
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'employee-import-template.xlsx';
    a.click();
    URL.revokeObjectURL(url);
  }

  const totalActionableCount =
    duplicateAction === 'update' ? valid.length + duplicates.length : valid.length;
  const importDisabled =
    totalActionableCount === 0 ||
    (errors.length > 0 && !confirmPartialImport) ||
    (hasCompanyMismatch && !confirmCompanyMismatch);

  const selectedClientObj =
    targetClientId !== 'all' ? clients.find((c) => c.id === targetClientId) : undefined;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) reset(); onOpenChange(v); }}>
      <DialogContent className="flex flex-col w-[95vw] max-w-5xl max-h-[90vh] p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-6 py-4 border-b border-slate-200 shrink-0">
          <DialogTitle className="flex items-center gap-2 pr-6">
            <FileSpreadsheet className="h-5 w-5 shrink-0" />
            Universal Employee Excel Import
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-4 space-y-4">
          {/* Client Target Selector */}
          {(state === 'idle' || state === 'previewing') && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg p-3">
              <div className="text-xs text-slate-600">
                <span className="font-semibold text-slate-800 block">Target Client Company</span>
                <span>
                  Select the target client company, or choose &quot;Auto-detect from Excel&quot; for multi-client workbooks.
                </span>
              </div>
              <Select value={targetClientId} onValueChange={handleTargetClientChange}>
                <SelectTrigger className="w-full sm:w-72 bg-white h-8 text-xs">
                  <SelectValue placeholder="Auto-detect from Excel" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Auto-detect from Excel (Multi-Client)</SelectItem>
                  {clients.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.code} · {c.name} {c.status !== 'active' ? `(${c.status})` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {state === 'idle' && (
            <div className="space-y-4">
              <Button variant="outline" onClick={downloadTemplate} className="gap-2">
                <Download className="h-4 w-4" />
                Download Standard Import Template
              </Button>
              <div
                className="border-2 border-dashed border-slate-200 rounded-xl p-10 text-center cursor-pointer hover:border-slate-400 transition-colors"
                onClick={() => fileRef.current?.click()}
              >
                <Upload className="h-8 w-8 mx-auto text-slate-400 mb-3" />
                <p className="text-slate-600 font-medium">Click to upload any client Excel or CSV file</p>
                <p className="text-slate-400 text-sm mt-1">
                  Accepts .xlsx, .xls, .csv · Automatically detects headers, synonyms, dates &amp; mobile numbers
                </p>
              </div>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFile(f);
                  e.target.value = '';
                }}
              />
            </div>
          )}

          {state === 'parsing' && (
            <div className="space-y-3">
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-32 w-full" />
            </div>
          )}

          {state === 'previewing' && (
            <div className="space-y-4">
              {/* Summary Metrics */}
              <div className="flex items-center gap-2 flex-wrap">
                <Badge variant="secondary">{fileName}</Badge>
                <Badge variant="outline">
                  Sheet: {detectedSheetName} (Header Row {detectedHeaderRow})
                </Badge>
                <Badge variant="outline">{totalRows} Total Rows</Badge>
                <Badge variant="success">
                  <CheckCircle2 className="h-3 w-3 mr-1" />
                  {valid.length} Valid
                </Badge>
                {warnings.length > 0 && (
                  <Badge className="bg-amber-100 text-amber-800 border-amber-300">
                    <AlertTriangle className="h-3 w-3 mr-1" />
                    {warnings.length} Warnings
                  </Badge>
                )}
                {duplicates.length > 0 && (
                  <Badge className="bg-amber-100 text-amber-800 border-amber-300">
                    <CopyCheck className="h-3 w-3 mr-1" />
                    {duplicates.length} Duplicate
                  </Badge>
                )}
                {errors.length > 0 && (
                  <Badge variant="destructive">
                    <XCircle className="h-3 w-3 mr-1" />
                    {errors.length} Errors
                  </Badge>
                )}
              </div>

              {/* Column Mapping Preview (Interactive Review & Override) */}
              <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
                <button
                  type="button"
                  onClick={() => setShowMappingReview((v) => !v)}
                  className="w-full flex items-center justify-between px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <span className="flex items-center gap-2">
                    <Columns className="h-3.5 w-3.5 text-[#C5A46D]" />
                    Column Mapping Preview ({columnMappings.filter((m) => m.erpField).length} of {columnMappings.length} Excel columns mapped)
                  </span>
                  {showMappingReview ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>
                {showMappingReview && (
                  <div className="max-h-64 overflow-y-auto overflow-x-auto overscroll-contain">
                    <table className="w-full min-w-[680px] table-fixed text-xs border-collapse">
                      <colgroup>
                        <col className="w-[24%]" />
                        <col className="w-[26%]" />
                        <col className="w-[32%]" />
                        <col className="w-[18%]" />
                      </colgroup>
                      <thead className="bg-slate-50 sticky top-0 z-10 border-b border-slate-200">
                        <tr>
                          <th className="text-left px-3 py-2 font-semibold text-slate-600">Original Excel Column</th>
                          <th className="text-left px-3 py-2 font-semibold text-slate-600">Sample Values</th>
                          <th className="text-left px-3 py-2 font-semibold text-slate-600">Mapped ERP Field</th>
                          <th className="text-left px-3 py-2 font-semibold text-slate-600 whitespace-nowrap">Confidence / Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {columnMappings.map((m) => (
                          <tr key={m.excelHeader} className="hover:bg-slate-50/60">
                            <td className="px-3 py-1.5 font-medium text-slate-800 break-words align-middle">
                              {m.excelHeader}
                            </td>
                            <td
                              className="px-3 py-1.5 text-slate-500 truncate align-middle"
                              title={m.sampleValues.length > 0 ? m.sampleValues.join(' · ') : '—'}
                            >
                              {m.sampleValues.length > 0 ? m.sampleValues.join(' · ') : '—'}
                            </td>
                            <td className="px-3 py-1.5 align-middle">
                              <Select
                                value={m.erpField || '__unmapped__'}
                                onValueChange={(val) => handleMappingChange(m.excelHeader, val)}
                              >
                                <SelectTrigger className="h-7 text-xs w-full bg-white">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="__unmapped__">(Unmapped / Ignore)</SelectItem>
                                  {ERP_IMPORT_FIELDS.map((f) => (
                                    <SelectItem key={f.key} value={f.key}>
                                      {f.label} {f.required ? '*' : ''}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </td>
                            <td className="px-3 py-1.5 align-middle whitespace-nowrap">
                              {m.status === 'mapped' ? (
                                <Badge variant="success" className="text-[10px] whitespace-nowrap">High · Mapped</Badge>
                              ) : m.status === 'needs_review' ? (
                                <Badge className="bg-amber-100 text-amber-800 border-amber-300 text-[10px] whitespace-nowrap">
                                  Medium · Review
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-[10px] text-slate-500 whitespace-nowrap">
                                  Unmapped (Optional)
                                </Badge>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Target Client & Detected Company Breakdown */}
              <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-emerald-900 flex items-center gap-1.5">
                    <Building2 className="h-3.5 w-3.5" />
                    Selected Target Client:{' '}
                    <span className="font-bold">
                      {selectedClientObj ? `${selectedClientObj.code} · ${selectedClientObj.name}` : 'Auto-detect from Excel'}
                    </span>
                  </p>
                  {detectedCompanyNames.length > 0 && (
                    <span className="text-[11px] text-emerald-800">
                      Detected in file: <strong>{detectedCompanyNames.join(', ')}</strong>
                    </span>
                  )}
                </div>
                {mappedClients.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {mappedClients.map((mc) => (
                      <Badge key={mc.id} variant="outline" className="bg-white text-emerald-800 border-emerald-300 text-xs">
                        {mc.code} · {mc.name}: <strong className="ml-1">{mc.count} rows</strong>
                      </Badge>
                    ))}
                  </div>
                )}
              </div>

              {/* Company Mismatch Warnings */}
              {hasCompanyMismatch && (
                <div className="bg-amber-50 border border-amber-300 rounded-lg p-3 space-y-2">
                  <p className="text-xs font-semibold text-amber-900 flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                    Company Name Mismatch Warning ({warnings.length} row(s))
                  </p>
                  <p className="text-xs text-amber-800">
                    The workbook contains company/organization name(s) (<strong>{detectedCompanyNames.join(', ')}</strong>) that differ from the selected target client (<strong>{selectedClientObj?.name}</strong>).
                  </p>
                  <label className="flex items-center gap-2 text-xs text-amber-950 font-medium cursor-pointer">
                    <Checkbox
                      checked={confirmCompanyMismatch}
                      onCheckedChange={(v) => setConfirmCompanyMismatch(Boolean(v))}
                    />
                    <span>
                      I confirm importing these rows under <strong>{selectedClientObj?.name} ({selectedClientObj?.code})</strong> despite the workbook company name difference.
                    </span>
                  </label>
                </div>
              )}

              {/* Duplicate Conflict Resolution */}
              {duplicates.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-amber-900 flex items-center gap-1.5">
                      <CopyCheck className="h-4 w-4" />
                      {duplicates.length} Existing Employee Duplicate(s) Detected
                    </p>
                    <div className="flex items-center gap-2 text-xs">
                      <Button
                        type="button"
                        size="sm"
                        variant={duplicateAction === 'skip' ? 'default' : 'outline'}
                        className="h-7 text-xs"
                        onClick={() => setDuplicateAction('skip')}
                      >
                        Skip Duplicates (Safe)
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={duplicateAction === 'update' ? 'default' : 'outline'}
                        className="h-7 text-xs"
                        onClick={() => setDuplicateAction('update')}
                      >
                        Update Existing (Same Client)
                      </Button>
                    </div>
                  </div>
                  <div className="max-h-24 overflow-y-auto space-y-1">
                    {duplicates.slice(0, 20).map((d, i) => (
                      <div key={i} className="text-xs text-amber-800">
                        Row {d.rowNumber} · <strong>{d.employeeId}</strong> ({d.employeeName}): {d.message}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Detailed Validation Errors */}
              {errors.length > 0 && (
                <div className="bg-red-50 border border-red-200 rounded-lg p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="text-sm font-medium text-red-800 flex items-center gap-1">
                      <AlertTriangle className="h-4 w-4" />
                      Validation Errors ({errors.length}):
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleDownloadErrorExcel}
                      className="h-7 text-xs bg-white border-red-300 text-red-700 hover:bg-red-100 gap-1"
                    >
                      <Download className="h-3 w-3" />
                      Download Error Excel
                    </Button>
                  </div>
                  <div className="max-h-44 overflow-y-auto border border-red-200 rounded bg-white">
                    <table className="w-full text-xs">
                      <thead className="bg-red-100/70 sticky top-0">
                        <tr>
                          <th className="text-left px-2 py-1.5 text-red-900">Row</th>
                          <th className="text-left px-2 py-1.5 text-red-900">Employee</th>
                          <th className="text-left px-2 py-1.5 text-red-900">Column</th>
                          <th className="text-left px-2 py-1.5 text-red-900">Cell Value</th>
                          <th className="text-left px-2 py-1.5 text-red-900">Error &amp; Suggested Fix</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-red-100">
                        {errors.slice(0, 100).map((e, i) => (
                          <tr key={i}>
                            <td className="px-2 py-1.5 font-mono text-red-800">{e.rowNumber}</td>
                            <td className="px-2 py-1.5 text-slate-700">
                              {e.employeeId || e.employeeName || '—'}
                            </td>
                            <td className="px-2 py-1.5 font-medium text-red-900">{e.column}</td>
                            <td className="px-2 py-1.5 font-mono text-slate-600">{e.actualValue || '(blank)'}</td>
                            <td className="px-2 py-1.5 text-red-700">
                              <div>{e.message}</div>
                              {e.suggestion && (
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  Fix: {e.suggestion}
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {totalActionableCount > 0 && (
                    <label className="flex items-center gap-2 pt-1 text-xs text-red-900 font-medium cursor-pointer">
                      <Checkbox
                        checked={confirmPartialImport}
                        onCheckedChange={(v) => setConfirmPartialImport(Boolean(v))}
                      />
                      <span>
                        I confirm importing only the {totalActionableCount} valid row(s) and skipping all invalid rows.
                      </span>
                    </label>
                  )}
                </div>
              )}

              {/* Valid Rows Preview */}
              {valid.length > 0 && (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600 uppercase tracking-wide border-b border-slate-200">
                    Preview – all {valid.length} valid row{valid.length === 1 ? '' : 's'} (New ERP IDs generated per client)
                  </div>
                  <div className="max-h-72 overflow-y-auto overflow-x-auto overscroll-contain">
                    <table className="text-xs w-full border-collapse">
                      <thead className="bg-slate-50 sticky top-0 z-10 border-b border-slate-200">
                        <tr>
                          {['Row', 'Employee Name', 'Selected Client', 'Original Excel ID (→ Old Code)', 'New ERP ID', 'DOJ', 'Designation', 'Department', 'Mobile'].map((h) => (
                            <th key={h} className="text-left px-3 py-2 text-slate-500 font-medium whitespace-nowrap">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {valid.map((row) => (
                          <tr key={row.rowNumber} className="border-b border-slate-50 hover:bg-slate-50">
                            <td className="px-3 py-2 text-slate-400">{row.rowNumber}</td>
                            <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap">{row.data.name}</td>
                            <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                              {row.resolvedClient ? `${row.resolvedClient.code} · ${row.resolvedClient.name}` : row.data.companyName || row.data.clientCode}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-600">{row.externalEmployeeId || row.data.employeeId || row.data.oldCode || '—'}</td>
                            <td className="px-3 py-2 font-mono font-bold text-[#14263F] bg-indigo-50/40">{row.previewErpId || '(Auto)'}</td>
                            <td className="px-3 py-2 text-slate-600 whitespace-nowrap">{row.data.doj}</td>
                            <td className="px-3 py-2 text-slate-600">{row.data.designation}</td>
                            <td className="px-3 py-2 text-slate-600">{row.data.department}</td>
                            <td className="px-3 py-2 font-mono text-slate-600">{row.data.mobile || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {state === 'importing' && (
            <div className="text-center py-8">
              <div className="h-8 w-8 border-4 border-slate-900 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
              <p className="text-slate-600 font-medium">Importing {totalActionableCount} employees…</p>
              <p className="text-slate-400 text-sm mt-1">Please do not close this window.</p>
            </div>
          )}

          {state === 'done' && (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="h-6 w-6 text-emerald-600" />
                <div>
                  <p className="font-semibold text-slate-900">Import complete</p>
                  <p className="text-sm text-slate-500">
                    {importedCount} employees saved successfully.
                    {importErrors.length > 0 && ` ${importErrors.length} notice(s)/skipped.`}
                  </p>
                </div>
              </div>
              {importErrors.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 max-h-40 overflow-y-auto">
                  <p className="text-xs font-medium text-amber-800 mb-2">Notices / Skipped rows:</p>
                  <ul className="space-y-1">
                    {importErrors.map((e, i) => (
                      <li key={i} className="text-xs text-amber-700">{e}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="px-6 py-4 border-t border-slate-200 bg-slate-50/70 shrink-0 gap-2">
          {(state === 'idle' || state === 'done') && (
            <Button variant="outline" onClick={() => { reset(); onOpenChange(false); }}>
              Close
            </Button>
          )}
          {state === 'previewing' && (
            <>
              <Button variant="outline" onClick={reset}>Upload Different File</Button>
              <Button
                onClick={handleImport}
                disabled={importDisabled}
                className="bg-slate-900 hover:bg-slate-800"
              >
                Import {totalActionableCount} Employee{totalActionableCount === 1 ? '' : 's'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
