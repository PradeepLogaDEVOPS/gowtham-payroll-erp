'use client';

import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatINR } from '@/lib/salary/calculations';
import type { SalaryRevisionRecord, SalaryStructureRecord } from '@/lib/types/domain';
import { History, ArrowUpRight, ArrowDownRight, Calendar, User, FileText } from 'lucide-react';

interface SalaryRevisionHistoryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  revisions: SalaryRevisionRecord[];
  allStructures: SalaryStructureRecord[];
  employeeId?: string;
}

export function SalaryRevisionHistoryModal({
  open,
  onOpenChange,
  revisions,
  allStructures,
  employeeId,
}: SalaryRevisionHistoryModalProps) {
  // Filter revisions for this employee or all
  const filteredRevisions = employeeId
    ? revisions.filter((r) => r.employeeId === employeeId)
    : revisions;

  const empStructures = employeeId
    ? allStructures.filter((s) => s.employeeId === employeeId)
    : [];

  const employeeName = filteredRevisions[0]?.employeeName || empStructures[0]?.employeeName || 'Employee';
  const employeeCode = filteredRevisions[0]?.employeeCode || empStructures[0]?.employeeCode || '';
  const companyName = filteredRevisions[0]?.companyName || empStructures[0]?.companyName || '';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-0">
        <DialogHeader className="p-4 border-b bg-muted/20">
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <History className="h-5 w-5 text-primary" />
            Salary Revision History: {employeeName} ({employeeCode})
          </DialogTitle>
          <div className="text-xs text-muted-foreground">{companyName}</div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Active Structure Snapshot */}
          {empStructures.length > 0 && (
            <div className="space-y-2">
              <span className="text-xs font-semibold text-foreground">
                Preserved Structure Versions ({empStructures.length}):
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {empStructures.map((s) => (
                  <div
                    key={s.id}
                    className={`p-2.5 rounded-lg border ${
                      s.status === 'active'
                        ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300'
                        : 'bg-muted/40 border-muted'
                    }`}
                  >
                    <div className="flex justify-between items-center mb-1">
                      <span className="font-semibold text-foreground">
                        Version {s.version || 1}
                      </span>
                      <Badge
                        variant={s.status === 'active' ? 'default' : 'secondary'}
                        className="text-[10px]"
                      >
                        {s.status.toUpperCase()}
                      </Badge>
                    </div>
                    <div className="text-foreground/80 space-y-0.5 text-[11px]">
                      <div>Gross: <strong>{formatINR(s.grossSalary)}</strong></div>
                      <div>Net: {formatINR(s.estimatedNetSalary)} • CTC: {formatINR(s.employerCost)}</div>
                      <div className="text-muted-foreground">
                        Period: {s.effectiveFrom} {s.effectiveTo ? `to ${s.effectiveTo}` : '(Current)'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Revisions Audit Log Timeline */}
          <div className="space-y-2 pt-2">
            <span className="text-xs font-semibold text-foreground">
              Applied Revisions Log ({filteredRevisions.length}):
            </span>

            {filteredRevisions.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground border rounded-lg">
                No salary revisions have been recorded for this employee yet.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredRevisions.map((rev) => {
                  const diff = rev.newGrossSalary - rev.previousGrossSalary;
                  const isPositive = diff >= 0;

                  return (
                    <div
                      key={rev.id}
                      className="p-3.5 rounded-lg border bg-card text-xs space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div
                            className={`p-1 rounded-full ${
                              isPositive
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-rose-100 text-rose-700'
                            }`}
                          >
                            {isPositive ? (
                              <ArrowUpRight className="h-4 w-4" />
                            ) : (
                              <ArrowDownRight className="h-4 w-4" />
                            )}
                          </div>
                          <div>
                            <span className="font-bold text-foreground">
                              {rev.revisionReason}
                            </span>
                            <div className="text-[11px] text-muted-foreground flex items-center gap-2 mt-0.5">
                              <span className="flex items-center gap-1">
                                <Calendar className="h-3 w-3" /> Effective {rev.effectiveDate}
                              </span>
                              <span>•</span>
                              <span className="flex items-center gap-1">
                                <User className="h-3 w-3" /> Approved by {rev.approvedBy}
                              </span>
                            </div>
                          </div>
                        </div>

                        <Badge variant="outline" className="text-xs font-bold">
                          {isPositive ? `+${formatINR(diff)}` : formatINR(diff)}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1 border-t text-[11px]">
                        <div>
                          <span className="text-muted-foreground block">Previous Salary:</span>
                          <span className="font-medium text-foreground">
                            Gross: {formatINR(rev.previousGrossSalary)} • Net: {formatINR(rev.previousNetSalary)}
                          </span>
                        </div>
                        <div>
                          <span className="text-muted-foreground block">Revised Salary:</span>
                          <span className="font-bold text-emerald-700 dark:text-emerald-300">
                            Gross: {formatINR(rev.newGrossSalary)} • Net: {formatINR(rev.newNetSalary)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="p-3 border-t bg-muted/20">
          <Button size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
