'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PayslipRecord } from '@/lib/types/domain';
import { formatINR } from '@/lib/salary/calculations';

function formatPayrollMonth(period: string): string {
  const parts = String(period || '').split('-');
  if (parts.length !== 2) return period;
  const year = Number(parts[0]);
  const monthIdx = Number(parts[1]) - 1;
  const names = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  if (!Number.isFinite(year) || monthIdx < 0 || monthIdx > 11) return period;
  return `${names[monthIdx]} ${year} (${period})`;
}

export function triggerPayslipPrint(onCleanup?: () => void) {
  if (typeof window === 'undefined') return;
  document.body.classList.add('printing-payslip');

  const cleanup = () => {
    document.body.classList.remove('printing-payslip');
    window.removeEventListener('afterprint', cleanup);
    onCleanup?.();
  };

  window.addEventListener('afterprint', cleanup);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      window.print();
    });
  });
}

export function PayslipDocument({
  payslip,
  isPrintPage = false,
}: {
  payslip: PayslipRecord;
  isPrintPage?: boolean;
}) {
  const displayStatus = payslip.statusLabel || payslip.status;

  return (
    <div
      className={`${
        isPrintPage
          ? 'payslip-print-page px-3.5 py-2.5 text-[11px] leading-[1.25] flex flex-col justify-between gap-1.5'
          : 'p-5 text-[11px] leading-snug space-y-3'
      } relative bg-white text-slate-900 border border-slate-200 rounded-lg overflow-hidden`}
    >
      {payslip.isDraftPreview && (
        <div
          className={`bg-amber-50 border border-amber-300 text-amber-900 rounded text-center font-bold uppercase tracking-wider shrink-0 ${
            isPrintPage ? 'px-2 py-0.5 text-[10px]' : 'px-3 py-1.5 text-[11px]'
          }`}
        >
          DRAFT — PRE-FINALIZATION PREVIEW (NOT AN OFFICIAL PAYSLIP)
        </div>
      )}
      {/* Header */}
      <div
        className={`border-b border-slate-300 flex items-start justify-between gap-4 shrink-0 ${
          isPrintPage ? 'pb-1.5' : 'pb-2.5'
        }`}
      >
        <div className="flex items-center gap-3">
          <img
            src="/gowtham-ge-logo.png"
            alt="Gowtham Enterprises"
            className={`${isPrintPage ? 'h-10' : 'h-11'} w-auto object-contain shrink-0`}
          />
          <div>
            <div
              className={`${
                isPrintPage ? 'text-[17px] leading-tight' : 'text-base'
              } font-extrabold uppercase tracking-wider text-[#14263F]`}
            >
              GOWTHAM ENTERPRISES
            </div>
            <div className={`${isPrintPage ? 'text-[10px]' : 'text-[10px]'} text-slate-500`}>
              Facility &amp; Manpower Payroll Management
            </div>
            <div
              className={`${
                isPrintPage ? 'text-[11px] mt-0.5' : 'text-[11px] mt-1'
              } font-semibold text-slate-800`}
            >
              Client Company: <span className="text-[#14263F]">{payslip.companyName}</span>
            </div>
          </div>
        </div>
        <div className="text-right">
          <div className={`${isPrintPage ? 'text-[14px] leading-tight' : 'text-xs'} font-bold uppercase text-[#14263F]`}>
            PAYSLIP — {formatPayrollMonth(payslip.payrollPeriod)}
          </div>
          <div
            className={`mt-1 inline-block rounded border border-slate-300 bg-slate-50 font-semibold uppercase text-slate-700 ${
              isPrintPage ? 'px-2 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[10px]'
            }`}
          >
            Status: {displayStatus}
          </div>
        </div>
      </div>

      {/* Employee & Bank Info Grid */}
      <div
        className={`payslip-no-break grid grid-cols-2 border border-slate-200 rounded bg-slate-50/60 shrink-0 ${
          isPrintPage ? 'gap-4 px-2.5 py-1.5 text-[11px] leading-[1.3]' : 'gap-4 p-2.5 text-[10.5px]'
        }`}
      >
        <div className={isPrintPage ? 'space-y-0.5' : 'space-y-1'}>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Employee ERP ID:</span>
            <span className="font-mono font-semibold">{payslip.employeeCode}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Employee Name:</span>
            <span className="font-bold text-slate-900">{payslip.employeeName}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Designation:</span>
            <span>{payslip.designation || '—'}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Department:</span>
            <span>{payslip.department || '—'}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Date of Joining:</span>
            <span className="font-mono">{payslip.joiningDate || 'N/A'}</span>
          </div>
        </div>

        <div className={isPrintPage ? 'space-y-0.5' : 'space-y-1'}>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">UAN:</span>
            <span className="font-mono">{payslip.uan || 'N/A'}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">ESIC No:</span>
            <span className="font-mono">{payslip.esicNo || 'N/A'}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">PAN:</span>
            <span className="font-mono">{payslip.panNumber || 'N/A'}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Bank / Account:</span>
            <span className="font-mono">
              {payslip.bankName ? `${payslip.bankName} • ` : ''}
              {payslip.bankAccountNo || 'N/A'}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">IFSC / Mode:</span>
            <span className="font-mono">{payslip.ifscCode || payslip.paymentMode || 'Bank Transfer'}</span>
          </div>
        </div>
      </div>

      {/* Attendance Summary Bar */}
      <div
        className={`payslip-no-break grid grid-cols-6 gap-2 border border-slate-200 rounded text-center bg-slate-50/40 shrink-0 ${
          isPrintPage ? 'px-2 py-1 text-[11px] leading-tight' : 'p-2 text-[10px]'
        }`}
      >
        <div>
          <div className="text-slate-500">Total Days</div>
          <div className="font-bold text-slate-900">{payslip.attendanceSummary.totalDays}</div>
        </div>
        <div>
          <div className="text-slate-500">Present</div>
          <div className="font-bold text-emerald-700">{payslip.attendanceSummary.presentDays}</div>
        </div>
        <div>
          <div className="text-slate-500">WO + Hol</div>
          <div className="font-bold text-indigo-700">
            {(payslip.attendanceSummary.weeklyOffs || 0) + (payslip.attendanceSummary.holidays || 0)}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Absent</div>
          <div className="font-bold text-rose-700">{payslip.attendanceSummary.absentDays}</div>
        </div>
        <div>
          <div className="text-slate-500">Payable Days</div>
          <div className="font-bold text-blue-700">{payslip.attendanceSummary.payableDays}</div>
        </div>
        <div>
          <div className="text-slate-500">OT / Inc. Hrs</div>
          <div className="font-bold text-amber-700">{payslip.attendanceSummary.otHours} hrs</div>
        </div>
      </div>

      {/* Earnings vs Deductions Table */}
      <div className={`payslip-no-break grid grid-cols-2 border border-slate-200 rounded overflow-hidden ${isPrintPage ? 'flex-1 min-h-0' : ''}`}>
        {/* Earnings Column */}
        <div className="border-r border-slate-200 flex flex-col">
          <div
            className={`bg-slate-100 font-bold border-b border-slate-200 flex justify-between ${
              isPrintPage ? 'px-2.5 py-1 text-[11.5px]' : 'px-3 py-1.5 text-[11px]'
            }`}
          >
            <span>Earnings</span>
            <span>Amount (₹)</span>
          </div>
          <div className="divide-y divide-slate-100 flex-1">
            {payslip.earnings.map((e) => (
              <div
                key={e.code}
                className={`flex justify-between ${
                  isPrintPage ? 'px-2.5 py-[2px] text-[11px]' : 'px-3 py-1 text-[10.5px]'
                }`}
              >
                <span className="font-medium text-slate-800">{e.name}</span>
                <span className="font-mono font-semibold text-slate-900">{formatINR(e.earnedAmount)}</span>
              </div>
            ))}
          </div>
          <div
            className={`bg-slate-50 border-t border-slate-200 flex justify-between font-bold ${
              isPrintPage ? 'px-2.5 py-1 text-[11.5px]' : 'px-3 py-1.5 text-[11px]'
            }`}
          >
            <span>Gross Earnings</span>
            <span className="font-mono text-blue-800">{formatINR(payslip.earnedGross)}</span>
          </div>
        </div>

        {/* Deductions Column */}
        <div className="flex flex-col">
          <div
            className={`bg-slate-100 font-bold border-b border-slate-200 flex justify-between ${
              isPrintPage ? 'px-2.5 py-1 text-[11.5px]' : 'px-3 py-1.5 text-[11px]'
            }`}
          >
            <span>Deductions</span>
            <span>Amount (₹)</span>
          </div>
          <div className="divide-y divide-slate-100 flex-1">
            {payslip.deductions.length === 0 ? (
              <div className="px-3 py-3 text-center text-slate-400 text-[11px]">
                No deductions applicable
              </div>
            ) : (
              payslip.deductions.map((d) => (
                <div
                  key={d.code}
                  className={`flex justify-between ${
                    isPrintPage ? 'px-2.5 py-[2px] text-[11px]' : 'px-3 py-1 text-[10.5px]'
                  }`}
                >
                  <span className="font-medium text-slate-800">{d.name}</span>
                  <span className="font-mono font-semibold text-rose-700">-{formatINR(d.amount)}</span>
                </div>
              ))
            )}
          </div>
          <div
            className={`bg-slate-50 border-t border-slate-200 flex justify-between font-bold ${
              isPrintPage ? 'px-2.5 py-1 text-[11.5px]' : 'px-3 py-1.5 text-[11px]'
            }`}
          >
            <span>Total Deductions</span>
            <span className="font-mono text-rose-700">-{formatINR(payslip.totalDeductions)}</span>
          </div>
        </div>
      </div>

      {/* Net Pay Callout */}
      <div
        className={`payslip-no-break border border-emerald-200 rounded bg-emerald-50/70 flex justify-between items-center shrink-0 ${
          isPrintPage ? 'px-2.5 py-1.5' : 'p-2.5'
        }`}
      >
        <div>
          <span className={`${isPrintPage ? 'text-[12px]' : 'text-[11px]'} font-bold text-emerald-950`}>
            NET PAYABLE AMOUNT:
          </span>
          <div className={`${isPrintPage ? 'text-[10.5px]' : 'text-[10px]'} text-emerald-800 italic mt-0.5`}>
            {payslip.netPayableWords}
          </div>
        </div>
        <div className={`${isPrintPage ? 'text-[15px]' : 'text-lg'} font-extrabold font-mono text-emerald-800`}>
          {formatINR(payslip.netPayable)}
        </div>
      </div>

      {/* Footer & Signature */}
      <div
        className={`payslip-no-break flex justify-between items-end text-slate-500 shrink-0 ${
          isPrintPage ? 'pt-1 text-[9.5px]' : 'pt-4 text-[9.5px]'
        }`}
      >
        <div>
          Generated on: {new Date(payslip.generatedAt).toLocaleDateString('en-IN')}
          <br />
          Computer-generated payslip from Gowtham Enterprises Payroll ERP.
        </div>
        <div className="text-center">
          <div className={isPrintPage ? 'h-4' : 'h-6'} />
          <div className="border-t border-slate-400 px-6 pt-0.5 font-semibold text-slate-800">
            Authorized Signatory
          </div>
        </div>
      </div>
    </div>
  );
}

export function PayslipPrintPortal({ payslips }: { payslips: PayslipRecord[] }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || payslips.length === 0) return null;

  const sheets: PayslipRecord[][] = [];
  for (let i = 0; i < payslips.length; i += 2) {
    sheets.push(payslips.slice(i, i + 2));
  }

  return createPortal(
    <div id="payslip-print-root" className="payslip-print-root">
      {sheets.map((pair, sheetIdx) => (
        <div key={pair.map((p) => p.id).join('__') || `sheet_${sheetIdx}`} className="payslip-print-sheet">
          <PayslipDocument payslip={pair[0]} isPrintPage />
          {pair[1] && (
            <>
              <div className="payslip-sheet-divider" aria-hidden="true" />
              <PayslipDocument payslip={pair[1]} isPrintPage />
            </>
          )}
        </div>
      ))}
    </div>,
    document.body
  );
}
