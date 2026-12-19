'use client';

import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  Calculator,
  Calendar,
  Building2,
  User,
  CheckCircle2,
  AlertTriangle,
  Award,
  Sparkles,
  ArrowRight,
  Info,
} from 'lucide-react';
import { formatINR } from '@/lib/salary/calculations';
import { formatOtHours } from '@/lib/utils';
import { getVisibleComponentCodesFromRows } from '@/lib/salary/dynamicComponents';
import type { EmployeeEarningsResult } from '@/lib/salary/earningsEngine';

interface CalculationBreakdownModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  result: EmployeeEarningsResult | null;
}

export function CalculationBreakdownModal({
  open,
  onOpenChange,
  result,
}: CalculationBreakdownModalProps) {
  if (!result) return null;

  const visibleCodes = getVisibleComponentCodesFromRows([result]);
  const allComponents = [
    {
      name: 'Basic Salary',
      code: 'basic',
      actual: result.actualBasic,
      earned: result.earnedBasic,
      diff: result.earnedBasic - result.actualBasic,
    },
    {
      name: 'Dearness Allowance (DA)',
      code: 'da',
      actual: result.actualDa,
      earned: result.earnedDa,
      diff: result.earnedDa - result.actualDa,
    },
    {
      name: 'House Rent Allowance (HRA)',
      code: 'hra',
      actual: result.actualHra,
      earned: result.earnedHra,
      diff: result.earnedHra - result.actualHra,
    },
    {
      name: 'Variable Transport Allowance',
      code: 'variable_transport',
      actual: result.actualVariableTransport || 0,
      earned: result.earnedVariableTransport || 0,
      diff: (result.earnedVariableTransport || 0) - (result.actualVariableTransport || 0),
    },
    {
      name: 'Washing Allowance',
      code: 'washing_allowance',
      actual: result.actualWashingAllowance || 0,
      earned: result.earnedWashingAllowance || 0,
      diff: (result.earnedWashingAllowance || 0) - (result.actualWashingAllowance || 0),
    },
    {
      name: 'Other Allowance',
      code: 'other_allowance',
      actual: result.actualOtherAllowance,
      earned: result.earnedOtherAllowance,
      diff: result.earnedOtherAllowance - result.actualOtherAllowance,
    },
    {
      name: 'EL Wages',
      code: 'el_wages',
      actual: result.actualElWages,
      earned: result.earnedElWages,
      diff: result.earnedElWages - result.actualElWages,
    },
    {
      name: 'Conveyance Allowance',
      code: 'conveyance',
      actual: result.actualConveyance || 0,
      earned: result.earnedConveyance || 0,
      diff: (result.earnedConveyance || 0) - (result.actualConveyance || 0),
    },
  ];
  const components = allComponents.filter((c) => visibleCodes.includes(c.code as any));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto p-6 rounded-2xl bg-white border border-slate-200">
        <DialogHeader className="border-b pb-4 border-slate-100">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-[#14263F]/10 text-[#14263F]">
                  <Calculator className="h-5 w-5 text-[#C5A46D]" />
                </div>
                <div>
                  <DialogTitle className="text-lg font-bold text-[#14263F] flex items-center gap-2">
                    {result.employeeName}
                    <Badge variant="outline" className="font-mono text-xs font-semibold bg-slate-50">
                      {result.employeeCode}
                    </Badge>
                  </DialogTitle>
                  <DialogDescription className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                    <span>{result.designation || 'Staff'}</span>
                    <span>•</span>
                    <span>{result.department || 'Operations'}</span>
                    <span>•</span>
                    <span className="font-medium text-slate-700">{result.clientName}</span>
                  </DialogDescription>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Badge className="bg-[#14263F] text-white text-xs px-2.5 py-1">
                Payroll Period: {result.month}
              </Badge>
              <Badge
                className={`text-xs capitalize ${
                  result.status === 'submitted'
                    ? 'bg-blue-50 text-blue-700 border-blue-200'
                    : result.status === 'draft'
                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                Status: {result.status}
              </Badge>
            </div>
          </div>
        </DialogHeader>

        {/* Section 1: Attendance Verification Reference */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#14263F] flex items-center gap-1.5">
              <Calendar className="h-4 w-4 text-[#C5A46D]" />
              Official Attendance Metrics ({result.month})
            </span>
            <Badge variant="outline" className="text-[11px] font-mono bg-white font-bold text-[#14263F]">
              {result.payableDays !== undefined ? result.payableDays : result.eligiblePaidDays} Payable Days
            </Badge>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-9 gap-2 text-center text-xs">
            <div className="bg-white p-2 rounded-lg border border-slate-200">
              <span className="text-[10px] text-slate-400 block uppercase font-medium">Calendar Days</span>
              <span className="font-mono font-bold text-slate-700 text-sm">
                {result.totalCalendarDays || result.periodDays || 30}
              </span>
            </div>
            <div className="bg-white p-2 rounded-lg border border-slate-200">
              <span className="text-[10px] text-slate-400 block uppercase font-medium">Working Days</span>
              <span className="font-mono font-bold text-slate-800 text-sm">
                {result.workingDays !== undefined ? result.workingDays : result.applicableWorkingDays}
              </span>
            </div>
            <div className="bg-white p-2 rounded-lg border border-slate-200">
              <span className="text-[10px] text-emerald-600 block uppercase font-medium">Present (P)</span>
              <span className="font-mono font-bold text-emerald-700 text-sm">{result.presentDays}</span>
            </div>
            <div className="bg-white p-2 rounded-lg border border-slate-200">
              <span className="text-[10px] text-purple-600 block uppercase font-medium">Public Hol. (PH)</span>
              <span className="font-mono font-bold text-purple-700 text-sm">{result.publicHolidays || 0}</span>
            </div>
            <div className="bg-white p-2 rounded-lg border border-slate-200">
              <span className="text-[10px] text-rose-500 block uppercase font-medium">Absent (A)</span>
              <span className="font-mono font-bold text-rose-600 text-sm">{result.absentDays || 0}</span>
            </div>
            <div className="bg-white p-2 rounded-lg border border-slate-200">
              <span className="text-[10px] text-slate-400 block uppercase font-medium">Weekly Off (WO)</span>
              <span className="font-mono font-bold text-slate-600 text-sm">{result.weeklyOffs || 0}</span>
            </div>
            <div className="bg-white p-2 rounded-lg border border-slate-200">
              <span className="text-[10px] text-amber-500 block uppercase font-medium">Half Days (HD)</span>
              <span className="font-mono font-bold text-amber-600 text-sm">{result.halfDays || 0}</span>
            </div>
            <div className="bg-indigo-50/80 p-2 rounded-lg border border-indigo-200">
              <span className="text-[10px] text-indigo-800 block uppercase font-bold">Pay Days</span>
              <span className="font-mono font-black text-indigo-950 text-sm">
                {result.payableDays !== undefined ? result.payableDays : result.eligiblePaidDays}
              </span>
            </div>
            <div className="bg-white p-2 rounded-lg border border-slate-200">
              <span className="text-[10px] text-slate-400 block uppercase font-medium">OT Hours</span>
              <span className="font-mono font-bold text-amber-700 text-sm">{formatOtHours(result.otHours, result.hasAttendance)}</span>
            </div>
          </div>

          <div className="text-[11px] text-slate-500">
            Payable Days = Present Days + Public Holidays + (Half Days × 0.5). Weekly Off and Absent are excluded.
          </div>
        </div>

        {/* Section 2: Actual Master vs Entered Monthly Earned Salary Comparison */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-[#14263F] uppercase tracking-wider">
              Actual Salary (Master) vs Earned Salary (Entered)
            </h4>
            <span className="text-[11px] text-slate-500">
              Contractual Base vs Monthly Payout
            </span>
          </div>

          <div className="border rounded-xl overflow-hidden bg-white border-slate-200 shadow-sm">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <tr>
                  <th className="py-2.5 px-3 text-left">Component</th>
                  <th className="py-2.5 px-3 text-right">Actual Fixed Master (₹)</th>
                  <th className="py-2.5 px-3 text-right font-bold text-[#14263F] bg-blue-50/50">
                    Monthly Earned Input (₹)
                  </th>
                  <th className="py-2.5 px-3 text-right">Variation (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {components.map((c) => {
                  return (
                    <tr key={c.code} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2.5 px-3 font-medium text-slate-800">{c.name}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                        {formatINR(c.actual)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-[#14263F] bg-blue-50/30">
                        {formatINR(c.earned)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-[11px]">
                        {c.diff > 0 ? (
                          <span className="text-emerald-600 font-semibold">+{formatINR(c.diff)}</span>
                        ) : c.diff < 0 ? (
                          <span className="text-rose-600 font-semibold">-{formatINR(Math.abs(c.diff))}</span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                    </tr>
                  );
                })}

                {/* Basic + DA Auto Calculated Reference Row */}
                <tr className="bg-indigo-50/50 border-y border-indigo-100 text-indigo-950 font-bold">
                  <td className="py-2.5 px-3 flex items-center gap-1.5">
                    <span>Basic + DA</span>
                    <Badge className="text-[9px] bg-indigo-100 text-indigo-800 border-indigo-200 font-normal">
                      Auto Calculated Reference
                    </Badge>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-indigo-900">
                    {formatINR(result.actualBasicPlusDa || result.actualBasic + result.actualDa)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-extrabold text-indigo-950 bg-indigo-100/60">
                    {formatINR(result.earnedBasicPlusDa || result.earnedBasic + result.earnedDa)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-[11px] text-indigo-700">
                    Subtotal only
                  </td>
                </tr>

                {/* Subtotal Row */}
                <tr className="bg-slate-50/90 font-bold border-t-2 border-slate-200">
                  <td className="py-2.5 px-3 text-[#14263F]">Total Earned Salary (Components 1-5):</td>
                  <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                    {formatINR(result.totalActualEarnings)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-extrabold text-[#14263F] text-sm bg-blue-100/50">
                    {formatINR(result.totalEarnedSalary)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono">
                    {result.totalEarnedSalary - result.totalActualEarnings !== 0 ? (
                      <span className={result.totalEarnedSalary >= result.totalActualEarnings ? 'text-emerald-600' : 'text-rose-600'}>
                        {result.totalEarnedSalary >= result.totalActualEarnings ? '+' : '-'}
                        {formatINR(Math.abs(result.totalEarnedSalary - result.totalActualEarnings))}
                      </span>
                    ) : (
                      '0'
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Section 3: Additional Earnings (Entered or Auto-Calculated via Formula Engine) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-[#14263F] uppercase tracking-wider">
              Additional Earnings & Formula Executions
            </h4>
            <span className="text-[10px] text-slate-500 font-mono">
              Auto-calculated from active formula versions & verified inputs
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Card className="rounded-xl border border-slate-200 shadow-none bg-slate-50/50">
              <CardContent className="p-3.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Award className="h-3.5 w-3.5 text-[#C5A46D]" />
                    Attendance Bonus
                  </span>
                  <span className="font-mono font-bold text-[#14263F] text-sm">
                    {formatINR(result.attendanceBonus)}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <p className="text-[10px] text-slate-500">
                    Attendance policy reward.
                  </p>
                  {result.isAttendanceBonusOverridden ? (
                    <Badge className="text-[9px] bg-amber-100 text-amber-800 border-amber-300">Overridden</Badge>
                  ) : result.isAttendanceBonusAutoCalculated && result.attendanceBonus > 0 ? (
                    <Badge className="text-[9px] bg-indigo-100 text-indigo-700 border-indigo-200">Auto (v{result.formulaVersions?.attendance_bonus || 1})</Badge>
                  ) : null}
                </div>
              </CardContent>
            </Card>

            <Card className="rounded-xl border border-slate-200 shadow-none bg-slate-50/50">
              <CardContent className="p-3.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-[#C5A46D]" />
                    Incentive Earnings
                  </span>
                  <span className="font-mono font-bold text-[#14263F] text-sm">
                    {formatINR(result.incentiveEarnings)}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <p className="text-[10px] text-slate-500">
                    OT Hours ({result.otHours}h) × Rate.
                  </p>
                  {result.isIncentiveOverridden ? (
                    <Badge className="text-[9px] bg-amber-100 text-amber-800 border-amber-300">Overridden</Badge>
                  ) : result.isIncentiveAutoCalculated && result.incentiveEarnings > 0 ? (
                    <Badge className="text-[9px] bg-indigo-100 text-indigo-700 border-indigo-200">Auto (v{result.formulaVersions?.incentive || 1})</Badge>
                  ) : null}
                </div>
              </CardContent>
            </Card>

            <Card className="rounded-xl border border-slate-200 shadow-none bg-slate-50/50">
              <CardContent className="p-3.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#C5A46D]" />
                    Bonus
                  </span>
                  <span className="font-mono font-bold text-[#14263F] text-sm">
                    {formatINR(result.bonus)}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <p className="text-[10px] text-slate-500">
                    Statutory / Configured Rate.
                  </p>
                  {result.isBonusOverridden ? (
                    <Badge className="text-[9px] bg-amber-100 text-amber-800 border-amber-300">Overridden</Badge>
                  ) : result.isBonusAutoCalculated && result.bonus > 0 ? (
                    <Badge className="text-[9px] bg-indigo-100 text-indigo-700 border-indigo-200">Auto (v{result.formulaVersions?.statutory_bonus || 1})</Badge>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Section 4: Total Earned Earnings Summary */}
        <div className="p-4 rounded-xl bg-[#14263F] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-md">
          <div className="space-y-1">
            <span className="text-[11px] font-semibold text-[#C5A46D] uppercase tracking-wider block">
              Total Earned Earnings (Gross Payable)
            </span>
            <div className="text-xs text-slate-300 font-mono">
              Earned Salary ({formatINR(result.totalEarnedSalary)}) + Total Additional ({formatINR(result.totalAdditionalEarnings)})
            </div>
            {result.remarks && (
              <p className="text-[11px] text-slate-300 italic">Remarks: {result.remarks}</p>
            )}
          </div>

          <div className="text-right">
            <span className="text-2xl font-black text-[#C5A46D] font-mono">
              {formatINR(result.totalEarnings)}
            </span>
            <span className="text-[10px] text-slate-400 block">Total Payable for {result.month}</span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
