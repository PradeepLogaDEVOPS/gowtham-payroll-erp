'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import {
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
  Building2,
  Pencil,
  CheckCircle2,
  Save,
  Plus,
  Trash2,
} from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';

interface StatutoryConfigRow {
  id: string;
  name: string;
  version: number;
  effective_from: string;
  effective_to: string | null;
  status: string;
  pf_wage_ceiling_paise: number;
  pf_employee_percent: number;
  emp_pf_base: string;
  esi_wage_limit_paise: number;
  esi_employee_percent: number;
  reason: string | null;
}

interface CompanyOverrideItem {
  clientId: string;
  clientCode: string;
  clientName: string;
  mode: 'global_default' | 'custom_rates';
  hasCustomPf: boolean;
  hasCustomEsi: boolean;
  resolvedPfPercent: number;
  resolvedEsiPercent: number;
  config: {
    id: string;
    effective_from: string;
    effective_to: string | null;
    emp_pf_percent: number;
    emp_esi_percent: number;
  } | null;
}

interface PtSlabUi {
  minInr: string;
  maxInr: string;
  amountInr: string;
}

interface PtConfigRowUi {
  id: string;
  client_scope: 'all' | 'company';
  client_id: string | null;
  version: number;
  name: string;
  slabs_json: string;
  effective_from: string;
  effective_to: string | null;
  status: 'draft' | 'active' | 'inactive';
  is_active: number;
  reason: string | null;
}

interface CompanyPtItem {
  clientId: string;
  clientCode: string;
  clientName: string;
  mode: 'global_default' | 'custom_rates';
  resolvedSource: 'company' | 'global' | 'none';
  resolvedSlabs: Array<{ minPaise: number; maxPaise: number | null; amountPaise: number }>;
  effectiveConfig: PtConfigRowUi | null;
  history: PtConfigRowUi[];
}

interface CompanyApplicabilityItem {
  clientId: string;
  clientCode: string;
  clientName: string;
  defaultPfApplicable: 0 | 1 | null;
  defaultEsiApplicable: 0 | 1 | null;
}

