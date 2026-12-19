'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Sparkles,
  Calculator,
  Plus,
  Trash2,
  DollarSign,
  Clock,
  Layers,
  CheckCircle2,
  Sliders,
  HelpCircle,
  TrendingUp,
  Percent,
  Calendar,
  UserCheck,
  ShieldCheck,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  VisualFormulaState,
  VisualFormulaType,
  createInitialVisualState,
  visualToTechnicalExpression,
  technicalToVisualExpression,
  getReadableEnglishFormula,
  getUnderstandableEligibilityText,
  generateLivePreviewCalculation,
  getFriendlyLabel,
  DEFAULT_SAMPLE_TEST_VALUES,
} from '@/lib/salary/visualFormulaHelper';
import {
  APPROVED_VARIABLES,
  formatToHumanReadableFormula,
  normalizeHumanReadableFormula,
  validateFormula,
} from '@/lib/salary/formulaEngine';
import type { SalaryComponentDefinition } from '@/lib/types/domain';

interface VisualFormulaBuilderProps {
  componentCode: string;
  componentName: string;
  formulaText: string;
  onFormulaChange: (technicalExpression: string) => void;
  roundingRule: 'nearest' | 'up' | 'down' | 'none';
  onRoundingRuleChange: (rule: 'nearest' | 'up' | 'down' | 'none') => void;
  allComponents?: SalaryComponentDefinition[];
}

