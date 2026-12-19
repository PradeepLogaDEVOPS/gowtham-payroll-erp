'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Calculator,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Play,
  History,
  Info,
  Calendar,
  Layers,
  ArrowRight,
  Plus,
  Minus,
  Percent,
  RotateCcw,
  Sliders,
  DollarSign,
  Clock,
  UserCheck,
  Code2,
  Wand2,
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
  APPROVED_VARIABLES,
  validateFormula,
  testFormula,
  BonusConfig,
  evaluateBonusConfig,
  formatToHumanReadableFormula,
} from '@/lib/salary/formulaEngine';
import { VisualFormulaBuilder } from './VisualFormulaBuilder';
import { DEFAULT_SAMPLE_TEST_VALUES, getFriendlyLabel } from '@/lib/salary/visualFormulaHelper';
import type { SalaryComponentDefinition } from '@/lib/types/domain';

interface FormulaBuilderSectionProps {
  componentCode: string;
  componentName: string;
  formulaName: string;
  setFormulaName: (val: string) => void;
  formulaText: string;
  setFormulaText: (val: string) => void;
  bonusConfig: BonusConfig;
  setBonusConfig: (val: BonusConfig) => void;
  roundingRule: 'nearest' | 'up' | 'down' | 'none';
  setRoundingRule: (val: 'nearest' | 'up' | 'down' | 'none') => void;
  rateMultiplier: number;
  setRateMultiplier: (val: number) => void;
  allComponents: SalaryComponentDefinition[];
  changeReason: string;
  setChangeReason: (val: string) => void;
}

