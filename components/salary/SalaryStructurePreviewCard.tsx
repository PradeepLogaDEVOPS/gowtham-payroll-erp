'use client';

import React from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { formatINR } from '@/lib/salary/calculations';
import type {
  SalaryComponentConfig,
  SalaryType,
  GrossCalculationMode,
} from '@/lib/types/domain';
import type {
  ComponentBreakdown,
  DynamicSalaryCalculationResult,
} from '@/lib/salary/calculations';
import {
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  DollarSign,
  TrendingDown,
  Building2,
  Briefcase,
  Scale,
  CalendarCheck,
  Clock,
} from 'lucide-react';

interface SalaryStructurePreviewCardProps {
  employeeDetails?: {
    employeeCode?: string;
    employeeName?: string;
    companyName?: string;
    designation?: string;
    department?: string;
  };
  salaryType?: SalaryType;
  effectiveDate?: string;
  grossCalculationMode?: GrossCalculationMode;
  targetGross?: number;
  targetGrossDifference?: number;
  earnings: SalaryComponentConfig[];
  deductions: SalaryComponentConfig[];
  employerContributions: SalaryComponentConfig[];
  grossSalary: number;
  totalDeductions: number;
  estimatedNetSalary: number;
  employerCost: number;
  breakdowns?: Record<string, ComponentBreakdown>;
  attendanceSimulation?: DynamicSalaryCalculationResult['attendanceSimulation'];
  showDetailsHeader?: boolean;
}

