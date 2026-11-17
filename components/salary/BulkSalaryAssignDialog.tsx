'use client';

import React, { useState, useMemo } from 'react';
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
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from '@/components/ui/table';
import {
  Users,
  Building2,
  CheckCircle2,
  AlertTriangle,
  FileCheck,
  Search,
} from 'lucide-react';
import { formatINR } from '@/lib/salary/calculations';
import type {
  Employee,
  ClientCompany,
  SalaryStructureRecord,
  UserRole,
} from '@/lib/types/domain';

interface BulkSalaryAssignDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companies: ClientCompany[];
  employees: Employee[];
  existingStructures: SalaryStructureRecord[];
  templates: SalaryStructureRecord[];
  onAssignBulk: (
    templateStructure: SalaryStructureRecord,
    employeeIds: string[],
    companyId: string
  ) => Promise<{ assignedCount: number; errors: string[] }>;
  defaultCompanyId?: string;
  userRole?: UserRole;
}

export function BulkSalaryAssignDialog({
  open,
  onOpenChange,
  companies,
  employees,
  existingStructures,
  templates,
  onAssignBulk,
  defaultCompanyId,
  userRole = 'superAdmin',
}: BulkSalaryAssignDialogProps) {
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>(
    defaultCompanyId || companies[0]?.id || ''
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [search, setSearch] = useState<string>('');
  const [effectiveDate, setEffectiveDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );

  const [assigning, setAssigning] = useState(false);
  const [resultMsg, setResultMsg] = useState<{ count: number; errors: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Filter employees strictly for selected company
  const companyEmployees = useMemo(() => {
    if (!selectedCompanyId) return [];
    return employees.filter(
      (e) => e.currentClientId === selectedCompanyId && e.status === 'active'
    );
  }, [employees, selectedCompanyId]);

  // Available approved templates or structures for this company
  const availableTemplates = useMemo(() => {
    // Collect active structures in this company as potential templates + explicit templates
    const companyStructures = existingStructures.filter(
      (s) => s.companyId === selectedCompanyId && (s.status === 'active' || s.isTemplate)
    );
    const companyTemplates = templates.filter((t) => t.companyId === selectedCompanyId);
    const combined = [...companyTemplates, ...companyStructures];

    // Unique by designation/gross
    const seen = new Set<string>();
    return combined.filter((s) => {
      const key = `${s.designation}_${s.grossSalary}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [existingStructures, templates, selectedCompanyId]);

  const selectedTemplate = useMemo(() => {
    return (
      availableTemplates.find((t) => t.id === selectedTemplateId) || availableTemplates[0] || null
    );
  }, [availableTemplates, selectedTemplateId]);

  const filteredEmployees = useMemo(() => {
    return companyEmployees.filter((e) => {
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      const empName = (e.employeeName || e.name || '').toLowerCase();
      return (
        empName.includes(q) ||
        e.employeeCode.toLowerCase().includes(q) ||
        (e.department && e.department.toLowerCase().includes(q)) ||
        (e.designation && e.designation.toLowerCase().includes(q))
      );
    });
  }, [companyEmployees, search]);

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedEmployeeIds(filteredEmployees.map((e) => e.id));
    } else {
      setSelectedEmployeeIds([]);
    }
  };

  const handleToggleEmployee = (empId: string) => {
    setSelectedEmployeeIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId]
    );
  };

  const handleAssign = async () => {
    try {
      setError(null);
      setResultMsg(null);

      if (!selectedCompanyId) throw new Error('Please select a company.');
      if (selectedEmployeeIds.length === 0) {
        throw new Error('Please select at least one employee.');
      }
      if (!selectedTemplate) {
        throw new Error('No template selected for assignment.');
      }

      setAssigning(true);

      const templateToUse: SalaryStructureRecord = {
        ...selectedTemplate,
        effectiveFrom: effectiveDate,
        status: 'active',
      };

      const res = await onAssignBulk(templateToUse, selectedEmployeeIds, selectedCompanyId);
      setResultMsg({ count: res.assignedCount, errors: res.errors });

      if (res.errors.length === 0) {
        setTimeout(() => {
          onOpenChange(false);
          setSelectedEmployeeIds([]);
          setResultMsg(null);
        }, 1500);
      }
    } catch (err: any) {
      setError(err?.message || 'Bulk assignment failed');
    } finally {
      setAssigning(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col p-0">
        <DialogHeader className="p-4 border-b bg-muted/20">
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            Bulk Salary Structure Assignment
          </DialogTitle>
          <div className="text-xs text-muted-foreground">
            Assign standardized salary structure to multiple employees within the same company.
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {error && (
            <div className="p-3 rounded-md bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {resultMsg && (
            <div className="p-3 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 text-emerald-800 dark:text-emerald-300 text-xs flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Successfully assigned salary structure to {resultMsg.count} employee(s)!
                {resultMsg.errors.length > 0 && ` (${resultMsg.errors.length} errors)`}
              </span>
            </div>
          )}

          {/* Company Selection (Strict Isolation) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-semibold flex items-center gap-1">
                <Building2 className="h-3.5 w-3.5 text-primary" />
                1. Client Company *
              </Label>
              <Select
                value={selectedCompanyId}
                onValueChange={(val) => {
                  setSelectedCompanyId(val);
                  setSelectedEmployeeIds([]);
                  setSelectedTemplateId('');
                }}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder="-- Select Company --" />
                </SelectTrigger>
                <SelectContent>
                  {companies.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Template Selection */}
            <div className="space-y-1">
              <Label className="text-xs font-semibold flex items-center gap-1">
                <FileCheck className="h-3.5 w-3.5 text-primary" />
                2. Salary Template / Profile *
              </Label>
              <Select
                value={selectedTemplate?.id || ''}
                onValueChange={(val) => setSelectedTemplateId(val)}
                disabled={availableTemplates.length === 0}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue
                    placeholder={
                      availableTemplates.length === 0
                        ? 'No templates in company'
                        : '-- Select Template --'
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {availableTemplates.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.designation || 'Staff'} - {formatINR(t.grossSalary)} (Net:{' '}
                      {formatINR(t.estimatedNetSalary)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Effective Date */}
            <div className="space-y-1">
              <Label className="text-xs font-semibold">3. Effective Date *</Label>
              <Input
                type="date"
                className="h-8 text-xs"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
              />
            </div>
          </div>

          {/* Template Details Card */}
          {selectedTemplate && (
            <div className="p-3 rounded-lg border bg-blue-50/50 dark:bg-blue-950/20 text-xs grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>
                <span className="text-muted-foreground block">Template Designation:</span>
                <span className="font-semibold">{selectedTemplate.designation}</span>
              </div>
              <div>
                <span className="text-muted-foreground block">Gross Salary:</span>
                <span className="font-bold text-blue-700 dark:text-blue-300">
                  {formatINR(selectedTemplate.grossSalary)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Total Deductions:</span>
                <span className="font-semibold text-rose-600">
                  -{formatINR(selectedTemplate.totalDeductions)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Net Take-Home:</span>
                <span className="font-bold text-emerald-700 dark:text-emerald-300">
                  {formatINR(selectedTemplate.estimatedNetSalary)}
                </span>
              </div>
            </div>
          )}

          {/* Employee Selection Section */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">
                Select Employees ({selectedEmployeeIds.length} of {companyEmployees.length} selected):
              </span>
              <div className="relative w-56">
                <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder="Filter employees..."
                  className="pl-7 h-7 text-xs"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>

            <div className="border rounded-md overflow-x-auto max-h-60 overflow-y-auto">
              <Table className="text-xs">
                <TableHeader className="bg-muted/50 sticky top-0">
                  <TableRow>
                    <TableHead className="w-10 text-center">
                      <Checkbox
                        checked={
                          filteredEmployees.length > 0 &&
                          selectedEmployeeIds.length === filteredEmployees.length
                        }
                        onCheckedChange={handleSelectAll}
                      />
                    </TableHead>
                    <TableHead>Employee ID</TableHead>
                    <TableHead>Employee Name</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Designation</TableHead>
                    <TableHead className="text-right">Current Gross</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredEmployees.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-6 text-muted-foreground">
                        No employees found in selected company.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredEmployees.map((emp) => {
                      const isSelected = selectedEmployeeIds.includes(emp.id);
                      return (
                        <TableRow
                          key={emp.id}
                          className={`cursor-pointer ${isSelected ? 'bg-primary/5' : ''}`}
                          onClick={() => handleToggleEmployee(emp.id)}
                        >
                          <TableCell className="text-center" onClick={(e) => e.stopPropagation()}>
                            <Checkbox
                              checked={isSelected}
                              onCheckedChange={() => handleToggleEmployee(emp.id)}
                            />
                          </TableCell>
                          <TableCell className="font-mono">{emp.employeeCode}</TableCell>
                          <TableCell className="font-medium">{emp.employeeName || emp.name}</TableCell>
                          <TableCell>{emp.department || '-'}</TableCell>
                          <TableCell>{emp.designation || '-'}</TableCell>
                          <TableCell className="text-right font-medium">
                            {emp.actualGrossSalary ? formatINR(Number(emp.actualGrossSalary)) : 'Not Set'}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </div>

        <DialogFooter className="p-3 border-t bg-muted/20 gap-2">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={assigning || selectedEmployeeIds.length === 0 || !selectedTemplate}
            onClick={handleAssign}
            className="bg-primary text-primary-foreground font-semibold"
          >
            Confirm & Assign to {selectedEmployeeIds.length} Employee(s)
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
