'use client';

import React, { useState, useEffect } from 'react';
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
import { Badge } from '@/components/ui/badge';
import { formatINR } from '@/lib/salary/calculations';
import type { MonthlySalaryInput } from '@/lib/types/domain';
import { Edit3, RotateCcw, AlertCircle, ArrowRight } from 'lucide-react';

interface MonthlyInputEditModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  inputItem: MonthlySalaryInput | null;
  onSaved: () => void;
}

export function MonthlyInputEditModal({
  open,
  onOpenChange,
  inputItem,
  onSaved,
}: MonthlyInputEditModalProps) {
  const [overrideAmount, setOverrideAmount] = useState<number>(0);
  const [remarks, setRemarks] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (inputItem) {
      setOverrideAmount(inputItem.overrideAmount);
      setRemarks(inputItem.remarks || '');
      setError(null);
    }
  }, [inputItem, open]);

  if (!inputItem) return null;

  const masterAmount = inputItem.masterAmount || 0;
  const difference = overrideAmount - masterAmount;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      setError(null);

      const res = await fetch('/api/v1/salary/monthly-inputs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month: inputItem.month,
          employeeId: inputItem.employeeId,
          clientId: inputItem.clientId,
          componentCode: inputItem.componentCode,
          overrideAmount: Number(overrideAmount),
          remarks: remarks.trim() || undefined,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Failed to update monthly variable earnings');
      }

      onSaved();
      onOpenChange(false);
    } catch (err: any) {
      setError(err?.message || 'Error updating monthly override');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetToMaster = async () => {
    try {
      setSubmitting(true);
      setError(null);

      const url = `/api/v1/salary/monthly-inputs?month=${encodeURIComponent(inputItem.month)}&employeeId=${encodeURIComponent(inputItem.employeeId)}&componentCode=${encodeURIComponent(inputItem.componentCode)}`;
      const res = await fetch(url, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Failed to reset override');
      }

      onSaved();
      onOpenChange(false);
    } catch (err: any) {
      setError(err?.message || 'Error resetting override');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2" style={{ color: '#14263F' }}>
            <Edit3 className="h-4 w-4 text-[#C5A46D]" />
            Monthly Override: {inputItem.componentName}
          </DialogTitle>
        </DialogHeader>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-4 text-xs">
          {/* Target Info */}
          <div className="p-3 rounded-lg border bg-slate-50 border-slate-200 space-y-1.5">
            <div className="flex justify-between items-center">
              <span className="text-slate-500">Employee:</span>
              <span className="font-semibold text-slate-800">
                {inputItem.employeeName} ({inputItem.employeeCode})
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-500">Client Company:</span>
              <span className="font-semibold text-slate-800">{inputItem.clientName}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-500">Payroll Month:</span>
              <Badge variant="outline" className="text-[10px] bg-white font-mono">
                {inputItem.month}
              </Badge>
            </div>
          </div>

          {/* Master vs Override Comparison */}
          <div className="grid grid-cols-3 gap-2 items-center p-3 rounded-xl border bg-white border-slate-200 text-center">
            <div>
              <span className="text-slate-400 text-[10px] block">Master Amount</span>
              <span className="text-xs font-bold text-slate-700 mt-0.5 block">
                {formatINR(masterAmount)}
              </span>
            </div>
            <div className="flex flex-col items-center justify-center">
              <ArrowRight className="h-4 w-4 text-slate-400" />
              <span
                className={`text-[10px] font-semibold mt-0.5 ${
                  difference > 0 ? 'text-emerald-600' : difference < 0 ? 'text-rose-600' : 'text-slate-400'
                }`}
              >
                {difference > 0 ? `+${formatINR(difference)}` : difference < 0 ? `-${formatINR(Math.abs(difference))}` : 'Same'}
              </span>
            </div>
            <div>
              <span className="text-slate-400 text-[10px] block">Monthly Input</span>
              <span className="text-xs font-bold text-[#14263F] mt-0.5 block">
                {formatINR(overrideAmount)}
              </span>
            </div>
          </div>

          {/* Input Field */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-700">
              Override Amount for {inputItem.month} (₹)
            </Label>
            <div className="relative">
              <span className="absolute left-2.5 top-2 text-slate-400 text-xs">₹</span>
              <Input
                type="number"
                min="0"
                step="1"
                className="h-8 text-xs pl-6"
                value={overrideAmount}
                onChange={(e) => setOverrideAmount(Number(e.target.value) || 0)}
                required
              />
            </div>
          </div>

          {/* Remarks */}
          <div className="space-y-1.5">
            <Label className="text-[11px] font-medium text-slate-700">Remarks / Reason for Override</Label>
            <Input
              type="text"
              placeholder="e.g. Approved incentive or variable payment"
              className="h-8 text-xs"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
            />
          </div>

          <DialogFooter className="pt-2 flex items-center justify-between sm:justify-between w-full">
            {inputItem.hasOverride ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={submitting}
                className="h-8 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 gap-1 px-2"
                onClick={handleResetToMaster}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset to Master
              </Button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={submitting}
                className="h-8 text-xs font-semibold shadow-sm"
                style={{ background: '#14263F', color: '#FFFFFF' }}
              >
                {submitting ? 'Saving...' : 'Apply Monthly Override'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
