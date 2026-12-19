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
      const [statRes, compRes, appRes, meRes] = await Promise.all([
        fetch('/api/v1/payroll/statutory-config'),
        fetch('/api/v1/payroll/config?summary=true'),
        fetch('/api/v1/payroll/applicability-defaults'),
        fetch('/api/v1/auth/me'),
      ]);

      const statJson = await statRes.json();
      const compJson = await compRes.json();
      const appJson = appRes.ok ? await appRes.json().catch(() => null) : null;
      const meJson = meRes.ok ? await meRes.json() : null;

      const role = meJson?.user?.role || '';
      setCanEdit(role === 'superAdmin' || role === 'payrollFinance');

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
    </div>
  );
}
