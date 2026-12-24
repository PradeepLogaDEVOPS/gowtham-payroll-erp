'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { Search, Plus, CheckCircle2, RefreshCw, AlertTriangle, Download, Upload } from 'lucide-react';
import { formatINR } from '@/lib/salary/calculations';
import type { ProcessedPayrollEmployeeRow } from '@/lib/payroll/payrollProcessingEngine';
import { useClients } from '@/lib/hooks/useClients';
import { downloadDeductionsTemplate } from '@/lib/excel/deductionsExcel';
import { BulkDeductionsImportModal } from './BulkDeductionsImportModal';
import {
  fetchPayrollDeductionsShared,
  fetchPayrollProcessShared,
  invalidatePayrollDeductionsCache,
  invalidatePayrollProcessCache,
} from '@/lib/payroll/payrollClientCache';
import {
  findDraftSnapshotDeductionMismatches,
  isDeductionEditingLockedStage,
  isPostApprovalImmutableStage,
} from '@/lib/payroll/reconciliation';

interface DeductionsManagerProps {
  initialCompanyId?: string;
  initialPeriod?: string;
  rows?: ProcessedPayrollEmployeeRow[];
  runStatus?: string;
  embedded?: boolean;
  onDeductionSaved?: () => Promise<void> | void;
}

