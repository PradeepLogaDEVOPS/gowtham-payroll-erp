'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  Check,
  Save,
  Search,
  Filter,
  Users,
  CheckCircle2,
  Clock,
  AlertTriangle,
  History,
  FileSpreadsheet,
  Download,
  Calendar,
  Building2,
  RotateCcw,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import type {
  Employee,
  DailyAttendanceRecord,
  AttendanceCode,
  ClientCompany,
  UserRole,
} from '@/lib/types/domain';
import {
  ATTENDANCE_STATUSES,
  calculateAttendanceHours,
  calculateWorkingHours,
  isTimeRangeValid,
  checkEmployeeEligibility,
  calculateDailyAttendanceSummary,
} from '@/lib/attendance/calculations';
import { canEditAttendance } from '@/lib/auth/roles';
import dynamic from 'next/dynamic';

const SaveAttendanceSummaryDialog = dynamic(
  () => import('@/components/attendance/SaveAttendanceSummaryDialog').then((mod) => mod.SaveAttendanceSummaryDialog),
  { ssr: false }
);

interface DailyAttendanceTableProps {
  employees: Employee[];
  dailyRecords: DailyAttendanceRecord[];
  selectedDate: string;
  selectedClientId: string;
  clients?: ClientCompany[];
  onSelectClient?: (clientId: string) => void;
  userRole?: UserRole;
  userEmail?: string;
  onSaveRecord: (
    record: Omit<DailyAttendanceRecord, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>
  ) => Promise<string>;
  onDeleteRecord?: (
    recordId: string,
    employeeId?: string,
    date?: string
  ) => Promise<boolean>;
  onBulkSave: (
    records: Omit<DailyAttendanceRecord, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'>[]
  ) => Promise<{ added: number; updated: number }>;
  onOpenCorrection: (record: DailyAttendanceRecord) => void;
  onOpenImport: () => void;
  onExportDaily: () => void;
}

interface LocalRowState {
  status: AttendanceCode;
  inTime: string;
  outTime: string;
  isNextDay: boolean;
  breakMinutes: number;
  shift: string;
  workingHours: number;
  regularHours: number;
  otHours: number;
  approvedOtHours: number;
  remarks: string;
  isModified: boolean;
  isSaved: boolean;
  savedRecently: boolean;
}

