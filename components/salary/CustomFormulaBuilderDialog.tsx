'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  CheckCircle2,
  AlertTriangle,
  Play,
  Calculator,
  ShieldCheck,
  Code2,
  Sparkles,
} from 'lucide-react';
import type { SalaryComponentConfig, UserRole } from '@/lib/types/domain';
import {
  validateFormula,
  evaluateFormula,
  APPROVED_COMPONENTS,
} from '@/lib/salary/formulaEngine';
import { formatINR } from '@/lib/salary/calculations';
import { canApproveSalaryStructure } from '@/lib/auth/roles';

interface CustomFormulaBuilderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  component: SalaryComponentConfig | null;
  onApplyFormula: (
    componentId: string,
    formulaExpression: string,
    approvedBy: string
  ) => void;
  userRole?: UserRole;
  userEmail?: string;
  availableVariables?: string[];
}

export function CustomFormulaBuilderDialog({
  open,
  onOpenChange,
  component,
  onApplyFormula,
  userRole = 'superAdmin',
  userEmail = 'admin@gowtham.local',
  availableVariables = APPROVED_COMPONENTS,
}: CustomFormulaBuilderDialogProps) {
  const [expression, setExpression] = useState('');
  const [testVars, setTestVars] = useState<Record<string, number>>({
    BASIC: 15000,
    DA: 3000,
    BASIC_DA: 18000,
    GROSS: 30000,
    TARGET_GROSS: 30000,
    HRA: 6000,
    SPECIAL: 2500,
    OTHER_ALLOWANCE: 1000,
  });
  const [testResult, setTestResult] = useState<{
    ran: boolean;
    success: boolean;
    value: number;
    error?: string;
  }>({ ran: false, success: false, value: 0 });

  useEffect(() => {
    if (component) {
      setExpression(component.formulaExpression || '');
      setTestResult({ ran: false, success: false, value: 0 });
    }
  }, [component, open]);

  // Real-time syntax validation
  const validation = useMemo(() => {
    if (!expression.trim()) {
      return { valid: false, error: 'Enter a formula expression to begin.' };
    }
    return validateFormula(expression, availableVariables);
  }, [expression, availableVariables]);

  const handleRunTest = () => {
    if (!expression.trim()) return;
    const res = evaluateFormula(expression, testVars);
    setTestResult({
      ran: true,
      success: res.success,
      value: res.value,
      error: res.error,
    });
  };

  const handleApply = () => {
    if (!component || !validation.valid) return;
    onApplyFormula(component.id, expression.trim(), userEmail);
    onOpenChange(false);
  };

  const insertToken = (token: string) => {
    setExpression((prev) => (prev ? `${prev} ${token}` : token));
  };

  const isAdmin = canApproveSalaryStructure(userRole);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <Calculator className="h-5 w-5 text-primary" />
            Custom Formula Builder: {component?.name} ({component?.code})
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Configure dynamic mathematical formulas with approved variables, operators, and functions.
            Zero arbitrary script execution — completely sandboxed and verified.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2 text-xs">
          {/* Quick Helper Chips for Approved Variables */}
          <div className="space-y-1.5">
            <Label className="text-[11px] font-semibold text-muted-foreground">
              Click to insert approved variables:
            </Label>
            <div className="flex flex-wrap gap-1">
              {availableVariables.slice(0, 8).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => insertToken(v)}
                  className="px-2 py-0.5 rounded bg-primary/10 hover:bg-primary/20 text-primary font-mono text-[10px] transition-colors border border-primary/20"
                >
                  +{v}
                </button>
              ))}
            </div>
          </div>

          {/* Quick Helper Chips for Approved Functions */}
          <div className="space-y-1.5">
            <Label className="text-[11px] font-semibold text-muted-foreground">
              Approved Functions & Operators:
            </Label>
            <div className="flex flex-wrap gap-1">
              {['IF(GROSS > 21000, 0, GROSS * 0.0075)', 'MIN(BASIC * 0.12, 1800)', 'MAX(500, BASIC * 0.05)', 'ROUND(BASIC * 0.4, 2)', '+', '-', '*', '/'].map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => insertToken(f)}
                  className="px-2 py-0.5 rounded bg-muted hover:bg-muted/80 text-foreground font-mono text-[10px] transition-colors border"
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {/* Expression Input */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold">Formula Expression *</Label>
              {validation.valid ? (
                <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-300 text-[10px] gap-1">
                  <CheckCircle2 className="h-3 w-3" /> Syntax Valid
                </Badge>
              ) : (
                <Badge variant="outline" className="text-amber-700 border-amber-300 bg-amber-50 dark:bg-amber-950/40 text-[10px] gap-1">
                  <AlertTriangle className="h-3 w-3" /> {validation.error || 'Awaiting input'}
                </Badge>
              )}
            </div>
            <Input
              value={expression}
              onChange={(e) => {
                setExpression(e.target.value);
                setTestResult({ ran: false, success: false, value: 0 });
              }}
              placeholder="e.g. BASIC * 0.4 or IF(BASIC > 15000, 1800, BASIC * 0.12)"
              className="font-mono text-xs h-9 bg-muted/20"
            />
          </div>

          {/* Sandbox Test Runner with Sample Data */}
          <div className="p-3.5 rounded-lg border bg-muted/30 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                <Code2 className="h-3.5 w-3.5 text-primary" />
                Test Formula with Sample Data
              </span>
              <Button
                size="sm"
                variant="secondary"
                className="h-7 text-xs gap-1.5"
                onClick={handleRunTest}
                disabled={!validation.valid}
              >
                <Play className="h-3 w-3 text-emerald-600" />
                Run Test
              </Button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {['BASIC', 'DA', 'GROSS', 'TARGET_GROSS'].map((key) => (
                <div key={key} className="space-y-0.5">
                  <Label className="text-[10px] text-muted-foreground">{key} (₹)</Label>
                  <Input
                    type="number"
                    value={testVars[key] ?? 0}
                    onChange={(e) =>
                      setTestVars({ ...testVars, [key]: Number(e.target.value) || 0 })
                    }
                    className="h-7 text-xs font-mono"
                  />
                </div>
              ))}
            </div>

            {testResult.ran && (
              <div
                className={`p-2.5 rounded border text-xs flex items-center justify-between ${
                  testResult.success
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200'
                    : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900 text-rose-900 dark:text-rose-200'
                }`}
              >
                <div>
                  <span className="font-semibold block">
                    {testResult.success ? '✓ Evaluation Successful' : '✗ Evaluation Error'}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {testResult.success ? `Output: ${formatINR(testResult.value)}` : testResult.error}
                  </span>
                </div>
                {testResult.success && (
                  <Badge className="bg-emerald-600 text-white font-mono text-xs">
                    {formatINR(testResult.value)}
                  </Badge>
                )}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="border-t pt-3 flex items-center justify-between">
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            className="gap-1.5 bg-primary text-primary-foreground"
            onClick={handleApply}
            disabled={!validation.valid || !isAdmin}
          >
            <ShieldCheck className="h-4 w-4" />
            {isAdmin ? 'Approve & Apply Formula' : 'Admin Approval Required'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
