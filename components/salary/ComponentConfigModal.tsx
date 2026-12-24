'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import type { SalaryComponentDefinition, ComponentInputMethod } from '@/lib/types/domain';
import {
  Sliders,
  AlertCircle,
  Sparkles,
  CheckCircle2,
  Calculator,
  Check,
  ShieldCheck,
} from 'lucide-react';
import { FormulaBuilderSection } from './FormulaBuilderSection';
import {
  BonusConfig,
  validateFormula,
} from '@/lib/salary/formulaEngine';

interface ComponentConfigModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  componentDef: SalaryComponentDefinition | null;
  allComponents?: SalaryComponentDefinition[];
  clients?: Array<{ id: string; name: string; clientCode?: string }>;
  initialClientScope?: string;
  selectedMonth?: string;
  userRole?: string;
  onSaved: (savedScope?: string) => void;
}

const DEFAULT_BONUS_CONFIG: BonusConfig = {
  percentageRate: 8.33,
  wageBase: 'earned_basic_da',
  eligibilityConditions: [
    { id: 'cond_1', field: 'payable_days', operator: '>=', value: 1 },
  ],
  wageCeilingPaise: null,
  roundingRule: 'nearest',
  allowOverride: true,
};

export function ComponentConfigModal({
  open,
  onOpenChange,
  componentDef,
  allComponents = [],
  clients = [],
  initialClientScope = 'all',
  selectedMonth,
  userRole,
  onSaved,
}: ComponentConfigModalProps) {
  const [inputMethod, setInputMethod] = useState<ComponentInputMethod>('fixed_master');
  const [isOverridable, setIsOverridable] = useState<boolean>(false);
  const [description, setDescription] = useState<string>('');
  const [formulaName, setFormulaName] = useState<string>('');
  const [formulaText, setFormulaText] = useState<string>('');
  const [bonusConfig, setBonusConfig] = useState<BonusConfig>(DEFAULT_BONUS_CONFIG);
  const [roundingRule, setRoundingRule] = useState<'nearest' | 'up' | 'down' | 'none' | '2dp'>('nearest');
  const [rateMultiplier, setRateMultiplier] = useState<number>(100);
  const [clientScope, setClientScope] = useState<string>('all');
  const [effectiveFrom, setEffectiveFrom] = useState<string>('2026-01-01');
  const [effectiveTo, setEffectiveTo] = useState<string>('');
  const [isActivePolicy, setIsActivePolicy] = useState<boolean>(true);
  const [changeReason, setChangeReason] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmActivateOpen, setConfirmActivateOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Dedicated state for simplified Statutory Bonus (8.33%) configuration
  const isStatutoryBonus = componentDef?.code === 'statutory_bonus';
  const isAttendanceBonus = componentDef?.code === 'attendance_bonus';
  const [bonusEarnedBasic, setBonusEarnedBasic] = useState<boolean>(true);
  const [bonusEarnedDa, setBonusEarnedDa] = useState<boolean>(true);
  const [bonusPercentage, setBonusPercentage] = useState<number>(8.33);

  // Dedicated state for simplified Attendance Bonus slab configuration
  const [attTier1Days, setAttTier1Days] = useState<number>(27);
  const [attTier1Amount, setAttTier1Amount] = useState<number>(750);
  const [attTier2Days, setAttTier2Days] = useState<number>(26);
  const [attTier2Amount, setAttTier2Amount] = useState<number>(500);
  const [attTier3Amount, setAttTier3Amount] = useState<number>(0);

  const bonusFormulaSummary = useMemo(() => {
    const parts: string[] = [];
    if (bonusEarnedBasic) parts.push('Earned Basic');
    if (bonusEarnedDa) parts.push('Earned DA');
    const base = parts.length === 2 ? `(${parts.join(' + ')})` : parts.length === 1 ? parts[0] : '0';
    return `${base} × ${bonusPercentage}%`;
  }, [bonusEarnedBasic, bonusEarnedDa, bonusPercentage]);

  useEffect(() => {
    if (componentDef && open) {
      setInputMethod(componentDef.inputMethod);
      setIsOverridable(componentDef.isOverridable);
      setDescription(componentDef.description || '');
      setClientScope(initialClientScope || componentDef.clientScope || 'all');
      setEffectiveFrom(componentDef.effectiveFrom || '2026-01-01');
      setEffectiveTo(componentDef.effectiveTo || '');
      setIsActivePolicy(componentDef.isActive !== false);
      setError(null);
      setChangeReason('');
      setConfirmActivateOpen(false);

      // Initialize formula configuration
      const existingDef = componentDef.formulaDefinition;
      setFormulaName(
        existingDef?.formulaName ||
          (componentDef.code === 'statutory_bonus'
            ? 'Statutory Bonus (8.33%)'
            : componentDef.code === 'incentive'
            ? 'Incentive Earnings Formula'
            : componentDef.code === 'rate_per_day'
            ? 'Rate Per Day Formula'
            : componentDef.code === 'incentive_rate_per_hour'
            ? 'Incentive Rate Per Hour Formula'
            : componentDef.code === 'basic'
            ? 'Earned Basic Formula'
            : componentDef.code === 'da'
            ? 'Earned DA Formula'
            : componentDef.code === 'el_wages'
            ? 'Earned EL Wages Formula'
            : `${componentDef.name} Formula`)
      );

      // Default formula expressions if none currently assigned
      const defaultExpression =
        componentDef.formulaText ||
        (componentDef.code === 'statutory_bonus'
          ? 'ROUND(wage_base * (percentage_rate / 100), 0)'
          : componentDef.code === 'incentive'
          ? 'ROUND(incentive_rate_per_hour * incentive_hours, 0)'
          : componentDef.code === 'attendance_bonus'
          ? 'IF(payable_days >= working_days AND working_days > 0, 500, 0)'
          : componentDef.code === 'rate_per_day'
          ? 'ROUND(total_actual / scheduled_working_days, 0)'
          : componentDef.code === 'incentive_rate_per_hour'
          ? 'ROUND(basic_plus_da / scheduled_working_days / 8, 0)'
          : componentDef.code === 'basic'
          ? 'ROUND((actual_basic / scheduled_working_days) * payable_days, 0)'
          : componentDef.code === 'da'
          ? 'ROUND((actual_da / scheduled_working_days) * payable_days, 0)'
          : componentDef.code === 'el_wages'
          ? 'ROUND((actual_el_wages / scheduled_working_days) * payable_days, 0)'
          : componentDef.code === 'hra'
          ? 'ROUND((actual_hra / scheduled_working_days) * payable_days, 0)'
          : componentDef.code === 'other_allowance'
          ? 'ROUND((actual_other_allowance / scheduled_working_days) * payable_days, 0)'
          : componentDef.code === 'conveyance'
          ? 'ROUND((actual_conveyance / 30) * payable_days, 0)'
          : 'actual_basic + actual_da');

      setFormulaText(defaultExpression);

      if (existingDef?.bonusConfig) {
        setBonusConfig(existingDef.bonusConfig);
        setBonusPercentage(existingDef.bonusConfig.percentageRate ?? 8.33);
        if (existingDef.bonusConfig.wageBase === 'earned_basic') {
          setBonusEarnedBasic(true);
          setBonusEarnedDa(false);
        } else if (
          existingDef.bonusConfig.wageBase === 'custom' &&
          existingDef.bonusConfig.customWageBaseFormula?.includes('earned_da') &&
          !existingDef.bonusConfig.customWageBaseFormula?.includes('earned_basic')
        ) {
          setBonusEarnedBasic(false);
          setBonusEarnedDa(true);
        } else {
          setBonusEarnedBasic(true);
          setBonusEarnedDa(true);
        }
      } else {
        setBonusConfig(DEFAULT_BONUS_CONFIG);
        setBonusPercentage(8.33);
        setBonusEarnedBasic(true);
        setBonusEarnedDa(true);
      }

      setRoundingRule((existingDef?.bonusConfig?.roundingRule || existingDef?.roundingRule || 'nearest') as any);
      setRateMultiplier(existingDef?.rateMultiplier || 100);

      if (componentDef.code === 'attendance_bonus') {
        const srcExpr = componentDef.formulaText || '';
        const slabMatch = srcExpr.match(
          /IF\(\s*payable_days\s*>=\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*IF\(\s*payable_days\s*(?:==|>=)\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\)\s*\)/i
        );
        if (slabMatch) {
          setAttTier1Days(Number(slabMatch[1]));
          setAttTier1Amount(Number(slabMatch[2]));
          setAttTier2Days(Number(slabMatch[3]));
          setAttTier2Amount(Number(slabMatch[4]));
          setAttTier3Amount(Number(slabMatch[5]));
        } else {
          setAttTier1Days(27);
          setAttTier1Amount(750);
          setAttTier2Days(26);
          setAttTier2Amount(500);
          setAttTier3Amount(0);
        }
      }
    }
  }, [componentDef, open, initialClientScope]);

  if (!componentDef) return null;

  const isFormulaBased =
    inputMethod === 'formula' ||
    (componentDef.code === 'attendance_bonus' && inputMethod === 'attendance');

  const submitConfiguration = async (saveMode: 'draft' | 'activate') => {
    try {
      setSubmitting(true);
      setError(null);

      let formulaPayload: any = undefined;

      // Backend validation and packaging if formula-based
      if (isFormulaBased) {
        if (!formulaText.trim()) {
          throw new Error('Formula expression cannot be empty for Formula Based components.');
        }

        const validation = validateFormula(formulaText, componentDef.code);
        if (!validation.isValid) {
          throw new Error(validation.error || 'Invalid formula definition syntax.');
        }

        formulaPayload = {
          formulaName: formulaName.trim() || `${componentDef.name} Formula`,
          formulaText: formulaText.trim(),
          description: description.trim(),
          variables: validation.variables,
          bonusConfig:
            componentDef.code === 'statutory_bonus'
              ? { ...bonusConfig, roundingRule }
              : undefined,
          roundingRule,
          rateMultiplier,
          clientScope,
          effectiveFrom,
          effectiveTo: effectiveTo.trim() || undefined,
        };
      }

      const res = await fetch('/api/v1/salary/components', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: componentDef.code,
          inputMethod: isFormulaBased ? 'formula' : inputMethod,
          isOverridable,
          description: description.trim() || undefined,
          formulaText: isFormulaBased ? formulaText.trim() : undefined,
          formulaDefinition: isFormulaBased ? formulaPayload : undefined,
          clientScope,
          effectiveFrom,
          effectiveTo: effectiveTo.trim() || undefined,
          changeReason: changeReason.trim() || undefined,
          saveMode,
          isActive: isActivePolicy,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Failed to update component configuration');
      }

      onSaved(clientScope);
      onOpenChange(false);
    } catch (err: any) {
      setError(err?.message || 'Error updating component');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={`transition-all duration-200 ${
          isFormulaBased
            ? 'max-w-5xl w-[95vw] max-h-[92vh]'
            : 'max-w-2xl w-[95vw] max-h-[92vh]'
        } flex flex-col p-0 overflow-hidden rounded-2xl bg-white border border-slate-200 shadow-xl`}
      >
        <DialogHeader className="border-b px-6 py-4 border-slate-100 shrink-0">
          <DialogTitle className="text-base font-bold flex items-center justify-between" style={{ color: '#14263F' }}>
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-[#14263F]/10 text-[#14263F]">
                {isStatutoryBonus ? (
                  <Sparkles className="h-4 w-4 text-[#C5A46D]" />
                ) : (
                  <Sliders className="h-4 w-4 text-[#C5A46D]" />
                )}
              </div>
              <span>
                {isStatutoryBonus ? 'Statutory Bonus (8.33%) Configuration' : `Configure: ${componentDef.name}`}
              </span>
            </div>
            <Badge variant="outline" className="font-mono text-xs font-semibold bg-slate-50">
              {componentDef.code}
            </Badge>
          </DialogTitle>
        </DialogHeader>

        {error && (
          <div className="mx-6 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2 mt-2 shrink-0">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            <span className="font-medium">{error}</span>
          </div>
        )}

        <form onSubmit={(e) => { e.preventDefault(); setConfirmActivateOpen(true); }} className="flex-1 min-h-0 flex flex-col text-xs">
          <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {false && isAttendanceBonus ? (
            /* SIMPLIFIED ATTENDANCE BONUS SLAB CONFIGURATION SCREEN */
            <div className="space-y-4">
              {/* 1. Company Scope & Effective Period */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
                <div className="font-semibold text-xs text-[#14263F]">
                  Company &amp; Effective Period
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <Label className="text-[10px] text-slate-600 font-medium block mb-1">Company Scope</Label>
                    <Select value={clientScope} onValueChange={setClientScope}>
                      <SelectTrigger className="h-8 text-xs bg-white border-slate-200">
                        <SelectValue placeholder="Global Default (All Companies)" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Global Default (All Companies)</SelectItem>
                        {clients.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.clientCode ? `${c.clientCode} — ${c.name}` : c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-[10px] text-slate-600 font-medium block mb-1">Effective From</Label>
                    <Input
                      type="date"
                      className="h-8 text-xs bg-white border-slate-200"
                      value={effectiveFrom}
                      onChange={(e) => setEffectiveFrom(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label className="text-[10px] text-slate-600 font-medium block mb-1">Effective To (Optional)</Label>
                    <Input
                      type="date"
                      className="h-8 text-xs bg-white border-slate-200"
                      value={effectiveTo}
                      onChange={(e) => setEffectiveTo(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* 2. Editable Attendance Bonus Slab Table */}
              <div className="border rounded-xl overflow-hidden border-slate-200 bg-white">
                <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="font-bold text-xs text-[#14263F]">Attendance Bonus Slab Configuration</span>
                  <span className="text-[10px] text-slate-500">Based on Payable Days</span>
                </div>
                <table className="w-full text-xs">
                  <thead className="bg-slate-50/60 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2 px-3.5 text-left font-semibold">Payable Days</th>
                      <th className="py-2 px-3.5 text-right font-semibold">Bonus Amount (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr>
                      <td className="py-2.5 px-3.5">
                        <div className="flex items-center gap-2">
                          <Input
                            type="number"
                            min={2}
                            max={31}
                            step={0.5}
                            aria-label="Tier 1 Minimum Payable Days"
                            className="h-8 w-20 text-xs font-mono font-bold text-center"
                            value={attTier1Days}
                            onChange={(e) => setAttTier1Days(Number(e.target.value) || 0)}
                          />
                          <span className="text-slate-700 font-medium">or above</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <span className="text-slate-400 font-bold">₹</span>
                          <Input
                            type="number"
                            min={0}
                            step={1}
                            aria-label="Tier 1 Bonus Amount"
                            className="h-8 w-28 text-xs font-mono font-bold text-right"
                            value={attTier1Amount}
                            onChange={(e) => setAttTier1Amount(Number(e.target.value) || 0)}
                          />
                        </div>
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3.5">
                        <div className="flex items-center gap-2">
                          <Input
                            type="number"
                            min={1}
                            max={30}
                            step={0.5}
                            aria-label="Tier 2 Payable Days"
                            className="h-8 w-20 text-xs font-mono font-bold text-center"
                            value={attTier2Days}
                            onChange={(e) => setAttTier2Days(Number(e.target.value) || 0)}
                          />
                          <span className="text-slate-500 text-[11px]">
                            {attTier1Days - attTier2Days > 1 ? `to ${attTier1Days - 1}` : 'days'}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <span className="text-slate-400 font-bold">₹</span>
                          <Input
                            type="number"
                            min={0}
                            step={1}
                            aria-label="Tier 2 Bonus Amount"
                            className="h-8 w-28 text-xs font-mono font-bold text-right"
                            value={attTier2Amount}
                            onChange={(e) => setAttTier2Amount(Number(e.target.value) || 0)}
                          />
                        </div>
                      </td>
                    </tr>
                    <tr className="bg-slate-50/40">
                      <td className="py-2.5 px-3.5 text-slate-600 font-medium">
                        <span className="font-mono font-bold text-slate-800">{Math.max(0, attTier2Days - 1)}</span> or below
                      </td>
                      <td className="py-2.5 px-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <span className="text-slate-400 font-bold">₹</span>
                          <Input
                            type="number"
                            min={0}
                            step={1}
                            aria-label="Tier 3 Bonus Amount"
                            className="h-8 w-28 text-xs font-mono font-bold text-right"
                            value={attTier3Amount}
                            onChange={(e) => setAttTier3Amount(Number(e.target.value) || 0)}
                          />
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* 3. Allow Monthly Override & Change Reason */}
              <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-white">
                <div className="space-y-0.5">
                  <Label className="text-xs font-semibold text-slate-800 block">
                    Allow Monthly Override in Tab D
                  </Label>
                  <span className="text-[10px] text-slate-400 block">
                    Authorized operators can still manually override an individual employee&apos;s bonus if needed.
                  </span>
                </div>
                <Switch checked={isOverridable} onCheckedChange={setIsOverridable} />
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-medium text-slate-700">Change Reason</Label>
                <Input
                  type="text"
                  placeholder="e.g. Updated company attendance bonus slab"
                  className="h-8 text-xs border-slate-200"
                  value={changeReason}
                  onChange={(e) => setChangeReason(e.target.value)}
                />
              </div>
            </div>
          ) : false && isStatutoryBonus ? (
            /* SIMPLIFIED STATUTORY BONUS (8.33%) CONFIGURATION SCREEN */
            <div className="space-y-4">
              {/* 1. Dynamic Formula Summary Box */}
              <div className="p-4 rounded-xl border border-amber-200 bg-gradient-to-r from-amber-50/80 to-amber-100/40 shadow-2xs">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-bold text-amber-950 uppercase tracking-wider flex items-center gap-1.5">
                    <Calculator className="h-4 w-4 text-[#C5A46D]" /> Active Formula Summary
                  </span>
                  <Badge className="bg-emerald-50 text-emerald-800 border-emerald-300 text-[10px] font-semibold">
                    Configured Once • Runs Monthly
                  </Badge>
                </div>
                <div className="py-2.5 px-3.5 bg-white border border-amber-200/80 rounded-lg text-sm font-mono font-bold text-[#14263F] flex items-center justify-between shadow-2xs">
                  <span>Bonus = {bonusFormulaSummary}</span>
                  <span className="text-[11px] font-sans font-medium text-slate-500">
                    [{roundingRule === 'nearest' ? 'Nearest Whole Rupee' : roundingRule === 'up' ? 'Round Up' : roundingRule === 'down' ? 'Round Down' : 'Exact'}]
                  </span>
                </div>
                <p className="text-[11px] text-amber-900/80 mt-2">
                  Automatically applied to all employees across every monthly payroll period in Tab D without manual execution.
                </p>
              </div>

              {/* 2. Salary Components (Wage Base Selection) */}
              <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2.5 shadow-2xs">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    Salary Components (Wage Base)
                  </Label>
                  <span className="text-[10px] text-slate-400">
                    Select components included in the bonus wage base
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  {/* Earned Basic Toggle */}
                  <button
                    type="button"
                    onClick={() => {
                      if (bonusEarnedBasic && !bonusEarnedDa) return; // Prevent unchecking both
                      setBonusEarnedBasic(!bonusEarnedBasic);
                    }}
                    className={`p-3 rounded-lg border text-left transition-all flex items-start gap-3 cursor-pointer ${
                      bonusEarnedBasic
                        ? 'border-[#14263F] bg-blue-50/30 ring-1 ring-[#14263F]'
                        : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50 opacity-70'
                    }`}
                  >
                    <div
                      className={`h-4 w-4 rounded mt-0.5 flex items-center justify-center shrink-0 border ${
                        bonusEarnedBasic
                          ? 'bg-[#14263F] border-[#14263F] text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {bonusEarnedBasic && <Check className="h-3 w-3 stroke-[3]" />}
                    </div>
                    <div>
                      <span className="font-bold text-xs text-slate-800 block">Earned Basic</span>
                      <span className="text-[10px] text-slate-500 block">
                        Monthly prorated basic wages
                      </span>
                    </div>
                  </button>

                  {/* Earned DA Toggle */}
                  <button
                    type="button"
                    onClick={() => {
                      if (!bonusEarnedBasic && bonusEarnedDa) return; // Prevent unchecking both
                      setBonusEarnedDa(!bonusEarnedDa);
                    }}
                    className={`p-3 rounded-lg border text-left transition-all flex items-start gap-3 cursor-pointer ${
                      bonusEarnedDa
                        ? 'border-[#14263F] bg-blue-50/30 ring-1 ring-[#14263F]'
                        : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50 opacity-70'
                    }`}
                  >
                    <div
                      className={`h-4 w-4 rounded mt-0.5 flex items-center justify-center shrink-0 border ${
                        bonusEarnedDa
                          ? 'bg-[#14263F] border-[#14263F] text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {bonusEarnedDa && <Check className="h-3 w-3 stroke-[3]" />}
                    </div>
                    <div>
                      <span className="font-bold text-xs text-slate-800 block">Earned DA</span>
                      <span className="text-[10px] text-slate-500 block">
                        Monthly dearness allowance
                      </span>
                    </div>
                  </button>
                </div>
              </div>

              {/* 3. Bonus Percentage */}
              <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2 shadow-2xs">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-bold text-slate-800">
                    Bonus Percentage
                  </Label>
                  <span className="text-[10px] text-slate-500">
                    Statutory Default: 8.33%
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <div className="relative w-36">
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      value={bonusPercentage}
                      onChange={(e) => setBonusPercentage(Number(e.target.value) || 0)}
                      className="h-9 text-sm font-mono font-bold pr-7 border-slate-200 text-slate-800"
                    />
                    <span className="absolute right-2.5 top-2.5 text-xs font-bold text-slate-400">
                      %
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setBonusPercentage(8.33)}
                      className={`text-[11px] px-2.5 py-1 rounded-md font-semibold border transition-all cursor-pointer ${
                        bonusPercentage === 8.33
                          ? 'bg-[#14263F] text-white border-[#14263F]'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border-slate-200'
                      }`}
                    >
                      8.33% (Default)
                    </button>
                    <button
                      type="button"
                      onClick={() => setBonusPercentage(10)}
                      className={`text-[11px] px-2.5 py-1 rounded-md font-semibold border transition-all cursor-pointer ${
                        bonusPercentage === 10
                          ? 'bg-[#14263F] text-white border-[#14263F]'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border-slate-200'
                      }`}
                    >
                      10%
                    </button>
                    <button
                      type="button"
                      onClick={() => setBonusPercentage(12)}
                      className={`text-[11px] px-2.5 py-1 rounded-md font-semibold border transition-all cursor-pointer ${
                        bonusPercentage === 12
                          ? 'bg-[#14263F] text-white border-[#14263F]'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border-slate-200'
                      }`}
                    >
                      12%
                    </button>
                    <button
                      type="button"
                      onClick={() => setBonusPercentage(20)}
                      className={`text-[11px] px-2.5 py-1 rounded-md font-semibold border transition-all cursor-pointer ${
                        bonusPercentage === 20
                          ? 'bg-[#14263F] text-white border-[#14263F]'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border-slate-200'
                      }`}
                    >
                      20% (Max)
                    </button>
                  </div>
                </div>
              </div>

              {/* 4. Rounding Rule */}
              <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2 shadow-2xs">
                <Label className="text-xs font-bold text-slate-800">
                  Rounding
                </Label>
                <Select
                  value={roundingRule}
                  onValueChange={(val: any) => setRoundingRule(val)}
                >
                  <SelectTrigger className="h-9 text-xs border-slate-200 bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="nearest">Nearest Whole Rupee (₹1) [Recommended]</SelectItem>
                    <SelectItem value="up">Round Up to Next Rupee (₹1)</SelectItem>
                    <SelectItem value="down">Round Down / Truncate (₹1)</SelectItem>
                    <SelectItem value="none">Exact Decimals (₹0.01)</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-[10px] text-slate-400">
                  Statutory bonus is rounded to the nearest whole rupee by default.
                </p>
              </div>

              {/* 5. Allow Monthly Override Toggle */}
              <div className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs">
                <div className="space-y-0.5">
                  <Label className="text-xs font-semibold text-slate-800 block">
                    Allow Monthly Override in Tab D
                  </Label>
                  <span className="text-[10px] text-slate-400 block">
                    When enabled, authorized operators can manually override the calculated bonus per employee in Tab D if needed.
                  </span>
                </div>
                <Switch
                  checked={isOverridable}
                  onCheckedChange={setIsOverridable}
                />
              </div>

              {/* 6. Collapsible Advanced Settings (Ceiling, Eligibility & Scope) */}
              <details className="group border border-slate-200 rounded-xl bg-slate-50/60 p-3 text-xs">
                <summary className="cursor-pointer font-semibold text-slate-600 flex items-center justify-between select-none">
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 text-slate-500" />
                    Advanced Settings (Eligibility, Ceiling & Scope)
                  </span>
                  <span className="text-[10px] text-slate-400 group-open:rotate-180 transition-transform">
                    ▼
                  </span>
                </summary>
                <div className="pt-3 space-y-3 border-t border-slate-200/60 mt-2">
                  <div className="p-2.5 rounded-lg bg-emerald-50/80 border border-emerald-200 text-emerald-900 text-[11px] flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span>
                      <strong>Approved Eligibility Rule:</strong> Minimum 1 Payable Day (Active in backend).
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <Label className="text-[10px] text-slate-600 font-medium block mb-1">
                        Client Scope
                      </Label>
                      <Select value={clientScope} onValueChange={setClientScope}>
                        <SelectTrigger className="h-7 text-[11px] bg-white border-slate-200">
                          <SelectValue placeholder="Global Default (All Companies)" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Global Default (All Companies)</SelectItem>
                          {clients.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {c.clientCode ? `${c.clientCode} — ${c.name}` : c.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-[10px] text-slate-600 font-medium block mb-1">
                        Effective From
                      </Label>
                      <Input
                        type="date"
                        className="h-7 text-[11px] bg-white border-slate-200"
                        value={effectiveFrom}
                        onChange={(e) => setEffectiveFrom(e.target.value)}
                      />
                    </div>
                  </div>

                  <div>
                    <Label className="text-[10px] text-slate-600 font-medium block mb-1">
                      Audit Note / Change Reason (Optional)
                    </Label>
                    <Input
                      type="text"
                      placeholder="e.g. Annual statutory bonus formula review"
                      className="h-7 text-[11px] bg-white border-slate-200"
                      value={changeReason}
                      onChange={(e) => setChangeReason(e.target.value)}
                    />
                  </div>
                </div>
              </details>
            </div>
          ) : (
            /* STANDARD CONFIGURATION FOR OTHER COMPONENTS */
            <>
              {/* Component Info Card */}
              <div className="p-3 rounded-xl border bg-slate-50/70 border-slate-200 space-y-1.5">
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 font-medium">Component Code & Name:</span>
                  <span className="font-mono font-bold text-slate-800">
                    {componentDef.name} ({componentDef.code})
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 font-medium">Category:</span>
                  {componentDef.code === 'rate_per_day' || componentDef.code === 'incentive_rate_per_hour' ? (
                    <Badge className="text-[10px] bg-amber-50 text-amber-900 border-amber-300 uppercase font-bold">
                      Calculation Reference Input
                    </Badge>
                  ) : (
                    <Badge className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200 uppercase font-bold">
                      {componentDef.category}
                    </Badge>
                  )}
                </div>
              </div>

              {/* Source Formula Documentation Banner for Rate Per Day, Incentive Rate, and the 4 Earned Components */}
              {(componentDef.code === 'rate_per_day' ||
                componentDef.code === 'incentive_rate_per_hour' ||
                componentDef.code === 'basic' ||
                componentDef.code === 'da' ||
                componentDef.code === 'el_wages' ||
                componentDef.code === 'incentive') && (
                <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/70 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                      <Calculator className="h-4 w-4 text-[#C5A46D]" /> Paharpur Excel Source Formula
                    </span>
                    <Badge className="bg-amber-100 text-amber-900 border-amber-300 text-[10px] font-semibold">
                      Verified 156/156 Parity
                    </Badge>
                  </div>
                  <div className="text-xs text-amber-950 font-mono bg-white p-2.5 rounded-lg border border-amber-200 space-y-1">
                    {componentDef.code === 'basic' ? (
                      <>
                        <div><strong className="font-sans text-slate-600">Excel Formula (Column W):</strong> =ROUND(K4/S4*U4, 0)</div>
                        <div><strong className="font-sans text-slate-600">Cell Meaning:</strong> ROUND((Actual Basic / Total W/D) * Paid Days, 0)</div>
                        <div className="text-indigo-900 font-bold"><strong className="font-sans text-slate-600">ERP Expression:</strong> (actual_basic / scheduled_working_days) * payable_days</div>
                      </>
                    ) : componentDef.code === 'da' ? (
                      <>
                        <div><strong className="font-sans text-slate-600">Excel Formula (Column X):</strong> =ROUND(L4/S4*U4, 0)</div>
                        <div><strong className="font-sans text-slate-600">Cell Meaning:</strong> ROUND((Actual DA / Total W/D) * Paid Days, 0)</div>
                        <div className="text-indigo-900 font-bold"><strong className="font-sans text-slate-600">ERP Expression:</strong> (actual_da / scheduled_working_days) * payable_days</div>
                      </>
                    ) : componentDef.code === 'el_wages' ? (
                      <>
                        <div><strong className="font-sans text-slate-600">Excel Formula (Column AA):</strong> =ROUND(O4/S4*U4, 0)</div>
                        <div><strong className="font-sans text-slate-600">Cell Meaning:</strong> ROUND((Actual EL Wages / Total W/D) * Paid Days, 0)</div>
                        <div className="text-indigo-900 font-bold"><strong className="font-sans text-slate-600">ERP Expression:</strong> (actual_el_wages / scheduled_working_days) * payable_days</div>
                      </>
                    ) : componentDef.code === 'incentive' ? (
                      <>
                        <div><strong className="font-sans text-slate-600">Excel Formula (Column AB):</strong> =ROUND(R4*V4, 0)</div>
                        <div><strong className="font-sans text-slate-600">Cell Meaning:</strong> ROUND(Incentive Rate Hr * Total Incentive Hours, 0)</div>
                        <div className="text-indigo-900 font-bold"><strong className="font-sans text-slate-600">ERP Expression:</strong> incentive_rate_per_hour * incentive_hours</div>
                      </>
                    ) : componentDef.code === 'rate_per_day' ? (
                      <>
                        <div><strong className="font-sans text-slate-600">Excel Formula (Column Q):</strong> =ROUND(P4/S4, 0)</div>
                        <div><strong className="font-sans text-slate-600">Cell Meaning:</strong> ROUND(Actual Gross / Total W/D, 0)</div>
                        <div className="text-indigo-900 font-bold"><strong className="font-sans text-slate-600">ERP Expression:</strong> ROUND(total_actual / scheduled_working_days, 0)</div>
                      </>
                    ) : (
                      <>
                        <div><strong className="font-sans text-slate-600">Excel Formula (Column R):</strong> =ROUND((K4+L4)/S4/8, 0)</div>
                        <div><strong className="font-sans text-slate-600">Cell Meaning:</strong> ROUND((Actual Basic + DA) / Total W/D / 8, 0)</div>
                        <div className="text-indigo-900 font-bold"><strong className="font-sans text-slate-600">ERP Expression:</strong> ROUND(basic_plus_da / scheduled_working_days / 8, 0)</div>
                      </>
                    )}
                  </div>
                  <p className="text-[11px] text-amber-900/80">
                    {componentDef.code === 'rate_per_day' || componentDef.code === 'incentive_rate_per_hour'
                      ? 'This reference rate is used solely as an input for monthly earned calculations. It is never added directly to Total Actual Salary or Total Earned Salary.'
                      : 'This earned component is calculated automatically for each employee every monthly payroll period from the saved Formula Builder configuration.'}
                  </p>
                </div>
              )}

              {/* Input Method Dropdown */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700 flex items-center justify-between">
                  <span>Input Method</span>
                  {isFormulaBased && (
                    <Badge className="bg-indigo-50 text-indigo-700 border-indigo-200 text-[10px] flex items-center gap-1">
                      <Sparkles className="h-3 w-3 text-indigo-600" /> Formula Active
                    </Badge>
                  )}
                </Label>
                <Select
                  value={inputMethod}
                  onValueChange={(val) => setInputMethod(val as ComponentInputMethod)}
                >
                  <SelectTrigger className="h-9 text-xs border-slate-200 bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="fixed_master">Fixed from Salary Master</SelectItem>
                    <SelectItem value="recurring">Recurring (Salary Master)</SelectItem>
                    <SelectItem value="monthly_override">Monthly Override</SelectItem>
                    <SelectItem value="monthly_manual">Monthly Manual Input</SelectItem>
                    <SelectItem value="attendance">Attendance Based</SelectItem>
                    <SelectItem value="formula">Formula Based (Custom Expression)</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-[10px] text-slate-400">
                  {isFormulaBased
                    ? 'Formula Based computes this component dynamically using approved salary variables, rates, and rules.'
                    : 'Determines whether this component is fixed at appointment or variable each month.'}
                </p>
              </div>

              {!isFormulaBased && (
                <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/50 flex items-center justify-between gap-3">
                  <span className="text-[11px] text-amber-950 font-medium">
                    Currently using manual/master input. Switch to Formula Based to open the Universal Visual Formula Builder.
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2.5 text-[11px] font-semibold border-amber-300 bg-white text-amber-900 hover:bg-amber-100 shrink-0"
                    onClick={() => setInputMethod('formula')}
                  >
                    Open Formula Builder
                  </Button>
                </div>
              )}

              {/* Scope and Validity Period for Automatic Monthly Execution */}
              {isFormulaBased && (
                <div className="p-3 rounded-xl border border-indigo-100 bg-indigo-50/40 space-y-2">
                  <div className="font-semibold text-xs text-indigo-950 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                      Automatic Monthly Execution Settings
                    </span>
                    <span className="text-[10px] text-indigo-700 font-medium bg-indigo-100/70 px-2 py-0.5 rounded-full">
                      Configured Once • Runs Monthly
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-1">
                    <div>
                      <Label className="text-[10px] text-slate-600 font-medium block mb-1">Client Scope</Label>
                      <Select value={clientScope} onValueChange={setClientScope}>
                        <SelectTrigger className="h-7 text-[11px] bg-white border-slate-200">
                          <SelectValue placeholder="Global Default (All Companies)" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Global Default (All Companies)</SelectItem>
                          {clients.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {c.clientCode ? `${c.clientCode} — ${c.name}` : c.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-[10px] text-slate-600 font-medium block mb-1">Effective From</Label>
                      <Input
                        type="date"
                        className="h-7 text-[11px] bg-white border-slate-200"
                        value={effectiveFrom}
                        onChange={(e) => setEffectiveFrom(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label className="text-[10px] text-slate-600 font-medium block mb-1">Effective To (Optional)</Label>
                      <Input
                        type="date"
                        className="h-7 text-[11px] bg-white border-slate-200"
                        value={effectiveTo}
                        onChange={(e) => setEffectiveTo(e.target.value)}
                        placeholder="Open-ended"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* DYNAMIC FORMULA BUILDER SECTION */}
              {isFormulaBased && (
                <FormulaBuilderSection
                  componentCode={componentDef.code}
                  componentName={componentDef.name}
                  formulaName={formulaName}
                  setFormulaName={setFormulaName}
                  formulaText={formulaText}
                  setFormulaText={setFormulaText}
                  bonusConfig={bonusConfig}
                  setBonusConfig={setBonusConfig}
                  roundingRule={roundingRule}
                  setRoundingRule={setRoundingRule}
                  rateMultiplier={rateMultiplier}
                  setRateMultiplier={setRateMultiplier}
                  allComponents={allComponents}
                  changeReason={changeReason}
                  setChangeReason={setChangeReason}
                  clientScope={clientScope}
                  selectedMonth={selectedMonth}
                  userRole={userRole}
                  onRollbackSaved={() => {
                    onSaved();
                    onOpenChange(false);
                  }}
                />
              )}

              {/* Overridable & Active Policy Toggles */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-white shadow-2xs">
                  <div className="space-y-0.5 pr-2">
                    <Label className="text-xs font-semibold text-slate-800 block">
                      Allow Monthly Override in Tab D
                    </Label>
                    <span className="text-[10px] text-slate-400 block">
                      Authorized operators can override per employee.
                    </span>
                  </div>
                  <Switch
                    checked={isOverridable}
                    onCheckedChange={setIsOverridable}
                  />
                </div>
                <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-white shadow-2xs">
                  <div className="space-y-0.5 pr-2">
                    <Label className="text-xs font-semibold text-slate-800 block">
                      Policy Status ({isActivePolicy ? 'Active' : 'Inactive'})
                    </Label>
                    <span className="text-[10px] text-slate-400 block">
                      Inactive policies do not execute in payroll.
                    </span>
                  </div>
                  <Switch
                    checked={isActivePolicy}
                    onCheckedChange={setIsActivePolicy}
                  />
                </div>
              </div>

              {/* Description */}
              <div className="space-y-1.5">
                <Label className="text-[11px] font-medium text-slate-700">
                  Description / Business Rule Note
                </Label>
                <Input
                  type="text"
                  placeholder="e.g. Discretionary incentive allowance..."
                  className="h-8 text-xs border-slate-200"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
            </>
          )}

          </div>

          {confirmActivateOpen && (
            <div className="mx-6 mb-2 p-3 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
              <div className="text-xs">
                <strong>Confirm Activation:</strong> Activate this formula for{' '}
                <strong>
                  {clientScope === 'all'
                    ? 'Global Default (All Companies)'
                    : clients.find((c) => c.id === clientScope)?.name || clientScope}
                </strong>{' '}
                effective <strong>{effectiveFrom}</strong>?
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs bg-white"
                  onClick={() => setConfirmActivateOpen(false)}
                  disabled={submitting}
                >
                  Back
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="h-7 text-xs bg-emerald-700 hover:bg-emerald-800 text-white"
                  onClick={() => submitConfiguration('activate')}
                  disabled={submitting}
                >
                  {submitting ? 'Activating...' : 'Confirm Activation'}
                </Button>
              </div>
            </div>
          )}

          <DialogFooter className="sticky bottom-0 bg-white px-6 py-3 gap-2 border-t border-slate-200 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs rounded-lg"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting || (userRole !== undefined && userRole !== 'superAdmin')}
              onClick={() => submitConfiguration('draft')}
              className="h-8 text-xs font-semibold rounded-lg border-indigo-200 text-indigo-800 hover:bg-indigo-50"
            >
              Save Draft
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={submitting || (userRole !== undefined && userRole !== 'superAdmin')}
              className="h-8 text-xs font-semibold rounded-lg shadow-sm"
              style={{ background: '#14263F', color: '#FFFFFF' }}
            >
              {submitting ? 'Saving Configuration...' : 'Activate Formula'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
