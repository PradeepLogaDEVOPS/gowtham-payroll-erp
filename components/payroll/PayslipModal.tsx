'use client';

import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Printer, Download, Building2, CheckCircle2 } from 'lucide-react';
import type { PayslipRecord } from '@/lib/types/domain';
import { formatINR } from '@/lib/salary/calculations';

interface PayslipModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  payslip: PayslipRecord | null;
}

export function PayslipModal({ open, onOpenChange, payslip }: PayslipModalProps) {
  if (!payslip) return null;

  const handlePrint = () => {
    window.print();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto p-0">
        <DialogHeader className="p-4 border-b flex flex-row items-center justify-between">
          <div className="flex items-center gap-2">
            <DialogTitle className="text-sm font-semibold">
              Payslip - {payslip.employeeName} ({payslip.payrollPeriod})
            </DialogTitle>
            <Badge variant="outline" className="text-[10px] uppercase">
              {payslip.status}
            </Badge>
          </div>
          <div className="flex items-center gap-2 pr-6">
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs gap-1.5"
              onClick={handlePrint}
            >
              <Printer className="h-3.5 w-3.5" /> Print Payslip
            </Button>
          </div>
        </DialogHeader>

        {/* Printable Payslip Body */}
        <div id="printable-payslip" className="p-6 space-y-4 text-xs bg-white text-slate-900">
          {/* Header */}
          <div className="border-b pb-4 text-center space-y-1">
            <div className="text-lg font-bold uppercase tracking-wider text-primary">
              GOWTHAM ENTERPRISES
            </div>
            <div className="text-[11px] text-muted-foreground">
              Manpower Solutions & Facility Management Services
            </div>
            <div className="text-xs font-semibold text-foreground pt-1">
              PAYSLIP FOR THE MONTH OF {payslip.payrollPeriod}
            </div>
            <div className="text-[11px] text-muted-foreground">
              Client / Deployment: <strong className="text-foreground">{payslip.companyName}</strong>
            </div>
          </div>

          {/* Employee & Bank Info Grid */}
          <div className="grid grid-cols-2 gap-4 border rounded p-3 bg-muted/20 text-[11px]">
            <div className="space-y-1">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Employee Name:</span>
                <span className="font-bold">{payslip.employeeName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Employee Code:</span>
                <span className="font-mono">{payslip.employeeCode}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Designation:</span>
                <span>{payslip.designation}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Department:</span>
                <span>{payslip.department}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">UAN:</span>
                <span className="font-mono">{payslip.uan || 'N/A'}</span>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <span className="text-muted-foreground">ESIC No:</span>
                <span className="font-mono">{payslip.esicNo || 'N/A'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">PAN:</span>
                <span className="font-mono">{payslip.panNumber || 'N/A'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Bank Name:</span>
                <span>{payslip.bankName || 'N/A'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Account No:</span>
                <span className="font-mono">{payslip.bankAccountNo || 'N/A'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">IFSC / Mode:</span>
                <span className="font-mono">{payslip.ifscCode || payslip.paymentMode || 'N/A'}</span>
              </div>
            </div>
          </div>

          {/* Attendance Summary Bar */}
          <div className="grid grid-cols-6 gap-2 border rounded p-2 text-center text-[10px] bg-muted/10">
            <div>
              <div className="text-muted-foreground">Total Days</div>
              <div className="font-bold">{payslip.attendanceSummary.totalDays}</div>
            </div>
            <div>
              <div className="text-muted-foreground">Present</div>
              <div className="font-bold text-emerald-600">{payslip.attendanceSummary.presentDays}</div>
            </div>
            <div>
              <div className="text-muted-foreground">Paid Leaves</div>
              <div className="font-bold text-indigo-600">{payslip.attendanceSummary.paidLeaves}</div>
            </div>
            <div>
              <div className="text-muted-foreground">Absent</div>
              <div className="font-bold text-rose-600">{payslip.attendanceSummary.absentDays}</div>
            </div>
            <div>
              <div className="text-muted-foreground">Payable Days</div>
              <div className="font-bold text-blue-600">{payslip.attendanceSummary.payableDays}</div>
            </div>
            <div>
              <div className="text-muted-foreground">OT Hours</div>
              <div className="font-bold text-amber-600">{payslip.attendanceSummary.otHours} hrs</div>
            </div>
          </div>

          {/* Earnings vs Deductions Table */}
          <div className="grid grid-cols-2 gap-4 border rounded overflow-hidden">
            {/* Earnings Column */}
            <div className="border-r">
              <div className="bg-muted/60 px-3 py-1.5 font-bold text-xs border-b flex justify-between">
                <span>Earnings</span>
                <span>Earned (₹)</span>
              </div>
              <div className="divide-y">
                {payslip.earnings.map((e) => (
                  <div key={e.code} className="px-3 py-1.5 flex justify-between text-xs">
                    <div>
                      <div className="font-medium">{e.name}</div>
                      {e.fixedAmount > 0 && e.fixedAmount !== e.earnedAmount && (
                        <div className="text-[10px] text-muted-foreground">
                          Rate: {formatINR(e.fixedAmount)}
                        </div>
                      )}
                    </div>
                    <div className="font-semibold">{formatINR(e.earnedAmount)}</div>
                  </div>
                ))}
              </div>
              <div className="bg-muted/40 px-3 py-2 border-t flex justify-between font-bold text-xs mt-auto">
                <span>Total Gross Earnings</span>
                <span className="text-blue-700">{formatINR(payslip.earnedGross)}</span>
              </div>
            </div>

            {/* Deductions Column */}
            <div>
              <div className="bg-muted/60 px-3 py-1.5 font-bold text-xs border-b flex justify-between">
                <span>Deductions</span>
                <span>Amount (₹)</span>
              </div>
              <div className="divide-y">
                {payslip.deductions.length === 0 ? (
                  <div className="px-3 py-4 text-center text-muted-foreground text-[11px]">
                    No deductions applicable
                  </div>
                ) : (
                  payslip.deductions.map((d) => (
                    <div key={d.code} className="px-3 py-1.5 flex justify-between text-xs">
                      <div>
                        <div className="font-medium">{d.name}</div>
                      </div>
                      <div className="font-semibold text-rose-600">-{formatINR(d.amount)}</div>
                    </div>
                  ))
                )}
              </div>
              <div className="bg-muted/40 px-3 py-2 border-t flex justify-between font-bold text-xs mt-auto">
                <span>Total Deductions</span>
                <span className="text-rose-600">-{formatINR(payslip.totalDeductions)}</span>
              </div>
            </div>
          </div>

          {/* Net Pay Callout */}
          <div className="border rounded p-3 bg-emerald-50 border-emerald-200 space-y-1">
            <div className="flex justify-between items-center">
              <div>
                <span className="text-xs font-semibold text-emerald-900">NET PAYABLE AMOUNT:</span>
                <div className="text-[11px] text-emerald-800 italic">
                  {payslip.netPayableWords}
                </div>
              </div>
              <div className="text-xl font-extrabold text-emerald-700">
                {formatINR(payslip.netPayable)}
              </div>
            </div>
          </div>

          {/* Employer Contributions & CTC */}
          {payslip.employerContributions.length > 0 && (
            <div className="border rounded p-2.5 bg-muted/10 space-y-1.5 text-[11px]">
              <div className="font-semibold text-muted-foreground">Employer Contributions (CTC Additions)</div>
              <div className="grid grid-cols-3 gap-2">
                {payslip.employerContributions.map((ec) => (
                  <div key={ec.code} className="flex justify-between">
                    <span className="text-muted-foreground">{ec.name}:</span>
                    <span className="font-medium">{formatINR(ec.amount)}</span>
                  </div>
                ))}
              </div>
              <div className="border-t pt-1 flex justify-between font-bold text-xs">
                <span>Total Employer Cost (CTC):</span>
                <span className="text-purple-700">{formatINR(payslip.employerCost)}</span>
              </div>
            </div>
          )}

          {/* Footer & Signature */}
          <div className="pt-6 flex justify-between text-[10px] text-muted-foreground">
            <div>
              Generated on: {new Date(payslip.generatedAt).toLocaleString()}
              <br />
              This is a computer-generated document, no signature required.
            </div>
            <div className="text-center">
              <div className="h-8"></div>
              <div className="border-t border-slate-400 px-6 font-semibold text-foreground">
                Authorized Signatory
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
