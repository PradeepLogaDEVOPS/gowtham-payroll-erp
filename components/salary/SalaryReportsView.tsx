'use client';

import React, { useState, useMemo } from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from '@/components/ui/table';
import {
  FileSpreadsheet,
  Download,
  Building2,
  Users,
  AlertCircle,
  Clock,
  History,
  TrendingUp,
  Search,
} from 'lucide-react';
import { formatINR } from '@/lib/salary/calculations';
import type {
  SalaryStructureRecord,
  SalaryRevisionRecord,
  Employee,
  ClientCompany,
} from '@/lib/types/domain';
import {
  exportCompanyWiseSalaryExcel,
  exportEmployeeSalaryReportExcel,
  exportEmployeesWithoutSalaryExcel,
  exportPendingApprovalsExcel,
  exportSalaryRevisionHistoryExcel,
  exportEmployerContributionSummaryExcel,
} from '@/lib/excel/salaryExport';

interface SalaryReportsViewProps {
  structures: SalaryStructureRecord[];
  revisions: SalaryRevisionRecord[];
  employees: Employee[];
  companies: ClientCompany[];
  selectedCompanyId?: string;
}

export function SalaryReportsView({
  structures,
  revisions,
  employees,
  companies,
  selectedCompanyId,
}: SalaryReportsViewProps) {
  const [activeReportTab, setActiveReportTab] = useState<
    'company' | 'employee' | 'missing' | 'pending' | 'revisions' | 'employer'
  >('company');
  const [search, setSearch] = useState('');

  // Active structures filtered
  const activeStructures = useMemo(() => {
    return structures.filter((s) => {
      if (s.status !== 'active') return false;
      if (selectedCompanyId && selectedCompanyId !== 'all' && s.companyId !== selectedCompanyId) {
        return false;
      }
      return true;
    });
  }, [structures, selectedCompanyId]);

  // Employees without structure
  const employeesWithoutStructure = useMemo(() => {
    const activeEmpIdsWithStructure = new Set(activeStructures.map((s) => s.employeeId));
    return employees.filter((e) => {
      if (e.status !== 'active') return false;
      if (selectedCompanyId && selectedCompanyId !== 'all' && e.currentClientId !== selectedCompanyId) {
        return false;
      }
      return !activeEmpIdsWithStructure.has(e.id);
    });
  }, [employees, activeStructures, selectedCompanyId]);

  // Pending approval
  const pendingStructures = useMemo(() => {
    return structures.filter((s) => {
      if (s.status !== 'pending_approval') return false;
      if (selectedCompanyId && selectedCompanyId !== 'all' && s.companyId !== selectedCompanyId) {
        return false;
      }
      return true;
    });
  }, [structures, selectedCompanyId]);

  // Revisions filtered
  const filteredRevisions = useMemo(() => {
    return revisions.filter((r) => {
      if (selectedCompanyId && selectedCompanyId !== 'all' && r.companyId !== selectedCompanyId) {
        return false;
      }
      return true;
    });
  }, [revisions, selectedCompanyId]);

  const selectedCompanyName = useMemo(() => {
    if (!selectedCompanyId || selectedCompanyId === 'all') return 'All Companies';
    return companies.find((c) => c.id === selectedCompanyId)?.name || 'Selected Company';
  }, [companies, selectedCompanyId]);

  return (
    <div className="space-y-4">
      {/* Report Navigation & Excel Download Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant={activeReportTab === 'company' ? 'default' : 'outline'}
            className="text-xs h-8"
            onClick={() => setActiveReportTab('company')}
          >
            <Building2 className="h-3.5 w-3.5 mr-1" />
            Company-wise Summary
          </Button>

          <Button
            size="sm"
            variant={activeReportTab === 'employee' ? 'default' : 'outline'}
            className="text-xs h-8"
            onClick={() => setActiveReportTab('employee')}
          >
            <Users className="h-3.5 w-3.5 mr-1" />
            Employee Breakdown
          </Button>

          <Button
            size="sm"
            variant={activeReportTab === 'missing' ? 'default' : 'outline'}
            className="text-xs h-8"
            onClick={() => setActiveReportTab('missing')}
          >
            <AlertCircle className="h-3.5 w-3.5 mr-1" />
            Without Structure ({employeesWithoutStructure.length})
          </Button>

          <Button
            size="sm"
            variant={activeReportTab === 'pending' ? 'default' : 'outline'}
            className="text-xs h-8"
            onClick={() => setActiveReportTab('pending')}
          >
            <Clock className="h-3.5 w-3.5 mr-1" />
            Pending Approvals ({pendingStructures.length})
          </Button>

          <Button
            size="sm"
            variant={activeReportTab === 'revisions' ? 'default' : 'outline'}
            className="text-xs h-8"
            onClick={() => setActiveReportTab('revisions')}
          >
            <History className="h-3.5 w-3.5 mr-1" />
            Revision History ({filteredRevisions.length})
          </Button>

          <Button
            size="sm"
            variant={activeReportTab === 'employer' ? 'default' : 'outline'}
            className="text-xs h-8"
            onClick={() => setActiveReportTab('employer')}
          >
            <TrendingUp className="h-3.5 w-3.5 mr-1" />
            Employer CTC Summary
          </Button>
        </div>

        {/* Excel Export Button */}
        <div>
          {activeReportTab === 'company' && (
            <Button
              size="sm"
              variant="outline"
              className="text-xs h-8 gap-1 border-emerald-600 text-emerald-700 hover:bg-emerald-50"
              onClick={() => exportCompanyWiseSalaryExcel(activeStructures, selectedCompanyName)}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export Company Report (.xlsx)
            </Button>
          )}

          {activeReportTab === 'employee' && (
            <Button
              size="sm"
              variant="outline"
              className="text-xs h-8 gap-1 border-emerald-600 text-emerald-700 hover:bg-emerald-50"
              onClick={() => exportEmployeeSalaryReportExcel(activeStructures)}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export Breakdown (.xlsx)
            </Button>
          )}

          {activeReportTab === 'missing' && (
            <Button
              size="sm"
              variant="outline"
              className="text-xs h-8 gap-1 border-emerald-600 text-emerald-700 hover:bg-emerald-50"
              onClick={() => exportEmployeesWithoutSalaryExcel(employeesWithoutStructure)}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export Missing List (.xlsx)
            </Button>
          )}

          {activeReportTab === 'pending' && (
            <Button
              size="sm"
              variant="outline"
              className="text-xs h-8 gap-1 border-emerald-600 text-emerald-700 hover:bg-emerald-50"
              onClick={() => exportPendingApprovalsExcel(pendingStructures)}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export Pending List (.xlsx)
            </Button>
          )}

          {activeReportTab === 'revisions' && (
            <Button
              size="sm"
              variant="outline"
              className="text-xs h-8 gap-1 border-emerald-600 text-emerald-700 hover:bg-emerald-50"
              onClick={() => exportSalaryRevisionHistoryExcel(filteredRevisions)}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export Revisions (.xlsx)
            </Button>
          )}

          {activeReportTab === 'employer' && (
            <Button
              size="sm"
              variant="outline"
              className="text-xs h-8 gap-1 border-emerald-600 text-emerald-700 hover:bg-emerald-50"
              onClick={() => exportEmployerContributionSummaryExcel(activeStructures)}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export Employer Cost (.xlsx)
            </Button>
          )}
        </div>
      </div>

      {/* REPORT CONTENT TABLES */}
      {/* 1. Company-wise Summary */}
      {activeReportTab === 'company' && (
        <div className="border rounded-md overflow-x-auto bg-card">
          <Table className="text-xs">
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="w-10">#</TableHead>
                <TableHead>Company Name</TableHead>
                <TableHead>Employee</TableHead>
                <TableHead>Designation</TableHead>
                <TableHead className="text-right">Gross Salary</TableHead>
                <TableHead className="text-right">Employee Deductions</TableHead>
                <TableHead className="text-right">Estimated Net</TableHead>
                <TableHead className="text-right">Employer CTC</TableHead>
                <TableHead className="text-center">Effective From</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {activeStructures.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center py-6 text-muted-foreground">
                    No active salary structures recorded.
                  </TableCell>
                </TableRow>
              ) : (
                activeStructures.map((s, idx) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-mono text-muted-foreground">{idx + 1}</TableCell>
                    <TableCell className="font-medium">{s.companyName}</TableCell>
                    <TableCell>
                      {s.employeeName} ({s.employeeCode})
                    </TableCell>
                    <TableCell>{s.designation}</TableCell>
                    <TableCell className="text-right font-semibold text-blue-700 dark:text-blue-300">
                      {formatINR(s.grossSalary)}
                    </TableCell>
                    <TableCell className="text-right text-rose-600">
                      -{formatINR(s.totalDeductions)}
                    </TableCell>
                    <TableCell className="text-right font-bold text-emerald-700 dark:text-emerald-300">
                      {formatINR(s.estimatedNetSalary)}
                    </TableCell>
                    <TableCell className="text-right font-semibold text-purple-700 dark:text-purple-300">
                      {formatINR(s.employerCost)}
                    </TableCell>
                    <TableCell className="text-center">{s.effectiveFrom}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {/* 2. Employee Breakdown */}
      {activeReportTab === 'employee' && (
        <div className="border rounded-md overflow-x-auto bg-card">
          <Table className="text-xs">
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="w-10">#</TableHead>
                <TableHead>Employee</TableHead>
                <TableHead>Company</TableHead>
                <TableHead className="text-right">Basic</TableHead>
                <TableHead className="text-right">DA</TableHead>
                <TableHead className="text-right">HRA</TableHead>
                <TableHead className="text-right">Gross</TableHead>
                <TableHead className="text-right">PF Ded</TableHead>
                <TableHead className="text-right">ESI Ded</TableHead>
                <TableHead className="text-right">PT Ded</TableHead>
                <TableHead className="text-right">Net Take-Home</TableHead>
                <TableHead className="text-right">Employer CTC</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {activeStructures.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={12} className="text-center py-6 text-muted-foreground">
                    No active salary structures recorded.
                  </TableCell>
                </TableRow>
              ) : (
                activeStructures.map((s, idx) => {
                  const getEarn = (code: string) =>
                    s.earnings.find((c) => c.code === code)?.amount || 0;
                  const getDed = (code: string) =>
                    s.deductions.find((c) => c.code === code)?.amount || 0;

                  return (
                    <TableRow key={s.id}>
                      <TableCell className="font-mono text-muted-foreground">{idx + 1}</TableCell>
                      <TableCell className="font-semibold">{s.employeeName}</TableCell>
                      <TableCell>{s.companyName}</TableCell>
                      <TableCell className="text-right">{formatINR(getEarn('BASIC'))}</TableCell>
                      <TableCell className="text-right">{formatINR(getEarn('DA'))}</TableCell>
                      <TableCell className="text-right">{formatINR(getEarn('HRA'))}</TableCell>
                      <TableCell className="text-right font-bold text-blue-700 dark:text-blue-300">
                        {formatINR(s.grossSalary)}
                      </TableCell>
                      <TableCell className="text-right text-rose-600">
                        {formatINR(getDed('EPF'))}
                      </TableCell>
                      <TableCell className="text-right text-rose-600">
                        {formatINR(getDed('ESI'))}
                      </TableCell>
                      <TableCell className="text-right text-rose-600">
                        {formatINR(getDed('PT'))}
                      </TableCell>
                      <TableCell className="text-right font-bold text-emerald-700 dark:text-emerald-300">
                        {formatINR(s.estimatedNetSalary)}
                      </TableCell>
                      <TableCell className="text-right font-semibold text-purple-700 dark:text-purple-300">
                        {formatINR(s.employerCost)}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {/* 3. Employees Without Salary Structure */}
      {activeReportTab === 'missing' && (
        <div className="border rounded-md overflow-x-auto bg-card">
          <Table className="text-xs">
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="w-10">#</TableHead>
                <TableHead>Employee ID</TableHead>
                <TableHead>Old Code</TableHead>
                <TableHead>Employee Name</TableHead>
                <TableHead>Company</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Designation</TableHead>
                <TableHead>Joining Date</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {employeesWithoutStructure.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center py-6 text-muted-foreground">
                    All active employees have an active salary structure assigned.
                  </TableCell>
                </TableRow>
              ) : (
                employeesWithoutStructure.map((e, idx) => (
                  <TableRow key={e.id}>
                    <TableCell className="font-mono text-muted-foreground">{idx + 1}</TableCell>
                    <TableCell className="font-mono font-medium">{e.employeeCode}</TableCell>
                    <TableCell className="font-mono">{e.oldCode || '-'}</TableCell>
                    <TableCell className="font-medium text-foreground">{e.employeeName || e.name}</TableCell>
                    <TableCell>{e.currentClientName || '-'}</TableCell>
                    <TableCell>{e.department || '-'}</TableCell>
                    <TableCell>{e.designation || '-'}</TableCell>
                    <TableCell>{e.joiningDate || e.dateOfJoining || '-'}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-amber-700 border-amber-300">
                        Missing Structure
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {/* 4. Pending Approvals */}
      {activeReportTab === 'pending' && (
        <div className="border rounded-md overflow-x-auto bg-card">
          <Table className="text-xs">
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="w-10">#</TableHead>
                <TableHead>Employee</TableHead>
                <TableHead>Company</TableHead>
                <TableHead>Designation</TableHead>
                <TableHead className="text-right">Gross Salary</TableHead>
                <TableHead className="text-right">Net Salary</TableHead>
                <TableHead>Submitted By</TableHead>
                <TableHead>Submitted At</TableHead>
                <TableHead className="text-center">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pendingStructures.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center py-6 text-muted-foreground">
                    No salary structures currently pending approval.
                  </TableCell>
                </TableRow>
              ) : (
                pendingStructures.map((s, idx) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-mono text-muted-foreground">{idx + 1}</TableCell>
                    <TableCell className="font-semibold">{s.employeeName}</TableCell>
                    <TableCell>{s.companyName}</TableCell>
                    <TableCell>{s.designation}</TableCell>
                    <TableCell className="text-right font-semibold text-blue-700">
                      {formatINR(s.grossSalary)}
                    </TableCell>
                    <TableCell className="text-right font-semibold text-emerald-700">
                      {formatINR(s.estimatedNetSalary)}
                    </TableCell>
                    <TableCell>{s.submittedBy || 'HR Staff'}</TableCell>
                    <TableCell>{s.submittedAt || s.updatedAt?.toString()}</TableCell>
                    <TableCell className="text-center">
                      <Badge className="bg-purple-100 text-purple-800 border-purple-300">
                        Pending Approval
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {/* 5. Salary Revision History */}
      {activeReportTab === 'revisions' && (
        <div className="border rounded-md overflow-x-auto bg-card">
          <Table className="text-xs">
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="w-10">#</TableHead>
                <TableHead>Employee</TableHead>
                <TableHead>Company</TableHead>
                <TableHead className="text-right">Previous Gross</TableHead>
                <TableHead className="text-right">Revised Gross</TableHead>
                <TableHead className="text-right">Increment (₹)</TableHead>
                <TableHead>Effective Date</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Approved By</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredRevisions.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center py-6 text-muted-foreground">
                    No salary revision history recorded.
                  </TableCell>
                </TableRow>
              ) : (
                filteredRevisions.map((r, idx) => {
                  const diff = r.newGrossSalary - r.previousGrossSalary;
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="font-mono text-muted-foreground">{idx + 1}</TableCell>
                      <TableCell className="font-semibold">{r.employeeName}</TableCell>
                      <TableCell>{r.companyName}</TableCell>
                      <TableCell className="text-right">{formatINR(r.previousGrossSalary)}</TableCell>
                      <TableCell className="text-right font-bold text-emerald-700">
                        {formatINR(r.newGrossSalary)}
                      </TableCell>
                      <TableCell className="text-right font-bold text-primary">
                        {diff >= 0 ? `+${formatINR(diff)}` : formatINR(diff)}
                      </TableCell>
                      <TableCell>{r.effectiveDate}</TableCell>
                      <TableCell>{r.revisionReason}</TableCell>
                      <TableCell>{r.approvedBy}</TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {/* 6. Employer Contribution Summary */}
      {activeReportTab === 'employer' && (
        <div className="border rounded-md overflow-x-auto bg-card">
          <Table className="text-xs">
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="w-10">#</TableHead>
                <TableHead>Company</TableHead>
                <TableHead>Employee</TableHead>
                <TableHead className="text-right">Gross Salary</TableHead>
                <TableHead className="text-right">Employer PF (12%)</TableHead>
                <TableHead className="text-right">Employer ESI (3.25%)</TableHead>
                <TableHead className="text-right">Other Contrib</TableHead>
                <TableHead className="text-right">Total Contrib</TableHead>
                <TableHead className="text-right">Total Employer CTC</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {activeStructures.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center py-6 text-muted-foreground">
                    No active salary structures recorded.
                  </TableCell>
                </TableRow>
              ) : (
                activeStructures.map((s, idx) => {
                  const pf =
                    s.employerContributions.find((c) => c.code === 'EMPLOYER_PF')?.amount || 0;
                  const esi =
                    s.employerContributions.find((c) => c.code === 'EMPLOYER_ESI')?.amount || 0;
                  const other = s.employerContributions
                    .filter((c) => !['EMPLOYER_PF', 'EMPLOYER_ESI'].includes(c.code))
                    .reduce((a, b) => a + (b.amount || 0), 0);
                  const totalContrib = pf + esi + other;

                  return (
                    <TableRow key={s.id}>
                      <TableCell className="font-mono text-muted-foreground">{idx + 1}</TableCell>
                      <TableCell>{s.companyName}</TableCell>
                      <TableCell className="font-semibold">{s.employeeName}</TableCell>
                      <TableCell className="text-right">{formatINR(s.grossSalary)}</TableCell>
                      <TableCell className="text-right text-purple-700">
                        {formatINR(pf)}
                      </TableCell>
                      <TableCell className="text-right text-purple-700">
                        {formatINR(esi)}
                      </TableCell>
                      <TableCell className="text-right text-purple-700">
                        {formatINR(other)}
                      </TableCell>
                      <TableCell className="text-right font-bold text-purple-700">
                        {formatINR(totalContrib)}
                      </TableCell>
                      <TableCell className="text-right font-bold text-foreground">
                        {formatINR(s.employerCost)}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