export function PayrollConfigSettingsPanel() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [canEdit, setCanEdit] = useState(false);

  const [statHistory, setStatHistory] = useState<StatutoryConfigRow[]>([]);
  const [effectiveStat, setEffectiveStat] = useState<StatutoryConfigRow | null>(null);
  const [companyItems, setCompanyItems] = useState<CompanyOverrideItem[]>([]);

  // Global Default Edit State
  const [editingGlobal, setEditingGlobal] = useState(false);
  const [savingGlobal, setSavingGlobal] = useState(false);
  const [globalName, setGlobalName] = useState('Global Statutory Policy');
  const [globalPfPercent, setGlobalPfPercent] = useState('12');
  const [globalEsiPercent, setGlobalEsiPercent] = useState('0.75');
  const [globalPfCeiling, setGlobalPfCeiling] = useState('25000');
  const [globalEsiLimit, setGlobalEsiLimit] = useState('21000');
  const [globalEffectiveFrom, setGlobalEffectiveFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [globalEffectiveTo, setGlobalEffectiveTo] = useState('');
  const [globalReason, setGlobalReason] = useState('');

  // Company-wise Override State
  const [selectedClientId, setSelectedClientId] = useState('');
  const [companyMode, setCompanyMode] = useState<'global_default' | 'custom_rates'>('global_default');
  const [useCustomPf, setUseCustomPf] = useState(false);
  const [companyPfPercent, setCompanyPfPercent] = useState('12');
  const [useCustomEsi, setUseCustomEsi] = useState(false);
  const [companyEsiPercent, setCompanyEsiPercent] = useState('0.75');
  const [companyEffectiveFrom, setCompanyEffectiveFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [companyEffectiveTo, setCompanyEffectiveTo] = useState('');
  const [companyReason, setCompanyReason] = useState('');
  const [savingCompany, setSavingCompany] = useState(false);

  // Company-wise Employee PF & ESI Applicability Defaults (separate from rate overrides)
  const [appItems, setAppItems] = useState<CompanyApplicabilityItem[]>([]);
  const [appSchemaReady, setAppSchemaReady] = useState(true);
  const [appSelectedClientId, setAppSelectedClientId] = useState('');
  const [appPfDefault, setAppPfDefault] = useState<'unconfigured' | 'yes' | 'no'>('unconfigured');
  const [appEsiDefault, setAppEsiDefault] = useState<'unconfigured' | 'yes' | 'no'>('unconfigured');
  const [appReason, setAppReason] = useState('');
  const [savingApp, setSavingApp] = useState(false);

  // Professional Tax (PT) Configuration State
  const [ptSchemaReady, setPtSchemaReady] = useState(true);
  const [ptGlobalEffective, setPtGlobalEffective] = useState<PtConfigRowUi | null>(null);
  const [ptGlobalHistory, setPtGlobalHistory] = useState<PtConfigRowUi[]>([]);
  const [ptCompanies, setPtCompanies] = useState<CompanyPtItem[]>([]);
  const [ptScopeMode, setPtScopeMode] = useState<'all' | 'company'>('all');
  const [ptSelectedClientId, setPtSelectedClientId] = useState('');
  const [ptCompanyMode, setPtCompanyMode] = useState<'global_default' | 'custom_rates'>('global_default');
  const [ptPolicyName, setPtPolicyName] = useState('Standard PT Slabs');
  const [ptEffectiveFrom, setPtEffectiveFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [ptEffectiveTo, setPtEffectiveTo] = useState('');
  const [ptReason, setPtReason] = useState('');
  const [ptSlabs, setPtSlabs] = useState<PtSlabUi[]>([
    { minInr: '0', maxInr: '15000.99', amountInr: '0' },
    { minInr: '15001', maxInr: '20001', amountInr: '150' },
    { minInr: '20001.01', maxInr: '', amountInr: '200' },
  ]);
  const [ptPreviewSalary, setPtPreviewSalary] = useState('18000');
  const [savingPt, setSavingPt] = useState(false);

  const syncApplicabilitySelection = useCallback(
    (clientId: string, items: CompanyApplicabilityItem[]) => {
      const found = items.find((i) => i.clientId === clientId);
      if (!found) return;
      setAppPfDefault(
        found.defaultPfApplicable === 1 ? 'yes' : found.defaultPfApplicable === 0 ? 'no' : 'unconfigured'
      );
      setAppEsiDefault(
        found.defaultEsiApplicable === 1 ? 'yes' : found.defaultEsiApplicable === 0 ? 'no' : 'unconfigured'
      );
      setAppReason('');
    },
    []
  );

  const syncCompanySelection = useCallback(
    (clientId: string, items: CompanyOverrideItem[], globalPf: number, globalEsi: number) => {
      const found = items.find((i) => i.clientId === clientId);
      if (!found) return;
      setCompanyMode(found.mode);
      setUseCustomPf(found.hasCustomPf);
      setCompanyPfPercent(
        found.hasCustomPf && found.config ? String(found.config.emp_pf_percent) : String(globalPf)
      );
      setUseCustomEsi(found.hasCustomEsi);
      setCompanyEsiPercent(
        found.hasCustomEsi && found.config ? String(found.config.emp_esi_percent) : String(globalEsi)
      );
      setCompanyEffectiveFrom(
        found.config?.effective_from || new Date().toISOString().slice(0, 10)
      );
      setCompanyEffectiveTo(found.config?.effective_to || '');
      setCompanyReason('');
    },
    []
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statRes, compRes, appRes, ptRes, meRes] = await Promise.all([
        fetch('/api/v1/payroll/statutory-config'),
        fetch('/api/v1/payroll/config?summary=true'),
        fetch('/api/v1/payroll/applicability-defaults'),
        fetch('/api/v1/payroll/pt-config'),
        fetch('/api/v1/auth/me'),
      ]);

      const statJson = await statRes.json();
      const compJson = await compRes.json();
      const appJson = appRes.ok ? await appRes.json().catch(() => null) : null;
      const ptJson = ptRes.ok ? await ptRes.json().catch(() => null) : null;
      const meJson = meRes.ok ? await meRes.json() : null;

      const role = meJson?.user?.role || '';
      setCanEdit(role === 'superAdmin' || role === 'payrollFinance');

      if (ptJson?.ok) {
        setPtSchemaReady(Boolean(ptJson.schemaReady));
        setPtGlobalEffective(ptJson.globalEffective || null);
        setPtGlobalHistory(ptJson.globalHistory || []);
        const ptList: CompanyPtItem[] = ptJson.companies || [];
        setPtCompanies(ptList);
        if (ptList.length > 0 && !ptSelectedClientId) {
          setPtSelectedClientId(ptList[0].clientId);
        }
        const rawSlabs = ptJson.globalEffectiveSlabs?.length
          ? ptJson.globalEffectiveSlabs
          : ptJson.referenceDefaultSlabs || [];
        if (rawSlabs.length > 0) {
          setPtSlabs(
            rawSlabs.map((s: any) => ({
              minInr: String((s.minPaise || 0) / 100),
              maxInr: s.maxPaise === null || s.maxPaise === undefined ? '' : String(s.maxPaise / 100),
              amountInr: String((s.amountPaise || 0) / 100),
            }))
          );
        }
      }

      if (appJson?.ok) {
        const defaultsList: CompanyApplicabilityItem[] = appJson.items || [];
        setAppItems(defaultsList);
        setAppSchemaReady(Boolean(appJson.schemaReady));
        if (defaultsList.length > 0) {
          const targetAppId =
            appSelectedClientId && defaultsList.some((i) => i.clientId === appSelectedClientId)
              ? appSelectedClientId
              : defaultsList[0].clientId;
          setAppSelectedClientId(targetAppId);
          syncApplicabilitySelection(targetAppId, defaultsList);
        }
      }

      let gPf = 12;
      let gEsi = 0.75;

      if (statRes.ok && statJson.ok) {
        setStatHistory(statJson.configs || []);
        setEffectiveStat(statJson.effective || null);
        if (statJson.effective) {
          gPf = Number(statJson.effective.pf_employee_percent ?? 12);
          gEsi = Number(statJson.effective.esi_employee_percent ?? 0.75);
          setGlobalPfPercent(String(gPf));
          setGlobalEsiPercent(String(gEsi));
          setGlobalPfCeiling(String((statJson.effective.pf_wage_ceiling_paise ?? 1500000) / 100));
          setGlobalEsiLimit(String((statJson.effective.esi_wage_limit_paise ?? 2100000) / 100));
        }
      } else {
        setError(statJson?.error || 'Failed to load statutory configurations.');
      }

      if (compRes.ok && compJson.ok) {
        const items: CompanyOverrideItem[] = compJson.items || [];
        setCompanyItems(items);
        if (items.length > 0) {
          const targetId =
            selectedClientId && items.some((i) => i.clientId === selectedClientId)
              ? selectedClientId
              : items[0].clientId;
          setSelectedClientId(targetId);
          syncCompanySelection(targetId, items, gPf, gEsi);
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load statutory configurations.');
    } finally {
      setLoading(false);
    }
  }, [selectedClientId, syncCompanySelection, appSelectedClientId, syncApplicabilitySelection]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const activePfPercent = effectiveStat ? effectiveStat.pf_employee_percent : 12;
  const activeEsiPercent = effectiveStat ? effectiveStat.esi_employee_percent : 0.75;
  const activeEsiLimit = effectiveStat ? effectiveStat.esi_wage_limit_paise / 100 : 21000;

  const handleSaveGlobal = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (!globalReason.trim()) {
      setError('Audit reason is mandatory when updating Global Default statutory rates.');
      return;
    }

    setSavingGlobal(true);
    try {
      const res = await fetch('/api/v1/payroll/statutory-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: globalName.trim() || 'Global Statutory Policy',
          effectiveFrom: globalEffectiveFrom,
          effectiveTo: globalEffectiveTo.trim() || null,
          pfEmployeePercent: Number(globalPfPercent),
          pfWageCeiling: Number(globalPfCeiling),
          esiEmployeePercent: Number(globalEsiPercent),
          esiWageLimit: Number(globalEsiLimit),
          reason: globalReason.trim(),
          autoClosePrevious: true,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json?.error || 'Failed to save global statutory configuration.');
      } else {
        setSuccessMsg('Global statutory defaults updated successfully.');
        setEditingGlobal(false);
        setGlobalReason('');
        await loadData();
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to save global statutory configuration.');
    } finally {
      setSavingGlobal(false);
    }
  };

  const handleSaveCompanyOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!selectedClientId) {
      setError('Please select a company.');
      return;
    }
    if (!companyReason.trim()) {
      setError('Audit reason is mandatory when updating company statutory settings.');
      return;
    }
    if (companyMode === 'custom_rates' && !useCustomPf && !useCustomEsi) {
      setError('Enable at least one custom rate (Employee PF % or Employee ESI %), or choose Use Global Default.');
      return;
    }

    setSavingCompany(true);
    try {
      const res = await fetch('/api/v1/payroll/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: selectedClientId,
          mode: companyMode,
          useCustomPf,
          empPfPercent: Number(companyPfPercent),
          useCustomEsi,
          empEsiPercent: Number(companyEsiPercent),
          effectiveFrom: companyEffectiveFrom,
          effectiveTo: companyEffectiveTo.trim() || null,
          reason: companyReason.trim(),
          replaceOverlapping: true,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json?.error || 'Failed to save company statutory configuration.');
      } else {
        setSuccessMsg(
          companyMode === 'global_default'
            ? 'Company switched to Global Default statutory rates.'
            : 'Company custom statutory rates saved successfully.'
        );
        setCompanyReason('');
        await loadData();
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to save company statutory configuration.');
      } finally {
        setSavingCompany(false);
      }
    };

  const handleSaveCompanyApplicability = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (!appSelectedClientId) {
      setError('Please select a company.');
      return;
    }
    if (!appReason.trim()) {
      setError('Audit reason is required when updating company applicability defaults.');
      return;
    }
    setSavingApp(true);
    try {
      const toFlag = (v: 'unconfigured' | 'yes' | 'no') => (v === 'yes' ? 1 : v === 'no' ? 0 : null);
      const res = await fetch('/api/v1/payroll/applicability-defaults', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: appSelectedClientId,
          defaultPfApplicable: toFlag(appPfDefault),
          defaultEsiApplicable: toFlag(appEsiDefault),
          reason: appReason.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json?.error || 'Failed to update company applicability defaults.');
      } else {
        setSuccessMsg('Company PF & ESI applicability defaults updated successfully.');
        setAppReason('');
        await loadData();
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to update company applicability defaults.');
    } finally {
      setSavingApp(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Statutory Payroll Configuration"
        description="Manage global Employee PF and Employee ESI defaults and optional company-specific effective-dated overrides. Employer PF and ESI remain 0%."
        actions={
          <Button type="button" variant="outline" size="sm" onClick={loadData} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        }
      />

      {error && (
        <div className="p-3 rounded-lg border text-xs flex items-center gap-2 bg-red-50 border-red-200 text-red-800">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-3 rounded-lg border text-xs flex items-center gap-2 bg-emerald-50 border-emerald-200 text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* 1. Global Defaults */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#14263F]" />
            <CardTitle className="text-base">Global Defaults (Employee PF &amp; Employee ESI)</CardTitle>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs">
              {effectiveStat ? `Active Policy (v${effectiveStat.version})` : 'Active (Built-in Default)'}
            </Badge>
            {canEdit && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditingGlobal((v) => !v)}
              >
                <Pencil className="w-3.5 h-3.5 mr-1.5" />
                {editingGlobal ? 'Cancel' : 'Edit Global Defaults'}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <div className="p-3 rounded border bg-slate-50">
              <div className="text-slate-500">Global Employee PF</div>
              <div className="text-sm font-bold text-slate-900 mt-0.5">{activePfPercent}%</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Base: MIN(Basic + DA, ₹25,000)</div>
            </div>
            <div className="p-3 rounded border bg-slate-50">
              <div className="text-slate-500">PF Wage Ceiling</div>
              <div className="text-sm font-bold text-slate-900 mt-0.5">₹25,000 / mo</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Applied when PF = Yes</div>
            </div>
            <div className="p-3 rounded border bg-slate-50">
              <div className="text-slate-500">Global Employee ESI</div>
              <div className="text-sm font-bold text-slate-900 mt-0.5">{activeEsiPercent}%</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Base: Total Earnings</div>
            </div>
            <div className="p-3 rounded border bg-slate-50">
              <div className="text-slate-500">ESI Eligibility Limit</div>
              <div className="text-sm font-bold text-slate-900 mt-0.5">
                ₹{activeEsiLimit.toLocaleString('en-IN')} / mo
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">Actual Gross ≤ limit</div>
            </div>
            <div className="p-3 rounded border bg-slate-50">
              <div className="text-slate-500">Employer PF &amp; ESI</div>
              <div className="text-sm font-bold text-slate-900 mt-0.5">0%</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Employee-side deductions only</div>
            </div>
          </div>

          {editingGlobal && canEdit && (
            <form onSubmit={handleSaveGlobal} className="p-4 rounded-lg border bg-slate-50/70 space-y-4">
              <div className="text-xs font-semibold text-slate-800">
                Create New Effective-Dated Global Statutory Policy
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Policy Name</Label>
                  <Input
                    value={globalName}
                    onChange={(e) => setGlobalName(e.target.value)}
                    className="h-8 text-xs bg-white"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Employee PF (%)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    value={globalPfPercent}
                    onChange={(e) => setGlobalPfPercent(e.target.value)}
                    className="h-8 text-xs bg-white"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Employee ESI (%)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    value={globalEsiPercent}
                    onChange={(e) => setGlobalEsiPercent(e.target.value)}
                    className="h-8 text-xs bg-white"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">PF Wage Ceiling (₹)</Label>
                  <Input
                    type="number"
                    step="1"
                    min="0"
                    value={globalPfCeiling}
                    onChange={(e) => setGlobalPfCeiling(e.target.value)}
                    className="h-8 text-xs bg-white"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">ESI Gross Limit (₹)</Label>
                  <Input
                    type="number"
                    step="1"
                    min="0"
                    value={globalEsiLimit}
                    onChange={(e) => setGlobalEsiLimit(e.target.value)}
                    className="h-8 text-xs bg-white"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Effective From *</Label>
                  <Input
                    type="date"
                    value={globalEffectiveFrom}
                    onChange={(e) => setGlobalEffectiveFrom(e.target.value)}
                    className="h-8 text-xs bg-white"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Effective To (Optional)</Label>
                  <Input
                    type="date"
                    value={globalEffectiveTo}
                    onChange={(e) => setGlobalEffectiveTo(e.target.value)}
                    className="h-8 text-xs bg-white"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-xs">Audit Reason *</Label>
                  <Input
                    value={globalReason}
                    onChange={(e) => setGlobalReason(e.target.value)}
                    placeholder="Reason for updating global statutory rates"
                    className="h-8 text-xs bg-white"
                    required
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button type="submit" size="sm" disabled={savingGlobal}>
                  <Save className="w-3.5 h-3.5 mr-1.5" />
                  {savingGlobal ? 'Saving...' : 'Save Global Defaults'}
                </Button>
              </div>
            </form>
          )}

          {statHistory.length > 0 && (
            <div className="overflow-x-auto border rounded-md">
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50 text-xs">
                    <TableHead>Ver</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Effective Range</TableHead>
                    <TableHead>Employee PF %</TableHead>
                    <TableHead>Employee ESI %</TableHead>
                    <TableHead>ESI Eligibility Limit</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {statHistory.map((row) => (
                    <TableRow key={row.id} className="text-xs">
                      <TableCell className="font-mono">v{row.version}</TableCell>
                      <TableCell className="font-medium">{row.name}</TableCell>
                      <TableCell>
                        {row.effective_from} → {row.effective_to || 'Open'}
                      </TableCell>
                      <TableCell>{row.pf_employee_percent}%</TableCell>
                      <TableCell>{row.esi_employee_percent}%</TableCell>
                      <TableCell>₹{(row.esi_wage_limit_paise / 100).toLocaleString('en-IN')}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[11px]">
                          {row.status}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 2. Company-wise Overrides */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#14263F]" />
            <CardTitle className="text-base">Company-wise Statutory Overrides</CardTitle>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Companies set to <strong>Use Global Default</strong> automatically inherit the active global Employee PF ({activePfPercent}%) and Employee ESI ({activeEsiPercent}%) rates. Select <strong>Custom Rates</strong> only for companies that require an exception.
          </p>
        </CardHeader>
        <CardContent className="space-y-5">
          {companyItems.length > 0 && (
            <form onSubmit={handleSaveCompanyOverride} className="p-4 rounded-lg border bg-slate-50/70 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <Label className="text-xs">Select Company</Label>
                  <select
                    value={selectedClientId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedClientId(nextId);
                      syncCompanySelection(nextId, companyItems, activePfPercent, activeEsiPercent);
                    }}
                    className="w-full h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                  >
                    {companyItems.map((c) => (
                      <option key={c.clientId} value={c.clientId}>
                        {c.clientCode} — {c.clientName} ({c.mode === 'custom_rates' ? 'Custom' : 'Global Default'})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Statutory Rate Mode</Label>
                  <div className="flex gap-2 h-9">
                    <Button
                      type="button"
                      size="sm"
                      variant={companyMode === 'global_default' ? 'default' : 'outline'}
                      className="flex-1 text-xs"
                      onClick={() => setCompanyMode('global_default')}
                    >
                      Use Global Default
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={companyMode === 'custom_rates' ? 'default' : 'outline'}
                      className="flex-1 text-xs"
                      onClick={() => setCompanyMode('custom_rates')}
                    >
                      Custom Rates
                    </Button>
                  </div>
                </div>
              </div>

              {companyMode === 'custom_rates' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                  <div className="p-3 rounded border bg-white space-y-2">
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useCustomPf}
                        onChange={(e) => setUseCustomPf(e.target.checked)}
                      />
                      Custom Employee PF %
                    </label>
                    {useCustomPf ? (
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        value={companyPfPercent}
                        onChange={(e) => setCompanyPfPercent(e.target.value)}
                        className="h-8 text-xs"
                        required
                      />
                    ) : (
                      <div className="text-[11px] text-slate-500">
                        Inherits Global Default ({activePfPercent}%)
                      </div>
                    )}
                  </div>

                  <div className="p-3 rounded border bg-white space-y-2">
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useCustomEsi}
                        onChange={(e) => setUseCustomEsi(e.target.checked)}
                      />
                      Custom Employee ESI %
                    </label>
                    {useCustomEsi ? (
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        value={companyEsiPercent}
                        onChange={(e) => setCompanyEsiPercent(e.target.value)}
                        className="h-8 text-xs"
                        required
                      />
                    ) : (
                      <div className="text-[11px] text-slate-500">
                        Inherits Global Default ({activeEsiPercent}%)
                      </div>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs">Effective From *</Label>
                    <Input
                      type="date"
                      value={companyEffectiveFrom}
                      onChange={(e) => setCompanyEffectiveFrom(e.target.value)}
                      className="h-8 text-xs bg-white"
                      required
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs">Effective To (Optional)</Label>
                    <Input
                      type="date"
                      value={companyEffectiveTo}
                      onChange={(e) => setCompanyEffectiveTo(e.target.value)}
                      className="h-8 text-xs bg-white"
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-3 items-end">
                <div className="flex-1 space-y-1 w-full">
                  <Label className="text-xs">Audit Reason *</Label>
                  <Input
                    value={companyReason}
                    onChange={(e) => setCompanyReason(e.target.value)}
                    placeholder={
                      companyMode === 'global_default'
                        ? 'Reason for reverting company to Global Default'
                        : 'Reason for custom company statutory rate override'
                    }
                    className="h-8 text-xs bg-white"
                    required
                  />
                </div>
                {canEdit && (
                  <Button type="submit" size="sm" disabled={savingCompany}>
                    <Save className="w-3.5 h-3.5 mr-1.5" />
                    {savingCompany
                      ? 'Saving...'
                      : companyMode === 'global_default'
                      ? 'Apply Global Default'
                      : 'Save Custom Rates'}
                  </Button>
                )}
              </div>
            </form>
          )}

          {companyItems.length > 0 && (
            <div className="overflow-x-auto border rounded-md">
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50 text-xs">
                    <TableHead>Code</TableHead>
                    <TableHead>Company</TableHead>
                    <TableHead>Rate Mode</TableHead>
                    <TableHead>Effective PF %</TableHead>
                    <TableHead>Effective ESI %</TableHead>
                    <TableHead>Effective Range</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {companyItems.map((item) => (
                    <TableRow key={item.clientId} className="text-xs">
                      <TableCell className="font-mono">{item.clientCode}</TableCell>
                      <TableCell className="font-medium">{item.clientName}</TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={
                            item.mode === 'custom_rates'
                              ? 'bg-amber-50 text-amber-800 border-amber-200 text-[11px]'
                              : 'bg-slate-100 text-slate-700 border-slate-200 text-[11px]'
                          }
                        >
                          {item.mode === 'custom_rates' ? 'Custom Rates' : 'Global Default'}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {item.resolvedPfPercent}%{' '}
                        {item.hasCustomPf && (
                          <span className="text-[10px] text-amber-700">(Custom)</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {item.resolvedEsiPercent}%{' '}
                        {item.hasCustomEsi && (
                          <span className="text-[10px] text-amber-700">(Custom)</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {item.config
                          ? `${item.config.effective_from} → ${item.config.effective_to || 'Open'}`
                          : 'Inherited'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 3. Employee PF & ESI Applicability Defaults */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#14263F]" />
              <CardTitle className="text-base">Employee PF &amp; ESI Applicability Defaults</CardTitle>
            </div>
            {!appSchemaReady && (
              <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 text-[11px]">
                Migration 023 Pending
              </Badge>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Configure company-level default eligibility (<strong>Yes</strong> / <strong>No</strong> / <strong>Not Configured</strong>) for employees set to <em>Inherit Company Default</em>. Independent from statutory percentage rates above.
          </p>
        </CardHeader>
        <CardContent className="space-y-5">
          {appItems.length > 0 && (
            <form onSubmit={handleSaveCompanyApplicability} className="p-4 rounded-lg border bg-slate-50/70 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <Label className="text-xs">Select Company</Label>
                  <select
                    value={appSelectedClientId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setAppSelectedClientId(nextId);
                      syncApplicabilitySelection(nextId, appItems);
                    }}
                    className="w-full h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                  >
                    {appItems.map((c) => (
                      <option key={c.clientId} value={c.clientId}>
                        {c.clientCode} — {c.clientName}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Default PF Applicable</Label>
                  <select
                    value={appPfDefault}
                    onChange={(e) => setAppPfDefault(e.target.value as any)}
                    className="w-full h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                  >
                    <option value="unconfigured">Not Configured</option>
                    <option value="yes">Yes (Default Applicable)</option>
                    <option value="no">No (Default Not Applicable)</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Default ESI Applicable</Label>
                  <select
                    value={appEsiDefault}
                    onChange={(e) => setAppEsiDefault(e.target.value as any)}
                    className="w-full h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
                  >
                    <option value="unconfigured">Not Configured</option>
                    <option value="yes">Yes (Default Applicable)</option>
                    <option value="no">No (Default Not Applicable)</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 items-end">
                <div className="flex-1 space-y-1 w-full">
                  <Label className="text-xs">Audit Reason *</Label>
                  <Input
                    value={appReason}
                    onChange={(e) => setAppReason(e.target.value)}
                    placeholder="Reason for updating company PF / ESI applicability defaults"
                    className="h-8 text-xs bg-white"
                    required
                  />
                </div>
                {canEdit && (
                  <Button type="submit" size="sm" disabled={savingApp || !appSchemaReady}>
                    <Save className="w-3.5 h-3.5 mr-1.5" />
                    {savingApp ? 'Saving...' : 'Save Company Defaults'}
                  </Button>
                )}
              </div>
            </form>
          )}

          {appItems.length > 0 && (
            <div className="overflow-x-auto border rounded-md max-h-[340px] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50 text-xs">
                    <TableHead>Code</TableHead>
                    <TableHead>Company</TableHead>
                    <TableHead>Default PF Applicable</TableHead>
                    <TableHead>Default ESI Applicable</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {appItems.map((item) => (
                    <TableRow key={item.clientId} className="text-xs">
                      <TableCell className="font-mono">{item.clientCode}</TableCell>
                      <TableCell className="font-medium">{item.clientName}</TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={
                            item.defaultPfApplicable === 1
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 text-[11px]'
                              : item.defaultPfApplicable === 0
                              ? 'bg-slate-100 text-slate-700 border-slate-200 text-[11px]'
                              : 'bg-amber-50 text-amber-800 border-amber-200 text-[11px]'
                          }
                        >
                          {item.defaultPfApplicable === 1
                            ? 'Yes'
                            : item.defaultPfApplicable === 0
                            ? 'No'
                            : 'Not Configured'}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={
                            item.defaultEsiApplicable === 1
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 text-[11px]'
                              : item.defaultEsiApplicable === 0
                              ? 'bg-slate-100 text-slate-700 border-slate-200 text-[11px]'
                              : 'bg-amber-50 text-amber-800 border-amber-200 text-[11px]'
                          }
                        >
                          {item.defaultEsiApplicable === 1
                            ? 'Yes'
                            : item.defaultEsiApplicable === 0
                            ? 'No'
                            : 'Not Configured'}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Section 5: Dedicated Professional Tax (PT) Configuration */}
      <Card>
        <CardHeader className="pb-3 flex flex-row items-center justify-between gap-4 flex-wrap">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#14263F]" />
              Professional Tax (PT) Configuration
            </CardTitle>
            <p className="text-xs text-slate-500 mt-1">
              Separate employee-side PT slabs calculated on Total Earnings. Company overrides take precedence over Global PT policy.
            </p>
          </div>
          <Badge variant="outline" className="text-xs">
            {ptGlobalEffective
              ? `Global Active: ${ptGlobalEffective.name} (v${ptGlobalEffective.version})`
              : ptSchemaReady
              ? 'No Active Global PT Policy'
              : 'Migration 026 Pending'}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-4">
          {!ptSchemaReady && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
              Professional Tax table (<code>payroll_pt_configs</code>) is pending Migration 026. Preview and slab editing are available; saving requires applying Migration 026.
            </div>
          )}

          {/* Scope Switcher: Global vs Company Override */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div>
              <Label className="text-xs font-semibold">Configuration Scope</Label>
              <select
                className="mt-1 w-full h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs"
                value={ptScopeMode}
                onChange={(e) => {
                  const next = e.target.value as 'all' | 'company';
                  setPtScopeMode(next);
                  if (next === 'company' && ptSelectedClientId) {
                    const found = ptCompanies.find((c) => c.clientId === ptSelectedClientId);
                    if (found) {
                      setPtCompanyMode(found.mode);
                      setPtPolicyName(found.effectiveConfig?.name || `${found.clientCode} PT Policy`);
                    }
                  } else {
                    setPtPolicyName(ptGlobalEffective?.name || 'Global PT Policy');
                  }
                }}
              >
                <option value="all">Global PT Configuration (Default)</option>
                <option value="company">Company-Wise PT Override</option>
              </select>
            </div>

            {ptScopeMode === 'company' && (
              <>
                <div>
                  <Label className="text-xs font-semibold">Select Company</Label>
                  <select
                    className="mt-1 w-full h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs"
                    value={ptSelectedClientId}
                    onChange={(e) => {
                      const cid = e.target.value;
                      setPtSelectedClientId(cid);
                      const found = ptCompanies.find((c) => c.clientId === cid);
                      if (found) {
                        setPtCompanyMode(found.mode);
                        setPtPolicyName(found.effectiveConfig?.name || `${found.clientCode} PT Policy`);
                        if (found.resolvedSlabs.length > 0) {
                          setPtSlabs(
                            found.resolvedSlabs.map((s) => ({
                              minInr: String(s.minPaise / 100),
                              maxInr: s.maxPaise === null ? '' : String(s.maxPaise / 100),
                              amountInr: String(s.amountPaise / 100),
                            }))
                          );
                        }
                      }
                    }}
                  >
                    {ptCompanies.map((c) => (
                      <option key={c.clientId} value={c.clientId}>
                        {c.clientCode} — {c.clientName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label className="text-xs font-semibold">Company PT Mode</Label>
                  <select
                    className="mt-1 w-full h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs"
                    value={ptCompanyMode}
                    onChange={(e) => setPtCompanyMode(e.target.value as 'global_default' | 'custom_rates')}
                  >
                    <option value="global_default">Use Global Default</option>
                    <option value="custom_rates">Custom PT Slabs</option>
                  </select>
                </div>
              </>
            )}
          </div>

          {/* Policy Metadata + Slabs */}
          {(ptScopeMode === 'all' || ptCompanyMode === 'custom_rates') && (
            <div className="space-y-3 border border-slate-200 rounded-lg p-3.5 bg-white">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <Label className="text-xs">Policy Name</Label>
                  <Input
                    className="mt-1 h-8 text-xs"
                    value={ptPolicyName}
                    onChange={(e) => setPtPolicyName(e.target.value)}
                  />
                </div>
                <div>
                  <Label className="text-xs">Effective From</Label>
                  <Input
                    type="date"
                    className="mt-1 h-8 text-xs"
                    value={ptEffectiveFrom}
                    onChange={(e) => setPtEffectiveFrom(e.target.value)}
                  />
                </div>
                <div>
                  <Label className="text-xs">Effective To (Optional)</Label>
                  <Input
                    type="date"
                    className="mt-1 h-8 text-xs"
                    value={ptEffectiveTo}
                    onChange={(e) => setPtEffectiveTo(e.target.value)}
                  />
                </div>
                <div>
                  <Label className="text-xs">Audit Reason (Required)</Label>
                  <Input
                    className="mt-1 h-8 text-xs"
                    placeholder="e.g. Updated PT slabs per paysheet"
                    value={ptReason}
                    onChange={(e) => setPtReason(e.target.value)}
                  />
                </div>
              </div>

              {/* Editable Slabs Table */}
              <div className="border rounded-lg overflow-hidden border-slate-200">
                <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    Total Earnings PT Slabs (Non-Overlapping)
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs gap-1"
                    onClick={() =>
                      setPtSlabs((prev) => [
                        ...prev,
                        { minInr: '0', maxInr: '', amountInr: '0' },
                      ])
                    }
                  >
                    <Plus className="h-3 w-3" /> Add Slab
                  </Button>
                </div>
                <Table>
                  <TableHeader>
                    <TableRow className="text-xs">
                      <TableHead>Min Total Earnings (₹)</TableHead>
                      <TableHead>Max Total Earnings (₹, blank = Above)</TableHead>
                      <TableHead>PT Deduction (₹)</TableHead>
                      <TableHead className="w-12" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {ptSlabs.map((slab, idx) => (
                      <TableRow key={idx} className="text-xs">
                        <TableCell>
                          <Input
                            type="number"
                            step="0.01"
                            className="h-8 text-xs font-mono"
                            value={slab.minInr}
                            onChange={(e) =>
                              setPtSlabs((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, minInr: e.target.value } : r))
                              )
                            }
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            step="0.01"
                            placeholder="No upper limit"
                            className="h-8 text-xs font-mono"
                            value={slab.maxInr}
                            onChange={(e) =>
                              setPtSlabs((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, maxInr: e.target.value } : r))
                              )
                            }
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            step="1"
                            className="h-8 text-xs font-mono font-bold"
                            value={slab.amountInr}
                            onChange={(e) =>
                              setPtSlabs((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, amountInr: e.target.value } : r))
                              )
                            }
                          />
                        </TableCell>
                        <TableCell>
                          {ptSlabs.length > 1 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 w-7 p-0 text-slate-400 hover:text-rose-600"
                              onClick={() => setPtSlabs((prev) => prev.filter((_, i) => i !== idx))}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Live PT Formula Preview */}
              <div className="p-3 rounded-lg bg-[#14263F] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Label className="text-xs text-slate-200 whitespace-nowrap">Preview Total Earnings (₹):</Label>
                  <Input
                    type="number"
                    className="h-8 w-32 bg-white text-slate-900 font-mono text-xs font-bold"
                    value={ptPreviewSalary}
                    onChange={(e) => setPtPreviewSalary(e.target.value)}
                  />
                </div>
                <div className="text-xs">
                  Calculated PT:{' '}
                  <span className="text-base font-black font-mono text-[#C5A46D]">
                    ₹{(() => {
                      const valPaise = Math.round((Number(ptPreviewSalary) || 0) * 100);
                      for (const s of ptSlabs) {
                        const minP = Math.round((Number(s.minInr) || 0) * 100);
                        const maxP = s.maxInr.trim() === '' ? null : Math.round((Number(s.maxInr) || 0) * 100);
                        if (valPaise >= minP && (maxP === null || valPaise <= maxP)) {
                          return Number(s.amountInr) || 0;
                        }
                      }
                      return 0;
                    })()}
                  </span>
                </div>
              </div>

              {/* Save Draft / Activate Actions */}
              {canEdit && (
                <div className="flex items-center justify-end gap-2">
                  {(['draft', 'active'] as const).map((targetStatus) => (
                    <Button
                      key={targetStatus}
                      type="button"
                      size="sm"
                      variant={targetStatus === 'draft' ? 'outline' : 'default'}
                      disabled={savingPt || !ptSchemaReady}
                      className={targetStatus === 'active' ? 'bg-[#14263F] text-white' : ''}
                      onClick={async () => {
                        setError(null);
                        setSuccessMsg(null);
                        if (!ptReason.trim()) {
                          setError('Audit reason is required for PT configuration changes.');
                          return;
                        }
                        setSavingPt(true);
                        try {
                          const slabsPayload = ptSlabs.map((s) => ({
                            minPaise: Math.round((Number(s.minInr) || 0) * 100),
                            maxPaise: s.maxInr.trim() === '' ? null : Math.round((Number(s.maxInr) || 0) * 100),
                            amountPaise: Math.round((Number(s.amountInr) || 0) * 100),
                          }));
                          const res = await fetch('/api/v1/payroll/pt-config', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              clientScope: ptScopeMode,
                              clientId: ptScopeMode === 'company' ? ptSelectedClientId : null,
                              name: ptPolicyName,
                              slabs: slabsPayload,
                              effectiveFrom: ptEffectiveFrom,
                              effectiveTo: ptEffectiveTo || null,
                              status: targetStatus,
                              reason: ptReason.trim(),
                              autoClosePrevious: true,
                            }),
                          });
                          const json = await res.json();
                          if (!res.ok || !json.ok) {
                            setError(json.error || 'Failed to save PT configuration.');
                          } else {
                            setSuccessMsg(
                              targetStatus === 'draft'
                                ? 'PT configuration saved as Draft.'
                                : 'PT configuration activated.'
                            );
                            setPtReason('');
                            await loadData();
                          }
                        } catch (err: any) {
                          setError(err?.message || 'Error saving PT configuration.');
                        } finally {
                          setSavingPt(false);
                        }
                      }}
                    >
                      <Save className="h-3.5 w-3.5 mr-1.5" />
                      {targetStatus === 'draft' ? 'Save Draft' : 'Activate PT Policy'}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Company PT Status Overview Table */}
          {ptCompanies.length > 0 && (
            <div className="border rounded-lg overflow-hidden border-slate-200">
              <Table>
                <TableHeader>
                  <TableRow className="text-xs bg-slate-50">
                    <TableHead>Code</TableHead>
                    <TableHead>Company</TableHead>
                    <TableHead>PT Policy Source</TableHead>
                    <TableHead>Active Version</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ptCompanies.map((c) => (
                    <TableRow key={c.clientId} className="text-xs">
                      <TableCell className="font-mono">{c.clientCode}</TableCell>
                      <TableCell className="font-medium">{c.clientName}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[11px]">
                          {c.resolvedSource === 'company'
                            ? 'Company Custom'
                            : c.resolvedSource === 'global'
                            ? 'Global Default'
                            : 'None'}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono">
                        {c.effectiveConfig ? `v${c.effectiveConfig.version} (${c.effectiveConfig.status})` : '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
