'use client';

import React, { useState, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Users,
  Search,
  Building2,
  Calendar,
  ExternalLink,
  UserCheck,
  UserX,
  Clock,
  CalendarOff,
  AlertCircle,
  Eye,
} from 'lucide-react';
import type { MonthlyEmployeeAttendance } from '@/lib/types/domain';

export type KPICategory =
  | 'active'
  | 'present'
  | 'absent'
  | 'halfDay'
  | 'weeklyOff'
  | 'paidLeave'
  | 'sickLeave'
  | 'casualLeave'
  | 'holiday'
  | 'lwp'
  | 'leave'
  | 'unmarked'
  | 'compliance';

interface KPIFilteredEmployeesModalProps {
  category: KPICategory | null;
  categoryTitle: string;
  monthlyData: MonthlyEmployeeAttendance[];
  monthName: string;
  year: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectEmployee?: (emp: MonthlyEmployeeAttendance) => void;
}

export function KPIFilteredEmployeesModal({
  category,
  categoryTitle,
  monthlyData,
  monthName,
  year,
  open,
  onOpenChange,
  onSelectEmployee,
}: KPIFilteredEmployeesModalProps) {
  const [search, setSearch] = useState('');

  // Filter employees according to the selected KPI category
  const filteredEmployees = useMemo(() => {
    if (!category) return [];

    let list = monthlyData;

    switch (category) {
      case 'active':
        list = monthlyData.filter((m) => m.status === 'active');
        break;
      case 'present':
        list = monthlyData.filter((m) => m.presentDays > 0);
        break;
      case 'absent':
        list = monthlyData.filter((m) => m.absentDays > 0);
        break;
      case 'halfDay':
        list = monthlyData.filter((m) => m.halfDays > 0);
        break;
      case 'weeklyOff':
        list = monthlyData.filter((m) => m.weeklyOff > 0);
        break;
      case 'paidLeave':
        list = monthlyData.filter((m) => m.paidLeave > 0);
        break;
      case 'sickLeave':
        list = monthlyData.filter((m) => m.sickLeave > 0);
        break;
      case 'casualLeave':
        list = monthlyData.filter((m) => m.casualLeave > 0);
        break;
      case 'holiday':
        list = monthlyData.filter((m) => m.holidays > 0);
        break;
      case 'lwp':
        list = monthlyData.filter((m) => m.leaveWithoutPay + (m.generalLeaves || 0) > 0);
        break;
      case 'leave':
        list = monthlyData.filter(
          (m) => m.paidLeave + m.sickLeave + m.casualLeave + m.leaveWithoutPay + (m.generalLeaves || 0) > 0
        );
        break;
      case 'unmarked':
        list = monthlyData.filter((m) => m.missingDays > 0);
        break;
      case 'compliance':
        list = monthlyData;
        break;
      default:
        break;
    }

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (e) =>
          e.employeeCode.toLowerCase().includes(q) ||
          e.employeeName.toLowerCase().includes(q) ||
          (e.companyName || '').toLowerCase().includes(q) ||
          (e.department || '').toLowerCase().includes(q) ||
          (e.designation || '').toLowerCase().includes(q)
      );
    }

    return list;
  }, [category, monthlyData, search]);

  const getCategoryCount = (emp: MonthlyEmployeeAttendance) => {
    switch (category) {
      case 'present':
        return `${emp.presentDays} days`;
      case 'absent':
        return `${emp.absentDays} days`;
      case 'halfDay':
        return `${emp.halfDays} days`;
      case 'weeklyOff':
        return `${emp.weeklyOff} days`;
      case 'paidLeave':
        return `${emp.paidLeave} days`;
      case 'sickLeave':
        return `${emp.sickLeave} days`;
      case 'casualLeave':
        return `${emp.casualLeave} days`;
      case 'holiday':
        return `${emp.holidays} days`;
      case 'lwp':
        return `${emp.leaveWithoutPay + (emp.generalLeaves || 0)} days`;
      case 'leave':
        return `${emp.paidLeave + emp.sickLeave + emp.casualLeave + emp.leaveWithoutPay + (emp.generalLeaves || 0)} days`;
      case 'unmarked':
        return `${emp.missingDays} unrecorded`;
      default:
        return `${emp.totalPayableDays} payable`;
    }
  };

  if (!category) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <DialogHeader>
          <div className="flex items-center justify-between">
            <div>
              <DialogTitle className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="h-4 w-4 text-blue-600" />
                {categoryTitle}
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 mt-0.5">
                {monthName} {year} • {filteredEmployees.length} Matching Employees
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Search Input */}
        <div className="relative my-1">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <Input
            placeholder="Search by employee ID, name, company, department..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-8 text-xs bg-slate-50 dark:bg-slate-800/60"
          />
        </div>

        {/* Scrollable Table */}
        <div className="flex-1 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 dark:bg-slate-800/80 sticky top-0 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
              <tr>
                <th className="py-2 px-3 w-12 text-center">Sl</th>
                <th className="py-2 px-3">Employee ID</th>
                <th className="py-2 px-3">Employee Name</th>
                <th className="py-2 px-3">Company</th>
                <th className="py-2 px-3">Department</th>
                <th className="py-2 px-3 text-center">Category Count</th>
                <th className="py-2 px-3 text-center">Payable Days</th>
                {onSelectEmployee && <th className="py-2 px-3 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredEmployees.length === 0 ? (
                <tr>
                  <td colSpan={onSelectEmployee ? 8 : 7} className="py-8 text-center text-slate-400">
                    No employees matching this category or filter.
                  </td>
                </tr>
              ) : (
                filteredEmployees.map((emp, idx) => (
                  <tr
                    key={emp.employeeId}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2 px-3 text-center text-slate-400 font-mono">{idx + 1}</td>
                    <td className="py-2 px-3 font-mono font-medium text-slate-900 dark:text-slate-100">
                      {emp.employeeCode}
                    </td>
                    <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                      {emp.employeeName}
                    </td>
                    <td className="py-2 px-3 text-slate-600 dark:text-slate-300 max-w-[150px] truncate" title={emp.companyName}>
                      {emp.companyName}
                    </td>
                    <td className="py-2 px-3 text-slate-500">
                      {emp.department} • {emp.designation}
                    </td>
                    <td className="py-2 px-3 text-center font-bold text-slate-800 dark:text-slate-200">
                      <Badge variant="outline" className="font-mono text-[11px] py-0 px-1.5">
                        {getCategoryCount(emp)}
                      </Badge>
                    </td>
                    <td className="py-2 px-3 text-center font-mono font-bold text-emerald-600">
                      {emp.totalPayableDays}
                    </td>
                    {onSelectEmployee && (
                      <td className="py-2 px-3 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                          onClick={() => {
                            onOpenChange(false);
                            onSelectEmployee(emp);
                          }}
                        >
                          <Eye className="h-3.5 w-3.5 mr-1" />
                          View
                        </Button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex justify-between items-center pt-2 text-xs text-slate-400">
          <span>Showing {filteredEmployees.length} employees</span>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="text-xs h-8">
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