export function DeductionsManager({ initialCompanyId, initialPeriod, rows = [], runStatus, embedded = false, onDeductionSaved }: DeductionsManagerProps) {
  const { clients: sharedClients } = useClients();
  const companies = useMemo(() => sharedClients, [sharedClients]);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>(initialCompanyId || '');
  const [period, setPeriod] = useState<string>(initialPeriod || '2026-09');
  const [employees, setEmployees] = useState<Array<{ id: string; employee_code: string; name: string }>>([]);
  const [deductions, setDeductions] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'confirmed'>('all');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Entry form (9 manual employee-wise fields)
  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [professionalTax, setProfessionalTax] = useState('0');
  const [canteen, setCanteen] = useState('0');
  const [uniform, setUniform] = useState('0');
  const [advance, setAdvance] = useState('0');
  const [room, setRoom] = useState('0');
  const [lwf, setLwf] = useState('0');
  const [employerLwf, setEmployerLwf] = useState('0');
  const [serviceCharge, setServiceCharge] = useState('0');
  const [employerUniform, setEmployerUniform] = useState('0');
  const [reason, setReason] = useState('');
  const [approvalStatus, setApprovalStatus] = useState<'pending' | 'approved' | 'rejected'>('approved');
  const [confirmingBulk, setConfirmingBulk] = useState(false);
  const [confirmZeroStep, setConfirmZeroStep] = useState(false);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [resolvedRunStatus, setResolvedRunStatus] = useState<string | undefined>(runStatus);

  useEffect(() => {
    setResolvedRunStatus(runStatus);
  }, [runStatus]);

  const effectiveRunStatus = runStatus ?? resolvedRunStatus;
  const isImmutableSnapshot = isPostApprovalImmutableStage(effectiveRunStatus);
  const isDeductionLocked = isDeductionEditingLockedStage(effectiveRunStatus);

  useEffect(() => {
    if (initialCompanyId && initialCompanyId !== selectedCompanyId) {
      setSelectedCompanyId(initialCompanyId);
    }
  }, [initialCompanyId, selectedCompanyId]);

  useEffect(() => {
    if (initialPeriod && initialPeriod !== period) {
      setPeriod(initialPeriod);
    }
  }, [initialPeriod, period]);

  useEffect(() => {
    if (embedded) return;
    if (!selectedCompanyId && companies.length > 0) {
      setSelectedCompanyId(companies[0].id);
    }
  }, [embedded, selectedCompanyId, companies]);

  const loadData = useCallback(async (force = false) => {
    if (!selectedCompanyId || !period) return;
    setLoading(true);
    setLoadError(null);
    try {
      const [empResp, dedRes, procRes] = await Promise.all([
        fetch(`/api/v1/employees?clientId=${encodeURIComponent(selectedCompanyId)}&limit=500&fields=summary`),
        fetchPayrollDeductionsShared(selectedCompanyId, period, { force }),
        runStatus === undefined ? fetchPayrollProcessShared(selectedCompanyId, period, { force }).catch(() => null) : Promise.resolve(null),
      ]);
      const empRes = await empResp.json().catch(() => null);

      if (!empResp.ok || empRes?.ok === false) {
        throw new Error(empRes?.error || `Failed to load employees (HTTP ${empResp.status})`);
      }

      const empList = empRes?.employees || empRes?.data || [];
      setEmployees(empList);
      setSelectedEmpId((prev) => (prev && empList.some((e: any) => e.id === prev) ? prev : empList[0]?.id || ''));
      setDeductions(dedRes?.deductions || []);
      if (runStatus === undefined && procRes) {
        const stage = procRes.approvals?.[0]?.to_status || procRes.existingRun?.status || undefined;
        setResolvedRunStatus(stage);
      }
    } catch (err: any) {
      const errMsg = err?.message || 'Failed to load deductions.';
      setLoadError(errMsg);
      setMessage({ type: 'error', text: errMsg });
    } finally {
      setLoading(false);
    }
  }, [selectedCompanyId, period]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCompanyId || !selectedEmpId) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch('/api/v1/payroll/deductions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: selectedCompanyId,
          employeeId: selectedEmpId,
          period,
          professionalTax: Number(professionalTax || 0),
          canteen: Number(canteen || 0),
          uniform: Number(uniform || 0),
          advance: Number(advance || 0),
          room: Number(room || 0),
          lwf: Number(lwf || 0),
          employerLwf: Number(employerLwf || 0),
          serviceCharge: Number(serviceCharge || 0),
          employerUniform: Number(employerUniform || 0),
          reason,
          approvalStatus,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to save deduction');
      setMessage({
        type: 'success',
        text: json.syncResult?.synced
          ? 'Manual deductions saved and payroll snapshot recalculated automatically.'
          : 'Manual deductions saved & confirmed in database.',
      });
      invalidatePayrollDeductionsCache(selectedCompanyId, period);
      invalidatePayrollProcessCache(selectedCompanyId, period);
      await loadData(true);
      await onDeductionSaved?.();
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Error saving deduction' });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmRemainingZero = async () => {
    if (!selectedCompanyId) return;
    setConfirmingBulk(true);
    setMessage(null);
    try {
      const res = await fetch('/api/v1/payroll/deductions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'confirm_zero_bulk',
          explicitConfirmation: true,
          clientId: selectedCompanyId,
          period,
          reason: 'Explicit bulk zero confirmation for unentered employees',
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Bulk zero confirmation failed');
      setMessage({
        type: 'success',
        text: `Explicitly confirmed zero manual deductions for ${json.confirmedCount} remaining employee(s).`,
      });
      setConfirmZeroStep(false);
      invalidatePayrollDeductionsCache(selectedCompanyId, period);
      invalidatePayrollProcessCache(selectedCompanyId, period);
      await loadData(true);
      await onDeductionSaved?.();
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Error confirming zero deductions' });
    } finally {
      setConfirmingBulk(false);
    }
  };

  const filtered = useMemo(() => {
    const dedMap = new Map(deductions.map((d) => [d.employee_id, d]));
    const snapMap = new Map(rows.map((r) => [r.employeeId, r]));
    const q = search.trim().toLowerCase();

    return employees
      .map((emp) => {
        const d = dedMap.get(emp.id);
        const snap = snapMap.get(emp.id);
        const confirmed = Boolean(d && d.approval_status !== 'rejected');
        return {
          id: emp.id,
          employee_code: emp.employee_code,
          employee_name: emp.name,
          empPf: snap?.empPf || 0,
          empEsi: snap?.empEsi || 0,
          pt: d?.pt_paise !== undefined ? d.pt_paise / 100 : snap?.professionalTax || 0,
          canteen: d?.canteen_paise !== undefined ? d.canteen_paise / 100 : snap?.canteen || 0,
          uniform: d ? d.uniform_paise / 100 : 0,
          advance: d ? d.advance_paise / 100 : 0,
          room: d ? d.room_paise / 100 : 0,
          lwf: d ? d.lwf_paise / 100 : 0,
          employerLwf: d ? d.employer_lwf_paise / 100 : 0,
          serviceCharge: d?.service_charge_paise !== undefined ? d.service_charge_paise / 100 : snap?.serviceCharge || 0,
          employerUniform: d?.empr_uniform_paise !== undefined ? d.empr_uniform_paise / 100 : snap?.emprUniform || 0,
          reason: d?.reason || '',
          entered_by: d?.entered_by || '—',
          confirmed,
          approval_status: d ? d.approval_status : 'pending_entry',
        };
      })
      .filter((row) => {
        if (statusFilter === 'confirmed' && !row.confirmed) return false;
        if (statusFilter === 'pending' && row.confirmed) return false;
        if (!q) return true;
        return (
          String(row.employee_name || '').toLowerCase().includes(q) ||
          String(row.employee_code || '').toLowerCase().includes(q)
        );
      });
  }, [employees, deductions, rows, search, statusFilter]);

  const groupTotals = useMemo(() => {
    const mismatches = findDraftSnapshotDeductionMismatches({
      runStatus: effectiveRunStatus,
      snapshotRows: rows,
      manualDeductions: deductions,
    });
    return {
      mismatches,
      empPf: rows.reduce((s, r) => s + (r.empPf || 0), 0),
      empEsi: rows.reduce((s, r) => s + (r.empEsi || 0), 0),
      pt: rows.reduce((s, r) => s + (r.professionalTax || 0), 0),
      canteen: rows.reduce((s, r) => s + (r.canteen || 0), 0),
      uniform: rows.reduce((s, r) => s + (r.uniform || 0), 0),
      advance: rows.reduce((s, r) => s + (r.advance || 0), 0),
      room: rows.reduce((s, r) => s + (r.room || 0), 0),
      lwf: rows.reduce((s, r) => s + (r.lwf || 0), 0),
      emprPf: rows.reduce((s, r) => s + (r.emprPf || 0), 0),
      emprEsi: rows.reduce((s, r) => s + (r.emprEsi || 0), 0),
      emprLwf: rows.reduce((s, r) => s + (r.emprLwf || 0), 0),
      serviceCharge: rows.reduce((s, r) => s + (r.serviceCharge || 0), 0),
      emprUniform: rows.reduce((s, r) => s + (r.emprUniform || 0), 0),
    };
  }, [rows, deductions]);

  return (
    <div className="space-y-4">
      {rows.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <Card className="border-slate-200">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-[#14263F]">Group A — Employee Deductions (8 Components)</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="p-2 rounded bg-slate-50 border"><div className="text-slate-500">Emp PF (12%)</div><div className="font-bold">{formatINR(groupTotals.empPf)}</div></div>
              <div className="p-2 rounded bg-slate-50 border"><div className="text-slate-500">Emp ESI (0.75%)</div><div className="font-bold">{formatINR(groupTotals.empEsi)}</div></div>
              <div className="p-2 rounded bg-slate-50 border"><div className="text-slate-500">Prof Tax</div><div className="font-bold">{formatINR(groupTotals.pt)}</div></div>
              <div className="p-2 rounded bg-slate-50 border"><div className="text-slate-500">Canteen</div><div className="font-bold">{formatINR(groupTotals.canteen)}</div></div>
              <div className="p-2 rounded bg-slate-50 border"><div className="text-slate-500">Uniform</div><div className="font-bold">{formatINR(groupTotals.uniform)}</div></div>
              <div className="p-2 rounded bg-slate-50 border"><div className="text-slate-500">Advance</div><div className="font-bold">{formatINR(groupTotals.advance)}</div></div>
              <div className="p-2 rounded bg-slate-50 border"><div className="text-slate-500">Room</div><div className="font-bold">{formatINR(groupTotals.room)}</div></div>
              <div className="p-2 rounded bg-slate-50 border"><div className="text-slate-500">Emp LWF</div><div className="font-bold">{formatINR(groupTotals.lwf)}</div></div>
            </CardContent>
          </Card>
          <Card className="border-slate-200">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-[#14263F]">Group B — Employer Contributions (5 Components)</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              <div className="p-2 rounded bg-slate-50 border"><div className="text-slate-500">Employer PF (13%)</div><div className="font-bold">{formatINR(groupTotals.emprPf)}</div></div>
              <div className="p-2 rounded bg-slate-50 border"><div className="text-slate-500">Employer ESI (3.25%)</div><div className="font-bold">{formatINR(groupTotals.emprEsi)}</div></div>
              <div className="p-2 rounded bg-slate-50 border"><div className="text-slate-500">Employer LWF</div><div className="font-bold">{formatINR(groupTotals.emprLwf)}</div></div>
              <div className="p-2 rounded bg-slate-50 border"><div className="text-slate-500">Service Charge</div><div className="font-bold">{formatINR(groupTotals.serviceCharge)}</div></div>
              <div className="p-2 rounded bg-slate-50 border"><div className="text-slate-500">Employer Uniform</div><div className="font-bold">{formatINR(groupTotals.emprUniform)}</div></div>
              <div className="p-2 rounded bg-slate-50 border"><div className="text-slate-500">Run Stage</div><div className="font-bold">{runStatus || 'Draft'}</div></div>
            </CardContent>
          </Card>
        </div>
      )}

      {isImmutableSnapshot ? (
        <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 text-xs flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>
            <strong>Immutable Payroll Snapshot ({effectiveRunStatus}):</strong> Saved payroll snapshot deductions are locked historical records and cannot be modified or recalculated.
          </span>
        </div>
      ) : groupTotals.mismatches.length > 0 ? (
        <div className="p-3 rounded-lg border border-rose-300 bg-rose-50 text-rose-900 text-xs flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            <strong>Snapshot Reconciliation Error:</strong> Saved manual deductions differ from the payroll snapshot for {groupTotals.mismatches.length} employee(s) ({groupTotals.mismatches.slice(0, 8).join(', ')}). Recalculate Draft before approval/finalization.
          </span>
        </div>
      ) : null}

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base text-[#14263F]">Manual Employee Deductions &amp; Employer Contributions</CardTitle>
              <p className="text-xs text-slate-500">
                Enter manual employee-wise PT, Canteen, Uniform, Advance, Room, Employee LWF, Employer LWF, Service Charge, and Employer Uniform. Statutory PF and ESI are calculated automatically.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {!embedded && (
                <>
                  <Select value={selectedCompanyId} onValueChange={setSelectedCompanyId}>
                    <SelectTrigger className="h-8 w-52 text-xs">
                      <SelectValue placeholder="Select Company" />
                    </SelectTrigger>
                    <SelectContent>
                      {companies.map((c) => (
                        <SelectItem key={c.id} value={c.id} className="text-xs">
                          {c.name} ({c.code})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="h-8 w-36 text-xs" />
                </>
              )}
              {embedded && (
                <Badge variant="outline" className="text-xs bg-slate-50">
                  Period: {period}
                </Badge>
              )}
              <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => loadData(true)} disabled={loading}>
                <RefreshCw className={`h-3.5 w-3.5 mr-1 ${loading ? 'animate-spin' : ''}`} /> Refresh
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {message && (
            <div className={`p-2.5 rounded border text-xs flex items-center gap-2 ${message.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`}>
              {message.type === 'success' ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
              {message.text}
            </div>
          )}

          <form onSubmit={handleSave} className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 p-3 rounded-lg bg-slate-50 border">
            <div className="col-span-2">
              <label className="text-[10px] font-medium text-slate-500 block mb-1">Employee</label>
              <Select value={selectedEmpId} onValueChange={setSelectedEmpId}>
                <SelectTrigger className="h-8 text-xs bg-white">
                  <SelectValue placeholder="Select Employee" />
                </SelectTrigger>
                <SelectContent>
                  {employees.map((e) => (
                    <SelectItem key={e.id} value={e.id} className="text-xs">
                      {e.employee_code} - {e.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-[10px] font-medium text-slate-500 block mb-1">PT (₹)</label>
              <Input type="number" min="0" value={professionalTax} onChange={(e) => setProfessionalTax(e.target.value)} className="h-8 text-xs bg-white" />
            </div>
            <div>
              <label className="text-[10px] font-medium text-slate-500 block mb-1">Canteen (₹)</label>
              <Input type="number" min="0" value={canteen} onChange={(e) => setCanteen(e.target.value)} className="h-8 text-xs bg-white" />
            </div>
            <div>
              <label className="text-[10px] font-medium text-slate-500 block mb-1">Uniform (₹)</label>
              <Input type="number" min="0" value={uniform} onChange={(e) => setUniform(e.target.value)} className="h-8 text-xs bg-white" />
            </div>
            <div>
              <label className="text-[10px] font-medium text-slate-500 block mb-1">Advance (₹)</label>
              <Input type="number" min="0" value={advance} onChange={(e) => setAdvance(e.target.value)} className="h-8 text-xs bg-white" />
            </div>
            <div>
              <label className="text-[10px] font-medium text-slate-500 block mb-1">Room (₹)</label>
              <Input type="number" min="0" value={room} onChange={(e) => setRoom(e.target.value)} className="h-8 text-xs bg-white" />
            </div>
            <div>
              <label className="text-[10px] font-medium text-slate-500 block mb-1">Emp LWF (₹)</label>
              <Input type="number" min="0" value={lwf} onChange={(e) => setLwf(e.target.value)} className="h-8 text-xs bg-white" />
            </div>
            <div>
              <label className="text-[10px] font-medium text-slate-500 block mb-1">Empr LWF (₹)</label>
              <Input type="number" min="0" value={employerLwf} onChange={(e) => setEmployerLwf(e.target.value)} className="h-8 text-xs bg-white" />
            </div>
            <div>
              <label className="text-[10px] font-medium text-slate-500 block mb-1">Service Chg (₹)</label>
              <Input type="number" min="0" value={serviceCharge} onChange={(e) => setServiceCharge(e.target.value)} className="h-8 text-xs bg-white" />
            </div>
            <div>
              <label className="text-[10px] font-medium text-slate-500 block mb-1">Empr Uniform (₹)</label>
              <Input type="number" min="0" value={employerUniform} onChange={(e) => setEmployerUniform(e.target.value)} className="h-8 text-xs bg-white" />
            </div>
            <div className="flex items-end">
              <Button type="submit" size="sm" disabled={saving || !selectedEmpId || isDeductionLocked} className="h-8 w-full text-xs bg-[#14263F] hover:bg-[#1d3659]">
                <Plus className="h-3.5 w-3.5 mr-1" /> {saving ? 'Saving...' : isDeductionLocked ? 'Locked' : 'Save'}
              </Button>
            </div>
            <div className="col-span-2 sm:col-span-4">
              <Input placeholder="Reason / remarks for deduction..." value={reason} onChange={(e) => setReason(e.target.value)} className="h-8 text-xs bg-white" />
            </div>
            <div className="col-span-2">
              <Select value={approvalStatus} onValueChange={(v: any) => setApprovalStatus(v)}>
                <SelectTrigger className="h-8 text-xs bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="approved" className="text-xs">Approved (Confirmed)</SelectItem>
                  <SelectItem value="pending" className="text-xs">Pending</SelectItem>
                  <SelectItem value="rejected" className="text-xs">Rejected</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-1">
              <div className="relative flex-1 max-w-xs">
                <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-slate-400" />
                <Input placeholder="Search employee..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 pl-8 text-xs" />
              </div>
              <Select value={statusFilter} onValueChange={(v: any) => setStatusFilter(v)}>
                <SelectTrigger className="h-8 w-40 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs">All ({employees.length})</SelectItem>
                  <SelectItem value="confirmed" className="text-xs">Confirmed ({deductions.filter((d) => d.approval_status !== 'rejected').length})</SelectItem>
                  <SelectItem value="pending" className="text-xs">Pending ({Math.max(0, employees.length - deductions.filter((d) => d.approval_status !== 'rejected').length)})</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => {
                  const activeComp = companies.find((c) => c.id === selectedCompanyId);
                  const dedMap = new Map(deductions.map((d) => [d.id, d]));
                  downloadDeductionsTemplate({
                    companyName: activeComp?.name || 'Company',
                    companyCode: activeComp?.code,
                    period,
                    employees: employees.map((emp) => {
                      const d = dedMap.get(emp.id);
                      return {
                        employeeCode: emp.employee_code,
                        employeeName: emp.name,
                        canteen: d && d.hasSavedRecord ? d.canteen : null,
                        uniform: d && d.hasSavedRecord ? d.uniform : null,
                        advance: d && d.hasSavedRecord ? d.advance : null,
                        room: d && d.hasSavedRecord ? d.room : null,
                        lwf: d && d.hasSavedRecord ? d.lwf : null,
                        employerLwf: d && d.hasSavedRecord ? d.employerLwf : null,
                        serviceCharge: d && d.hasSavedRecord ? d.serviceCharge : null,
                        employerUniform: d && d.hasSavedRecord ? d.employerUniform : null,
                      };
                    }),
                  });
                }}
                disabled={loading || employees.length === 0 || !selectedCompanyId}
              >
                <Download className="h-3.5 w-3.5 mr-1 text-slate-700" />
                Download Excel Template
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs border-emerald-200 text-emerald-800 hover:bg-emerald-50"
                onClick={() => setBulkImportOpen(true)}
                disabled={loading || employees.length === 0 || !selectedCompanyId || isDeductionLocked}
              >
                <Upload className="h-3.5 w-3.5 mr-1 text-emerald-700" />
                Import Excel
              </Button>
              <Badge variant="outline" className="text-xs">
                {loadError
                  ? 'Status Unavailable (Load Failed)'
                  : `Confirmed: ${deductions.filter((d) => d.approval_status !== 'rejected').length} / ${employees.length}`}
              </Badge>
              {!confirmZeroStep ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => setConfirmZeroStep(true)}
                  disabled={confirmingBulk || loading || employees.length === 0 || isDeductionLocked}
                >
                  <CheckCircle2 className="h-3.5 w-3.5 mr-1 text-emerald-700" />
                  Confirm Remaining Zero
                </Button>
              ) : (
                <div className="flex items-center gap-1.5 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                  <span className="text-[11px] font-medium text-amber-900">
                    Confirm zero for unentered ({period})?
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    className="h-6 px-2 text-[11px] bg-emerald-700 hover:bg-emerald-800 text-white"
                    onClick={handleConfirmRemainingZero}
                    disabled={confirmingBulk}
                  >
                    {confirmingBulk ? 'Confirming...' : 'Authorize & Confirm'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-[11px]"
                    onClick={() => setConfirmZeroStep(false)}
                    disabled={confirmingBulk}
                  >
                    Cancel
                  </Button>
                </div>
              )}
            </div>
          </div>

          <div className="border rounded-lg overflow-hidden">
            <Table>
              <TableHeader className="bg-slate-50">
                <TableRow>
                  <TableHead className="text-xs">Employee</TableHead>
                  <TableHead className="text-xs text-right">PF / ESI / PT / Cant.</TableHead>
                  <TableHead className="text-xs text-right">Uniform</TableHead>
                  <TableHead className="text-xs text-right">Advance</TableHead>
                  <TableHead className="text-xs text-right">Room</TableHead>
                  <TableHead className="text-xs text-right">Emp LWF</TableHead>
                  <TableHead className="text-xs text-right">Empr LWF</TableHead>
                  <TableHead className="text-xs">Status</TableHead>
                  <TableHead className="text-xs text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loadError ? (
                  <TableRow>
                    <TableCell colSpan={9} className="text-center text-xs text-rose-700 py-8">
                      <div className="font-semibold">Unable to load deductions: {loadError}</div>
                      <Button type="button" variant="outline" size="sm" className="mt-2 h-7 text-xs" onClick={() => loadData(true)}>
                        Retry Loading
                      </Button>
                    </TableCell>
                  </TableRow>
                ) : filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="text-center text-xs text-slate-500 py-8">
                      No employees match the selected filter for {period}.
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell className="text-xs font-medium">
                        <div>{d.employee_code} — {d.employee_name}</div>
                        <div className="text-[10px] text-slate-500">{d.reason || d.entered_by}</div>
                      </TableCell>
                      <TableCell className="text-[11px] text-right font-mono text-slate-600">
                        {formatINR(d.empPf)} / {formatINR(d.empEsi)} / {formatINR(d.pt)} / {formatINR(d.canteen)}
                      </TableCell>
                      <TableCell className="text-xs text-right font-mono">{formatINR(d.uniform)}</TableCell>
                      <TableCell className="text-xs text-right font-mono">{formatINR(d.advance)}</TableCell>
                      <TableCell className="text-xs text-right font-mono">{formatINR(d.room)}</TableCell>
                      <TableCell className="text-xs text-right font-mono">{formatINR(d.lwf)}</TableCell>
                      <TableCell className="text-xs text-right font-mono">{formatINR(d.employerLwf)}</TableCell>
                      <TableCell className="text-xs">
                        <Badge
                          variant="outline"
                          className={
                            d.confirmed
                              ? 'text-[10px] uppercase bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'text-[10px] uppercase bg-amber-50 text-amber-800 border-amber-200'
                          }
                        >
                          {d.confirmed ? 'Confirmed' : 'Pending'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          onClick={() => {
                            setSelectedEmpId(d.id);
                            setProfessionalTax(String(d.pt));
                            setCanteen(String(d.canteen));
                            setUniform(String(d.uniform));
                            setAdvance(String(d.advance));
                            setRoom(String(d.room));
                            setLwf(String(d.lwf));
                            setEmployerLwf(String(d.employerLwf));
                            setServiceCharge(String(d.serviceCharge));
                            setEmployerUniform(String(d.employerUniform));
                            setReason(d.reason || '');
                          }}
                        >
                          Edit
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <BulkDeductionsImportModal
        open={bulkImportOpen}
        onOpenChange={setBulkImportOpen}
        clientId={selectedCompanyId}
        companyName={companies.find((c) => c.id === selectedCompanyId)?.name || 'Company'}
        period={period}
        isLocked={isDeductionLocked}
        onImported={async () => {
          invalidatePayrollDeductionsCache(selectedCompanyId, period);
          invalidatePayrollProcessCache(selectedCompanyId, period);
          await loadData(true);
          if (onDeductionSaved) {
            await onDeductionSaved();
          }
        }}
      />
    </div>
  );
}
