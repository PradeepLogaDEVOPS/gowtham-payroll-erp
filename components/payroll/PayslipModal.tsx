'use client';

import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Printer } from 'lucide-react';
import type { PayslipRecord } from '@/lib/types/domain';
import {
  PayslipDocument,
  PayslipPrintPortal,
  triggerPayslipPrint,
} from '@/components/payroll/PayslipPrintSheet';

interface PayslipModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  payslip: PayslipRecord | null;
}

export function PayslipModal({ open, onOpenChange, payslip }: PayslipModalProps) {
  const [printingSingle, setPrintingSingle] = useState(false);

  if (!payslip) return null;

  const displayStatus = payslip.statusLabel || payslip.status;

  const handlePrint = () => {
    setPrintingSingle(true);
    triggerPayslipPrint(() => setPrintingSingle(false));
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto p-0">
          <DialogHeader className="p-4 border-b flex flex-row items-center justify-between">
            <div className="flex items-center gap-2">
              <DialogTitle className="text-sm font-semibold">
                Payslip - {payslip.employeeName} ({payslip.payrollPeriod})
              </DialogTitle>
              <Badge variant="outline" className="text-[10px] uppercase">
                {displayStatus}
              </Badge>
            </div>
            <div className="flex items-center gap-2 pr-6">
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs gap-1.5"
                onClick={handlePrint}
                disabled={Boolean(payslip.isDraftPreview)}
                title={payslip.isDraftPreview ? 'Official PDF export is enabled only after payroll finalization.' : 'Print / Save PDF'}
              >
                <Printer className="h-3.5 w-3.5" /> {payslip.isDraftPreview ? 'PDF Locked (Draft)' : 'Print / Save PDF'}
              </Button>
            </div>
          </DialogHeader>

          <div className="p-4 bg-slate-50">
            <PayslipDocument payslip={payslip} />
          </div>
        </DialogContent>
      </Dialog>

      {printingSingle && <PayslipPrintPortal payslips={[payslip]} />}
    </>
  );
}
