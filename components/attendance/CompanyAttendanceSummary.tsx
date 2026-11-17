'use client';

import React, { useState, useMemo } from 'react';
import {
  Building2,
  Users,
  Download,
  ArrowUpRight,
  TrendingUp,
  Search,
  ExternalLink,
  Table as TableIcon,
  LayoutGrid,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import type { CompanyAttendanceSummary } from '@/lib/types/domain';

interface CompanyAttendanceSummaryProps {
  summaries: CompanyAttendanceSummary[];
  period: string;
  onExportCompanies: () => void;
  onSelectCompany: (companyId: string) => void;
}

export function CompanyAttendanceSummaryView({
  summaries,
  period,
  onExportCompanies,
  onSelectCompany,
}: CompanyAttendanceSummaryProps) {
  const [search, setSearch] = useState('');
  const [displayMode, setDisplayMode] = useState<'table' | 'cards'>('table');

  // Filter summaries by search
  const filteredSummaries = useMemo(() => {
    if (!search.trim()) return summaries;
    const q = search.trim().toLowerCase();
    return summaries.filter(
      (s) =>
        s.companyName.toLowerCase().includes(q) ||
        (s.companyCode || '').toLowerCase().includes(q)
    );
  }, [summaries, search]);

  // Overall calculations across all companies
  const totals = useMemo(() => {
    return filteredSummaries.reduce(
      (acc, s) => {
        acc.totalEmployees += s.totalEmployees;
        acc.activeEmployees += s.activeEmployees;
        acc.presentDays += s.totalPresentDays;
        acc.absentDays += s.totalAbsentDays;
        acc.halfDays += s.totalHalfDays;
        acc.leaveDays += s.totalLeaveDays;
        acc.weeklyOffDays += s.totalWeeklyOffDays || 0;
        acc.otHours += s.totalOTHours;
        return acc;
      },
      {
        totalEmployees: 0,
        activeEmployees: 0,
        presentDays: 0,
        absentDays: 0,
        halfDays: 0,
        leaveDays: 0,
        weeklyOffDays: 0,
        otHours: 0,
      }
    );
  }, [filteredSummaries]);

  const totalTracked = totals.presentDays + totals.absentDays + totals.halfDays + totals.leaveDays;
  const overallRate =
    totalTracked > 0
      ? Math.round(((totals.presentDays + totals.halfDays * 0.5) / totalTracked) * 100)
      : 0;

  return (
    <div className="space-y-4">
      {/* Overview Stats & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-xl shadow-sm">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Building2 className="h-4 w-4 text-blue-600" />
            Company-wise Attendance Summary ({summaries.length} Companies)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Manpower deployment and attendance compliance breakdown for {period}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* View Mode Toggle */}
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-50 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setDisplayMode('table')}
              className={`px-2 py-1 text-xs font-medium rounded-md transition-colors flex items-center gap-1 ${
                displayMode === 'table'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <TableIcon className="h-3.5 w-3.5" />
              Table
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('cards')}
              className={`px-2 py-1 text-xs font-medium rounded-md transition-colors flex items-center gap-1 ${
                displayMode === 'cards'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Cards
            </button>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={onExportCompanies}
            className="text-xs h-9 text-slate-700 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5 mr-1.5 text-blue-600" />
            Export Summary (.xlsx)
          </Button>
        </div>
      </div>

      {/* Search Input */}
      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
        <Input
          placeholder="Filter companies by name or code..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9 h-8 text-xs bg-white dark:bg-slate-900"
        />
      </div>

      {/* Professional Company-wise Attendance Table (Required in Section 2) */}
      {displayMode === 'table' ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold">
                  <th className="py-2.5 px-3">Company Name</th>
                  <th className="py-2.5 px-3 text-center">Total Active Employees</th>
                  <th className="py-2.5 px-3 text-center text-emerald-700 dark:text-emerald-400">Present</th>
                  <th className="py-2.5 px-3 text-center text-rose-700 dark:text-rose-400">Absent</th>
                  <th className="py-2.5 px-3 text-center text-amber-700 dark:text-amber-400">Half Day</th>
                  <th className="py-2.5 px-3 text-center text-purple-700 dark:text-purple-400">Leave</th>
                  <th className="py-2.5 px-3 text-center text-blue-700 dark:text-blue-400">Weekly Off</th>
                  <th className="py-2.5 px-3 text-center">Attendance %</th>
                  <th className="py-2.5 px-3 text-right">Drill Down</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredSummaries.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-slate-400">
                      <Building2 className="h-8 w-8 mx-auto mb-2 opacity-40" />
                      No client companies found matching search.
                    </td>
                  </tr>
                ) : (
                  filteredSummaries.map((comp) => {
                    const rateColor =
                      comp.averageAttendanceRate >= 90
                        ? 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200'
                        : comp.averageAttendanceRate >= 75
                        ? 'text-amber-600 bg-amber-50 dark:bg-amber-950/40 border-amber-200'
                        : 'text-rose-600 bg-rose-50 dark:bg-rose-950/40 border-rose-200';

                    return (
                      <tr
                        key={comp.companyId}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                        onClick={() => onSelectCompany(comp.companyId)}
                      >
                        <td className="py-2.5 px-3">
                          <span className="font-bold text-slate-900 dark:text-slate-100 block">
                            {comp.companyName}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">
                            {comp.companyCode}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-slate-800 dark:text-slate-200">
                          <Badge variant="outline" className="font-mono text-xs">
                            {comp.activeEmployees}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-emerald-600 font-mono">
                          {comp.totalPresentDays}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-rose-600 font-mono">
                          {comp.totalAbsentDays}
                        </td>
                        <td className="py-2.5 px-3 text-center font-medium text-amber-600 font-mono">
                          {comp.totalHalfDays}
                        </td>
                        <td className="py-2.5 px-3 text-center font-medium text-purple-600 font-mono">
                          {comp.totalLeaveDays}
                        </td>
                        <td className="py-2.5 px-3 text-center font-medium text-blue-600 font-mono">
                          {comp.totalWeeklyOffDays ?? 0}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <div className="flex items-center justify-center gap-2">
                            <span className="font-mono font-bold text-xs">{comp.averageAttendanceRate}%</span>
                            <div className="w-16 bg-slate-100 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden hidden sm:block">
                              <div
                                className={`h-full rounded-full ${
                                  comp.averageAttendanceRate >= 90
                                    ? 'bg-emerald-500'
                                    : comp.averageAttendanceRate >= 75
                                    ? 'bg-amber-500'
                                    : 'bg-rose-500'
                                }`}
                                style={{ width: `${Math.min(100, comp.averageAttendanceRate)}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectCompany(comp.companyId);
                            }}
                          >
                            View
                            <ArrowUpRight className="h-3 w-3 ml-1" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>

              {/* Totals Row */}
              {filteredSummaries.length > 0 && (
                <tfoot>
                  <tr className="bg-slate-100 dark:bg-slate-800 font-bold border-t-2 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white">
                    <td className="py-2.5 px-3">
                      TOTALS ({filteredSummaries.length} Companies)
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono">{totals.activeEmployees}</td>
                    <td className="py-2.5 px-3 text-center text-emerald-600 font-mono">{totals.presentDays}</td>
                    <td className="py-2.5 px-3 text-center text-rose-600 font-mono">{totals.absentDays}</td>
                    <td className="py-2.5 px-3 text-center text-amber-600 font-mono">{totals.halfDays}</td>
                    <td className="py-2.5 px-3 text-center text-purple-600 font-mono">{totals.leaveDays}</td>
                    <td className="py-2.5 px-3 text-center text-blue-600 font-mono">{totals.weeklyOffDays}</td>
                    <td className="py-2.5 px-3 text-center font-mono">{overallRate}%</td>
                    <td className="py-2.5 px-3 text-right"></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      ) : (
        /* Grid of Company Cards */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredSummaries.map((comp) => {
            const rateColor =
              comp.averageAttendanceRate >= 90
                ? 'text-emerald-600'
                : comp.averageAttendanceRate >= 75
                ? 'text-amber-600'
                : 'text-rose-600';

            return (
              <Card
                key={comp.companyId}
                className="border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 transition-all shadow-sm hover:shadow-md cursor-pointer"
                onClick={() => onSelectCompany(comp.companyId)}
              >
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between">
                    <div className="flex-1 pr-2">
                      <span className="font-mono text-[10px] text-slate-400 font-semibold block">
                        {comp.companyCode}
                      </span>
                      <h4 className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate" title={comp.companyName}>
                        {comp.companyName}
                      </h4>
                    </div>
                    <Badge variant="outline" className="text-xs font-bold shrink-0">
                      {comp.activeEmployees} Active
                    </Badge>
                  </div>

                  {/* Progress bar */}
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-500">Attendance Compliance</span>
                      <span className={`font-bold ${rateColor}`}>
                        {comp.averageAttendanceRate}%
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-slate-800 h-2 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          comp.averageAttendanceRate >= 90
                            ? 'bg-emerald-500'
                            : comp.averageAttendanceRate >= 75
                            ? 'bg-amber-500'
                            : 'bg-rose-500'
                        }`}
                        style={{ width: `${Math.min(100, comp.averageAttendanceRate)}%` }}
                      />
                    </div>
                  </div>

                  {/* Metrics Breakdown */}
                  <div className="grid grid-cols-4 gap-1 pt-2 border-t border-slate-100 dark:border-slate-800 text-center text-xs">
                    <div>
                      <span className="text-[10px] text-slate-400 block">Present</span>
                      <span className="font-bold text-emerald-600">{comp.totalPresentDays}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Absent</span>
                      <span className="font-bold text-rose-600">{comp.totalAbsentDays}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Half Day</span>
                      <span className="font-bold text-amber-600">{comp.totalHalfDays}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Leave</span>
                      <span className="font-bold text-purple-600">{comp.totalLeaveDays}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1 text-blue-600 font-medium">
                    <span>Weekly Off: {comp.totalWeeklyOffDays ?? 0}</span>
                    <span className="flex items-center gap-1 hover:underline">
                      Drill down
                      <ArrowUpRight className="h-3 w-3" />
                    </span>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