export function VisualFormulaBuilder({
  componentCode,
  componentName,
  formulaText,
  onFormulaChange,
  roundingRule,
  onRoundingRuleChange,
  allComponents = [],
}: VisualFormulaBuilderProps) {
  // Initialize state from existing technical expression or component code defaults
  const [visualState, setVisualState] = useState<VisualFormulaState>(() => {
    return technicalToVisualExpression(formulaText, componentCode);
  });

  // Track sample values for live preview
  const [sampleValues, setSampleValues] = useState<Record<string, number>>(DEFAULT_SAMPLE_TEST_VALUES);

  // Track Human-Readable Formula text for direct user editing
  const [readableInput, setReadableInput] = useState<string>(() => {
    return formatToHumanReadableFormula(formulaText);
  });

  // Validation status for readable input
  const readableValidation = useMemo(() => {
    if (!readableInput.trim()) return { isValid: true, error: undefined };
    const normalized = normalizeHumanReadableFormula(readableInput);
    return validateFormula(normalized);
  }, [readableInput]);

  // Synchronize incoming formulaText from external sources if it changed externally
  useEffect(() => {
    if (formulaText) {
      const parsed = technicalToVisualExpression(formulaText, componentCode);
      setVisualState((prev) => {
        const currentTech = visualToTechnicalExpression(prev);
        if (currentTech.trim() !== formulaText.trim()) {
          return parsed;
        }
        return prev;
      });

      // Keep readable input display in sync
      const formatted = formatToHumanReadableFormula(formulaText);
      setReadableInput((prev) => {
        // Only update if normalized meanings differ to avoid interrupting user typing
        const prevNorm = normalizeHumanReadableFormula(prev).trim();
        const nextNorm = normalizeHumanReadableFormula(formatted).trim();
        return prevNorm !== nextNorm ? formatted : prev;
      });
    }
  }, [formulaText, componentCode]);

  // When visualState changes, automatically generate technical expression and notify parent
  const handleVisualStateUpdate = (newState: VisualFormulaState) => {
    setVisualState(newState);
    const tech = visualToTechnicalExpression(newState);
    onFormulaChange(tech);
    setReadableInput(formatToHumanReadableFormula(tech));

    if (newState.patternType === 'percentage_of_base') {
      onRoundingRuleChange(newState.percentage.roundingRule);
    } else if (newState.patternType === 'rate_multiply') {
      onRoundingRuleChange(newState.rateMultiply.roundingRule);
    } else if (newState.patternType === 'pro_rata') {
      onRoundingRuleChange(newState.proRata.roundingRule);
    }
  };

  // Direct editing of the human-readable formula expression bar
  const handleReadableInputChange = (newVal: string) => {
    setReadableInput(newVal);
    const normalized = normalizeHumanReadableFormula(newVal);
    if (normalized.trim()) {
      onFormulaChange(normalized);
      try {
        const parsedState = technicalToVisualExpression(normalized, componentCode);
        setVisualState(parsedState);
      } catch {
        // Keep current visual pattern if syntax is mid-typing
      }
    }
  };

  // Quick token insertion into readable formula input
  const handleInsertReadableToken = (token: string) => {
    const current = readableInput.trim();
    let nextText = '';
    const isOperator = ['+', '-', '×', '/', '%', '(', ')'].includes(token);
    const endsWithOp = /[+\-×/%(]$/.test(current);

    if (!current) {
      nextText = token;
    } else if (isOperator || endsWithOp) {
      nextText = `${current} ${token}`;
    } else {
      nextText = `${current} × ${token}`;
    }
    handleReadableInputChange(nextText);
  };

  const handleClearReadableInput = () => {
    setReadableInput('');
    onFormulaChange('');
  };

  // Human-readable English formula representation
  const englishFormula = useMemo(() => {
    return getReadableEnglishFormula(visualState, componentName);
  }, [visualState, componentName]);

  // Live calculation preview
  const livePreview = useMemo(() => {
    return generateLivePreviewCalculation(visualState, sampleValues);
  }, [visualState, sampleValues]);

  // Available options for base components dropdown
  const availableBaseVariables = useMemo(() => {
    const list = [
      { id: 'earned_basic', label: 'Earned Basic' },
      { id: 'earned_da', label: 'Earned DA' },
      { id: 'earned_basic_da', label: 'Earned Basic + DA (Combined)' },
      { id: 'actual_basic', label: 'Actual Master Basic' },
      { id: 'actual_da', label: 'Actual Master DA' },
      { id: 'actual_basic_da', label: 'Actual Master Basic + DA' },
      { id: 'earned_hra', label: 'Earned HRA' },
      { id: 'earned_other_allowance', label: 'Earned Other Allowance' },
      { id: 'earned_el_wages', label: 'Earned EL Wages' },
    ];
    // Also include other components
    for (const c of allComponents) {
      if (c.code !== componentCode && !list.some((item) => item.id === c.code)) {
        list.push({ id: c.code, label: `${c.name} (${c.code})` });
      }
    }
    return list;
  }, [allComponents, componentCode]);

  // Available metric variables for rate multiplication
  const availableMetricVariables = [
    { id: 'ot_hours', label: 'Eligible Incentive / OT Hours', unit: 'hours' },
    { id: 'payable_days', label: 'Payable Days', unit: 'days' },
    { id: 'present_days', label: 'Present Days (P)', unit: 'days' },
    { id: 'working_days', label: 'Eligible Working Days', unit: 'days' },
    { id: 'half_days', label: 'Half Days (HD)', unit: 'days' },
  ];

  return (
    <div className="space-y-4">
      {/* ── 0. Global Human-Readable Formula Expression Bar ──────── */}
      <div className="p-3.5 rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50/70 via-white to-indigo-50/40 shadow-xs space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-xs font-bold text-[#14263F] flex items-center gap-1.5">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            Human-Readable Formula Expression
          </Label>
          <div className="flex items-center gap-2">
            {readableValidation.isValid ? (
              <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[9px] px-1.5 font-bold">
                ✓ Valid Expression
              </Badge>
            ) : (
              <Badge className="bg-rose-50 text-rose-700 border-rose-200 text-[9px] px-1.5 font-bold">
                ⚠ Syntax Error
              </Badge>
            )}
            <span className="text-[10px] text-slate-500 hidden sm:inline">
              Readable business syntax across all components
            </span>
          </div>
        </div>

        <div className="flex gap-2">
          <Input
            type="text"
            className="h-9 text-xs font-mono font-bold bg-white border-indigo-200 focus:border-indigo-600 focus:ring-indigo-600 text-[#14263F]"
            placeholder="e.g. (Earned Basic + Earned DA) × 8.33% or Actual Basic × Payable Days / Calendar Days"
            value={readableInput}
            onChange={(e) => handleReadableInputChange(e.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleClearReadableInput}
            className="h-9 px-2 text-slate-500 hover:text-rose-600 text-xs shrink-0 border-slate-200"
            title="Clear formula expression"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
        </div>

        {/* Quick Insert Badges for non-technical users */}
        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          <span className="text-[10px] font-semibold text-slate-600 mr-0.5">Quick Insert:</span>
          {[
            'Earned Basic',
            'Earned DA',
            'Actual Basic',
            'Actual DA',
            'Actual Other Allowance',
            'Payable Days',
            'Calendar Days',
            'OT Hours',
            'Incentive Rate',
          ].map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => handleInsertReadableToken(item)}
              className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-indigo-50 hover:border-indigo-300 hover:text-indigo-900 shadow-2xs transition-all"
            >
              + {item}
            </button>
          ))}
          <span className="text-[10px] font-semibold text-slate-600 ml-1.5 mr-0.5">Operators:</span>
          {['+', '-', '×', '/', '%', '(', ')'].map((op) => (
            <button
              key={op}
              type="button"
              onClick={() => handleInsertReadableToken(op)}
              className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-white border border-slate-200 text-slate-800 hover:bg-indigo-50 hover:border-indigo-300 hover:text-indigo-900 shadow-2xs transition-all"
            >
              {op}
            </button>
          ))}
        </div>
      </div>

      {/* ── 1. Guided Calculation Type Selector ─────────────────── */}
      <div className="space-y-1.5">
        <Label className="text-[11px] font-semibold text-slate-700 flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
            How should this component be calculated?
          </span>
          <span className="text-[10px] text-slate-400 font-normal">Choose calculation method</span>
        </Label>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {/* Option 1: Percentage of Base */}
          <button
            type="button"
            onClick={() =>
              handleVisualStateUpdate({
                ...visualState,
                patternType: 'percentage_of_base',
              })
            }
            className={`p-2.5 rounded-xl border text-left transition-all ${
              visualState.patternType === 'percentage_of_base'
                ? 'border-indigo-600 bg-indigo-50/60 shadow-xs ring-1 ring-indigo-600'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <Percent className={`h-4 w-4 ${visualState.patternType === 'percentage_of_base' ? 'text-indigo-600' : 'text-slate-400'}`} />
              {visualState.patternType === 'percentage_of_base' && (
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-600" />
              )}
            </div>
            <div className="font-semibold text-xs text-slate-800">Percentage %</div>
            <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">e.g. (Basic + DA) × 8.33%</div>
          </button>

          {/* Option 2: Pro-Rata Attendance */}
          <button
            type="button"
            onClick={() =>
              handleVisualStateUpdate({
                ...visualState,
                patternType: 'pro_rata',
              })
            }
            className={`p-2.5 rounded-xl border text-left transition-all ${
              visualState.patternType === 'pro_rata'
                ? 'border-indigo-600 bg-indigo-50/60 shadow-xs ring-1 ring-indigo-600'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <Calendar className={`h-4 w-4 ${visualState.patternType === 'pro_rata' ? 'text-indigo-600' : 'text-slate-400'}`} />
              {visualState.patternType === 'pro_rata' && (
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-600" />
              )}
            </div>
            <div className="font-semibold text-xs text-slate-800">Pro-Rata Attendance</div>
            <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">Actual × Payable / Calendar</div>
          </button>

          {/* Option 3: Rate x Metric */}
          <button
            type="button"
            onClick={() =>
              handleVisualStateUpdate({
                ...visualState,
                patternType: 'rate_multiply',
              })
            }
            className={`p-2.5 rounded-xl border text-left transition-all ${
              visualState.patternType === 'rate_multiply'
                ? 'border-indigo-600 bg-indigo-50/60 shadow-xs ring-1 ring-indigo-600'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <Clock className={`h-4 w-4 ${visualState.patternType === 'rate_multiply' ? 'text-indigo-600' : 'text-slate-400'}`} />
              {visualState.patternType === 'rate_multiply' && (
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-600" />
              )}
            </div>
            <div className="font-semibold text-xs text-slate-800">Rate × Hours / Days</div>
            <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">e.g. OT Hours × ₹100/hr</div>
          </button>

          {/* Option 4: Combine Components */}
          <button
            type="button"
            onClick={() =>
              handleVisualStateUpdate({
                ...visualState,
                patternType: 'component_math',
              })
            }
            className={`p-2.5 rounded-xl border text-left transition-all ${
              visualState.patternType === 'component_math'
                ? 'border-indigo-600 bg-indigo-50/60 shadow-xs ring-1 ring-indigo-600'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <Layers className={`h-4 w-4 ${visualState.patternType === 'component_math' ? 'text-indigo-600' : 'text-slate-400'}`} />
              {visualState.patternType === 'component_math' && (
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-600" />
              )}
            </div>
            <div className="font-semibold text-xs text-slate-800">Sum of Components</div>
            <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">e.g. Basic + DA</div>
          </button>

          {/* Option 5: Attendance Milestone */}
          <button
            type="button"
            onClick={() =>
              handleVisualStateUpdate({
                ...visualState,
                patternType: 'conditional_rule',
              })
            }
            className={`p-2.5 rounded-xl border text-left transition-all ${
              visualState.patternType === 'conditional_rule'
                ? 'border-indigo-600 bg-indigo-50/60 shadow-xs ring-1 ring-indigo-600'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <UserCheck className={`h-4 w-4 ${visualState.patternType === 'conditional_rule' ? 'text-indigo-600' : 'text-slate-400'}`} />
              {visualState.patternType === 'conditional_rule' && (
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-600" />
              )}
            </div>
            <div className="font-semibold text-xs text-slate-800">Attendance Award</div>
            <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">e.g. 100% Attendance Award</div>
          </button>
        </div>
      </div>

      {/* ── 2. Prominent Readable English Formula Display Card ──── */}
      <div className="p-3.5 rounded-xl border border-[#14263F]/20 bg-gradient-to-r from-[#14263F] to-[#1f3657] text-white shadow-sm space-y-1.5">
        <div className="flex items-center justify-between text-[10px] text-slate-300">
          <span className="uppercase tracking-wider font-semibold flex items-center gap-1.5 text-[#C5A46D]">
            <Calculator className="h-3.5 w-3.5" />
            Formula Summary (Plain English)
          </span>
          <Badge className="bg-[#C5A46D]/20 text-[#C5A46D] border-[#C5A46D]/40 text-[9px] px-1.5">
            Active Rule
          </Badge>
        </div>

        <div className="text-sm font-bold tracking-tight text-white font-sans py-0.5">
          {englishFormula.headline}
        </div>

        <div className="text-[11px] text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
          {englishFormula.details.map((detail, idx) => (
            <span key={idx} className="flex items-center gap-1">
              <span className="h-1 w-1 rounded-full bg-[#C5A46D]" />
              {detail}
            </span>
          ))}
        </div>
      </div>

      {/* ── 3. Visual Controls by Pattern ────────────────────────── */}

      {/* PATTERN A: Percentage of Base (Statutory Bonus 8.33%, etc.) */}
      {visualState.patternType === 'percentage_of_base' && (
        <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
          <div className="font-semibold text-xs text-slate-800 flex items-center justify-between">
            <span>Configure Percentage & Base Components</span>
            <span className="text-[10px] text-slate-400">Step-by-step guided configuration</span>
          </div>

          {/* Row 1: Select Base Salary Components */}
          <div className="space-y-1.5 bg-white p-3 rounded-lg border border-slate-200">
            <Label className="text-xs font-semibold text-slate-700 flex items-center justify-between">
              <span>1. Select Wage Base Components:</span>
              <span className="text-[10px] text-slate-400">Included in percentage calculation</span>
            </Label>

            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {availableBaseVariables.slice(0, 6).map((comp) => {
                const isSelected = visualState.percentage.baseComponents.includes(comp.id);
                return (
                  <button
                    key={comp.id}
                    type="button"
                    onClick={() => {
                      let nextBases = [...visualState.percentage.baseComponents];
                      if (isSelected) {
                        if (nextBases.length > 1) {
                          nextBases = nextBases.filter((id) => id !== comp.id);
                        }
                      } else {
                        nextBases.push(comp.id);
                      }
                      handleVisualStateUpdate({
                        ...visualState,
                        percentage: {
                          ...visualState.percentage,
                          baseComponents: nextBases,
                        },
                      });
                    }}
                    className={`px-2.5 py-1 text-xs rounded-lg border font-medium transition-all flex items-center gap-1.5 ${
                      isSelected
                        ? 'bg-indigo-50 border-indigo-500 text-indigo-900 font-semibold shadow-2xs'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {isSelected ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-indigo-600" />
                    ) : (
                      <Plus className="h-3.5 w-3.5 text-slate-400" />
                    )}
                    <span>{comp.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 2: Select Percentage Rate */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white p-3 rounded-lg border border-slate-200">
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700 flex justify-between">
                <span>2. Enter Percentage Rate (%)</span>
                <span className="text-amber-700 font-mono text-[11px] font-bold">Standard: 8.33%</span>
              </Label>
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    className="h-8 text-xs font-mono font-bold pr-6"
                    value={visualState.percentage.percentageRate}
                    onChange={(e) =>
                      handleVisualStateUpdate({
                        ...visualState,
                        percentage: {
                          ...visualState.percentage,
                          percentageRate: parseFloat(e.target.value) || 0,
                        },
                      })
                    }
                  />
                  <span className="absolute right-2 top-2 text-xs font-bold text-slate-400">%</span>
                </div>
              </div>

              {/* Quick rate preset chips */}
              <div className="flex items-center gap-1 pt-1">
                {[8.33, 10.0, 12.0, 20.0, 50.0].map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() =>
                      handleVisualStateUpdate({
                        ...visualState,
                        percentage: {
                          ...visualState.percentage,
                          percentageRate: rate,
                        },
                      })
                    }
                    className={`text-[9px] px-2 py-0.5 rounded border transition-colors ${
                      visualState.percentage.percentageRate === rate
                        ? 'bg-amber-600 text-white border-amber-600 font-bold'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {rate}%
                  </button>
                ))}
              </div>
            </div>

            {/* Row 3: Statutory Ceiling Cap */}
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700 flex justify-between">
                <span>3. Statutory Wage Ceiling Cap</span>
                <span className="text-slate-400 text-[10px]">Optional limit</span>
              </Label>
              <Select
                value={
                  visualState.percentage.wageCeilingPaise === 700000
                    ? '7000'
                    : visualState.percentage.wageCeilingPaise === 2100000
                    ? '21000'
                    : visualState.percentage.wageCeilingPaise
                    ? 'custom'
                    : 'none'
                }
                onValueChange={(val) => {
                  let paise: number | null = null;
                  if (val === '7000') paise = 700000;
                  else if (val === '21000') paise = 2100000;
                  handleVisualStateUpdate({
                    ...visualState,
                    percentage: {
                      ...visualState.percentage,
                      wageCeilingPaise: paise,
                    },
                  });
                }}
              >
                <SelectTrigger className="h-8 text-xs bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No Ceiling (Calculate on Full Earned Wage Base)</SelectItem>
                  <SelectItem value="7000">₹ 7,000 / month (Statutory Floor / Cap)</SelectItem>
                  <SelectItem value="21000">₹ 21,000 / month (Statutory Eligibility Ceiling)</SelectItem>
                </SelectContent>
              </Select>
              <span className="text-[10px] text-slate-400 block">
                Limits maximum calculation base under Payment of Bonus Act
              </span>
            </div>
          </div>
        </div>
      )}

      {/* PATTERN PRO-RATA: Attendance Pro-Rata (e.g. Actual Basic × Payable Days / Calendar Days) */}
      {visualState.patternType === 'pro_rata' && (
        <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
          <div className="font-semibold text-xs text-slate-800 flex items-center justify-between">
            <span>Configure Pro-Rata Attendance Calculation</span>
            <span className="text-[10px] text-slate-400">Master Salary × Payable Days / Calendar Days</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white p-3 rounded-lg border border-slate-200">
            {/* 1. Master Component */}
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">1. Master Salary Component</Label>
              <Select
                value={visualState.proRata.masterComponent}
                onValueChange={(val) =>
                  handleVisualStateUpdate({
                    ...visualState,
                    proRata: {
                      ...visualState.proRata,
                      masterComponent: val,
                    },
                  })
                }
              >
                <SelectTrigger className="h-8 text-xs bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="actual_basic">Actual Basic</SelectItem>
                  <SelectItem value="actual_da">Actual DA</SelectItem>
                  <SelectItem value="actual_basic_da">Actual Basic + DA</SelectItem>
                  <SelectItem value="actual_hra">Actual HRA</SelectItem>
                  <SelectItem value="actual_other_allowance">Actual Other Allowance</SelectItem>
                  <SelectItem value="actual_el_wages">Actual EL Wages</SelectItem>
                  <SelectItem value="total_actual">Total Actual</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* 2. Multiplier Metric */}
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">2. Multiply by (Days)</Label>
              <Select
                value={visualState.proRata.multiplierMetric}
                onValueChange={(val) =>
                  handleVisualStateUpdate({
                    ...visualState,
                    proRata: {
                      ...visualState.proRata,
                      multiplierMetric: val,
                    },
                  })
                }
              >
                <SelectTrigger className="h-8 text-xs bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="payable_days">Payable Days (Standard)</SelectItem>
                  <SelectItem value="present_days">Present Days (P)</SelectItem>
                  <SelectItem value="working_days">Eligible Working Days</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* 3. Divisor Metric */}
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">3. Divide by (Days)</Label>
              <Select
                value={visualState.proRata.divisorMetric}
                onValueChange={(val) =>
                  handleVisualStateUpdate({
                    ...visualState,
                    proRata: {
                      ...visualState.proRata,
                      divisorMetric: val,
                    },
                  })
                }
              >
                <SelectTrigger className="h-8 text-xs bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="calendar_days">Calendar Days (e.g. 30/31)</SelectItem>
                  <SelectItem value="working_days">Eligible Working Days</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      )}

      {/* PATTERN B: Rate x Metric (Incentive OT Hours x Rate) */}
      {visualState.patternType === 'rate_multiply' && (
        <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
          <div className="font-semibold text-xs text-slate-800">
            Configure Multiplier & Hourly/Daily Rate
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white p-3 rounded-lg border border-slate-200">
            {/* Metric Dropdown */}
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">1. Select Quantity / Metric</Label>
              <Select
                value={visualState.rateMultiply.metricVariable}
                onValueChange={(val) =>
                  handleVisualStateUpdate({
                    ...visualState,
                    rateMultiply: {
                      ...visualState.rateMultiply,
                      metricVariable: val,
                    },
                  })
                }
              >
                <SelectTrigger className="h-8 text-xs bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {availableMetricVariables.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.label} ({m.unit})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Rate Source */}
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">2. Select Rate Source</Label>
              <div className="flex items-center gap-2">
                <Select
                  value={visualState.rateMultiply.rateType}
                  onValueChange={(val: any) =>
                    handleVisualStateUpdate({
                      ...visualState,
                      rateMultiply: {
                        ...visualState.rateMultiply,
                        rateType: val,
                      },
                    })
                  }
                >
                  <SelectTrigger className="h-8 text-xs bg-white w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="variable">Incentive Rate (Variable)</SelectItem>
                    <SelectItem value="fixed">Fixed Rate (₹)</SelectItem>
                  </SelectContent>
                </Select>

                {visualState.rateMultiply.rateType === 'fixed' && (
                  <div className="relative flex-1">
                    <Input
                      type="number"
                      step="any"
                      className="h-8 text-xs font-mono font-bold pl-5"
                      value={visualState.rateMultiply.fixedRateAmount}
                      onChange={(e) =>
                        handleVisualStateUpdate({
                          ...visualState,
                          rateMultiply: {
                            ...visualState.rateMultiply,
                            fixedRateAmount: parseFloat(e.target.value) || 0,
                          },
                        })
                      }
                    />
                    <span className="absolute left-2 top-2 text-xs font-bold text-slate-400">₹</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PATTERN C: Component Addition / Subtraction */}
      {visualState.patternType === 'component_math' && (
        <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
          <div className="font-semibold text-xs text-slate-800 flex items-center justify-between">
            <span>Combine Components Using Addition or Subtraction</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const newItems = [...visualState.componentMath.items];
                newItems.push({
                  id: `item_${Date.now()}`,
                  variable: 'actual_hra',
                  operator: '+',
                });
                handleVisualStateUpdate({
                  ...visualState,
                  componentMath: {
                    ...visualState.componentMath,
                    items: newItems,
                  },
                });
              }}
              className="h-6 px-2 text-[10px] gap-1 border-indigo-300 text-indigo-700 bg-indigo-50/50 hover:bg-indigo-100"
            >
              <Plus className="h-3 w-3" /> Add Component
            </Button>
          </div>

          <div className="space-y-2 bg-white p-3 rounded-lg border border-slate-200">
            {/* First component */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-400 w-16">Base:</span>
              <Select
                value={visualState.componentMath.firstVariable}
                onValueChange={(val) =>
                  handleVisualStateUpdate({
                    ...visualState,
                    componentMath: {
                      ...visualState.componentMath,
                      firstVariable: val,
                    },
                  })
                }
              >
                <SelectTrigger className="h-8 text-xs bg-white flex-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {availableBaseVariables.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {v.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Additional chained components */}
            {visualState.componentMath.items.map((item, index) => (
              <div key={item.id} className="flex items-center gap-2 pt-1 border-t border-slate-100">
                <Select
                  value={item.operator}
                  onValueChange={(val: any) => {
                    const newItems = [...visualState.componentMath.items];
                    newItems[index].operator = val;
                    handleVisualStateUpdate({
                      ...visualState,
                      componentMath: {
                        ...visualState.componentMath,
                        items: newItems,
                      },
                    });
                  }}
                >
                  <SelectTrigger className="h-8 text-xs font-bold w-16 bg-slate-50">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="+">+ (Add)</SelectItem>
                    <SelectItem value="-">- (Subtract)</SelectItem>
                  </SelectContent>
                </Select>

                <Select
                  value={item.variable}
                  onValueChange={(val) => {
                    const newItems = [...visualState.componentMath.items];
                    newItems[index].variable = val;
                    handleVisualStateUpdate({
                      ...visualState,
                      componentMath: {
                        ...visualState.componentMath,
                        items: newItems,
                      },
                    });
                  }}
                >
                  <SelectTrigger className="h-8 text-xs bg-white flex-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {availableBaseVariables.map((v) => (
                      <SelectItem key={v.id} value={v.id}>
                        {v.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    const newItems = visualState.componentMath.items.filter((_, i) => i !== index);
                    handleVisualStateUpdate({
                      ...visualState,
                      componentMath: {
                        ...visualState.componentMath,
                        items: newItems,
                      },
                    });
                  }}
                  className="h-8 w-8 p-0 text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PATTERN D: Attendance Milestone (Full Attendance Bonus) */}
      {visualState.patternType === 'conditional_rule' && (
        <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
          <div className="font-semibold text-xs text-slate-800">
            Configure Attendance Target & Bonus Award
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white p-3 rounded-lg border border-slate-200">
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">1. Required Attendance Milestone</Label>
              <Select
                value={visualState.conditionalRule.compareTarget}
                onValueChange={(val: any) =>
                  handleVisualStateUpdate({
                    ...visualState,
                    conditionalRule: {
                      ...visualState.conditionalRule,
                      compareTarget: val,
                    },
                  })
                }
              >
                <SelectTrigger className="h-8 text-xs bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="working_days">100% Full Attendance (Payable Days ≥ Working Days)</SelectItem>
                  <SelectItem value="fixed_value">Minimum Days Worked (e.g. at least 20 days)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">2. Fixed Award Amount (₹)</Label>
              <div className="relative">
                <Input
                  type="number"
                  step="any"
                  className="h-8 text-xs font-mono font-bold pl-5"
                  value={visualState.conditionalRule.trueAmount}
                  onChange={(e) =>
                    handleVisualStateUpdate({
                      ...visualState,
                      conditionalRule: {
                        ...visualState.conditionalRule,
                        trueAmount: parseFloat(e.target.value) || 0,
                      },
                    })
                  }
                />
                <span className="absolute left-2 top-2 text-xs font-bold text-slate-400">₹</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── 4. Live Calculation Preview Card ─────────────────────── */}
      <div className="p-3.5 rounded-xl border border-indigo-100 bg-indigo-50/30 space-y-2">
        <div className="flex items-center justify-between text-xs font-bold text-[#14263F]">
          <span className="flex items-center gap-1.5">
            <TrendingUp className="h-3.5 w-3.5 text-indigo-600" />
            Live Calculation Preview with Sample Data
          </span>
          <span className="text-[10px] text-indigo-700 bg-indigo-100/70 px-2 py-0.5 rounded-md font-medium">
            Instant Preview
          </span>
        </div>

        {/* Input variables pill grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
          {livePreview.inputs.map((inp, idx) => (
            <div key={idx} className="bg-white p-2 rounded-lg border border-slate-200">
              <span className="text-[10px] text-slate-500 font-medium block truncate" title={inp.label}>
                {inp.label}
              </span>
              <span className="text-xs font-bold font-mono text-slate-800 mt-0.5 block">
                {inp.value}
              </span>
            </div>
          ))}
        </div>

        {/* Live Result Banner */}
        <div className="flex items-center justify-between p-2.5 rounded-lg bg-white border border-indigo-200 mt-1 shadow-2xs">
          <div>
            <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
              Calculated Outcome:
            </span>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-base font-black font-mono text-[#14263F]">
                {livePreview.expectedFormatted}
              </span>
              <Badge className="bg-emerald-50 text-emerald-800 border-emerald-200 text-[10px] px-1.5 font-bold">
                ✓ Ready
              </Badge>
            </div>
          </div>
          <div className="text-right text-[11px] font-medium text-indigo-900 max-w-xs">
            {livePreview.explanationNote}
          </div>
        </div>
      </div>

      {/* ── 5. Understandable Eligibility Conditions ─────────────── */}
      <div className="p-3 rounded-xl border border-slate-200 bg-white space-y-1.5">
        <Label className="text-xs font-semibold text-slate-800 flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
            Employee Eligibility Condition
          </span>
          <span className="text-[10px] text-slate-400">Who qualifies for this calculation?</span>
        </Label>

        <Select
          value={visualState.eligibilityRule}
          onValueChange={(val: any) =>
            handleVisualStateUpdate({
              ...visualState,
              eligibilityRule: val,
            })
          }
        >
          <SelectTrigger className="h-8 text-xs bg-slate-50 border-slate-200">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="at_least_1_day">
              Employee must have at least 1 payable day in the period (Standard statutory requirement)
            </SelectItem>
            <SelectItem value="full_attendance">
              Employee must have 100% full attendance (Payable Days = Eligible Working Days)
            </SelectItem>
            <SelectItem value="none">
              Applicable to all active employees with attendance records
            </SelectItem>
          </SelectContent>
        </Select>

        <p className="text-[10px] text-slate-500 pt-0.5">
          {getUnderstandableEligibilityText(visualState.eligibilityRule, visualState.eligibilityMinDays)}
        </p>
      </div>

      {/* ── 6. Rounding Rule Selector ────────────────────────────── */}
      <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-white">
        <div className="space-y-0.5">
          <Label className="text-xs font-semibold text-slate-800 flex items-center gap-1">
            <Sliders className="h-3.5 w-3.5 text-slate-500" />
            Final Amount Rounding Rule
          </Label>
          <span className="text-[10px] text-slate-400 block">
            Controls how fractional rupees and paise are rounded
          </span>
        </div>
        <Select
          value={roundingRule}
          onValueChange={(val: any) => {
            onRoundingRuleChange(val);
            if (visualState.patternType === 'percentage_of_base') {
              handleVisualStateUpdate({
                ...visualState,
                percentage: { ...visualState.percentage, roundingRule: val },
              });
            } else if (visualState.patternType === 'pro_rata') {
              handleVisualStateUpdate({
                ...visualState,
                proRata: { ...visualState.proRata, roundingRule: val },
              });
            } else if (visualState.patternType === 'rate_multiply') {
              handleVisualStateUpdate({
                ...visualState,
                rateMultiply: { ...visualState.rateMultiply, roundingRule: val },
              });
            }
          }}
        >
          <SelectTrigger className="h-8 text-xs w-64 bg-slate-50">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="nearest">Round to Nearest Whole Rupee (₹1)</SelectItem>
            <SelectItem value="up">Round Up (Ceil to next ₹1)</SelectItem>
            <SelectItem value="down">Round Down (Truncate paise)</SelectItem>
            <SelectItem value="none">Exact Decimals (Keep paise)</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
