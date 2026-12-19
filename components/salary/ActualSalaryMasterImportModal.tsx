'use client';

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  Upload,
  CheckCircle2,
  XCircle,
  FileSpreadsheet,
  RefreshCw,
  Building2,
  Calendar,
  ShieldCheck,
  Download,
  Users,
  Clock,
  CheckCheck,
  AlertTriangle,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { formatINR } from '@/lib/salary/calculations';
import {
  exportSalaryMasterTemplate,
  parseSalaryMasterExcel,
  type SalaryMasterParseResult,
} from '@/lib/excel/salaryMasterExcel';
import type { PendingSalaryEmployeeItem } from '@/lib/salary/bulkMasterService';

interface ActualSalaryMasterImportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employees: Array<{
    id: string;
    employee_code: string;
    name: string;
    designation?: string;
    department?: string;
    current_client_id?: string;
  }>;
  existingStructures: Array<{
    id: string;
    employee_id: string;
    client_id?: string;
    employee_code?: string;
    gross_salary_paise?: number;
    basic_paise?: number;
    da_paise?: number;
    hra_paise?: number;
    other_allowance_paise?: number;
    el_wages_paise?: number;
    effective_from?: string;
  }>;
  clients?: Array<{ id: string; name: string; code?: string; status?: string }>;
  paharpurClientId: string;
  clientName?: string;
  onSuccess: () => void;
}

interface CompanyPendingState {
  totalEmployees: number;
  assignedCount: number;
  pendingCount: number;
  pendingEmployees: PendingSalaryEmployeeItem[];
  companyEmployees: PendingSalaryEmployeeItem[];
  assignedEmployeeIds: string[];
}

interface ImportSummaryBanner {
  companyName: string;
  createdCount: number;
  skippedExistingCount: number;
  rejectedValidationCount: number;
  totalAttempted: number;
}