export function DailyAttendanceTable({
  employees,
  dailyRecords,
  selectedDate,
  selectedClientId,
  clients = [],
  onSelectClient,
  userRole = 'superAdmin',
  userEmail = 'admin@gowtham.local',
  onSaveRecord,
  onDeleteRecord,
  onBulkSave,
  onOpenCorrection,
  onOpenImport,
  onExportDaily,
}: DailyAttendanceTableProps) {
  const { toast } = useToast();
  const isEditable = canEditAttendance(userRole);

  // Search & Filter States
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [departmentFilter, setDepartmentFilter] = useState<string>('all');
  const [designationFilter, setDesignationFilter] = useState<string>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Row Selection & Bulk States
  const [selectedEmpIds, setSelectedEmpIds] = useState<Set<string>>(new Set());
  const [bulkStatusToApply, setBulkStatusToApply] = useState<AttendanceCode>('P');
  const [isSavingBulk, setIsSavingBulk] = useState(false);
  const [isSummaryDialogOpen, setIsSummaryDialogOpen] = useState(false);

  // Map of existing saved daily records for selected date
  const recordsForDate = useMemo(() => {
    const map = new Map<string, DailyAttendanceRecord>();
    for (const r of dailyRecords) {
      if (r.date === selectedDate) {
        if (r.employeeId) map.set(String(r.employeeId).toUpperCase(), r);
        if (r.employeeCode) map.set(String(r.employeeCode).toUpperCase(), r);
        if ((r as any).employee_id) map.set(String((r as any).employee_id).toUpperCase(), r);
        if ((r as any).employee_code) map.set(String((r as any).employee_code).toUpperCase(), r);
      }
    }
    return map;
  }, [dailyRecords, selectedDate]);

  // Selected client company object
  const selectedClient = useMemo(() => {
    return clients.find((c) => c.id === selectedClientId) ?? null;
  }, [clients, selectedClientId]);

  // Filter employees belonging to the selected company (or all companies if 'all')
  const companyEmployees = useMemo(() => {
    if (!selectedClientId || selectedClientId === 'all') {
      return employees;
    }
    return employees.filter((emp) => emp.currentClientId === selectedClientId);
  }, [employees, selectedClientId]);

  // Local state for all rows
  const [rowStates, setRowStates] = useState<Record<string, LocalRowState>>({});

  // Sync row state when selectedDate, companyEmployees, or recordsForDate change
  useEffect(() => {
    const nextStates: Record<string, LocalRowState> = {};
    for (const emp of companyEmployees) {
      const candidateKeys = [
        emp.id,
        emp.employeeCode,
        emp.employeeId,
        (emp as any).employee_code,
        (emp as any).employee_id,
      ]
        .filter(Boolean)
        .map((k) => String(k).toUpperCase());

      let rec: DailyAttendanceRecord | undefined = undefined;
      for (const k of candidateKeys) {
        if (recordsForDate.has(k)) {
          rec = recordsForDate.get(k);
          break;
        }
      }
      if (rec) {
        const hours = calculateAttendanceHours({
          inTime: rec.inTime,
          outTime: rec.outTime,
          breakDuration: rec.breakMinutes,
          status: rec.status,
          isNextDay: rec.isNextDay,
        });

        nextStates[emp.id] = {
          status: rec.status,
          inTime: rec.inTime || '',
          outTime: rec.outTime || '',
          isNextDay: rec.isNextDay ?? hours.isNextDay,
          breakMinutes: rec.breakMinutes || 0,
          shift: rec.shift || 'General',
          workingHours:
            rec.workingHours !== undefined && rec.workingHours !== null
              ? rec.workingHours
              : hours.netWorkingHours,
          regularHours:
            rec.regularHours !== undefined && rec.regularHours !== null
              ? rec.regularHours
              : hours.regularHours,
          otHours:
            rec.otHours !== undefined && rec.otHours !== null
              ? rec.otHours
              : hours.otHours,
          approvedOtHours:
            rec.approvedOtHours !== undefined && rec.approvedOtHours !== null && rec.approvedOtHours > 0
              ? rec.approvedOtHours
              : (rec.otHours !== undefined && rec.otHours !== null ? rec.otHours : hours.otHours),
          remarks: rec.remarks || '',
          isModified: false,
          isSaved: true,
          savedRecently: false,
        };
      } else {
        // Default status MUST be Unmarked. Never automatically mark as Present or Absent.
        nextStates[emp.id] = {
          status: 'UNMARKED',
          inTime: '',
          outTime: '',
          isNextDay: false,
          breakMinutes: 0,
          shift: 'General',
          workingHours: 0,
          regularHours: 0,
          otHours: 0,
          approvedOtHours: 0,
          remarks: '',
          isModified: false,
          isSaved: false,
          savedRecently: false,
        };
      }
    }
    setRowStates(nextStates);
    setSelectedEmpIds(new Set());
    setCurrentPage(1);
  }, [companyEmployees, recordsForDate, selectedDate]);

  // Extract filter dropdown options from company employees
  const { departments, designations, locations } = useMemo(() => {
    const depts = new Set<string>();
    const desigs = new Set<string>();
    const locs = new Set<string>();

    for (const emp of companyEmployees) {
      if (emp.department) depts.add(emp.department);
      if (emp.designation) desigs.add(emp.designation);
      if (emp.workLocation || emp.location) locs.add(emp.workLocation || emp.location || '');
    }

    return {
      departments: Array.from(depts).sort(),
      designations: Array.from(desigs).sort(),
      locations: Array.from(locs).filter(Boolean).sort(),
    };
  }, [companyEmployees]);

  // Filtered employees list based on search and filters (memoized for high-scale performance)
  const filteredEmployees = useMemo(() => {
    const query = search.trim().toLowerCase();

    return companyEmployees.filter((emp) => {
      // 1. Search Query (Employee ID, Old Code, Employee Name)
      if (query) {
        const code = (emp.employeeCode || emp.employeeId || '').toLowerCase();
        const name = emp.name.toLowerCase();
        const oldCode = (emp.oldCode || '').toLowerCase();
        if (!code.includes(query) && !name.includes(query) && !oldCode.includes(query)) {
          return false;
        }
      }

      // 2. Department Filter
      if (departmentFilter !== 'all' && emp.department !== departmentFilter) {
        return false;
      }

      // 3. Designation Filter
      if (designationFilter !== 'all' && emp.designation !== designationFilter) {
        return false;
      }

      // 4. Location Filter
      if (locationFilter !== 'all') {
        const loc = emp.workLocation || emp.location || '';
        if (loc !== locationFilter) return false;
      }

      // 5. Attendance Status Filter
      if (statusFilter !== 'all') {
        const row = rowStates[emp.id];
        const status = row ? row.status : 'UNMARKED';
        if (statusFilter === 'leaves') {
          if (!['PL', 'SL', 'CL', 'LWP'].includes(status)) return false;
        } else if (status !== statusFilter) {
          return false;
        }
      }

      return true;
    });
  }, [
    companyEmployees,
    search,
    departmentFilter,
    designationFilter,
    locationFilter,
    statusFilter,
    // Only re-filter on rowStates when statusFilter is active
    statusFilter !== 'all' ? rowStates : null,
  ]);

  // Paginated records
  const totalPages = Math.max(1, Math.ceil(filteredEmployees.length / pageSize));
  const paginatedEmployees = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredEmployees.slice(start, start + pageSize);
  }, [filteredEmployees, currentPage, pageSize]);

  // Compute live summary breakdown for selected company & date
  const summaryCounts = useMemo(() => {
    return calculateDailyAttendanceSummary(
      companyEmployees,
      dailyRecords,
      selectedDate,
      rowStates
    );
  }, [companyEmployees, dailyRecords, selectedDate, rowStates]);

  const modifiedCount = useMemo(() => {
    return Object.values(rowStates).filter((r) => r.isModified).length;
  }, [rowStates]);

  // Handle single row field change
  const handleFieldChange = (
    empId: string,
    field: keyof LocalRowState,
    value: any
  ) => {
    if (!isEditable) return;

    setRowStates((prev) => {
      const current = prev[empId] || {
        status: 'UNMARKED',
        inTime: '',
        outTime: '',
        isNextDay: false,
        breakMinutes: 0,
        shift: 'General',
        workingHours: 0,
        regularHours: 0,
        otHours: 0,
        approvedOtHours: 0,
        remarks: '',
        isModified: false,
        isSaved: false,
        savedRecently: false,
      };

      const updated = {
        ...current,
        [field]: value,
        isModified: true,
        savedRecently: false,
      };

      // Auto-populate default times when status transitions from UNMARKED to P or HD
      if (field === 'status') {
        if (value === 'P' && (!updated.inTime || !updated.outTime)) {
          updated.inTime = '09:00';
          updated.outTime = '18:00';
          updated.breakMinutes = updated.breakMinutes || 60;
        } else if (value === 'HD' && (!updated.inTime || !updated.outTime)) {
          updated.inTime = '09:00';
          updated.outTime = '13:30';
          updated.breakMinutes = 0;
        } else if (['A', 'WO', 'CO', 'PL', 'SL', 'CL', 'H', 'LWP', 'UNMARKED'].includes(value)) {
          updated.inTime = '';
          updated.outTime = '';
          updated.isNextDay = false;
          updated.breakMinutes = 0;
        }
      }

      // Re-calculate working hours automatically
      const newIn = field === 'inTime' ? value : updated.inTime;
      const newOut = field === 'outTime' ? value : updated.outTime;
      const newStatus = field === 'status' ? value : updated.status;
      const newNextDay = field === 'isNextDay' ? value : updated.isNextDay;
      const newBreak = field === 'breakMinutes' ? value : updated.breakMinutes;

      const hoursCalc = calculateAttendanceHours({
        inTime: newIn,
        outTime: newOut,
        breakDuration: newBreak,
        status: newStatus,
        isNextDay: newNextDay,
        standardDailyHours: 8.0,
      });

      updated.workingHours = hoursCalc.netWorkingHours;
      updated.regularHours = hoursCalc.regularHours;
      if (field !== 'otHours') {
        updated.otHours = hoursCalc.otHours;
        updated.approvedOtHours = hoursCalc.otHours;
      }
      if (field === 'isNextDay') {
        updated.isNextDay = value;
      }

      return { ...prev, [empId]: updated };
    });
  };

  // Quick save single row
  const handleSaveRow = async (emp: Employee) => {
    if (!isEditable) return;

    const row = rowStates[emp.id];
    if (!row) return;

    // Check eligibility
    const elig = checkEmployeeEligibility(emp, selectedDate);
    if (!elig.isEligible) {
      toast({
        title: 'Attendance Blocked',
        description: elig.reason,
        variant: 'destructive',
      });
      return;
    }

    if (row.status === 'UNMARKED') {
      toast({
        title: 'Select a Status',
        description: `Cannot save employee with status 'Unmarked'. Please select an attendance status.`,
        variant: 'destructive',
      });
      return;
    }

    // Time validation
    if (row.inTime && row.outTime && !row.isNextDay && !isTimeRangeValid(row.inTime, row.outTime, false)) {
      toast({
        title: 'Invalid Time Range',
        description: `Out Time (${row.outTime}) must be after In Time (${row.inTime}) for ordinary shifts. Or check +1d for overnight shift.`,
        variant: 'destructive',
      });
      return;
    }

    try {
      await onSaveRecord({
        slNo: emp.slNo,
        employeeId: emp.id,
        employeeCode: emp.employeeCode || emp.employeeId || '',
        oldCode: emp.oldCode,
        employeeName: emp.name,
        companyId: emp.currentClientId,
        companyName: emp.currentClientName,
        department: emp.department || 'Operations',
        designation: emp.designation || 'Staff',
        location: emp.workLocation || emp.location || '',
        date: selectedDate,
        status: row.status,
        inTime: row.inTime || undefined,
        outTime: row.outTime || undefined,
        isNextDay: row.isNextDay,
        breakMinutes: row.breakMinutes || 0,
        shift: row.shift || 'General',
        workingHours: row.workingHours,
        regularHours: row.regularHours,
        otHours: row.otHours,
        approvedOtHours: row.approvedOtHours ?? row.otHours,
        remarks: row.remarks,
      });

      setRowStates((prev) => ({
        ...prev,
        [emp.id]: {
          ...prev[emp.id],
          isModified: false,
          isSaved: true,
          savedRecently: true,
        },
      }));

      toast({
        title: 'Record Saved',
        description: `Saved attendance for ${emp.name} (${row.status}) on ${selectedDate}`,
      });
    } catch (err) {
      toast({
        title: 'Save Failed',
        description: err instanceof Error ? err.message : 'Failed to save record',
        variant: 'destructive',
      });
    }
  };

  // Delete attendance record
  const handleDeleteAttendance = async (emp: Employee, record: DailyAttendanceRecord) => {
    if (!isEditable) return;
    const confirmed = window.confirm(
      `Are you sure you want to delete attendance record for ${emp.name} (${emp.employeeCode}) on ${record.date}?`
    );
    if (!confirmed) return;

    try {
      if (onDeleteRecord) {
        await onDeleteRecord(record.id, emp.id, record.date);
      }
      setRowStates((prev) => ({
        ...prev,
        [emp.id]: {
          status: 'UNMARKED',
          inTime: '',
          outTime: '',
          isNextDay: false,
          breakMinutes: 0,
          shift: 'General',
          workingHours: 0,
          regularHours: 0,
          otHours: 0,
          approvedOtHours: 0,
          remarks: '',
          isModified: false,
          isSaved: false,
          savedRecently: false,
        },
      }));
      toast({
        title: 'Record Deleted',
        description: `Attendance deleted for ${emp.name} on ${record.date}.`,
      });
    } catch (err) {
      toast({
        title: 'Delete Failed',
        description: err instanceof Error ? err.message : 'Failed to delete record',
        variant: 'destructive',
      });
    }
  };

  // Bulk: Mark All Present
  const handleMarkAllPresent = () => {
    if (!isEditable) return;

    const eligible = companyEmployees.filter(
      (e) => checkEmployeeEligibility(e, selectedDate).isEligible
    );

    if (eligible.length === 0) {
      toast({
        title: 'No eligible employees',
        description: 'All employees in this company are inactive, relieved or resigned.',
        variant: 'destructive',
      });
      return;
    }

    const confirmed = window.confirm(
      `Mark all ${eligible.length} eligible employees of "${selectedClient?.name}" as PRESENT (09:00 - 18:00) for ${selectedDate}?`
    );
    if (!confirmed) return;

    setRowStates((prev) => {
      const next = { ...prev };
      for (const emp of eligible) {
        next[emp.id] = {
          ...(next[emp.id] || {}),
          status: 'P',
          inTime: '09:00',
          outTime: '18:00',
          isNextDay: false,
          workingHours: 9.0,
          otHours: 0,
          remarks: 'Bulk marked Present',
          isModified: true,
          isSaved: next[emp.id]?.isSaved || false,
          savedRecently: false,
        };
      }
      return next;
    });

    toast({
      title: 'Bulk Marked Present',
      description: `Updated ${eligible.length} employees to Present. Click 'Save Attendance' to persist changes.`,
    });
  };

  // Bulk: Apply Status to Selected
  const handleApplyStatusToSelected = (statusToSet: AttendanceCode) => {
    if (!isEditable) return;
    if (selectedEmpIds.size === 0) return;

    const count = selectedEmpIds.size;
    const label = ATTENDANCE_STATUSES[statusToSet]?.label || statusToSet;
    const confirmed = window.confirm(
      `Mark ${count} selected employee(s) as ${label.toUpperCase()} for ${selectedDate}?`
    );
    if (!confirmed) return;

    setRowStates((prev) => {
      const next = { ...prev };
      for (const empId of selectedEmpIds) {
        let inT = '09:00';
        let outT = '18:00';
        if (['A', 'WO', 'CO', 'PL', 'SL', 'CL', 'H', 'LWP', 'UNMARKED'].includes(statusToSet)) {
          inT = '';
          outT = '';
        } else if (statusToSet === 'HD') {
          inT = '09:00';
          outT = '13:30';
        }
        const hours = calculateWorkingHours(inT, outT, statusToSet, false);

        next[empId] = {
          ...(next[empId] || {}),
          status: statusToSet,
          inTime: inT,
          outTime: outT,
          isNextDay: false,
          workingHours: hours,
          otHours: 0,
          remarks: `Bulk marked ${label}`,
          isModified: true,
          isSaved: next[empId]?.isSaved || false,
          savedRecently: false,
        };
      }
      return next;
    });

    toast({
      title: 'Bulk Status Updated',
      description: `Marked ${count} employees as ${label}. Click 'Save Attendance' to persist changes.`,
    });
    setSelectedEmpIds(new Set());
  };

  // Clear Unmarked Entries: resets modified entries back to initial state or UNMARKED
  const handleClearUnmarkedEntries = () => {
    const confirmed = window.confirm(
      `Reset all unmarked/pending entries back to Unmarked?`
    );
    if (!confirmed) return;

    setRowStates((prev) => {
      const next = { ...prev };
      for (const emp of companyEmployees) {
        if (!next[emp.id]?.isSaved) {
          next[emp.id] = {
            status: 'UNMARKED',
            inTime: '',
            outTime: '',
            isNextDay: false,
            breakMinutes: 0,
            shift: 'General',
            workingHours: 0,
            regularHours: 0,
            otHours: 0,
            approvedOtHours: 0,
            remarks: '',
            isModified: false,
            isSaved: false,
            savedRecently: false,
          };
        }
      }
      return next;
    });

    toast({
      title: 'Unmarked Entries Cleared',
      description: 'Pending entries have been reset to Unmarked.',
    });
  };

  // Reset Unsaved Changes
  const handleResetUnsavedChanges = () => {
    const confirmed = window.confirm(
      'Discard all unsaved changes and reload from database?'
    );
    if (!confirmed) return;

    const nextStates: Record<string, LocalRowState> = {};
    for (const emp of companyEmployees) {
      const rec = recordsForDate.get(emp.id);
      if (rec) {
        const hours = calculateAttendanceHours({
          inTime: rec.inTime,
          outTime: rec.outTime,
          breakDuration: rec.breakMinutes,
          status: rec.status,
          isNextDay: rec.isNextDay,
        });

        nextStates[emp.id] = {
          status: rec.status,
          inTime: rec.inTime || '',
          outTime: rec.outTime || '',
          isNextDay: rec.isNextDay ?? hours.isNextDay,
          breakMinutes: rec.breakMinutes || 0,
          shift: rec.shift || 'General',
          workingHours:
            rec.workingHours !== undefined && rec.workingHours !== null
              ? rec.workingHours
              : hours.netWorkingHours,
          regularHours:
            rec.regularHours !== undefined && rec.regularHours !== null
              ? rec.regularHours
              : hours.regularHours,
          otHours:
            rec.otHours !== undefined && rec.otHours !== null
              ? rec.otHours
              : hours.otHours,
          approvedOtHours:
            rec.approvedOtHours !== undefined && rec.approvedOtHours !== null && rec.approvedOtHours > 0
              ? rec.approvedOtHours
              : (rec.otHours !== undefined && rec.otHours !== null ? rec.otHours : hours.otHours),
          remarks: rec.remarks || '',
          isModified: false,
          isSaved: true,
          savedRecently: false,
        };
      } else {
        nextStates[emp.id] = {
          status: 'UNMARKED',
          inTime: '',
          outTime: '',
          isNextDay: false,
          breakMinutes: 0,
          shift: 'General',
          workingHours: 0,
          regularHours: 0,
          otHours: 0,
          approvedOtHours: 0,
          remarks: '',
          isModified: false,
          isSaved: false,
          savedRecently: false,
        };
      }
    }
    setRowStates(nextStates);
    setSelectedEmpIds(new Set());

    toast({
      title: 'Changes Discarded',
      description: 'Reset table to original saved database state.',
    });
  };

  // Save Attendance (Opens Review Summary Modal)
  const handleOpenSaveDialog = () => {
    if (!isEditable) return;

    if (!selectedClientId || selectedClientId === 'all') {
      toast({
        title: 'Company Selection Required',
        description: 'Please select a company before saving attendance.',
        variant: 'destructive',
      });
      return;
    }

    if (!selectedDate) {
      toast({
        title: 'Date Required',
        description: 'Please specify an attendance date.',
        variant: 'destructive',
      });
      return;
    }

    setIsSummaryDialogOpen(true);
  };

  // Commit Save Attendance from Summary Modal
  const handleCommitSaveAttendance = async (
    saveOnlyMarked: boolean,
    correctionReason?: string
  ) => {
    setIsSavingBulk(true);
    try {
      // 1. Validate employee company assignments
      const payloadsToSave: Omit<
        DailyAttendanceRecord,
        'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy'
      >[] = [];

      for (const emp of companyEmployees) {
        const state = rowStates[emp.id];
        if (!state) continue;

        // Skip unmarked if saveOnlyMarked is checked
        if (state.status === 'UNMARKED' && saveOnlyMarked) {
          continue;
        }

        // Validate employee assignment strictly (only when filtering a specific company)
        if (selectedClientId && selectedClientId !== 'all' && emp.currentClientId !== selectedClientId) {
          throw new Error(
            `Company validation failed: Employee ${emp.name} belongs to ${emp.currentClientName}, cannot be saved under ${selectedClient?.name}`
          );
        }

        // Check eligibility
        const elig = checkEmployeeEligibility(emp, selectedDate);
        if (!elig.isEligible) {
          continue; // skip ineligible employees from normal attendance save
        }

        payloadsToSave.push({
          slNo: emp.slNo,
          employeeId: emp.id,
          employeeCode: emp.employeeCode || emp.employeeId || '',
          oldCode: emp.oldCode,
          employeeName: emp.name,
          companyId: emp.currentClientId,
          companyName: emp.currentClientName,
          department: emp.department || 'Operations',
          designation: emp.designation || 'Staff',
          location: emp.workLocation || emp.location || '',
          date: selectedDate,
          status: state.status,
          inTime: state.inTime || undefined,
          outTime: state.outTime || undefined,
          isNextDay: state.isNextDay,
          breakMinutes: state.breakMinutes || 0,
          shift: state.shift || 'General',
          workingHours: state.workingHours,
          regularHours: state.regularHours,
          otHours: state.otHours,
          approvedOtHours: state.approvedOtHours ?? state.otHours,
          remarks: state.remarks || (correctionReason ? `Correction: ${correctionReason}` : ''),
        });
      }

      if (payloadsToSave.length === 0) {
        toast({
          title: 'No Marked Records',
          description: 'All employees are currently Unmarked. Please mark attendance before saving.',
          variant: 'destructive',
        });
        return;
      }

      const res = await onBulkSave(payloadsToSave);

      // Mark saved rows locally
      setRowStates((prev) => {
        const next = { ...prev };
        for (const p of payloadsToSave) {
          if (next[p.employeeId]) {
            next[p.employeeId] = {
              ...next[p.employeeId],
              isModified: false,
              isSaved: true,
              savedRecently: true,
            };
          }
        }
        return next;
      });

      toast({
        title: 'Attendance Successfully Saved',
        description: `Saved ${res.added + res.updated} records for ${selectedClient?.name} on ${selectedDate}.`,
      });
    } catch (err) {
      toast({
        title: 'Save Attendance Error',
        description: err instanceof Error ? err.message : 'Failed to save attendance',
        variant: 'destructive',
      });
    } finally {
      setIsSavingBulk(false);
    }
  };

  // Toggle selection
  const handleToggleSelectAll = () => {
    if (selectedEmpIds.size === paginatedEmployees.length) {
      setSelectedEmpIds(new Set());
    } else {
      setSelectedEmpIds(new Set(paginatedEmployees.map((e) => e.id)));
    }
  };

  const handleToggleRow = (id: string) => {
    setSelectedEmpIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // If no company selection state exists, show company selection interface
  if (!selectedClientId && clients.length > 0) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4 shadow-sm">
        <div className="mx-auto w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 flex items-center justify-center border border-blue-200 dark:border-blue-800">
          <Building2 className="h-6 w-6" />
        </div>
        <div className="max-w-md mx-auto space-y-1">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Select a Client Company to Begin Daily Attendance
          </h2>
          <p className="text-xs text-slate-500">
            Gowtham Enterprises supplies manpower to ~80 client companies. Attendance is strictly recorded per company to prevent cross-assignment errors.
          </p>
        </div>

        {clients.length > 0 && onSelectClient && (
          <div className="max-w-md mx-auto pt-2">
            <Select onValueChange={(val) => onSelectClient(val)}>
              <SelectTrigger className="h-10 text-xs font-medium">
                <SelectValue placeholder="Choose a Client Company..." />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {clients.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    <span className="font-semibold">{c.name}</span> ({c.code}) • {c.activeEmployeeCount || 0} active
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Read-Only Notice for unauthorized roles */}
      {!isEditable && (
        <div className="p-2.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300">
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            <strong>Read-Only Mode:</strong> Your role ({userRole}) has view permissions for payroll reference. Editing attendance is restricted to HR & Admin.
          </span>
        </div>
      )}

      {/* Action Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 shadow-sm space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Search by Employee ID, Old Code, Employee Name */}
          <div className="relative flex-1 min-w-[240px] max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <Input
              placeholder="Search Employee ID, Old Code, Name..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              className="pl-8 text-xs h-9 bg-slate-50 dark:bg-slate-800/50"
            />
          </div>

          {/* Department Filter */}
          <Select
            value={departmentFilter}
            onValueChange={(val) => {
              setDepartmentFilter(val);
              setCurrentPage(1);
            }}
          >
            <SelectTrigger className="w-[140px] text-xs h-9">
              <SelectValue placeholder="Department" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Depts</SelectItem>
              {departments.map((d) => (
                <SelectItem key={d} value={d}>
                  {d}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Designation Filter */}
          <Select
            value={designationFilter}
            onValueChange={(val) => {
              setDesignationFilter(val);
              setCurrentPage(1);
            }}
          >
            <SelectTrigger className="w-[140px] text-xs h-9">
              <SelectValue placeholder="Designation" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Desigs</SelectItem>
              {designations.map((d) => (
                <SelectItem key={d} value={d}>
                  {d}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Location Filter */}
          {locations.length > 0 && (
            <Select
              value={locationFilter}
              onValueChange={(val) => {
                setLocationFilter(val);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="w-[140px] text-xs h-9">
                <SelectValue placeholder="Location" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Locations</SelectItem>
                {locations.map((loc) => (
                  <SelectItem key={loc} value={loc}>
                    {loc}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {/* Status Filter */}
          <Select
            value={statusFilter}
            onValueChange={(val) => {
              setStatusFilter(val);
              setCurrentPage(1);
            }}
          >
            <SelectTrigger className="w-[140px] text-xs h-9">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="UNMARKED">Unmarked</SelectItem>
              <SelectItem value="P">Present (P)</SelectItem>
              <SelectItem value="A">Absent (A)</SelectItem>
              <SelectItem value="HD">Half Day (HD)</SelectItem>
              <SelectItem value="WO">Weekly Off (WO)</SelectItem>
              <SelectItem value="CO">Compensatory Off (CO)</SelectItem>
              <SelectItem value="CL">Casual Leave (CL)</SelectItem>
              <SelectItem value="L">Leave (L)</SelectItem>
              <SelectItem value="CHD">Compensatory Holiday (CHD)</SelectItem>
              <SelectItem value="NH">National Holiday (NH)</SelectItem>
              <SelectItem value="FH">Festival Holiday (FH)</SelectItem>
              <SelectItem value="leaves">Leaves (PL/SL/CL/LWP)</SelectItem>
              <SelectItem value="H">Holiday (H)</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Bulk Operations Toolbar */}
        {isEditable && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            {/* Quick Bulk Marking Actions */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <Button
                variant="outline"
                size="sm"
                onClick={handleMarkAllPresent}
                disabled={isSavingBulk || companyEmployees.length === 0}
                className="text-xs h-8 border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-400"
              >
                <CheckCircle2 className="h-3.5 w-3.5 mr-1 text-emerald-600" />
                Mark All Present
              </Button>

              {selectedEmpIds.size > 0 && (
                <div className="flex items-center gap-1.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 px-2 py-0.5 rounded-lg">
                  <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                    {selectedEmpIds.size} selected:
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleApplyStatusToSelected('P')}
                    className="h-6 px-1.5 text-[11px] text-emerald-700 hover:bg-emerald-100"
                  >
                    Present
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleApplyStatusToSelected('A')}
                    className="h-6 px-1.5 text-[11px] text-rose-700 hover:bg-rose-100"
                  >
                    Absent
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleApplyStatusToSelected('WO')}
                    className="h-6 px-1.5 text-[11px] text-blue-700 hover:bg-blue-100"
                  >
                    Weekly Off
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleApplyStatusToSelected('H')}
                    className="h-6 px-1.5 text-[11px] text-cyan-700 hover:bg-cyan-100"
                  >
                    Holiday
                  </Button>
                </div>
              )}

              <Button
                variant="ghost"
                size="sm"
                onClick={handleClearUnmarkedEntries}
                disabled={isSavingBulk}
                className="text-xs h-8 text-slate-500 hover:text-slate-700"
              >
                Clear Unmarked
              </Button>

              {modifiedCount > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleResetUnsavedChanges}
                  disabled={isSavingBulk}
                  className="text-xs h-8 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                >
                  <RotateCcw className="h-3 w-3 mr-1" />
                  Reset Unsaved ({modifiedCount})
                </Button>
              )}
            </div>

            {/* Save Attendance Button */}
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                onClick={handleOpenSaveDialog}
                disabled={isSavingBulk}
                className="text-xs h-8 bg-blue-600 hover:bg-blue-700 text-white shadow-sm font-semibold"
              >
                <Save className="h-3.5 w-3.5 mr-1.5" />
                Save Attendance
                {modifiedCount > 0 && (
                  <Badge variant="secondary" className="ml-1.5 py-0 px-1 text-[10px] bg-blue-800 text-white">
                    {modifiedCount}
                  </Badge>
                )}
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Daily Attendance Summary Ribbon (Section 11) */}
      <div className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 px-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="font-semibold text-slate-900 dark:text-white">
            Daily Summary ({selectedDate}):
          </span>
          <span className="text-slate-600 dark:text-slate-300">
            Eligible: <strong>{summaryCounts.totalEligibleEmployees}</strong>
          </span>
          <span className="text-emerald-700 dark:text-emerald-400">
            Present: <strong>{summaryCounts.present}</strong>
          </span>
          <span className="text-rose-700 dark:text-rose-400">
            Absent: <strong>{summaryCounts.absent}</strong>
          </span>
          <span className="text-amber-700 dark:text-amber-400">
            Half Day: <strong>{summaryCounts.halfDay}</strong>
          </span>
          <span className="text-blue-700 dark:text-blue-400">
            Weekly Off: <strong>{summaryCounts.weeklyOff}</strong>
          </span>
          <span className="text-blue-700 dark:text-blue-300">
            CO: <strong>{summaryCounts.compensatoryOff}</strong>
          </span>
          <span className="text-teal-700 dark:text-teal-400">
            CL: <strong>{summaryCounts.casualLeave}</strong>
          </span>
          <span className="text-purple-700 dark:text-purple-400">
            Leave: <strong>{summaryCounts.totalLeave}</strong>
          </span>
          <span className="text-cyan-700 dark:text-cyan-400">
            Holiday: <strong>{summaryCounts.holiday}</strong>
          </span>
          <span className={summaryCounts.unmarked > 0 ? 'text-amber-800 dark:text-amber-300 font-semibold' : 'text-slate-500'}>
            Unmarked: <strong>{summaryCounts.unmarked}</strong>
          </span>
        </div>

        <div className="flex items-center gap-2 text-[11px]">
          <Badge variant="outline" className="text-emerald-700 border-emerald-300 bg-emerald-50">
            {summaryCounts.savedCount} Saved
          </Badge>
          {summaryCounts.unsavedCount > 0 && (
            <Badge variant="outline" className="text-amber-700 border-amber-300 bg-amber-50">
              {summaryCounts.unsavedCount} Unsaved
            </Badge>
          )}
        </div>
      </div>

      {/* Main Employee Daily Table (Section 4) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                <th className="py-2.5 px-3 w-8">
                  <Checkbox
                    checked={
                      paginatedEmployees.length > 0 &&
                      selectedEmpIds.size === paginatedEmployees.length
                    }
                    onCheckedChange={handleToggleSelectAll}
                    aria-label="Select all on page"
                    disabled={!isEditable}
                  />
                </th>
                <th className="py-2.5 px-2 w-10 text-center">Sl</th>
                <th className="py-2.5 px-2">Employee ID</th>
                <th className="py-2.5 px-3">Name</th>
                <th className="py-2.5 px-2 font-mono">Date</th>
                <th className="py-2.5 px-2 w-24">In</th>
                <th className="py-2.5 px-2 w-28">Out</th>
                <th className="py-2.5 px-2 w-16 text-center">Break</th>
                <th className="py-2.5 px-2 w-16 text-center font-mono">Working Hours</th>
                <th className="py-2.5 px-2 w-16 text-center font-mono">Regular Hours</th>
                <th className="py-2.5 px-2 w-16 text-center font-mono">OT Hours</th>
                <th className="py-2.5 px-2 w-32">Status</th>
                <th className="py-2.5 px-3 min-w-[120px]">Remarks</th>
                <th className="py-2.5 px-3 w-20 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {paginatedEmployees.length === 0 ? (
                <tr>
                  <td colSpan={14} className="py-12 text-center text-slate-400">
                    <Users className="h-8 w-8 mx-auto mb-2 opacity-40" />
                    No employees found matching current search and filters for {selectedDate}.
                  </td>
                </tr>
              ) : (
                paginatedEmployees.map((emp, idx) => {
                  const state = rowStates[emp.id] || {
                    status: 'UNMARKED',
                    inTime: '',
                    outTime: '',
                    isNextDay: false,
                    breakMinutes: 0,
                    shift: 'General',
                    workingHours: 0,
                    regularHours: 0,
                    otHours: 0,
                    approvedOtHours: 0,
                    remarks: '',
                    isModified: false,
                    isSaved: false,
                    savedRecently: false,
                  };

                  const isSelected = selectedEmpIds.has(emp.id);
                  const elig = checkEmployeeEligibility(emp, selectedDate);
                  const statusMeta = ATTENDANCE_STATUSES[state.status] || ATTENDANCE_STATUSES.UNMARKED;
                  const existingRecord = recordsForDate.get(emp.id);

                  // Time validity check
                  const isTimeInvalid =
                    state.inTime &&
                    state.outTime &&
                    !state.isNextDay &&
                    !isTimeRangeValid(state.inTime, state.outTime, false);

                  const slNumber = (currentPage - 1) * pageSize + idx + 1;

                  return (
                    <tr
                      key={emp.id}
                      className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors ${
                        isSelected ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''
                      } ${!elig.isEligible ? 'opacity-80 bg-slate-50/60 dark:bg-slate-900/60' : ''}`}
                    >
                      {/* Checkbox */}
                      <td className="py-2 px-3">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={() => handleToggleRow(emp.id)}
                          disabled={!isEditable || !elig.isEligible}
                        />
                      </td>

                      {/* 1. Sl No */}
                      <td className="py-2 px-2 text-center text-slate-400 font-mono text-[11px]">
                        {emp.slNo ?? slNumber}
                      </td>

                      {/* 2. Employee ID */}
                      <td className="py-2 px-2 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {emp.employeeCode || emp.employeeId}
                        {!elig.isEligible && (
                          <Badge
                            variant="outline"
                            className="ml-1 text-[9px] py-0 px-1 border-rose-300 text-rose-600 bg-rose-50"
                            title={elig.reason}
                          >
                            {elig.badgeText}
                          </Badge>
                        )}
                      </td>

                      {/* 3. Name */}
                      <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {emp.name}
                        {selectedClientId === 'all' && (
                          <span className="block text-[10px] text-slate-400 font-normal">
                            {emp.currentClientName}
                          </span>
                        )}
                      </td>

                      {/* 4. Date */}
                      <td className="py-2 px-2 font-mono text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {selectedDate}
                      </td>

                      {/* 5. In Time */}
                      <td className="py-1.5 px-2">
                        <Input
                          type="time"
                          value={state.inTime}
                          onChange={(e) => handleFieldChange(emp.id, 'inTime', e.target.value)}
                          className="h-7 text-xs p-1 font-mono text-center"
                          disabled={
                            !isEditable ||
                            !elig.isEligible ||
                            ['A', 'WO', 'CO', 'PL', 'SL', 'CL', 'H', 'LWP', 'UNMARKED'].includes(state.status)
                          }
                        />
                      </td>

                      {/* 6. Out Time + Next Day Toggle */}
                      <td className="py-1.5 px-2">
                        <div className="flex items-center gap-1">
                          <Input
                            type="time"
                            value={state.outTime}
                            onChange={(e) => handleFieldChange(emp.id, 'outTime', e.target.value)}
                            className={`h-7 text-xs p-1 font-mono text-center flex-1 ${
                              isTimeInvalid ? 'border-rose-500 bg-rose-50 text-rose-900 focus-visible:ring-rose-400' : ''
                            }`}
                            title={
                              isTimeInvalid
                                ? 'Out Time must be after In Time, or check +1d for overnight shift'
                                : undefined
                            }
                            disabled={
                              !isEditable ||
                              !elig.isEligible ||
                              ['A', 'WO', 'CO', 'PL', 'SL', 'CL', 'H', 'LWP', 'UNMARKED'].includes(state.status)
                            }
                          />
                          <button
                            type="button"
                            onClick={() => handleFieldChange(emp.id, 'isNextDay', !state.isNextDay)}
                            disabled={
                              !isEditable ||
                              !elig.isEligible ||
                              ['A', 'WO', 'CO', 'PL', 'SL', 'CL', 'H', 'LWP', 'UNMARKED'].includes(state.status)
                            }
                            className={`px-1 py-0.5 rounded text-[10px] font-mono font-bold border transition-colors ${
                              state.isNextDay
                                ? 'bg-blue-600 text-white border-blue-700'
                                : 'bg-slate-100 text-slate-500 border-slate-300 hover:bg-slate-200'
                            }`}
                            title="Overnight Shift (+1 Day)"
                          >
                            +1d
                          </button>
                        </div>
                      </td>

                      {/* 7. Break (Mins) */}
                      <td className="py-1.5 px-2">
                        <Input
                          type="number"
                          min="0"
                          max="240"
                          step="5"
                          value={state.breakMinutes || 0}
                          onChange={(e) =>
                            handleFieldChange(emp.id, 'breakMinutes', parseInt(e.target.value, 10) || 0)
                          }
                          className="h-7 text-xs p-1 font-mono text-center w-14 mx-auto"
                          disabled={
                            !isEditable ||
                            !elig.isEligible ||
                            ['A', 'WO', 'CO', 'PL', 'SL', 'CL', 'H', 'LWP', 'UNMARKED'].includes(state.status)
                          }
                        />
                      </td>

                      {/* 8. Working Hours */}
                      <td className={`py-2 px-2 text-center font-mono font-medium ${
                        isTimeInvalid ? 'text-rose-600 font-bold' : 'text-slate-800 dark:text-slate-200'
                      }`}>
                        {isTimeInvalid ? 'Invalid' : `${state.workingHours}h`}
                      </td>

                      {/* 9. Regular Hours (max 8h) */}
                      <td className="py-2 px-2 text-center font-mono text-slate-600 dark:text-slate-400">
                        {state.regularHours !== undefined ? `${state.regularHours}h` : '-'}
                      </td>

                      {/* 10. OT Hours */}
                      <td className="py-1.5 px-2">
                        <Input
                          type="number"
                          min="0"
                          max="16"
                          step="0.5"
                          value={state.otHours}
                          onChange={(e) =>
                            handleFieldChange(emp.id, 'otHours', parseFloat(e.target.value) || 0)
                          }
                          className="h-7 text-xs p-1 font-mono text-center w-14 mx-auto font-bold text-amber-600"
                          disabled={!isEditable || !elig.isEligible}
                        />
                      </td>

                      {/* 11. Attendance Status Dropdown */}
                      <td className="py-1.5 px-2">
                        <Select
                          value={state.status}
                          onValueChange={(val) =>
                            handleFieldChange(emp.id, 'status', val as AttendanceCode)
                          }
                          disabled={!isEditable || !elig.isEligible}
                        >
                          <SelectTrigger
                            className={`h-7 text-xs font-semibold border ${statusMeta.borderClass} ${statusMeta.bgClass} ${statusMeta.colorClass}`}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="UNMARKED">
                              <span className="font-semibold text-slate-500">Unmarked</span>
                            </SelectItem>
                            <SelectItem value="P">
                              <span className="font-semibold text-emerald-600 mr-1">P</span> - Present
                            </SelectItem>
                            <SelectItem value="A">
                              <span className="font-semibold text-rose-600 mr-1">A</span> - Absent
                            </SelectItem>
                            <SelectItem value="HD">
                              <span className="font-semibold text-amber-600 mr-1">HD</span> - Half Day
                            </SelectItem>
                            <SelectItem value="WO">
                              <span className="font-semibold text-blue-600 mr-1">WO</span> - Weekly Off
                            </SelectItem>
                            <SelectItem value="CO">
                              <span className="font-semibold text-blue-700 mr-1">CO</span> - Compensatory Off
                            </SelectItem>
                            <SelectItem value="PL">
                              <span className="font-semibold text-indigo-600 mr-1">PL</span> - Paid Leave
                            </SelectItem>
                            <SelectItem value="SL">
                              <span className="font-semibold text-purple-600 mr-1">SL</span> - Sick Leave
                            </SelectItem>
                            <SelectItem value="CL">
                              <span className="font-semibold text-teal-600 mr-1">CL</span> - Casual Leave
                            </SelectItem>
                            <SelectItem value="L">
                              <span className="font-semibold text-fuchsia-600 mr-1">L</span> - General Leave
                            </SelectItem>
                            <SelectItem value="PH">
                              <span className="font-semibold text-cyan-600 mr-1">PH</span> - Public Holiday
                            </SelectItem>
                            <SelectItem value="NH">
                              <span className="font-semibold text-cyan-700 mr-1">NH</span> - National Holiday
                            </SelectItem>
                            <SelectItem value="FH">
                              <span className="font-semibold text-violet-600 mr-1">FH</span> - Festival Holiday
                            </SelectItem>
                            <SelectItem value="CHD">
                              <span className="font-semibold text-sky-600 mr-1">CHD</span> - Compensatory Holiday
                            </SelectItem>
                            <SelectItem value="H">
                              <span className="font-semibold text-cyan-600 mr-1">H</span> - Holiday
                            </SelectItem>
                            <SelectItem value="LWP">
                              <span className="font-semibold text-orange-600 mr-1">LWP</span> - Leave Without Pay
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </td>

                      {/* 12. Remarks */}
                      <td className="py-1.5 px-3">
                        <Input
                          type="text"
                          placeholder="Note..."
                          value={state.remarks}
                          onChange={(e) => handleFieldChange(emp.id, 'remarks', e.target.value)}
                          className="h-7 text-xs px-2"
                          disabled={!isEditable || !elig.isEligible}
                        />
                      </td>

                      {/* 13. Action */}
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          {isEditable && elig.isEligible && (
                            <Button
                              size="sm"
                              variant={state.savedRecently ? 'outline' : state.isModified ? 'default' : 'ghost'}
                              onClick={() => handleSaveRow(emp)}
                              className={`h-7 px-2 text-xs ${
                                state.savedRecently
                                  ? 'border-emerald-400 text-emerald-600 bg-emerald-50'
                                  : state.isModified
                                  ? 'bg-blue-600 hover:bg-blue-700 text-white'
                                  : 'text-slate-400 hover:text-slate-700'
                              }`}
                              title="Save Record"
                            >
                              {state.savedRecently ? (
                                <Check className="h-3.5 w-3.5" />
                              ) : (
                                <Save className="h-3.5 w-3.5" />
                              )}
                            </Button>
                          )}

                          {/* Correction button */}
                          {isEditable && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                const recToCorrect: DailyAttendanceRecord = existingRecord || {
                                  id: `att_${emp.id}_${selectedDate.replace(/-/g, '')}`,
                                  employeeId: emp.id,
                                  employeeCode: emp.employeeCode || emp.employeeId || '',
                                  employeeName: emp.name,
                                  companyId: emp.currentClientId,
                                  companyName: emp.currentClientName,
                                  department: emp.department || 'Operations',
                                  designation: emp.designation || 'Staff',
                                  date: selectedDate,
                                  status: state.status,
                                  inTime: state.inTime || undefined,
                                  outTime: state.outTime || undefined,
                                  isNextDay: state.isNextDay,
                                  breakMinutes: state.breakMinutes,
                                  shift: state.shift,
                                  workingHours: state.workingHours,
                                  regularHours: state.regularHours,
                                  otHours: state.otHours,
                                  approvedOtHours: state.approvedOtHours,
                                  remarks: state.remarks,
                                  createdAt: new Date().toISOString() as any,
                                  updatedAt: new Date().toISOString() as any,
                                  createdBy: 'system',
                                  updatedBy: 'system',
                                };
                                onOpenCorrection(recToCorrect);
                              }}
                              className="h-7 w-7 p-0 text-amber-600 hover:text-amber-700 hover:bg-amber-50"
                              title="Correct Record with Audit Trail"
                            >
                              <History className="h-3.5 w-3.5" />
                            </Button>
                          )}

                          {/* Delete Attendance (Available only if record is saved) */}
                          {existingRecord && isEditable && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleDeleteAttendance(emp, existingRecord)}
                              className="h-7 w-7 p-0 text-rose-500 hover:text-rose-700 hover:bg-rose-50"
                              title="Delete Saved Attendance"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer & Pagination Controls */}
        <div className="bg-slate-50 dark:bg-slate-800/60 px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-3">
          <div>
            Showing <strong>{filteredEmployees.length > 0 ? (currentPage - 1) * pageSize + 1 : 0}</strong> to{' '}
            <strong>{Math.min(currentPage * pageSize, filteredEmployees.length)}</strong> of{' '}
            <strong>{filteredEmployees.length}</strong> employees for <strong>{selectedClient?.name}</strong>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span>Rows per page:</span>
              <Select
                value={String(pageSize)}
                onValueChange={(val) => {
                  setPageSize(Number(val));
                  setCurrentPage(1);
                }}
              >
                <SelectTrigger className="h-7 w-16 text-xs bg-white dark:bg-slate-900">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="25">25</SelectItem>
                  <SelectItem value="50">50</SelectItem>
                  <SelectItem value="100">100</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="h-7 w-7 p-0"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>
              <span className="text-[11px] font-medium px-2">
                Page {currentPage} of {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="h-7 w-7 p-0"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Save Attendance Confirmation / Review Dialog (Section 7) */}
      {isSummaryDialogOpen && (
        <SaveAttendanceSummaryDialog
          open={isSummaryDialogOpen}
          onOpenChange={setIsSummaryDialogOpen}
          companyName={selectedClient?.name || 'Selected Company'}
          attendanceDate={selectedDate}
          summary={summaryCounts}
          hasExistingRecords={recordsForDate.size > 0}
          onConfirmSave={handleCommitSaveAttendance}
          isSaving={isSavingBulk}
        />
      )}
    </div>
  );
}
