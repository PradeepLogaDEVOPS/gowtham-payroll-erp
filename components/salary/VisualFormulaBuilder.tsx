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
  RoundingMode,
  SlabRow,
  createInitialVisualState,
  visualToTechnicalExpression,
  technicalToVisualExpression,
  getReadableEnglishFormula,
  getUnderstandableEligibilityText,
  generateLivePreviewCalculation,
  getFriendlyLabel,
  getAllowedVariablesForComponent,
  getAllowedCalculationMethodsForComponent,
  detectSlabWarnings,
  COMPONENT_GUIDANCE_TEMPLATES,
  DEFAULT_SAMPLE_TEST_VALUES,
} from '@/lib/salary/visualFormulaHelper';
import {
  APPROVED_VARIABLES,
  formatToHumanReadableFormula,
  normalizeHumanReadableFormula,
  validateFormula,
  testFormula,
} from '@/lib/salary/formulaEngine';
import type { SalaryComponentDefinition } from '@/lib/types/domain';

interface VisualFormulaBuilderProps {
  componentCode: string;
  componentName: string;
  formulaText: string;
  onFormulaChange: (technicalExpression: string) => void;
  roundingRule: RoundingMode;
  onRoundingRuleChange: (rule: RoundingMode) => void;
  allComponents?: SalaryComponentDefinition[];
  simpleMode?: boolean;
}