export function SalaryStructurePreviewCard({
  employeeDetails,
  salaryType = 'monthly_fixed',
  effectiveDate,
  grossCalculationMode = 'component_driven',
  targetGross = 0,
  targetGrossDifference = 0,
  earnings,
  deductions,
  employerContributions,
  grossSalary,
  totalDeductions,
  estimatedNetSalary,
  employerCost,
  breakdowns = {},
  attendanceSimulation,
  showDetailsHeader = true,
}: SalaryStructurePreviewCardProps) {
  const activeEarnings = earnings.filter((c) => c.isActive);
  const activeDeductions = deductions.filter((c) => c.isActive);
  const activeEmployer = employerContributions.filter((c) => c.isActive);

  const totalEmployerContrib = activeEmployer.reduce((a, b) => a + (b.amount || 0), 0);

  // ESI Eligibility status check
  const esiIneligible = grossSalary > 21000;
  const pfCapped = activeDeductions.some(
    (c) => c.code === 'EPF' && c.statutoryEligibility?.applyCeilingCap && grossSalary > 15000
  );

  return (
    <div className="space-y-4">
      {/* Employee Details Header if requested */}
      {showDetailsHeader && employeeDetails && (
        <Card className="bg-muted/40 border">
          <CardContent className="p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div>
              <span className="text-muted-foreground block">Employee:</span>
              <span className="font-semibold text-foreground">
                {employeeDetails.employeeName || 'Selected Employee'} ({employeeDetails.employeeCode || '-'})
              </span>
            </div>
            <div>
              <span className="text-muted-foreground block">Company:</span>
              <span className="font-semibold text-foreground">
                {employeeDetails.companyName || 'Selected Company'}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground block">Designation & Dept:</span>
              <span className="font-semibold text-foreground">
                {employeeDetails.designation || '-'} ({employeeDetails.department || '-'})
              </span>
            </div>
            <div>
              <span className="text-muted-foreground block">Salary Type & Date:</span>
              <span className="font-semibold text-foreground">
                {salaryType.replace('_', ' ').toUpperCase()} • {effectiveDate || 'Immediate'}
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Top 4 Summary KPI Tiles */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-3 rounded-lg border bg-blue-50/60 dark:bg-blue-950/20 border-blue-200 dark:border-blue-900">
          <span className="text-[11px] font-medium text-blue-700 dark:text-blue-300">
            Gross Earnings
          </span>
          <div className="text-lg font-bold text-blue-800 dark:text-blue-200 mt-0.5">
            {formatINR(grossSalary)}
          </div>
          <span className="text-[10px] text-muted-foreground">Sum of active earnings</span>
        </div>

        <div className="p-3 rounded-lg border bg-rose-50/60 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900">
          <span className="text-[11px] font-medium text-rose-700 dark:text-rose-300">
            Employee Deductions
          </span>
          <div className="text-lg font-bold text-rose-800 dark:text-rose-200 mt-0.5">
            {formatINR(totalDeductions)}
          </div>
          <span className="text-[10px] text-muted-foreground">PF, ESI, PT, TDS, etc.</span>
        </div>

        <div className="p-3 rounded-lg border bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900">
          <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
            Estimated Net Salary
          </span>
          <div className="text-lg font-bold text-emerald-800 dark:text-emerald-200 mt-0.5">
            {formatINR(estimatedNetSalary)}
          </div>
          <span className="text-[10px] text-muted-foreground">Before attendance deductions</span>
        </div>

        <div className="p-3 rounded-lg border bg-purple-50/60 dark:bg-purple-950/20 border-purple-200 dark:border-purple-900">
          <span className="text-[11px] font-medium text-purple-700 dark:text-purple-300">
            Employer Cost (CTC)
          </span>
          <div className="text-lg font-bold text-purple-800 dark:text-purple-200 mt-0.5">
            {formatINR(employerCost)}
          </div>
          <span className="text-[10px] text-muted-foreground">Gross + Employer Contrib</span>
        </div>
      </div>

      {/* Target Gross vs Calculated Mode Badge (if in fixed target mode) */}
      {grossCalculationMode === 'fixed_target' && targetGross > 0 && (
        <div className="p-3 rounded-lg border bg-muted/40 text-xs grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <span className="text-[10px] text-muted-foreground block font-medium">Target Monthly Gross</span>
            <span className="font-bold text-foreground text-sm">{formatINR(targetGross)}</span>
          </div>
          <div>
            <span className="text-[10px] text-muted-foreground block font-medium">Total Calculated Earnings</span>
            <span className="font-bold text-blue-700 dark:text-blue-300 text-sm">{formatINR(grossSalary)}</span>
          </div>
          <div>
            <span className="text-[10px] text-muted-foreground block font-medium">Target Difference</span>
            {targetGrossDifference === 0 ? (
              <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-300 mt-0.5">
                ✓ Exactly Balanced
              </Badge>
            ) : (targetGrossDifference || 0) > 0 ? (
              <Badge className="bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 border-blue-300 mt-0.5">
                +{formatINR(targetGrossDifference || 0)} Over Target
              </Badge>
            ) : (
              <Badge className="bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 border-rose-300 mt-0.5">
                {formatINR(targetGrossDifference || 0)} Under Target
              </Badge>
            )}
          </div>
        </div>
      )}

      {/* Statutory Compliance Badges */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {esiIneligible ? (
          <Badge variant="outline" className="text-amber-700 border-amber-300 bg-amber-50 dark:bg-amber-950/40">
            <ShieldAlert className="h-3 w-3 mr-1 text-amber-600" />
            ESI Exempt: Gross &gt; ₹21,000/mo (No ESI deducted)
          </Badge>
        ) : (
          <Badge variant="outline" className="text-emerald-700 border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40">
            <ShieldCheck className="h-3 w-3 mr-1 text-emerald-600" />
            ESI Eligible: Gross ≤ ₹21,000/mo (0.75% Emp / 3.25% Empr)
          </Badge>
        )}

        {pfCapped && (
          <Badge variant="outline" className="text-blue-700 border-blue-300 bg-blue-50 dark:bg-blue-950/40">
            <CheckCircle2 className="h-3 w-3 mr-1 text-blue-600" />
            EPF Wage Ceiling Applied (Max ₹1,800 on ₹15,000 base)
          </Badge>
        )}
      </div>

      {/* Attendance Policy & Simulated Attendance Adjustment Card */}
      {attendanceSimulation && (
        <Card className="border bg-slate-50/50 dark:bg-slate-950/20">
          <CardHeader className="p-3 pb-2 border-b bg-muted/20">
            <div className="flex items-center justify-between">
              <CardTitle className="text-xs font-semibold flex items-center gap-1.5 text-foreground">
                <CalendarCheck className="h-3.5 w-3.5 text-primary" />
                Attendance Policy & Monthly Salary Simulation
              </CardTitle>
              <Badge variant="outline" className="text-[10px]">
                Divisor: {attendanceSimulation.divisorDays} days/mo
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="p-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="p-2 rounded bg-background border">
              <span className="text-[10px] text-muted-foreground block">Per-Day Gross Rate:</span>
              <span className="font-semibold text-foreground">{formatINR(attendanceSimulation.perDayRate)}</span>
            </div>
            <div className="p-2 rounded bg-background border">
              <span className="text-[10px] text-muted-foreground block">Hourly / OT Rate:</span>
              <span className="font-semibold text-foreground">
                {formatINR(attendanceSimulation.normalHourlyRate)} / {formatINR(attendanceSimulation.otHourlyRate)} (OT)
              </span>
            </div>
            <div className="p-2 rounded bg-background border">
              <span className="text-[10px] text-muted-foreground block">Simulated Payable Days:</span>
              <span className="font-semibold text-foreground">
                {attendanceSimulation.simulatedPayableDays} / {attendanceSimulation.divisorDays} days
              </span>
            </div>
            <div className="p-2 rounded bg-background border">
              <span className="text-[10px] text-muted-foreground block">Simulated Net Pay:</span>
              <span className="font-bold text-emerald-700 dark:text-emerald-300">
                {formatINR(attendanceSimulation.simulatedAdjustedNet)}
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Three Columns: Earnings, Deductions, Employer Contributions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* Earnings Card */}
        <Card className="border">
          <CardHeader className="p-3 pb-2 bg-muted/20 border-b">
            <div className="flex items-center justify-between">
              <CardTitle className="text-xs font-semibold flex items-center gap-1.5 text-blue-700 dark:text-blue-300">
                <DollarSign className="h-3.5 w-3.5" />
                Earnings ({activeEarnings.length})
              </CardTitle>
              <span className="text-xs font-bold text-blue-700 dark:text-blue-300">
                {formatINR(grossSalary)}
              </span>
            </div>
          </CardHeader>
          <CardContent className="p-2 space-y-1.5 text-xs max-h-56 overflow-y-auto">
            {activeEarnings.length === 0 ? (
              <p className="text-muted-foreground text-center py-3">No active earnings</p>
            ) : (
              activeEarnings.map((c) => {
                const breakdown = breakdowns[c.code] || breakdowns[c.id];
                const isOT = c.code === 'OT_EARNING' || c.code === 'OVERTIME';
                return (
                  <div key={c.id} className="py-1 border-b border-border/40 last:border-0 space-y-0.5">
                    <div className="flex justify-between items-center">
                      <span className="text-foreground/90 font-medium line-clamp-1 flex items-center gap-1">
                        {c.name}
                        {isOT && (
                          <Badge variant="outline" className="text-[9px] text-amber-600 border-amber-300 py-0 px-1">
                            OT Rule
                          </Badge>
                        )}
                        {c.calculationType === 'percentage' && !isOT && (
                          <span className="text-[10px] text-muted-foreground">
                            ({c.percentage}% of {c.baseComponentCode === 'GROSS' && grossCalculationMode === 'fixed_target' ? 'Target Gross' : (c.baseComponentCode || 'Basic')})
                          </span>
                        )}
                      </span>
                      <span className="font-semibold text-foreground shrink-0 ml-2">
                        {formatINR(c.amount)}
                      </span>
                    </div>
                    {breakdown?.formula && (
                      <span className="text-[10px] text-muted-foreground block truncate" title={breakdown.explanation || breakdown.formula}>
                        {breakdown.formula}
                      </span>
                    )}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Employee Deductions Card */}
        <Card className="border">
          <CardHeader className="p-3 pb-2 bg-muted/20 border-b">
            <div className="flex items-center justify-between">
              <CardTitle className="text-xs font-semibold flex items-center gap-1.5 text-rose-700 dark:text-rose-300">
                <TrendingDown className="h-3.5 w-3.5" />
                Employee Deductions ({activeDeductions.length})
              </CardTitle>
              <span className="text-xs font-bold text-rose-700 dark:text-rose-300">
                -{formatINR(totalDeductions)}
              </span>
            </div>
          </CardHeader>
          <CardContent className="p-2 space-y-1.5 text-xs max-h-56 overflow-y-auto">
            {activeDeductions.length === 0 ? (
              <p className="text-muted-foreground text-center py-3">No active deductions</p>
            ) : (
              activeDeductions.map((c) => (
                <div key={c.id} className="flex justify-between items-center py-1 border-b border-border/40 last:border-0">
                  <span className="text-foreground/80 line-clamp-1">
                    {c.name}
                    {c.calculationType === 'percentage' && (
                      <span className="text-[10px] text-muted-foreground ml-1">
                        ({c.percentage}%)
                      </span>
                    )}
                  </span>
                  <span className="font-semibold text-rose-600 dark:text-rose-400 shrink-0 ml-2">
                    -{formatINR(c.amount)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Employer Contributions Card */}
        <Card className="border">
          <CardHeader className="p-3 pb-2 bg-muted/20 border-b">
            <div className="flex items-center justify-between">
              <CardTitle className="text-xs font-semibold flex items-center gap-1.5 text-purple-700 dark:text-purple-300">
                <Building2 className="h-3.5 w-3.5" />
                Employer Contrib ({activeEmployer.length})
              </CardTitle>
              <span className="text-xs font-bold text-purple-700 dark:text-purple-300">
                +{formatINR(totalEmployerContrib)}
              </span>
            </div>
          </CardHeader>
          <CardContent className="p-2 space-y-1.5 text-xs max-h-56 overflow-y-auto">
            {activeEmployer.length === 0 ? (
              <p className="text-muted-foreground text-center py-3">No active contributions</p>
            ) : (
              activeEmployer.map((c) => (
                <div key={c.id} className="flex justify-between items-center py-1 border-b border-border/40 last:border-0">
                  <span className="text-foreground/80 line-clamp-1">
                    {c.name}
                    {c.calculationType === 'percentage' && (
                      <span className="text-[10px] text-muted-foreground ml-1">
                        ({c.percentage}%)
                      </span>
                    )}
                  </span>
                  <span className="font-semibold text-purple-700 dark:text-purple-400 shrink-0 ml-2">
                    +{formatINR(c.amount)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Transparent Formula Note */}
      <div className="p-2.5 rounded border bg-muted/30 text-[11px] text-muted-foreground space-y-1">
        <div className="font-semibold text-foreground/90">Salary Calculation Formulas Applied:</div>
        <p>• <strong>Gross Earnings:</strong> Sum of active earnings included in gross = {formatINR(grossSalary)}</p>
        <p>• <strong>Net Take-Home Salary:</strong> Gross Earnings ({formatINR(grossSalary)}) - Employee Deductions ({formatINR(totalDeductions)}) = <strong className="text-foreground">{formatINR(estimatedNetSalary)}</strong></p>
        <p>• <strong>Employer CTC:</strong> Gross Earnings ({formatINR(grossSalary)}) + Employer Contributions ({formatINR(totalEmployerContrib)}) = <strong className="text-foreground">{formatINR(employerCost)}</strong> (Employer contributions are never deducted from employee take-home pay).</p>
      </div>
    </div>
  );
}