export function FormulaBuilderSection({
  componentCode,
  componentName,
  formulaName,
  setFormulaName,
  formulaText,
  setFormulaText,
  bonusConfig,
  setBonusConfig,
  roundingRule,
  setRoundingRule,
  rateMultiplier,
  setRateMultiplier,
  allComponents,
  changeReason,
  setChangeReason,
}: FormulaBuilderSectionProps) {
  // Mode selection: Visual Builder (default) vs Advanced Technical Expression
  const [editorMode, setEditorMode] = useState<'visual' | 'advanced'>('visual');

  const [selectedCategory, setSelectedCategory] = useState<'all' | 'master' | 'earned' | 'attendance' | 'rates'>('all');
  const [testValues, setTestValues] = useState<Record<string, number>>(DEFAULT_SAMPLE_TEST_VALUES);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    result?: number;
    formattedResult?: string;
    error?: string;
    resolvedVariables?: Record<string, number>;
  } | null>(null);
  const [testing, setTesting] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [formulaVersions, setFormulaVersions] = useState<any[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Other components excluding self (to prevent circular / self references)
  const otherComponents = useMemo(() => {
    return allComponents.filter((c) => c.code !== componentCode);
  }, [allComponents, componentCode]);

  // Existing component formulas map for cycle detection
  const existingFormulasMap = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const c of allComponents) {
      if (c.code !== componentCode && c.formulaDefinition?.variables) {
        map[c.code] = c.formulaDefinition.variables;
      }
    }
    return map;
  }, [allComponents, componentCode]);

  // Real-time validation
  const validation = useMemo(() => {
    return validateFormula(formulaText, componentCode, existingFormulasMap);
  }, [formulaText, componentCode, existingFormulasMap]);

  // Initialize and automatically populate test values for ALL detected variables
  // Ensures non-technical users NEVER encounter missing-variable errors
  useEffect(() => {
    if (validation.variables.length > 0) {
      setTestValues((prev) => {
        const next = { ...prev };
        for (const v of validation.variables) {
          if (next[v] === undefined) {
            const meta = APPROVED_VARIABLES.find((m) => m.id === v);
            next[v] = DEFAULT_SAMPLE_TEST_VALUES[v] ?? (meta ? meta.exampleValue : 100);
          }
        }
        return next;
      });
    }
  }, [validation.variables]);

  // Insert token at cursor in Advanced Mode
  const insertToken = (token: string) => {
    if (textareaRef.current) {
      const el = textareaRef.current;
      const start = el.selectionStart || 0;
      const end = el.selectionEnd || 0;
      const before = formulaText.substring(0, start);
      const after = formulaText.substring(end);
      const needsSpaceBefore = before.length > 0 && !before.endsWith(' ') && !before.endsWith('(');
      const needsSpaceAfter = after.length > 0 && !after.startsWith(' ') && !after.startsWith(')');
      const insertion = `${needsSpaceBefore ? ' ' : ''}${token}${needsSpaceAfter ? ' ' : ''}`;
      const newText = before + insertion + after;
      setFormulaText(newText);
      setTimeout(() => {
        el.focus();
        const nextPos = start + insertion.length;
        el.setSelectionRange(nextPos, nextPos);
      }, 10);
    } else {
      setFormulaText(`${formulaText} ${token}`.trim());
    }
  };

  // Run Safe Formula Test
  const handleRunTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      // Ensure all detected variables have values in test payload to prevent missing variable errors
      const safeTestPayload: Record<string, number> = { ...DEFAULT_SAMPLE_TEST_VALUES, ...testValues };
      for (const v of validation.variables) {
        if (safeTestPayload[v] === undefined) {
          const meta = APPROVED_VARIABLES.find((m) => m.id === v);
          safeTestPayload[v] = meta ? meta.exampleValue : 100;
        }
      }

      // If bonus component, test through both AST evaluator and evaluateBonusConfig
      if (componentCode === 'statutory_bonus' && bonusConfig) {
        const bonusRes = evaluateBonusConfig(bonusConfig, safeTestPayload);
        if (!bonusRes.eligible) {
          setTestResult({
            success: false,
            error: bonusRes.reason || 'Employee not eligible under configured conditions',
          });
          return;
        }
      }

      // Evaluate formula
      const res = testFormula(
        formulaText,
        safeTestPayload,
        componentCode,
        existingFormulasMap
      );
      setTestResult(res);
    } catch (err: any) {
      setTestResult({
        success: false,
        error: err?.message || 'Error executing formula test',
      });
    } finally {
      setTesting(false);
    }
  };

  // Fetch Version History
  const fetchVersionHistory = async () => {
    try {
      setLoadingVersions(true);
      const res = await fetch(`/api/v1/salary/components?versionsFor=${encodeURIComponent(componentCode)}`);
      const data = await res.json();
      if (data.ok && Array.isArray(data.versions)) {
        setFormulaVersions(data.versions);
      }
    } catch (e) {
      console.warn('Error fetching formula versions:', e);
    } finally {
      setLoadingVersions(false);
    }
  };

  // Filtered variables palette for Advanced Mode
  const filteredVariables = useMemo(() => {
    if (selectedCategory === 'all') return APPROVED_VARIABLES;
    if (selectedCategory === 'rates') {
      return APPROVED_VARIABLES.filter(
        (v) => v.category === 'rates' || v.id === 'rate_per_day' || v.id === 'incentive_rate_per_hour'
      );
    }
    return APPROVED_VARIABLES.filter((v) => v.category === selectedCategory);
  }, [selectedCategory]);

  return (
    <div className="space-y-4 pt-2 border-t border-slate-200">
      {/* ── Section Title, History & Mode Switcher ────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-[#14263F] text-white">
            <Calculator className="h-4 w-4 text-[#C5A46D]" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-[#14263F] flex items-center gap-1.5">
              Salary Formula Builder
              <Badge className="bg-[#14263F] text-white text-[9px] px-1.5 py-0">Sandboxed Engine</Badge>
            </h4>
            <span className="text-[10px] text-slate-500">
              {editorMode === 'visual'
                ? 'Create payroll formulas visually without typing code'
                : 'Advanced developer mode with raw formula expression'}
            </span>
          </div>
        </div>

        {/* Action Controls: History & Mode Switcher */}
        <div className="flex items-center gap-1.5">
          {/* Mode Switcher Button Group */}
          <div className="inline-flex rounded-lg border border-slate-300 p-0.5 bg-white shadow-2xs">
            <button
              type="button"
              onClick={() => setEditorMode('visual')}
              className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-all flex items-center gap-1 ${
                editorMode === 'visual'
                  ? 'bg-[#14263F] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Wand2 className="h-3 w-3 text-[#C5A46D]" />
              Visual Builder
            </button>
            <button
              type="button"
              onClick={() => setEditorMode('advanced')}
              className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-all flex items-center gap-1 ${
                editorMode === 'advanced'
                  ? 'bg-[#14263F] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Code2 className="h-3 w-3" />
              Advanced Mode
            </button>
          </div>

          {/* Version History Toggle */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (!showHistory) fetchVersionHistory();
              setShowHistory(!showHistory);
            }}
            className="h-7 px-2 text-[10px] gap-1 border-slate-200 text-slate-700 hover:bg-slate-100"
          >
            <History className="h-3 w-3 text-slate-500" />
            {showHistory ? 'Hide History' : 'History'}
          </Button>
        </div>
      </div>

      {/* ── Version History Drawer ───────────────────────────────── */}
      {showHistory && (
        <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/80 space-y-2 text-xs">
          <div className="flex justify-between items-center border-b pb-1.5 border-slate-200">
            <span className="font-bold text-[#14263F] text-[11px] flex items-center gap-1">
              <History className="h-3.5 w-3.5 text-[#C5A46D]" />
              Formula Version History ({formulaVersions.length})
            </span>
            <span className="text-[10px] text-slate-400">Audit trail of revisions</span>
          </div>

          {loadingVersions ? (
            <div className="py-4 text-center text-slate-400 text-xs">Loading versions...</div>
          ) : formulaVersions.length === 0 ? (
            <div className="py-3 text-center text-slate-400 text-xs">No prior versions logged yet.</div>
          ) : (
            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
              {formulaVersions.map((v) => (
                <div
                  key={v.id}
                  className="p-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-semibold text-slate-800 text-[11px] flex items-center gap-1.5">
                      <Badge variant="outline" className="text-[9px] font-mono px-1 py-0 bg-slate-50">
                        v{v.version}
                      </Badge>
                      <span>{v.formulaName || v.componentCode}</span>
                    </div>
                    <div className="font-mono text-[10px] text-slate-500 mt-0.5">{v.formulaText}</div>
                    <div className="text-[9px] text-slate-400 mt-0.5">
                      {v.changeReason || 'No change reason provided'}
                    </div>
                  </div>
                  <div className="text-right shrink-0 text-[10px] text-slate-400">
                    <div>{v.createdBy || 'system'}</div>
                    <div className="font-mono text-[9px]">{new Date(v.createdAt).toLocaleDateString()}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── Formula Name ─────────────────────────────────────────── */}
      <div className="space-y-1">
        <Label className="text-[11px] font-semibold text-slate-700">Formula Rule Name</Label>
        <Input
          type="text"
          className="h-8 text-xs font-medium"
          placeholder="e.g. Statutory Bonus 8.33% or Incentive Hourly Rate"
          value={formulaName}
          onChange={(e) => setFormulaName(e.target.value)}
        />
      </div>

      {/* ══════════════════════════════════════════════════════════════
          PRIMARY INTERFACE: VISUAL NO-CODE FORMULA BUILDER
      ══════════════════════════════════════════════════════════════ */}
      {editorMode === 'visual' ? (
        <VisualFormulaBuilder
          componentCode={componentCode}
          componentName={componentName}
          formulaText={formulaText}
          onFormulaChange={setFormulaText}
          roundingRule={roundingRule}
          onRoundingRuleChange={setRoundingRule}
          allComponents={allComponents}
        />
      ) : (
        /* ══════════════════════════════════════════════════════════════
            SECONDARY INTERFACE: ADVANCED TECHNICAL EXPRESSION
        ══════════════════════════════════════════════════════════════ */
        <div className="space-y-3.5 p-3.5 rounded-xl border border-slate-200 bg-slate-50/50">
          <div className="flex items-center justify-between text-xs border-b pb-2 border-slate-200">
            <span className="font-semibold text-slate-800 flex items-center gap-1.5">
              <Code2 className="h-4 w-4 text-indigo-600" />
              Advanced Formula Expression Editor
            </span>
            <span className="text-[10px] text-slate-500">
              Direct expression mode for technical administrators
            </span>
          </div>

          {/* Mathematical Operators & Quick Inserts Toolbar */}
          <div className="space-y-1">
            <Label className="text-[10px] font-semibold text-slate-600">Quick Operators & Functions</Label>
            <div className="flex flex-wrap items-center gap-1 bg-white p-1.5 rounded-lg border border-slate-200">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => insertToken('+')}
                className="h-6 w-7 p-0 text-xs font-bold border-slate-300"
              >
                +
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => insertToken('-')}
                className="h-6 w-7 p-0 text-xs font-bold border-slate-300"
              >
                -
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => insertToken('*')}
                className="h-6 w-7 p-0 text-xs font-bold border-slate-300"
              >
                ×
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => insertToken('/')}
                className="h-6 w-7 p-0 text-xs font-bold border-slate-300"
              >
                ÷
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => insertToken('(')}
                className="h-6 w-7 p-0 text-xs font-mono font-bold border-slate-300"
              >
                (
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => insertToken(')')}
                className="h-6 w-7 p-0 text-xs font-mono font-bold border-slate-300"
              >
                )
              </Button>
              <span className="h-4 w-[1px] bg-slate-300 mx-1" />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => insertToken('ROUND(')}
                className="h-6 px-1.5 text-[10px] font-mono border-indigo-200 text-indigo-700 bg-indigo-50/50"
              >
                ROUND(x, 0)
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => insertToken('IF(')}
                className="h-6 px-1.5 text-[10px] font-mono border-indigo-200 text-indigo-700 bg-indigo-50/50"
              >
                IF(cond, val1, val2)
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => insertToken('0.0833')}
                className="h-6 px-1.5 text-[10px] font-mono border-amber-200 text-amber-800 bg-amber-50/50"
              >
                8.33% (0.0833)
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setFormulaText('')}
                className="h-6 px-1.5 text-[10px] text-slate-400 hover:text-rose-600 ml-auto"
              >
                <RotateCcw className="h-3 w-3" /> Clear
              </Button>
            </div>
          </div>

          {/* Allowlisted Variables Palette */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] text-slate-600">
              <Label className="font-semibold text-slate-600">Allowlisted Salary Variables</Label>
              <div className="flex items-center gap-1">
                {(['all', 'master', 'earned', 'attendance', 'rates'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`text-[9px] px-1.5 py-0.5 rounded capitalize ${
                      selectedCategory === cat
                        ? 'bg-[#14263F] text-white font-bold'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-2 rounded-lg border border-slate-200 bg-white max-h-28 overflow-y-auto flex flex-wrap gap-1">
              {filteredVariables.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => insertToken(v.id)}
                  className="p-1 rounded text-left border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-300 text-[10px] flex items-center gap-1 transition-colors"
                >
                  <span className="font-semibold text-slate-800">{v.label}</span>
                  <span className="font-mono text-[9px] text-slate-400">[{v.id}]</span>
                </button>
              ))}
            </div>
          </div>

          {/* Technical Expression Textarea */}
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-slate-700">Formula Expression</Label>
            <textarea
              ref={textareaRef}
              rows={3}
              className={`w-full text-xs font-mono p-2.5 rounded-lg border bg-white focus:ring-1 focus:outline-none transition-all ${
                validation.isValid
                  ? 'border-slate-300 focus:border-[#14263F] focus:ring-[#14263F]'
                  : 'border-rose-400 bg-rose-50/20 focus:border-rose-500 focus:ring-rose-400'
              }`}
              placeholder="e.g. ROUND((earned_basic + earned_da) * (8.33 / 100), 0) or ot_hours * incentive_rate"
              value={formulaText}
              onChange={(e) => setFormulaText(e.target.value)}
            />
          </div>
        </div>
      )}

      {/* ── Real-Time Validation Status Alert ────────────────────── */}
      <div
        className={`p-2.5 rounded-xl text-xs flex items-center justify-between gap-2 border shadow-2xs ${
          validation.isValid
            ? 'bg-emerald-50/80 border-emerald-200 text-emerald-900'
            : 'bg-rose-50 border-rose-200 text-rose-800'
        }`}
      >
        <div className="flex items-center gap-2">
          {validation.isValid ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
          )}
          <span className="text-[11px] font-medium">
            {validation.isValid
              ? `Valid Formula Expression (${validation.variables.length} component${
                  validation.variables.length === 1 ? '' : 's'
                } bound: ${validation.variables.join(', ') || 'constant'})`
              : validation.error}
          </span>
        </div>

        <Button
          type="button"
          size="sm"
          onClick={handleRunTest}
          disabled={!validation.isValid || testing}
          className="h-7 px-3 text-[11px] font-semibold rounded-lg gap-1.5 shadow-xs shrink-0"
          style={{ background: '#14263F', color: '#FFFFFF' }}
        >
          <Play className="h-3 w-3 text-[#C5A46D]" />
          {testing ? 'Evaluating...' : 'Test Formula'}
        </Button>
      </div>

      {/* ── Auto-Populated Interactive Test Panel ─────────────────── */}
      <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5 text-xs">
        <div className="flex justify-between items-center">
          <span className="font-bold text-[#14263F] text-[11px] flex items-center gap-1.5">
            <Calculator className="h-3.5 w-3.5 text-[#C5A46D]" />
            Formula Test & Verification Panel
          </span>
          <span className="text-[10px] text-slate-400">
            Automatically populated with realistic sample data
          </span>
        </div>

        {/* Global Human-Readable Formula Display */}
        <div className="flex items-center justify-between bg-white px-3 py-2 rounded-lg border border-slate-200 text-xs shadow-2xs">
          <span className="text-[10px] uppercase font-bold text-slate-500 shrink-0">Readable Expression:</span>
          <span className="font-mono font-bold text-[#14263F] text-xs text-right truncate pl-2">
            {formatToHumanReadableFormula(formulaText) || 'No formula expression entered'}
          </span>
        </div>

        {/* Detected Variables Inputs (Auto-populated to prevent missing-variable errors) */}
        {validation.variables.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {validation.variables.map((v) => {
              const meta = APPROVED_VARIABLES.find((m) => m.id === v);
              return (
                <div key={v} className="space-y-1 bg-white p-2 rounded-lg border border-slate-200">
                  <span className="text-[10px] text-slate-500 font-medium block truncate" title={meta?.label || v}>
                    {getFriendlyLabel(v)}
                  </span>
                  <Input
                    type="number"
                    step="any"
                    className="h-7 text-xs font-mono font-semibold"
                    value={testValues[v] ?? DEFAULT_SAMPLE_TEST_VALUES[v] ?? 100}
                    onChange={(e) =>
                      setTestValues({
                        ...testValues,
                        [v]: parseFloat(e.target.value) || 0,
                      })
                    }
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-[10px] text-slate-400 italic">
            Select or construct a formula above to populate sample test fields.
          </div>
        )}

        {/* Test Result Output Display */}
        {testResult && (
          <div
            className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 shadow-2xs ${
              testResult.success
                ? 'bg-indigo-50/90 border-indigo-200 text-indigo-950'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <div>
              <span className="text-[10px] font-semibold block uppercase tracking-wider text-slate-500">
                {testResult.success ? 'Verified Test Result' : 'Evaluation Error'}
              </span>
              {testResult.success ? (
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-base font-black font-mono text-[#14263F]">
                    {testResult.formattedResult}
                  </span>
                  <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px] px-1.5 font-bold">
                    ✓ Test Passed
                  </Badge>
                </div>
              ) : (
                <span className="text-xs font-medium text-rose-700">{testResult.error}</span>
              )}
            </div>

            {testResult.success && testResult.resolvedVariables && (
              <div className="text-right text-[10px] text-slate-500 max-w-xs font-mono truncate">
                {Object.entries(testResult.resolvedVariables)
                  .map(([k, val]) => `${k}=${val}`)
                  .join(', ')}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Reason for Formula Change (Audit Trail) ──────────────── */}
      <div className="space-y-1">
        <Label className="text-[11px] font-medium text-slate-700 flex items-center gap-1">
          <Info className="h-3 w-3 text-slate-400" />
          Change Reason / Audit Note
        </Label>
        <Input
          type="text"
          className="h-8 text-xs bg-white border-slate-200"
          placeholder="e.g. Configured 8.33% statutory bonus with readable visual builder"
          value={changeReason}
          onChange={(e) => setChangeReason(e.target.value)}
        />
      </div>
    </div>
  );
}