export function VisualFormulaBuilder({
  componentCode,
  componentName,
  formulaText,
  onFormulaChange,
  roundingRule,
  onRoundingRuleChange,
  allComponents = [],
  simpleMode = true,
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
    } else if (newState.patternType === 'rate_multiply' || newState.patternType === 'hourly_rate') {
      onRoundingRuleChange(newState.rateMultiply.roundingRule);
    } else if (newState.patternType === 'pro_rata' || newState.patternType === 'daily_rate') {
      onRoundingRuleChange(newState.proRata.roundingRule);
    } else if (newState.patternType === 'slab_based' || newState.patternType === 'conditional_rule') {
      onRoundingRuleChange(newState.conditionalRule.roundingRule);
    } else if (newState.patternType === 'basic_calc' || newState.patternType === 'component_math') {
      onRoundingRuleChange(newState.componentMath.roundingRule);
    } else if (newState.patternType === 'fixed_amount' && newState.fixedAmount) {
      onRoundingRuleChange(newState.fixedAmount.roundingRule);
    } else if (newState.patternType === 'step_by_step') {
      onRoundingRuleChange(newState.stepByStep.roundingRule);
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

  // Context-filtered available variables (prevents circular dependencies)
  const availableBaseVariables = useMemo(() => {
    return getAllowedVariablesForComponent(componentCode).map((v) => ({
      id: v.id,
      label: v.label,
    }));
  }, [componentCode]);

  // Valid calculation methods for the selected component
  const allowedMethodKeys = useMemo(() => {
    const allowed = new Set<string>(getAllowedCalculationMethodsForComponent(componentCode));
    // Always keep the currently active method visible if an existing formula uses it
    const p = visualState.patternType;
    if (p === 'pro_rata') allowed.add('daily_rate');
    else if (p === 'rate_multiply') allowed.add('hourly_rate');
    else if (p === 'component_math') allowed.add('basic_calc');
    else allowed.add(p);
    return allowed;
  }, [componentCode, visualState.patternType]);

  const recommendedGuidance = COMPONENT_GUIDANCE_TEMPLATES[(componentCode || '').toLowerCase()];

  const slabWarnings = useMemo(() => {
    if (visualState.patternType !== 'slab_based') return [];
    return detectSlabWarnings(visualState.conditionalRule.slabs || []);
  }, [visualState.patternType, visualState.conditionalRule.slabs]);

  const slabBoundaryPreviews = useMemo(() => {
    if (visualState.patternType !== 'slab_based') return [];
    const expr = visualToTechnicalExpression(visualState);
    return [24, 25, 26, 27, 28].map((days) => {
      const res = testFormula(expr, { ...DEFAULT_SAMPLE_TEST_VALUES, payable_days: days, working_days: 26 }, componentCode);
      return { days, formatted: res.success ? res.formattedResult : '—' };
    });
  }, [visualState, componentCode]);

  // Available metric variables for rate multiplication
  const availableMetricVariables = [
    { id: 'incentive_hours', label: 'Incentive Hours', unit: 'hours' },
    { id: 'ot_hours', label: 'OT Hours', unit: 'hours' },
    { id: 'payable_days', label: 'Payable Days', unit: 'days' },
    { id: 'present_days', label: 'Present Days (P)', unit: 'days' },
    { id: 'scheduled_working_days', label: 'Scheduled Working Days', unit: 'days' },
    { id: 'half_days', label: 'Half Days (HD)', unit: 'days' },
  ];

  return (
    <div className="space-y-4">
      {/* ── 0. Formula Expression Bar (Hidden in Simple Mode for HR users) ──────── */}
      {!simpleMode && (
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

        {/* Dynamic component-specific Quick Insert Badges */}
        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          <span className="text-[10px] font-semibold text-slate-600 mr-0.5">Quick Insert:</span>
          {availableBaseVariables.slice(0, 9).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleInsertReadableToken(item.label)}
              className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-indigo-50 hover:border-indigo-300 hover:text-indigo-900 shadow-2xs transition-all"
            >
              + {item.label}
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
      )}

      {/* ── Guided Setup Progress & Component Guidance ────────────────── */}
      <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/80 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-700">
            <span className="px-2 py-0.5 rounded-full bg-[#14263F] text-white">1. Method</span>
            <span className="text-slate-400">→</span>
            <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200">2. Inputs</span>
            <span className="text-slate-400">→</span>
            <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200">3. Operation &amp; Values</span>
            <span className="text-slate-400">→</span>
            <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200">4. Rounding</span>
            <span className="text-slate-400">→</span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">5. Preview</span>
          </div>
        </div>
        {recommendedGuidance && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1.5 border-t border-slate-200/80 text-xs">
            <div className="text-slate-700">
              <span className="font-semibold text-[#14263F]">Recommended for {componentName}:</span>{' '}
              <span className="text-slate-600">{recommendedGuidance.plainEnglishSummary}</span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-[11px] font-semibold bg-white border-indigo-200 text-indigo-800 hover:bg-indigo-50 shrink-0"
              onClick={() => {
                onRoundingRuleChange(recommendedGuidance.roundingRule);
                onFormulaChange(recommendedGuidance.recommendedExpression);
                setVisualState(technicalToVisualExpression(recommendedGuidance.recommendedExpression, componentCode));
              }}
            >
              Load Recommended
            </Button>
          </div>
        )}
      </div>

      {/* ── 1. Guided Calculation Type Selector ─────────────────── */}
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold text-slate-800 flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
            Step 1: Choose calculation method
          </span>
          <span className="text-[11px] text-slate-500 font-normal">Filtered for {componentName}</span>
        </Label>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {allowedMethodKeys.has('daily_rate') && (
          <button
            type="button"
            onClick={() => handleVisualStateUpdate({ ...visualState, patternType: 'daily_rate' })}
            className={`p-2.5 rounded-xl border text-left transition-all ${
              visualState.patternType === 'daily_rate' || visualState.patternType === 'pro_rata'
                ? 'border-indigo-600 bg-indigo-50/60 shadow-xs ring-1 ring-indigo-600'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <Calendar className={`h-4 w-4 ${visualState.patternType === 'daily_rate' || visualState.patternType === 'pro_rata' ? 'text-indigo-600' : 'text-slate-400'}`} />
            </div>
            <div className="font-semibold text-xs text-slate-800">Daily Rate</div>
            <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">Actual ÷ Days × Payable</div>
          </button>
          )}

          {allowedMethodKeys.has('hourly_rate') && (
          <button
            type="button"
            onClick={() => handleVisualStateUpdate({ ...visualState, patternType: 'hourly_rate' })}
            className={`p-2.5 rounded-xl border text-left transition-all ${
              visualState.patternType === 'hourly_rate' || visualState.patternType === 'rate_multiply'
                ? 'border-indigo-600 bg-indigo-50/60 shadow-xs ring-1 ring-indigo-600'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <Clock className={`h-4 w-4 ${visualState.patternType === 'hourly_rate' || visualState.patternType === 'rate_multiply' ? 'text-indigo-600' : 'text-slate-400'}`} />
            </div>
            <div className="font-semibold text-xs text-slate-800">Hourly Rate</div>
            <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">Hours × Hourly Rate</div>
          </button>
          )}

          {allowedMethodKeys.has('percentage_of_base') && (
          <button
            type="button"
            onClick={() => handleVisualStateUpdate({ ...visualState, patternType: 'percentage_of_base' })}
            className={`p-2.5 rounded-xl border text-left transition-all ${
              visualState.patternType === 'percentage_of_base'
                ? 'border-indigo-600 bg-indigo-50/60 shadow-xs ring-1 ring-indigo-600'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <Percent className={`h-4 w-4 ${visualState.patternType === 'percentage_of_base' ? 'text-indigo-600' : 'text-slate-400'}`} />
            </div>
            <div className="font-semibold text-xs text-slate-800">Percentage of Base</div>
            <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">(Basic + DA) × %</div>
          </button>
          )}

          {allowedMethodKeys.has('slab_based') && (
          <button
            type="button"
            onClick={() => handleVisualStateUpdate({ ...visualState, patternType: 'slab_based' })}
            className={`p-2.5 rounded-xl border text-left transition-all ${
              visualState.patternType === 'slab_based'
                ? 'border-indigo-600 bg-indigo-50/60 shadow-xs ring-1 ring-indigo-600'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <Sliders className={`h-4 w-4 ${visualState.patternType === 'slab_based' ? 'text-indigo-600' : 'text-slate-400'}`} />
            </div>
            <div className="font-semibold text-xs text-slate-800">Slab Based</div>
            <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">Attendance Day Slabs</div>
          </button>
          )}

          {allowedMethodKeys.has('conditional_rule') && (
          <button
            type="button"
            onClick={() => handleVisualStateUpdate({ ...visualState, patternType: 'conditional_rule' })}
            className={`p-2.5 rounded-xl border text-left transition-all ${
              visualState.patternType === 'conditional_rule'
                ? 'border-indigo-600 bg-indigo-50/60 shadow-xs ring-1 ring-indigo-600'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <UserCheck className={`h-4 w-4 ${visualState.patternType === 'conditional_rule' ? 'text-indigo-600' : 'text-slate-400'}`} />
            </div>
            <div className="font-semibold text-xs text-slate-800">Conditional</div>
            <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">If / Else Conditions</div>
          </button>
          )}

          {allowedMethodKeys.has('basic_calc') && (
          <button
            type="button"
            onClick={() => handleVisualStateUpdate({ ...visualState, patternType: 'basic_calc' })}
            className={`p-2.5 rounded-xl border text-left transition-all ${
              visualState.patternType === 'basic_calc' || visualState.patternType === 'component_math'
                ? 'border-indigo-600 bg-indigo-50/60 shadow-xs ring-1 ring-indigo-600'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <Layers className={`h-4 w-4 ${visualState.patternType === 'basic_calc' || visualState.patternType === 'component_math' ? 'text-indigo-600' : 'text-slate-400'}`} />
            </div>
            <div className="font-semibold text-xs text-slate-800">Basic Calculation</div>
            <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">Add / Subtract / Multiply</div>
          </button>
          )}

          {allowedMethodKeys.has('fixed_amount') && (
          <button
            type="button"
            onClick={() => handleVisualStateUpdate({ ...visualState, patternType: 'fixed_amount' })}
            className={`p-2.5 rounded-xl border text-left transition-all ${
              visualState.patternType === 'fixed_amount'
                ? 'border-indigo-600 bg-indigo-50/60 shadow-xs ring-1 ring-indigo-600'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <DollarSign className={`h-4 w-4 ${visualState.patternType === 'fixed_amount' ? 'text-indigo-600' : 'text-slate-400'}`} />
            </div>
            <div className="font-semibold text-xs text-slate-800">Fixed Amount</div>
            <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">Constant ₹ Value</div>
          </button>
          )}

          {allowedMethodKeys.has('step_by_step') && (
          <button
            type="button"
            onClick={() => handleVisualStateUpdate({ ...visualState, patternType: 'step_by_step' })}
            className={`p-2.5 rounded-xl border text-left transition-all ${
              visualState.patternType === 'step_by_step'
                ? 'border-indigo-600 bg-indigo-50/60 shadow-xs ring-1 ring-indigo-600'
                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <Calculator className={`h-4 w-4 ${visualState.patternType === 'step_by_step' ? 'text-indigo-600' : 'text-slate-400'}`} />
            </div>
            <div className="font-semibold text-xs text-slate-800">Step-by-Step</div>
            <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">Multi-step visual builder</div>
          </button>
          )}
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
      {(visualState.patternType === 'pro_rata' || visualState.patternType === 'daily_rate') && (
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
                  <SelectItem value="basic_plus_da">Basic + DA</SelectItem>
                  <SelectItem value="actual_hra">Actual HRA</SelectItem>
                  <SelectItem value="actual_other_allowance">Actual Other Allowance</SelectItem>
                  <SelectItem value="actual_el_wages">Actual EL Wages</SelectItem>
                  <SelectItem value="actual_conveyance">Actual Conveyance</SelectItem>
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
                  <SelectItem value="1">None (1 — Reference Rate only)</SelectItem>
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
                  <SelectItem value="scheduled_working_days">Scheduled Working Days (Standard)</SelectItem>
                  <SelectItem value="calendar_days">Calendar Days (e.g. 30/31)</SelectItem>
                  <SelectItem value="working_days">Eligible Working Days</SelectItem>
                  <SelectItem value="30">Fixed 30 Days (Conveyance)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      )}

      {/* PATTERN B: Rate x Metric (Incentive OT Hours x Rate) */}
      {(visualState.patternType === 'rate_multiply' || visualState.patternType === 'hourly_rate') && (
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
      {(visualState.patternType === 'component_math' || visualState.patternType === 'basic_calc') && (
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

      {/* PATTERN D: Multi-Condition Visual Rule Builder (AND / OR) */}
      {visualState.patternType === 'conditional_rule' && (
        <MultiConditionRuleBuilder
          formulaText={formulaText}
          onApplyExpression={(expr) => {
            onFormulaChange(expr);
            setReadableInput(formatToHumanReadableFormula(expr));
          }}
          visualState={visualState}
          onVisualStateUpdate={handleVisualStateUpdate}
        />
      )}

      {/* PATTERN E: Slab-Based Calculation (IF ... THEN ... ELSE with BETWEEN) */}
      {visualState.patternType === 'slab_based' && (
        <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-xs text-slate-800">Slab-Based Rules (Evaluated Top to Bottom)</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs gap-1"
              onClick={() => {
                const nextSlab: SlabRow = {
                  id: `slab_${Date.now()}`,
                  field: 'payable_days',
                  operator: '>=',
                  value: 20,
                  resultAmount: 300,
                };
                handleVisualStateUpdate({
                  ...visualState,
                  conditionalRule: {
                    ...visualState.conditionalRule,
                    slabs: [...(visualState.conditionalRule.slabs || []), nextSlab],
                  },
                });
              }}
            >
              <Plus className="h-3 w-3" /> Add Slab
            </Button>
          </div>
          <div className="space-y-2">
            {(visualState.conditionalRule.slabs || []).map((slab, idx) => (
              <div key={slab.id} className="flex flex-wrap items-center gap-2 bg-white p-2.5 rounded-lg border border-slate-200">
                <span className="text-[11px] font-bold text-indigo-700 w-6">IF</span>
                <Select
                  value={slab.field}
                  onValueChange={(val) => {
                    const slabs = [...(visualState.conditionalRule.slabs || [])];
                    slabs[idx] = { ...slabs[idx], field: val };
                    handleVisualStateUpdate({ ...visualState, conditionalRule: { ...visualState.conditionalRule, slabs } });
                  }}
                >
                  <SelectTrigger className="h-8 text-xs w-40 bg-white"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {availableBaseVariables.map((v) => (
                      <SelectItem key={v.id} value={v.id}>{v.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={slab.operator}
                  onValueChange={(val: any) => {
                    const slabs = [...(visualState.conditionalRule.slabs || [])];
                    slabs[idx] = { ...slabs[idx], operator: val };
                    handleVisualStateUpdate({ ...visualState, conditionalRule: { ...visualState.conditionalRule, slabs } });
                  }}
                >
                  <SelectTrigger className="h-8 text-xs w-28 bg-white"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value=">=">&gt;= (At least)</SelectItem>
                    <SelectItem value="<=">&lt;= (At most)</SelectItem>
                    <SelectItem value=">">&gt; (Greater)</SelectItem>
                    <SelectItem value="<">&lt; (Less)</SelectItem>
                    <SelectItem value="==">= (Equal)</SelectItem>
                    <SelectItem value="between">Between</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  type="number"
                  className="h-8 text-xs w-20 font-mono"
                  value={slab.value}
                  onChange={(e) => {
                    const slabs = [...(visualState.conditionalRule.slabs || [])];
                    slabs[idx] = { ...slabs[idx], value: Number(e.target.value) || 0 };
                    handleVisualStateUpdate({ ...visualState, conditionalRule: { ...visualState.conditionalRule, slabs } });
                  }}
                />
                {slab.operator === 'between' && (
                  <>
                    <span className="text-xs text-slate-500">and</span>
                    <Input
                      type="number"
                      className="h-8 text-xs w-20 font-mono"
                      value={slab.maxValue ?? slab.value}
                      onChange={(e) => {
                        const slabs = [...(visualState.conditionalRule.slabs || [])];
                        slabs[idx] = { ...slabs[idx], maxValue: Number(e.target.value) || 0 };
                        handleVisualStateUpdate({ ...visualState, conditionalRule: { ...visualState.conditionalRule, slabs } });
                      }}
                    />
                  </>
                )}
                <span className="text-[11px] font-bold text-slate-600">THEN ₹</span>
                <Input
                  type="number"
                  className="h-8 text-xs w-24 font-mono font-bold"
                  value={slab.resultAmount}
                  onChange={(e) => {
                    const slabs = [...(visualState.conditionalRule.slabs || [])];
                    slabs[idx] = { ...slabs[idx], resultAmount: Number(e.target.value) || 0 };
                    handleVisualStateUpdate({ ...visualState, conditionalRule: { ...visualState.conditionalRule, slabs } });
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 p-0 text-slate-400 hover:text-rose-600"
                  onClick={() => {
                    const slabs = (visualState.conditionalRule.slabs || []).filter((_, i) => i !== idx);
                    handleVisualStateUpdate({ ...visualState, conditionalRule: { ...visualState.conditionalRule, slabs } });
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
            <div className="flex items-center gap-2 bg-white p-2.5 rounded-lg border border-slate-200">
              <span className="text-[11px] font-bold text-slate-600">ELSE (Default) ₹</span>
              <Input
                type="number"
                className="h-8 text-xs w-24 font-mono font-bold"
                value={visualState.conditionalRule.falseAmount ?? 0}
                onChange={(e) =>
                  handleVisualStateUpdate({
                    ...visualState,
                    conditionalRule: { ...visualState.conditionalRule, falseAmount: Number(e.target.value) || 0 },
                  })
                }
              />
            </div>

            {slabWarnings.length > 0 && (
              <div className="p-2.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-[11px] space-y-1">
                {slabWarnings.map((w, idx) => (
                  <div key={idx} className="font-medium">• {w}</div>
                ))}
              </div>
            )}

            {slabBoundaryPreviews.length > 0 && (
              <div className="p-2.5 rounded-lg border border-slate-200 bg-white space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-700">Boundary Value Preview (by Payable Days)</div>
                <div className="grid grid-cols-5 gap-1.5 text-center">
                  {slabBoundaryPreviews.map((b) => (
                    <div key={b.days} className="rounded border border-slate-200 bg-slate-50 p-1.5">
                      <div className="text-[10px] text-slate-500">{b.days} Days</div>
                      <div className="text-xs font-bold font-mono text-[#14263F]">{b.formatted}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* PATTERN F: Fixed Amount */}
      {visualState.patternType === 'fixed_amount' && (
        <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
          <Label className="text-xs font-semibold text-slate-800">Fixed Monthly Amount (₹)</Label>
          <Input
            type="number"
            className="h-9 text-sm font-mono font-bold bg-white max-w-xs"
            value={visualState.fixedAmount?.amount ?? 0}
            onChange={(e) =>
              handleVisualStateUpdate({
                ...visualState,
                fixedAmount: {
                  amount: Number(e.target.value) || 0,
                  roundingRule: visualState.fixedAmount?.roundingRule || 'none',
                },
              })
            }
          />
        </div>
      )}

      {/* PATTERN G: Custom Step-by-Step Visual Calculator */}
      {visualState.patternType === 'step_by_step' && (
        <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-xs text-slate-800">Visual Step-by-Step Formula Builder</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs gap-1"
              onClick={() =>
                handleVisualStateUpdate({
                  ...visualState,
                  stepByStep: {
                    ...visualState.stepByStep,
                    terms: [
                      ...visualState.stepByStep.terms,
                      { id: `step_${Date.now()}`, type: 'variable', value: 'payable_days', operatorBefore: '*' },
                    ],
                  },
                })
              }
            >
              <Plus className="h-3 w-3" /> Add Step
            </Button>
          </div>
          <div className="space-y-2">
            {visualState.stepByStep.terms.map((term, idx) => (
              <div key={term.id} className="flex flex-wrap items-center gap-2 bg-white p-2 rounded-lg border border-slate-200">
                {idx > 0 && (
                  <div className="flex items-center gap-1">
                    {(['+', '-', '*', '/'] as const).map((op) => (
                      <button
                        key={op}
                        type="button"
                        onClick={() => {
                          const terms = [...visualState.stepByStep.terms];
                          terms[idx] = { ...terms[idx], operatorBefore: op };
                          handleVisualStateUpdate({ ...visualState, stepByStep: { ...visualState.stepByStep, terms } });
                        }}
                        className={`h-7 w-7 rounded font-mono font-bold text-xs border ${
                          term.operatorBefore === op
                            ? 'bg-[#14263F] text-white border-[#14263F]'
                            : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        {op === '*' ? '×' : op === '/' ? '÷' : op}
                      </button>
                    ))}
                  </div>
                )}
                <Select
                  value={term.type}
                  onValueChange={(val: 'variable' | 'number' | 'function') => {
                    const terms = [...visualState.stepByStep.terms];
                    terms[idx] = { ...terms[idx], type: val, value: val === 'number' ? '1' : 'actual_basic' };
                    handleVisualStateUpdate({ ...visualState, stepByStep: { ...visualState.stepByStep, terms } });
                  }}
                >
                  <SelectTrigger className="h-8 text-xs w-28 bg-white"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="variable">Input Field</SelectItem>
                    <SelectItem value="number">Number</SelectItem>
                    <SelectItem value="function">Min / Max / Round</SelectItem>
                  </SelectContent>
                </Select>
                {term.type === 'number' ? (
                  <Input
                    type="number"
                    step="any"
                    className="h-8 text-xs w-28 font-mono"
                    value={term.value}
                    onChange={(e) => {
                      const terms = [...visualState.stepByStep.terms];
                      terms[idx] = { ...terms[idx], value: e.target.value };
                      handleVisualStateUpdate({ ...visualState, stepByStep: { ...visualState.stepByStep, terms } });
                    }}
                  />
                ) : (
                  <Select
                    value={term.value}
                    onValueChange={(val) => {
                      const terms = [...visualState.stepByStep.terms];
                      terms[idx] = { ...terms[idx], value: val };
                      handleVisualStateUpdate({ ...visualState, stepByStep: { ...visualState.stepByStep, terms } });
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs flex-1 min-w-[160px] bg-white"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {availableBaseVariables.map((v) => (
                        <SelectItem key={v.id} value={v.id}>{v.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                {idx > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 w-8 p-0 text-slate-400 hover:text-rose-600"
                    onClick={() => {
                      const terms = visualState.stepByStep.terms.filter((_, i) => i !== idx);
                      handleVisualStateUpdate({ ...visualState, stepByStep: { ...visualState.stepByStep, terms } });
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Unified Calculation Rounding Selector (5 Options) */}
      <div className="p-3 rounded-xl border border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <Label className="text-xs font-semibold text-slate-800 block">Step 4: Configure Rounding</Label>
          <span className="text-[11px] text-slate-500">Choose how decimal paise should be rounded in payroll calculations</span>
        </div>
        <Select
          value={roundingRule}
          onValueChange={(val: RoundingMode) => {
            onRoundingRuleChange(val);
            const next = { ...visualState };
            next.percentage = { ...next.percentage, roundingRule: val };
            next.rateMultiply = { ...next.rateMultiply, roundingRule: val };
            next.proRata = { ...next.proRata, roundingRule: val };
            next.componentMath = { ...next.componentMath, roundingRule: val };
            next.conditionalRule = { ...next.conditionalRule, roundingRule: val };
            next.stepByStep = { ...next.stepByStep, roundingRule: val };
            if (next.fixedAmount) next.fixedAmount = { ...next.fixedAmount, roundingRule: val };
            handleVisualStateUpdate(next);
          }}
        >
          <SelectTrigger className="h-9 text-xs w-full sm:w-80 bg-slate-50 border-slate-200">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">No rounding – retain decimal values</SelectItem>
            <SelectItem value="2dp">2 decimal places – ₹100.456 becomes ₹100.46</SelectItem>
            <SelectItem value="nearest">Nearest rupee – ₹100.60 becomes ₹101</SelectItem>
            <SelectItem value="up">Round up – ₹100.01 becomes ₹101</SelectItem>
            <SelectItem value="down">Round down – ₹100.99 becomes ₹100</SelectItem>
          </SelectContent>
        </Select>
      </div>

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
            } else if (visualState.patternType === 'pro_rata' || visualState.patternType === 'daily_rate') {
              handleVisualStateUpdate({
                ...visualState,
                proRata: { ...visualState.proRata, roundingRule: val },
              });
            } else if (visualState.patternType === 'rate_multiply' || visualState.patternType === 'hourly_rate') {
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

interface RuleConditionRow {
  id: string;
  variable: string;
  operator: '>=' | '<=' | '==' | '!=' | '>' | '<';
  value: string;
}

function MultiConditionRuleBuilder({
  onApplyExpression,
  visualState,
}: {
  formulaText: string;
  onApplyExpression: (expr: string) => void;
  visualState: VisualFormulaState;
  onVisualStateUpdate: (next: VisualFormulaState) => void;
}) {
  const [combinator, setCombinator] = useState<'AND' | 'OR'>('AND');
  const [conditions, setConditions] = useState<RuleConditionRow[]>([
    {
      id: 'c1',
      variable: visualState.conditionalRule.conditionField || 'payable_days',
      operator: (visualState.conditionalRule.conditionOperator as any) || '>=',
      value:
        visualState.conditionalRule.compareTarget === 'working_days'
          ? 'scheduled_working_days'
          : String(visualState.conditionalRule.compareValue ?? 26),
    },
  ]);
  const [thenResult, setThenResult] = useState<string>(String(visualState.conditionalRule.trueAmount ?? 750));
  const [elseResult, setElseResult] = useState<string>(String(visualState.conditionalRule.falseAmount ?? 0));

  const compileAndEmit = (
    nextConds: RuleConditionRow[],
    nextComb: 'AND' | 'OR',
    nextThen: string,
    nextElse: string
  ) => {
    const parts = nextConds.map((c) => `${c.variable} ${c.operator} ${c.value || '0'}`);
    const condExpr =
      parts.length === 0
        ? '1 == 1'
        : parts.length === 1
        ? parts[0]
        : `${nextComb}(${parts.join(', ')})`;
    const expr = `IF(${condExpr}, ${nextThen || '0'}, ${nextElse || '0'})`;
    onApplyExpression(expr);
  };

  const addCondition = () => {
    const next = [
      ...conditions,
      { id: `c_${Date.now()}`, variable: 'absent_days', operator: '<=' as const, value: '1' },
    ];
    setConditions(next);
    compileAndEmit(next, combinator, thenResult, elseResult);
  };

  const removeCondition = (id: string) => {
    if (conditions.length <= 1) return;
    const next = conditions.filter((c) => c.id !== id);
    setConditions(next);
    compileAndEmit(next, combinator, thenResult, elseResult);
  };

  const moveCondition = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= conditions.length) return;
    const next = [...conditions];
    const tmp = next[idx];
    next[idx] = next[target];
    next[target] = tmp;
    setConditions(next);
    compileAndEmit(next, combinator, thenResult, elseResult);
  };

  const updateCondition = (id: string, patch: Partial<RuleConditionRow>) => {
    const next = conditions.map((c) => (c.id === id ? { ...c, ...patch } : c));
    setConditions(next);
    compileAndEmit(next, combinator, thenResult, elseResult);
  };

  return (
    <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-xs text-slate-800">
          Visual Rule Conditions (AND / OR Builder)
        </span>
        <div className="flex items-center gap-1.5">
          <Select
            value={combinator}
            onValueChange={(v: 'AND' | 'OR') => {
              setCombinator(v);
              compileAndEmit(conditions, v, thenResult, elseResult);
            }}
          >
            <SelectTrigger className="h-7 text-[11px] w-24 bg-white">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="AND">Match ALL (AND)</SelectItem>
              <SelectItem value="OR">Match ANY (OR)</SelectItem>
            </SelectContent>
          </Select>
          <Button type="button" variant="outline" size="sm" className="h-7 text-[11px] bg-white" onClick={addCondition}>
            <Plus className="h-3 w-3 mr-1" /> Add Condition
          </Button>
        </div>
      </div>

      <div className="space-y-2">
        {conditions.map((cond, idx) => (
          <div key={cond.id} className="grid grid-cols-12 gap-1.5 items-center bg-white p-2 rounded-lg border border-slate-200">
            <div className="col-span-5">
              <Select value={cond.variable} onValueChange={(v) => updateCondition(cond.id, { variable: v })}>
                <SelectTrigger className="h-7 text-[11px] bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {APPROVED_VARIABLES.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {v.label} ({v.id})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-2">
              <Select
                value={cond.operator}
                onValueChange={(v: any) => updateCondition(cond.id, { operator: v })}
              >
                <SelectTrigger className="h-7 text-[11px] bg-white font-mono">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value=">=">&gt;=</SelectItem>
                  <SelectItem value="<=">&lt;=</SelectItem>
                  <SelectItem value="==">==</SelectItem>
                  <SelectItem value="!=">!=</SelectItem>
                  <SelectItem value=">">&gt;</SelectItem>
                  <SelectItem value="<">&lt;</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-3">
              <Input
                type="text"
                className="h-7 text-[11px] font-mono bg-white"
                value={cond.value}
                placeholder="Value or variable"
                onChange={(e) => updateCondition(cond.id, { value: e.target.value })}
              />
            </div>
            <div className="col-span-2 flex items-center justify-end gap-0.5">
              <Button type="button" variant="ghost" size="sm" className="h-6 px-1 text-[10px]" onClick={() => moveCondition(idx, -1)} disabled={idx === 0}>
                ↑
              </Button>
              <Button type="button" variant="ghost" size="sm" className="h-6 px-1 text-[10px]" onClick={() => moveCondition(idx, 1)} disabled={idx === conditions.length - 1}>
                ↓
              </Button>
              <Button type="button" variant="ghost" size="sm" className="h-6 px-1 text-[10px] text-rose-600" onClick={() => removeCondition(cond.id)} disabled={conditions.length <= 1}>
                ×
              </Button>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-white p-2.5 rounded-lg border border-slate-200">
        <div>
          <Label className="text-[11px] font-semibold text-emerald-800 block mb-1">Then Result (₹ or Expression)</Label>
          <Input
            type="text"
            className="h-8 text-xs font-mono"
            value={thenResult}
            onChange={(e) => {
              setThenResult(e.target.value);
              compileAndEmit(conditions, combinator, e.target.value, elseResult);
            }}
          />
        </div>
        <div>
          <Label className="text-[11px] font-semibold text-slate-600 block mb-1">Else Result (₹ or Expression)</Label>
          <Input
            type="text"
            className="h-8 text-xs font-mono"
            value={elseResult}
            onChange={(e) => {
              setElseResult(e.target.value);
              compileAndEmit(conditions, combinator, thenResult, e.target.value);
            }}
          />
        </div>
      </div>
    </div>
  );
}
