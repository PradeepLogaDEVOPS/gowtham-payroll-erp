'use client';

import React, { useState, useMemo } from 'react';
import { History, Search, ArrowRight, ShieldCheck, User } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import type { AttendanceCorrection } from '@/lib/types/domain';
import { ATTENDANCE_STATUSES } from '@/lib/attendance/calculations';

interface CorrectionHistoryTableProps {
  corrections: AttendanceCorrection[];
  selectedClientId: string;
}

export function CorrectionHistoryTable({
  corrections,
  selectedClientId,
}: CorrectionHistoryTableProps) {
  const [search, setSearch] = useState('');

  const filteredCorrections = useMemo(() => {
    return corrections.filter((c) => {
      if (selectedClientId !== 'all' && c.companyId !== selectedClientId) {
        return false;
      }
      if (search) {
        const q = search.toLowerCase();
        const matchCode = c.employeeCode.toLowerCase().includes(q);
        const matchName = c.employeeName.toLowerCase().includes(q);
        const matchReason = c.reason.toLowerCase().includes(q);
        const matchUser = c.changedBy.toLowerCase().includes(q);
        const matchDate = c.date.includes(q);
        if (!matchCode && !matchName && !matchReason && !matchUser && !matchDate) {
          return false;
        }
      }
      return true;
    });
  }, [corrections, selectedClientId, search]);

  return (
    <div className="space-y-3">
      {/* Search Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 shadow-sm flex items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            placeholder="Search corrections by ID, employee, reason, user..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 text-xs h-9 bg-slate-50 dark:bg-slate-800/50"
          />
        </div>
        <div className="text-xs text-slate-500 flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          <span>Immutable Audit Log ({filteredCorrections.length} recorded modifications)</span>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                <th className="py-2.5 px-3">Date</th>
                <th className="py-2.5 px-3">Employee</th>
                <th className="py-2.5 px-3">Company</th>
                <th className="py-2.5 px-3 text-center">Status Change</th>
                <th className="py-2.5 px-3 text-center">Working / OT Hrs</th>
                <th className="py-2.5 px-3 min-w-[200px]">Justification / Reason</th>
                <th className="py-2.5 px-3">Changed By</th>
                <th className="py-2.5 px-3 text-right">Modified At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {filteredCorrections.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    <History className="h-8 w-8 mx-auto mb-2 opacity-40" />
                    No attendance corrections match the current filters.
                  </td>
                </tr>
              ) : (
                filteredCorrections.map((corr) => {
                  const oldMeta = ATTENDANCE_STATUSES[corr.oldStatus];
                  const newMeta = ATTENDANCE_STATUSES[corr.newStatus];

                  return (
                    <tr
                      key={corr.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-2.5 px-3 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {corr.date}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {corr.employeeName}
                        <span className="block font-mono text-[10px] text-slate-400">
                          {corr.employeeCode}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 max-w-[160px] truncate" title={corr.companyName}>
                        {corr.companyName}
                      </td>
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          <Badge
                            variant="outline"
                            className="text-[10px] py-0 px-1.5 border-slate-300 text-slate-600"
                          >
                            {corr.oldStatus}
                          </Badge>
                          <ArrowRight className="h-3 w-3 text-slate-400" />
                          <Badge
                            variant="outline"
                            className={`text-[10px] py-0 px-1.5 font-bold ${newMeta?.borderClass} ${newMeta?.colorClass}`}
                          >
                            {corr.newStatus}
                          </Badge>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-[11px] whitespace-nowrap">
                        <span className="text-slate-400">
                          {corr.oldWorkingHours ?? 0}h / {corr.oldOtHours ?? 0}h
                        </span>
                        <ArrowRight className="h-2.5 w-2.5 inline mx-1 text-slate-300" />
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {corr.newWorkingHours ?? 0}h / {corr.newOtHours ?? 0}h
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 text-xs">
                        {corr.reason}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                        <span className="flex items-center gap-1">
                          <User className="h-3 w-3 text-slate-400" />
                          {corr.changedBy}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-[10px] text-slate-400 whitespace-nowrap">
                        {corr.changedAt ? new Date(corr.changedAt).toLocaleString('en-IN') : '-'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
