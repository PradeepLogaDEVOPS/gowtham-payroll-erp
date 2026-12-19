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
import { Badge } from '@/components/ui/badge';
import { formatINR } from '@/lib/salary/calculations';
import { TrendingUp, AlertCircle, ArrowRight } from 'lucide-react';

interface Phase4RevisionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  structure: any | null;
  onSaved: () => void;
}

export function Phase4RevisionDialog({
  open,
  onOpenChange,
  structure,
  onSaved,
}: Phase4RevisionDialogProps) {
  const [basic, setBasic] = useState<number>(0);
  const [da, setDa] = useState<number>(0);
  const [hra, setHra] = useState<number>(0);
  const [otherAllowance, setOtherAllowance] = useState<number>(0);
  const [elWages, setElWages] = useState<number>(0);
  const [effectiveDate, setEffectiveDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [reason, setReason] = useState<string>('Annual Merit Increment');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (structure) {
      const curBasic = Number(structure.basic_paise ? structure.basic_paise / 100 : structure.basic || 0);
      const curDa = Number(structure.da_paise ? structure.da_paise / 100 : structure.da || 0);
      const curHra = Number(structure.hra_paise ? structure.hra_paise / 100 : structure.hra || 0);
      const curOther = Number(structure.other_allowance_paise ? structure.other_allowance_paise / 100 : structure.otherAllowance || 0);
      const curEl = Number(structure.el_wages_paise ? structure.el_wages_paise / 100 : structure.elWages || 0);

      // Default with a slight 10% increment on basic
      setBasic(Math.round(curBasic * 1.1) || curBasic);
      setDa(curDa);
      setHra(curHra);
      setOtherAllowance(curOther);
      setElWages(curEl);
      setEffectiveDate(new Date().toISOString().slice(0, 10));
      setReason('Annual Merit Increment');
      setError(null);
    }
  }, [structure, open]);

  if (!structure) return null;

  const currentGross = Number(
    structure.total_actual_earnings_paise
      ? structure.total_actual_earnings_paise / 100
      : structure.gross_salary_paise
      ? structure.gross_salary_paise / 100
      : structure.grossSalary || 0
  );

  const basicPlusDa = useMemo(() => {
    return (Number(basic) || 0) + (Number(da) || 0);
  }, [basic, da]);

  const newTotalActualEarnings = useMemo(() => {
    return (Number(basic) || 0) + (Number(da) || 0) + (Number(hra) || 0) + (Number(otherAllowance) || 0) + (Number(elWages) || 0);
  }, [basic, da, hra, otherAllowance, elWages]);

  const diff = newTotalActualEarnings - currentGross;
  const percentChange = currentGross > 0 ? ((diff / currentGross) * 100).toFixed(1) : '0';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newTotalActualEarnings <= 0) {
      setError('New total earnings must be greater than zero.');
      return;
    }
    if (!effectiveDate) {
      setError('Effective date is required.');
      return;
    }
    if (!reason.trim()) {
      setError('Revision reason is required.');
      return;
    }

    try {
      setSubmitting(true);
      setError(null);

      const res = await fetch('/api/v1/salary/revisions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structureId: structure.id,
          effectiveDate,
          reason: reason.trim(),
          basicPaise: Math.round(Number(basic) * 100),
          daPaise: Math.round(Number(da) * 100),
          hraPaise: Math.round(Number(hra) * 100),
          otherAllowancePaise: Math.round(Number(otherAllowance) * 100),
          elWagesPaise: Math.round(Number(elWages) * 100),
          newGrossPaise: Math.round(newTotalActualEarnings * 100),
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Failed to submit salary revision');
      }

      onSaved();
      onOpenChange(false);
    } catch (err: any) {
      setError(err?.message || 'Error processing revision');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2" style={{ color: '#14263F' }}>
            <TrendingUp className="h-5 w-5 text-[#C5A46D]" />
            Revise Salary: {structure.employee_name || structure.employeeName}
          </DialogTitle>
        </DialogHeader>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {/* Employee & Summary */}
          <div className="p-3 rounded-lg border bg-slate-50 border-slate-200 grid grid-cols-2 gap-2 text-[11px]">
            <div>
              <span className="text-slate-500 block">Employee:</span>
              <span className="font-semibold text-slate-800">
                {structure.employee_name || structure.employeeName} ({structure.employee_code || structure.employeeCode})
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Client Company:</span>
              <span className="font-semibold text-slate-800">
                {structure.client_name || structure.current_client_name || structure.companyName || 'Unassigned Client'}
              </span>
            </div>
          </div>

          {/* Side-by-side Gross Comparison */}
          <div className="grid grid-cols-3 gap-2 items-center p-3 rounded-xl border bg-white border-slate-200 text-center">
            <div>
              <span className="text-slate-400 text-[10px] block">Previous Gross</span>
              <span className="text-xs font-bold text-slate-700 mt-0.5 block">
                {formatINR(currentGross)}
              </span>
            </div>
            <div className="flex flex-col items-center justify-center">
              <ArrowRight className="h-4 w-4 text-[#C5A46D]" />
              <Badge
                variant={diff >= 0 ? 'secondary' : 'destructive'}
                className="text-[10px] mt-0.5 bg-[#C5A46D]/15 text-[#8C6D37] border-none font-mono"
              >
                {diff >= 0 ? `+${percentChange}%` : `${percentChange}%`}
              </Badge>
            </div>
            <div>
              <span className="text-slate-400 text-[10px] block">New Gross</span>
              <span className="text-xs font-bold text-[#14263F] mt-0.5 block">
                {formatINR(newTotalActualEarnings)}
              </span>
            </div>
          </div>

          {/* New Component Breakdown Inputs */}
          <div className="border rounded-xl p-3 space-y-2.5 bg-white border-slate-200">
            <span className="font-bold text-xs block text-slate-800 border-b pb-1.5">
              Revised Component Values (Monthly ₹)
            </span>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div>
                <Label className="text-[11px] font-medium text-slate-600">Basic Pay</Label>
                <Input
                  type="number"
                  min="0"
                  className="h-8 text-xs mt-1"
                  value={basic}
                  onChange={(e) => setBasic(Number(e.target.value) || 0)}
                  required
                />
              </div>
              <div>
                <Label className="text-[11px] font-medium text-slate-600">DA (Dearness)</Label>
                <Input
                  type="number"
                  min="0"
                  className="h-8 text-xs mt-1"
                  value={da}
                  onChange={(e) => setDa(Number(e.target.value) || 0)}
                />
              </div>

              {/* Basic + DA Reference Subtotal */}
              <div className="col-span-2 p-2.5 rounded-lg border border-indigo-100 bg-indigo-50/60 flex items-center justify-between gap-3 shadow-xs">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Label className="text-xs font-bold text-indigo-950">Basic + DA</Label>
                    <Badge className="text-[10px] bg-indigo-100 text-indigo-800 border-indigo-200 font-medium px-2 py-0.5">
                      Auto Calculated
                    </Badge>
                  </div>
                  <span className="text-[10px] text-indigo-600 block">
                    Reference Subtotal: Actual Basic + Actual DA (not an additional component)
                  </span>
                </div>
                <div className="relative shrink-0">
                  <span className="absolute left-2.5 top-2 text-indigo-400 text-xs font-semibold">₹</span>
                  <Input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    className="h-8 text-xs pl-6 font-mono font-bold text-indigo-950 bg-white border-indigo-200 cursor-not-allowed select-none w-36 text-right shadow-xs"
                    value={basicPlusDa.toLocaleString('en-IN')}
                  />
                </div>
              </div>

              <div>
                <Label className="text-[11px] font-medium text-slate-600">HRA (Rent)</Label>
                <Input
                  type="number"
                  min="0"
                  className="h-8 text-xs mt-1"
                  value={hra}
                  onChange={(e) => setHra(Number(e.target.value) || 0)}
                />
              </div>
              <div>
                <Label className="text-[11px] font-medium text-slate-600">Other Allowance</Label>
                <Input
                  type="number"
                  min="0"
                  className="h-8 text-xs mt-1"
                  value={otherAllowance}
                  onChange={(e) => setOtherAllowance(Number(e.target.value) || 0)}
                />
              </div>
              <div className="col-span-2">
                <Label className="text-[11px] font-medium text-slate-600">EL Wages (Earned Leave)</Label>
                <Input
                  type="number"
                  min="0"
                  className="h-8 text-xs mt-1"
                  value={elWages}
                  onChange={(e) => setElWages(Number(e.target.value) || 0)}
                />
              </div>
            </div>
          </div>

          {/* Effective Date & Reason */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] font-medium text-slate-700">Effective Date *</Label>
              <Input
                type="date"
                className="h-8 text-xs"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-medium text-slate-700">Revision Reason *</Label>
              <Input
                type="text"
                className="h-8 text-xs"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Annual Merit Increment"
                required
              />
            </div>
          </div>

          <DialogFooter className="pt-2 gap-2">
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
              {submitting ? 'Applying...' : 'Apply Salary Revision'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
