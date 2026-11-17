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
import type { SalaryStructureRecord } from '@/lib/types/domain';
import { TrendingUp, AlertCircle, CheckCircle, ArrowRight } from 'lucide-react';

interface SalaryRevisionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  structure: SalaryStructureRecord | null;
  onConfirmRevision: (
    structureId: string,
    revisionData: {
      newGrossSalary: number;
      effectiveDate: string;
      revisionReason: string;
    }
  ) => Promise<void>;
}

export function SalaryRevisionDialog({
  open,
  onOpenChange,
  structure,
  onConfirmRevision,
}: SalaryRevisionDialogProps) {
  const [newGross, setNewGross] = useState<number>(0);
  const [effectiveDate, setEffectiveDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [reason, setReason] = useState<string>('Annual Increment / Merit Hike');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (structure) {
      setNewGross(Math.round((structure.grossSalary || 0) * 1.1)); // default 10% hike
      setEffectiveDate(new Date().toISOString().slice(0, 10));
      setReason('Annual Increment / Merit Hike');
      setError(null);
    }
  }, [structure]);

  if (!structure) return null;

  const currentGross = structure.grossSalary || 0;
  const grossDiff = newGross - currentGross;
  const percentChange = currentGross > 0 ? ((grossDiff / currentGross) * 100).toFixed(1) : '0';

  const handleSubmit = async () => {
    try {
      setError(null);
      if (newGross <= 0) {
        throw new Error('New gross salary must be greater than zero.');
      }
      if (!effectiveDate) {
        throw new Error('Effective date is required.');
      }
      if (!reason.trim()) {
        throw new Error('Revision reason is required.');
      }

      setSubmitting(true);
      await onConfirmRevision(structure.id, {
        newGrossSalary: newGross,
        effectiveDate,
        revisionReason: reason,
      });
      onOpenChange(false);
    } catch (err: any) {
      setError(err?.message || 'Failed to apply revision');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-primary" />
            Revise Salary Structure: {structure.employeeName}
          </DialogTitle>
        </DialogHeader>

        {error && (
          <div className="p-3 rounded-md bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-4 text-xs py-2">
          {/* Employee & Company Summary */}
          <div className="p-3 rounded-lg border bg-muted/40 grid grid-cols-2 gap-2">
            <div>
              <span className="text-muted-foreground block">Employee:</span>
              <span className="font-semibold text-foreground">
                {structure.employeeName} ({structure.employeeCode})
              </span>
            </div>
            <div>
              <span className="text-muted-foreground block">Company:</span>
              <span className="font-semibold text-foreground">{structure.companyName}</span>
            </div>
            <div>
              <span className="text-muted-foreground block">Designation:</span>
              <span className="font-semibold text-foreground">{structure.designation}</span>
            </div>
            <div>
              <span className="text-muted-foreground block">Current Version:</span>
              <Badge variant="outline" className="text-[10px]">
                v{structure.version || 1} (Active)
              </Badge>
            </div>
          </div>

          {/* Side-by-side Gross Comparison */}
          <div className="grid grid-cols-3 gap-2 items-center p-3 rounded-lg border bg-muted/20 text-center">
            <div>
              <span className="text-muted-foreground block">Previous Gross</span>
              <span className="text-sm font-bold text-foreground mt-0.5 block">
                {formatINR(currentGross)}
              </span>
            </div>
            <div className="flex flex-col items-center justify-center">
              <ArrowRight className="h-4 w-4 text-primary" />
              <Badge
                variant={grossDiff >= 0 ? 'secondary' : 'destructive'}
                className="text-[10px] mt-1"
              >
                {grossDiff >= 0 ? `+${percentChange}%` : `${percentChange}%`}
              </Badge>
            </div>
            <div>
              <span className="text-muted-foreground block">New Gross</span>
              <span className="text-sm font-bold text-primary mt-0.5 block">
                {formatINR(newGross)}
              </span>
            </div>
          </div>

          {/* Form Inputs */}
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">New Monthly Gross Salary (₹) *</Label>
              <Input
                type="number"
                className="h-9 font-semibold text-sm"
                value={newGross}
                onChange={(e) => setNewGross(Number(e.target.value) || 0)}
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Revision Effective Date *</Label>
              <Input
                type="date"
                className="h-9"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Revision Reason *</Label>
              <Input
                className="h-9"
                placeholder="e.g. Annual Appraisal, Promotion, Wage Revision"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
          </div>

          {/* Historical Integrity Alert (Section 5 & 13) */}
          <div className="p-3 rounded-md border border-amber-200 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 text-[11px] space-y-1">
            <div className="font-semibold flex items-center gap-1.5">
              <CheckCircle className="h-3.5 w-3.5 text-amber-700" />
              Historical Version Preservation
            </div>
            <p>
              The current active version (v{structure.version || 1}) will be preserved with status{' '}
              <strong>'superseded'</strong>. The new revision will become active with version v
              {(structure.version || 1) + 1}. Historical payroll and payslips will not be affected.
            </p>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={submitting}
            onClick={handleSubmit}
            className="bg-primary text-primary-foreground font-semibold"
          >
            Confirm & Apply Revision
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