export function ActualSalaryMasterImportModal({
  open,
  onOpenChange,
  employees,
  existingStructures,
  clients = [],
  paharpurClientId,
  clientName = 'Paharpur',
  onSuccess,
}: ActualSalaryMasterImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [targetClientId, setTargetClientId] = useState<string>(paharpurClientId || clients[0]?.id || '');
  const [loadingPending, setLoadingPending] = useState(false);
  const [pendingState, setPendingState] = useState<CompanyPendingState | null>(null);
  const [pendingSearch, setPendingSearch] = useState('');

  const [file, setFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [parseResult, setParseResult] = useState<SalaryMasterParseResult | null>(null);
  const [effectiveFrom, setEffectiveFrom] = useState<string>('2026-09-01');
  const [searchFilter, setSearchFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'eligible' | 'existing' | 'errors'>('all');
  const [serverError, setServerError] = useState<string | null>(null);
  const [importSummary, setImportSummary] = useState<ImportSummaryBanner | null>(null);

  const activeClients = useMemo(
    () => clients.filter((c) => !c.status || String(c.status).toLowerCase() === 'active'),
    [clients]
  );

  const activeClientId = targetClientId || paharpurClientId || activeClients[0]?.id || '';
  const activeClientObj = activeClients.find((c) => c.id === activeClientId) || clients.find((c) => c.id === activeClientId);
  const activeClientName = activeClientObj?.name || clientName || 'Selected Company';
  const activeClientCode = activeClientObj?.code || '';

  const resetUploadAndPreview = useCallback(() => {
    setFile(null);
    setParseResult(null);
    setServerError(null);
    setSearchFilter('');
    setStatusFilter('all');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  const fetchCompanyPending = useCallback(async (clientIdToLoad: string) => {
    if (!clientIdToLoad || clientIdToLoad === 'all') {
      setPendingState(null);
      return;
    }
    setLoadingPending(true);
    setServerError(null);
    try {
      const res = await fetch(`/api/v1/salary/bulk-master?clientId=${encodeURIComponent(clientIdToLoad)}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to load pending employees for selected company.');
      }
      setPendingState({
        totalEmployees: Number(data.totalEmployees || 0),
        assignedCount: Number(data.assignedCount || 0),
        pendingCount: Number(data.pendingCount || 0),
        pendingEmployees: data.pendingEmployees || [],
        companyEmployees: data.companyEmployees || [],
        assignedEmployeeIds: data.assignedEmployeeIds || [],
      });
    } catch (err: any) {
      setServerError(err?.message || 'Failed to load company pending employees.');
      setPendingState(null);
    } finally {
      setLoadingPending(false);
    }
  }, []);

  // Initialize when modal opens
  useEffect(() => {
    if (open) {
      const initialId = paharpurClientId && paharpurClientId !== 'all'
        ? paharpurClientId
        : activeClients[0]?.id || '';
      setTargetClientId(initialId);
      setImportSummary(null);
      setPendingSearch('');
      resetUploadAndPreview();
      if (initialId) {
        fetchCompanyPending(initialId);
      }
    }
  }, [open, paharpurClientId, activeClients, fetchCompanyPending, resetUploadAndPreview]);

  // Dynamic company switching: reload pending list and reset upload/preview state
  const handleTargetClientChange = (newClientId: string) => {
    setTargetClientId(newClientId);
    setImportSummary(null);
    setPendingSearch('');
    resetUploadAndPreview();
    fetchCompanyPending(newClientId);
  };

  // Authoritative company employees & existing map from server response (fallback to props if needed)
  const validationEmployees = useMemo(() => {
    if (pendingState?.companyEmployees) {
      return pendingState.companyEmployees;
    }
    return employees.filter((e) => !activeClientId || e.current_client_id === activeClientId);
  }, [pendingState, employees, activeClientId]);

  const existingMap = useMemo(() => {
    const map = new Map<string, any>();
    if (pendingState?.assignedEmployeeIds) {
      for (const empId of pendingState.assignedEmployeeIds) {
        map.set(empId, { employee_id: empId, client_id: activeClientId });
      }
    }
    for (const s of existingStructures) {
      if (s.client_id && activeClientId && s.client_id !== activeClientId) continue;
      if (s.employee_id && !map.has(s.employee_id)) map.set(s.employee_id, s);
      if (s.employee_code) map.set(s.employee_code.toUpperCase(), s);
    }
    return map;
  }, [pendingState, existingStructures, activeClientId]);

  const parseFileForClient = useCallback(
    async (selectedFile: File, clientIdToUse: string) => {
      setParsing(true);
      setServerError(null);
      setImportSummary(null);
      try {
        const buffer = await selectedFile.arrayBuffer();
        const result = await parseSalaryMasterExcel(
          buffer,
          validationEmployees,
          clientIdToUse,
          existingMap
        );
        setParseResult(result);
      } catch (err: any) {
        setServerError(`Failed to parse Excel workbook: ${err.message || 'Unknown error'}`);
      } finally {
        setParsing(false);
      }
    },
    [validationEmployees, existingMap]
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;
    setFile(selectedFile);
    await parseFileForClient(selectedFile, activeClientId);
  };

  const handleDownloadPendingTemplate = async () => {
    if (!pendingState || pendingState.pendingEmployees.length === 0) return;
    await exportSalaryMasterTemplate(
      pendingState.pendingEmployees.map((e) => ({
        ...e,
        current_client_name: activeClientName,
      })),
      activeClientName
    );
  };

  // Only matched, valid, PENDING (not already-assigned) employees are eligible
  const eligiblePendingRows = useMemo(() => {
    if (!parseResult) return [];
    return parseResult.rows.filter((r) => r.status === 'valid' && !r.isExistingMaster);
  }, [parseResult]);

  const existingMatchedRows = useMemo(() => {
    if (!parseResult) return [];
    return parseResult.rows.filter((r) => r.status === 'valid' && r.isExistingMaster);
  }, [parseResult]);

  const rejectedErrorRows = useMemo(() => {
    if (!parseResult) return [];
    return parseResult.rows.filter((r) => r.status !== 'valid');
  }, [parseResult]);

  const handleConfirmSave = async () => {
    if (!parseResult || eligiblePendingRows.length === 0) return;
    if (!activeClientId || activeClientId === 'all') {
      setServerError('Please select a specific active client company.');
      return;
    }

    setSaving(true);
    setServerError(null);

    try {
      const payloadRecords = eligiblePendingRows.map((r) => ({
        employeeId: r.erpEmployeeId,
        employeeCode: r.employeeCode,
        effectiveFrom: effectiveFrom || r.effectiveFrom || '2026-09-01',
        basic: r.actualBasic,
        da: r.actualDa,
        hra: r.actualHra,
        otherAllowance: r.actualOtherAllowance,
        elWages: r.actualElWages,
        conveyance: r.actualConveyance || 0,
        remarks: r.remarks || `${activeClientName} Bulk Salary Master Excel Import`,
      }));

      const res = await fetch('/api/v1/salary/bulk-master', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: activeClientId,
          records: payloadRecords,
          overwriteExisting: false,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to save salary structures');
      }

      const createdCount = Number(data.stats?.created ?? 0);
      const skippedExistingCount = existingMatchedRows.length + Number(data.stats?.skipped ?? 0);
      const rejectedValidationCount = rejectedErrorRows.length;

      setImportSummary({
        companyName: activeClientName,
        createdCount,
        skippedExistingCount,
        rejectedValidationCount,
        totalAttempted: parseResult.totalRows,
      });

      // Reset upload/preview and immediately refresh pending employees so newly assigned disappear
      resetUploadAndPreview();
      await fetchCompanyPending(activeClientId);
      onSuccess();
    } catch (err: any) {
      setServerError(err?.message || 'Error occurred while saving salary structures');
    } finally {
      setSaving(false);
    }
  };

  const filteredPendingEmployees = useMemo(() => {
    const list = pendingState?.pendingEmployees || [];
    const q = pendingSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (e) =>
        e.employee_code.toLowerCase().includes(q) ||
        e.name.toLowerCase().includes(q) ||
        (e.designation || '').toLowerCase().includes(q) ||
        (e.department || '').toLowerCase().includes(q)
    );
  }, [pendingState, pendingSearch]);

  const filteredPreviewRows = useMemo(() => {
    if (!parseResult) return [];
    return parseResult.rows.filter((r) => {
      if (statusFilter === 'eligible' && !(r.status === 'valid' && !r.isExistingMaster)) return false;
      if (statusFilter === 'existing' && !(r.status === 'valid' && r.isExistingMaster)) return false;
      if (statusFilter === 'errors' && r.status === 'valid') return false;

      if (searchFilter.trim()) {
        const q = searchFilter.toLowerCase();
        return (
          r.employeeCode.toLowerCase().includes(q) ||
          r.employeeName.toLowerCase().includes(q) ||
          r.erpEmployeeId.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [parseResult, statusFilter, searchFilter]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[92vh] flex flex-col p-0 overflow-hidden bg-slate-50 border-slate-200">
        {/* Header */}
        <DialogHeader className="p-4 sm:p-5 bg-white border-b border-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className="h-10 w-10 rounded-xl flex items-center justify-center shadow-sm"
                style={{ background: '#14263F', color: '#C5A46D' }}
              >
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-base font-bold text-[#14263F]">
                  Bulk Excel Import – Tab B: Actual Salary Master
                </DialogTitle>
                <p className="text-xs text-slate-500 mt-0.5">
                  Assign salary structures to pending employees for{' '}
                  <span className="font-semibold text-[#14263F]">
                    {activeClientCode ? `${activeClientCode} — ` : ''}{activeClientName}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {activeClients.length > 0 && (
                <select
                  aria-label="Target Client Company"
                  value={activeClientId}
                  onChange={(e) => handleTargetClientChange(e.target.value)}
                  className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-[#14263F]"
                >
                  {activeClients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code ? `${c.code} — ${c.name}` : c.name}
                    </option>
                  ))}
                </select>
              )}
              <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs px-2.5 py-1">
                Strict Code/ID Match
              </Badge>
            </div>
          </div>
        </DialogHeader>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {serverError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2.5 text-xs text-red-700">
              <XCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
              <div>
                <strong className="font-semibold block mb-0.5">Import Error:</strong>
                {serverError}
              </div>
            </div>
          )}

          {importSummary && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-2.5 text-xs text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
              <div className="space-y-1">
                <strong className="font-semibold block">
                  Import Completed for {importSummary.companyName}
                </strong>
                <p>
                  Created <strong>{importSummary.createdCount}</strong> new salary structure(s) • Skipped{' '}
                  <strong>{importSummary.skippedExistingCount}</strong> already assigned • Rejected{' '}
                  <strong>{importSummary.rejectedValidationCount}</strong> invalid/duplicate row(s).
                  The pending employee list below has been refreshed automatically.
                </p>
              </div>
            </div>
          )}

          {/* 1. Company Employee Status Counts */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Card className="bg-white border-slate-200">
              <CardContent className="p-3.5 flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-semibold uppercase text-slate-500">Total Employees</div>
                  <div className="text-xl font-bold text-[#14263F] mt-0.5">
                    {loadingPending ? '…' : (pendingState?.totalEmployees ?? 0)}
                  </div>
                </div>
                <Users className="h-5 w-5 text-slate-400" />
              </CardContent>
            </Card>

            <Card className="bg-emerald-50/60 border-emerald-200">
              <CardContent className="p-3.5 flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-semibold uppercase text-emerald-700">Already Assigned</div>
                  <div className="text-xl font-bold text-emerald-700 mt-0.5">
                    {loadingPending ? '…' : (pendingState?.assignedCount ?? 0)}
                  </div>
                </div>
                <CheckCheck className="h-5 w-5 text-emerald-600" />
              </CardContent>
            </Card>

            <Card className="bg-amber-50/70 border-amber-200">
              <CardContent className="p-3.5 flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-semibold uppercase text-amber-800">Pending Salary Structure</div>
                  <div className="text-xl font-bold text-amber-800 mt-0.5">
                    {loadingPending ? '…' : (pendingState?.pendingCount ?? 0)}
                  </div>
                </div>
                <Clock className="h-5 w-5 text-amber-600" />
              </CardContent>
            </Card>
          </div>

          {/* 2. Pending Employees List (Shown immediately upon selecting company) */}
          {!parseResult && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
              <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
                <div>
                  <h4 className="text-xs font-bold text-[#14263F]">
                    Pending Employees for {activeClientName} ({pendingState?.pendingCount ?? 0})
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Only employees without an active salary structure are shown and eligible for this bulk import.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Search pending code or name..."
                    value={pendingSearch}
                    onChange={(e) => setPendingSearch(e.target.value)}
                    className="h-7 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 w-52"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-[11px] gap-1"
                    disabled={loadingPending || !pendingState || pendingState.pendingCount === 0}
                    onClick={handleDownloadPendingTemplate}
                  >
                    <Download className="h-3 w-3" />
                    Pending Template (.xlsx)
                  </Button>
                </div>
              </div>

              {loadingPending ? (
                <div className="p-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  Loading pending employees for {activeClientName}...
                </div>
              ) : !pendingState || pendingState.pendingCount === 0 ? (
                <div className="p-6 text-center text-xs text-emerald-700 bg-emerald-50/30">
                  <CheckCircle2 className="h-5 w-5 mx-auto mb-1.5 text-emerald-600" />
                  All {pendingState?.totalEmployees ?? 0} active employees in <strong>{activeClientName}</strong> already have assigned salary structures.
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2 px-3 font-semibold">Employee Code / ERP ID</th>
                        <th className="py-2 px-3 font-semibold">Employee Name</th>
                        <th className="py-2 px-3 font-semibold">Designation</th>
                        <th className="py-2 px-3 font-semibold">Department</th>
                        <th className="py-2 px-3 font-semibold">Salary Structure Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredPendingEmployees.map((emp) => (
                        <tr key={emp.id} className="hover:bg-slate-50">
                          <td className="py-2 px-3 font-mono font-semibold text-[#14263F]">{emp.employee_code}</td>
                          <td className="py-2 px-3 font-medium text-slate-800">{emp.name}</td>
                          <td className="py-2 px-3 text-slate-600">{emp.designation || '—'}</td>
                          <td className="py-2 px-3 text-slate-600">{emp.department || '—'}</td>
                          <td className="py-2 px-3">
                            <Badge className="text-[10px] bg-amber-50 text-amber-800 border-amber-200">
                              Pending Salary Structure
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* 3. Upload Dropzone */}
          {!parseResult && (
            <div className="bg-white rounded-xl border border-slate-200 p-6 text-center space-y-3 shadow-sm">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-[#14263F]">
                {parsing ? (
                  <RefreshCw className="h-6 w-6 animate-spin text-[#C5A46D]" />
                ) : (
                  <Upload className="h-6 w-6 text-slate-600" />
                )}
              </div>
              <div>
                <h4 className="text-sm font-bold text-[#14263F]">
                  {parsing
                    ? 'Reading and Validating Excel...'
                    : `Upload ${activeClientName} Actual Salary Master Excel`}
                </h4>
                <p className="text-xs text-slate-500 mt-1 max-w-lg mx-auto">
                  Upload .xlsx or .xls file. Columns: ERP ID, Employee Code, Name, Basic, DA, Basic+DA, HRA (optional), Other Allowance, EL Wages.
                </p>
              </div>

              <div className="pt-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx, .xls"
                  className="hidden"
                  onChange={handleFileChange}
                />
                <Button
                  className="text-xs font-semibold px-5 h-9 rounded-lg shadow-sm"
                  style={{ background: '#14263F', color: '#FFFFFF' }}
                  disabled={parsing || loadingPending}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="h-3.5 w-3.5 mr-1.5 text-[#C5A46D]" />
                  Browse Excel File
                </Button>
              </div>

              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-center gap-5 text-[11px] text-slate-500">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  Strict Employee Code / ERP ID Match
                </span>
                <span className="flex items-center gap-1.5">
                  <Building2 className="h-3.5 w-3.5 text-[#14263F]" />
                  {activeClientName} Company Guard
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  Existing Salary Structures Protected
                </span>
              </div>
            </div>
          )}

          {/* 4. Validation Preview & Summary */}
          {parseResult && (
            <div className="space-y-4">
              {/* Detailed Validation Summary Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                <Card className="bg-emerald-50/60 border-emerald-200">
                  <CardContent className="p-3">
                    <div className="text-[10px] text-emerald-700 uppercase font-semibold">Matched Pending</div>
                    <div className="text-lg font-bold text-emerald-700 mt-0.5">{eligiblePendingRows.length}</div>
                  </CardContent>
                </Card>

                <Card className="bg-blue-50/50 border-blue-200">
                  <CardContent className="p-3">
                    <div className="text-[10px] text-blue-700 uppercase font-semibold">Already Assigned</div>
                    <div className="text-lg font-bold text-blue-700 mt-0.5">{existingMatchedRows.length}</div>
                  </CardContent>
                </Card>

                <Card className="bg-red-50/50 border-red-200">
                  <CardContent className="p-3">
                    <div className="text-[10px] text-red-700 uppercase font-semibold">Unmatched Codes</div>
                    <div className="text-lg font-bold text-red-700 mt-0.5">{parseResult.unmatchedCount ?? 0}</div>
                  </CardContent>
                </Card>

                <Card className="bg-amber-50/60 border-amber-200">
                  <CardContent className="p-3">
                    <div className="text-[10px] text-amber-800 uppercase font-semibold">Duplicates</div>
                    <div className="text-lg font-bold text-amber-800 mt-0.5">{parseResult.duplicateCount}</div>
                  </CardContent>
                </Card>

                <Card className="bg-orange-50/50 border-orange-200">
                  <CardContent className="p-3">
                    <div className="text-[10px] text-orange-700 uppercase font-semibold">Missing Salary</div>
                    <div className="text-lg font-bold text-orange-700 mt-0.5">{parseResult.missingSalaryCount ?? 0}</div>
                  </CardContent>
                </Card>

                <Card className="bg-rose-50/50 border-rose-200">
                  <CardContent className="p-3">
                    <div className="text-[10px] text-rose-700 uppercase font-semibold">Invalid Salary</div>
                    <div className="text-lg font-bold text-rose-700 mt-0.5">{parseResult.invalidSalaryCount ?? 0}</div>
                  </CardContent>
                </Card>

                <Card className="bg-slate-100 border-slate-200">
                  <CardContent className="p-3">
                    <div className="text-[10px] text-slate-600 uppercase font-semibold">Eligible Total</div>
                    <div className="text-xs font-mono font-bold text-[#14263F] mt-1">
                      {formatINR(eligiblePendingRows.reduce((s, r) => s + r.totalActualEarnings, 0))}
                    </div>
                  </CardContent>
                </Card>
              </div>

              {existingMatchedRows.length > 0 && (
                <div className="p-2.5 rounded-lg border border-blue-200 bg-blue-50/60 text-xs text-blue-800 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-blue-600" />
                  <span>
                    <strong>{existingMatchedRows.length}</strong> employee(s) in this Excel already have an active salary structure in {activeClientName} and will be safely skipped without overwriting.
                  </span>
                </div>
              )}

              {/* Effective From & Change File Bar */}
              <div className="bg-white p-3.5 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1.5 text-slate-700 font-medium">
                    <Calendar className="h-3.5 w-3.5 text-[#14263F]" />
                    Effective From:
                  </div>
                  <input
                    type="date"
                    value={effectiveFrom}
                    onChange={(e) => setEffectiveFrom(e.target.value)}
                    className="border border-slate-300 rounded px-2.5 py-1 text-xs font-mono bg-white text-slate-800"
                  />
                  {file && (
                    <span className="text-slate-500">
                      File: <strong className="text-slate-700">{file.name}</strong>
                    </span>
                  )}
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs border-slate-200 text-slate-600 hover:bg-slate-100"
                  onClick={resetUploadAndPreview}
                >
                  Change File / Back to Pending List
                </Button>
              </div>

              {/* Search & Preview Filter Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <input
                  type="text"
                  placeholder="Filter preview by Code, Name, or ERP ID..."
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs bg-white text-slate-800 w-72"
                />

                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant={statusFilter === 'all' ? 'default' : 'outline'}
                    className="h-7 text-[11px] px-2.5"
                    style={statusFilter === 'all' ? { background: '#14263F', color: '#FFFFFF' } : {}}
                    onClick={() => setStatusFilter('all')}
                  >
                    All ({parseResult.rows.length})
                  </Button>
                  <Button
                    size="sm"
                    variant={statusFilter === 'eligible' ? 'default' : 'outline'}
                    className="h-7 text-[11px] px-2.5"
                    onClick={() => setStatusFilter('eligible')}
                  >
                    Eligible Pending ({eligiblePendingRows.length})
                  </Button>
                  <Button
                    size="sm"
                    variant={statusFilter === 'existing' ? 'default' : 'outline'}
                    className="h-7 text-[11px] px-2.5"
                    onClick={() => setStatusFilter('existing')}
                  >
                    Already Assigned ({existingMatchedRows.length})
                  </Button>
                  <Button
                    size="sm"
                    variant={statusFilter === 'errors' ? 'default' : 'outline'}
                    className="h-7 text-[11px] px-2.5"
                    onClick={() => setStatusFilter('errors')}
                  >
                    Rejected / Errors ({rejectedErrorRows.length})
                  </Button>
                </div>
              </div>

              {/* Preview Table */}
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">Code</th>
                        <th className="py-2.5 px-3 font-semibold">Employee Name</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Basic</th>
                        <th className="py-2.5 px-3 font-semibold text-right">DA</th>
                        <th className="py-2.5 px-3 font-semibold text-right">HRA</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Other</th>
                        <th className="py-2.5 px-3 font-semibold text-right">EL Wages</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Total Actual</th>
                        <th className="py-2.5 px-3 font-semibold">Validation Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredPreviewRows.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-6 text-center text-slate-400">
                            No rows match the selected filter.
                          </td>
                        </tr>
                      ) : (
                        filteredPreviewRows.map((r, idx) => (
                          <tr key={`${r.employeeCode}_${idx}`} className="hover:bg-slate-50">
                            <td className="py-2 px-3 font-mono font-semibold text-[#14263F]">{r.employeeCode}</td>
                            <td className="py-2 px-3">
                              <div className="font-medium text-slate-800">{r.employeeName}</div>
                              {r.errorMessage && (
                                <div className="text-[10px] text-red-600 mt-0.5">{r.errorMessage}</div>
                              )}
                            </td>
                            <td className="py-2 px-3 text-right font-mono">{formatINR(r.actualBasic)}</td>
                            <td className="py-2 px-3 text-right font-mono">{formatINR(r.actualDa)}</td>
                            <td className="py-2 px-3 text-right font-mono">{formatINR(r.actualHra)}</td>
                            <td className="py-2 px-3 text-right font-mono">{formatINR(r.actualOtherAllowance)}</td>
                            <td className="py-2 px-3 text-right font-mono">{formatINR(r.actualElWages)}</td>
                            <td className="py-2 px-3 text-right font-mono font-semibold text-[#14263F]">
                              {formatINR(r.totalActualEarnings)}
                            </td>
                            <td className="py-2 px-3">
                              {r.status === 'valid' ? (
                                r.isExistingMaster ? (
                                  <Badge className="text-[10px] bg-blue-50 text-blue-700 border-blue-200">
                                    ALREADY ASSIGNED (SKIP)
                                  </Badge>
                                ) : (
                                  <Badge className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200">
                                    ELIGIBLE PENDING
                                  </Badge>
                                )
                              ) : r.status === 'duplicate' ? (
                                <Badge className="text-[10px] bg-amber-50 text-amber-700 border-amber-200">
                                  DUPLICATE
                                </Badge>
                              ) : r.errorCategory === 'missing_salary' ? (
                                <Badge className="text-[10px] bg-orange-50 text-orange-700 border-orange-200">
                                  MISSING SALARY
                                </Badge>
                              ) : (
                                <Badge className="text-[10px] bg-red-50 text-red-700 border-red-200">
                                  INVALID
                                </Badge>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <DialogFooter className="p-4 bg-white border-t border-slate-200 flex items-center justify-between sm:justify-between">
          <Button
            variant="outline"
            size="sm"
            className="text-xs border-slate-200 text-slate-700"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>

          {parseResult && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500 mr-2">
                Eligible pending records to create:{' '}
                <strong className="text-[#14263F] font-semibold">{eligiblePendingRows.length}</strong>
              </span>
              <Button
                size="sm"
                className="text-xs font-semibold px-4 h-9 shadow-sm rounded-lg"
                style={{ background: '#14263F', color: '#FFFFFF' }}
                disabled={saving || eligiblePendingRows.length === 0}
                onClick={handleConfirmSave}
              >
                {saving ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin text-[#C5A46D]" />
                    Creating Salary Structures...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 mr-1.5 text-[#C5A46D]" />
                    Confirm and Create {eligiblePendingRows.length} Salary Structures
                  </>
                )}
              </Button>
            </div>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
