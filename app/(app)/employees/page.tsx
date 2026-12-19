'use client';

import { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { type ColumnDef, type VisibilityState } from '@tanstack/react-table';
import { useEmployees } from '@/lib/hooks/useEmployees';
import { useClients } from '@/lib/hooks/useClients';
import type { ClientCompany, Employee, RecordStatus } from '@/lib/types/domain';
import dynamic from 'next/dynamic';
import { DataTable } from '@/components/shared/DataTable';

const EmployeeFormDialog = dynamic(
  () => import('@/components/employees/EmployeeFormDialog').then((mod) => mod.EmployeeFormDialog),
  { ssr: false }
);
const EmployeeStatusDialog = dynamic(
  () => import('@/components/employees/EmployeeStatusDialog').then((mod) => mod.EmployeeStatusDialog),
  { ssr: false }
);
const TransferDialog = dynamic(
  () => import('@/components/employees/TransferDialog').then((mod) => mod.TransferDialog),
  { ssr: false }
);
const ImportDialog = dynamic(
  () => import('@/components/employees/ImportDialog').then((mod) => mod.ImportDialog),
  { ssr: false }
);
const BulkApplicabilityModal = dynamic(
  () => import('@/components/employees/BulkApplicabilityModal').then((mod) => mod.BulkApplicabilityModal),
  { ssr: false }
);
import { resolveEmployeeStatutoryApplicability } from '@/lib/payroll/applicability';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PageHeader } from '@/components/shared/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import {
  Plus,
  MoreHorizontal,
  Eye,
  Pencil,
  ArrowLeftRight,
  Upload,
  Download,
  Users,
  SlidersHorizontal,
  RotateCcw,
} from 'lucide-react';
import {
  maskAadhaar,
  maskBankAccount,
  maskPan,
  maskUan,
  maskPf,
  maskEsi,
} from '@/lib/security/masking';
import { toast } from '@/components/ui/use-toast';
import { showEmployeeSuccessToast } from '@/components/employees/employeeToast';

const DEFAULT_VISIBLE_COLUMNS: VisibilityState = {
  slNo: true,
  employeeCode: true,
  name: true,
  currentClientName: true,
  designation: true,
  department: true,
  workLocation: true,
  mobile: true,
  status: true,
  pfEsiApplicability: true,
  actualGrossSalary: true,
  actions: true,

  // Hidden by default in compact table view, toggleable in Column Visibility
  oldCode: false,
  gender: false,
  dateOfBirth: false,
  dateOfJoining: false,
  fatherName: false,
  husbandName: false,
  noticeGivenDate: false,
  spotResignationDate: false,
  relievingDate: false,
  yearAndMonthCompleted: false,
  reasonForLeaving: false,
  qualification: false,
  email: false,
  pan: false,
  aadharCard: false,
  bloodGroup: false,
  bankAccountNo: false,
  ifscCode: false,
  bankName: false,
  esiNumber: false,
  uan: false,
  pfNo: false,
  presentAddress: false,
  permanentAddress: false,
  reportingHead: false,
  remarks: false,
};

export default function EmployeesPage() {
  const [clientFilter, setClientFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<RecordStatus | 'all'>('all');
  const [departmentFilter, setDepartmentFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkAppOpen, setBulkAppOpen] = useState(false);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(DEFAULT_VISIBLE_COLUMNS);

  const [formOpen, setFormOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [transferEmployee, setTransferEmployee] = useState<Employee | null>(null);
  const [statusEmployee, setStatusEmployee] = useState<Employee | null>(null);
  const [newStatus, setNewStatus] = useState<RecordStatus>('inactive');
  const [importOpen, setImportOpen] = useState(false);

  const { clients, loading: clientsLoading } = useClients();

  const { employees, loading, error, hasMore, totalCount, loadMore, refresh } = useEmployees({
    clientId: clientFilter,
    status: statusFilter,
    search,
    pageSize: 50,
    sortBy: 'code',
  });

  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const e of employees) {
      if (e.department) set.add(e.department);
    }
    return Array.from(set).sort();
  }, [employees]);

  const filtered = useMemo(() => {
    let list = employees;
    if (departmentFilter !== 'all') {
      list = list.filter((e) => e.department === departmentFilter);
    }
    if (!search.trim()) return list;
    const q = search.toLowerCase();
    return list.filter(
      (e) =>
        e.name?.toLowerCase().includes(q) ||
        e.employeeCode?.toLowerCase().includes(q) ||
        e.oldCode?.toLowerCase().includes(q) ||
        e.designation?.toLowerCase().includes(q) ||
        e.department?.toLowerCase().includes(q) ||
        e.mobile?.includes(q) ||
        e.pan?.toLowerCase().includes(q) ||
        e.aadharCard?.includes(q)
    );
  }, [employees, departmentFilter, search]);

  const clientById = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const selectedEmployees = useMemo(
    () => filtered.filter((e) => selectedIds.has(e.id)),
    [filtered, selectedIds]
  );
  const allFilteredSelected = filtered.length > 0 && filtered.every((e) => selectedIds.has(e.id));

  const toggleSelectAllFiltered = (checked: boolean) => {
    if (checked) {
      setSelectedIds(new Set(filtered.map((e) => e.id)));
    } else {
      setSelectedIds(new Set());
    }
  };

  const toggleSelectRow = (empId: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(empId);
      else next.delete(empId);
      return next;
    });
  };

  async function handleExport() {
    if (filtered.length === 0) {
      toast({ title: 'Nothing to export', description: 'No employees match the current filters.' });
      return;
    }
    try {
      const { exportEmployeesToExcel } = await import('@/lib/excel/employeeImport');
      const date = new Date().toISOString().split('T')[0];
      const clientMap = new Map(clients.map((c) => [c.id, c]));
      const exportRows = filtered.map((e) => {
        const c = clientMap.get(e.currentClientId);
        return {
          ...e,
          clientCode: c?.code || '',
          currentClientName: e.currentClientName || c?.name || '',
        };
      });
      const selectedClientObj = clientFilter !== 'all' ? clientMap.get(clientFilter) : undefined;
      const clientSuffix = selectedClientObj ? `_${selectedClientObj.code}` : '';
      await exportEmployeesToExcel(
        exportRows as unknown as Array<Record<string, unknown>>,
        `Gowtham_Enterprises_Employee_Master${clientSuffix}_${date}.xlsx`
      );
      showEmployeeSuccessToast({
        title: 'Export successful',
        description: `Exported ${filtered.length} employees with all 37 master columns.`,
      });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Export failed',
        description: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  }

  const columns: ColumnDef<Employee>[] = useMemo(
    () => [
      {
        id: 'select',
        header: () => (
          <Checkbox
            checked={allFilteredSelected}
            onCheckedChange={(v) => toggleSelectAllFiltered(Boolean(v))}
            aria-label="Select all filtered employees"
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            checked={selectedIds.has(row.original.id)}
            onCheckedChange={(v) => toggleSelectRow(row.original.id, Boolean(v))}
            aria-label={`Select ${row.original.employeeCode}`}
          />
        ),
      },
      // 1. Sl No
      {
        id: 'slNo',
        accessorKey: 'slNo',
        header: 'Sl No',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-slate-500 font-medium">
            #{row.original.slNo || row.index + 1}
          </span>
        ),
      },
      // 2. Employee ID
      {
        id: 'employeeCode',
        accessorKey: 'employeeCode',
        header: 'ERP Employee ID',
        sortingFn: (rowA, rowB) => {
          const a = String(rowA.original.employeeCode || rowA.original.employeeId || '').trim().toUpperCase();
          const b = String(rowB.original.employeeCode || rowB.original.employeeId || '').trim().toUpperCase();
          const mA = a.match(/^(.*?)(\d+)$/);
          const mB = b.match(/^(.*?)(\d+)$/);
          if (mA && mB) {
            const p = mA[1].localeCompare(mB[1]);
            if (p !== 0) return p;
            return parseInt(mA[2], 10) - parseInt(mB[2], 10);
          }
          return a.localeCompare(b);
        },
        cell: ({ row }) => (
          <span className="font-mono text-xs bg-slate-100 font-semibold px-2 py-0.5 rounded text-slate-800">
            {row.original.employeeCode || row.original.employeeId}
          </span>
        ),
      },
      // 3. Client / Legacy Code
      {
        id: 'oldCode',
        accessorKey: 'oldCode',
        header: 'Client ID (Legacy)',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-slate-500">
            {row.original.oldCode || '—'}
          </span>
        ),
      },
      // 5. Employee Name
      {
        id: 'name',
        accessorKey: 'name',
        header: 'Employee Name',
        cell: ({ row }) => (
          <Link
            href={`/employees/${row.original.id}`}
            className="font-semibold hover:underline transition-colors"
            style={{ color: '#14263F' }}
          >
            {row.original.name}
          </Link>
        ),
      },
      // 4. Company Name
      {
        id: 'currentClientName',
        accessorKey: 'currentClientName',
        header: 'Company Name',
        cell: ({ row }) => (
          <span className="text-slate-700 text-xs font-medium truncate max-w-[180px] inline-block">
            {row.original.currentClientName || '—'}
          </span>
        ),
      },
      // 6. Gender
      {
        id: 'gender',
        accessorKey: 'gender',
        header: 'Gender',
        cell: ({ row }) => (
          <span className="capitalize text-xs text-slate-600">{row.original.gender || '—'}</span>
        ),
      },
      // 7. DOB
      {
        id: 'dateOfBirth',
        accessorKey: 'dateOfBirth',
        header: 'DOB',
        cell: ({ row }) => (
          <span className="text-xs text-slate-600">{row.original.dateOfBirth || row.original.dob || '—'}</span>
        ),
      },
      // 8. DOJ
      {
        id: 'dateOfJoining',
        accessorKey: 'dateOfJoining',
        header: 'DOJ',
        cell: ({ row }) => (
          <span className="text-xs text-slate-600">{row.original.dateOfJoining || row.original.doj || '—'}</span>
        ),
      },
      // 9. Father Name
      {
        id: 'fatherName',
        accessorKey: 'fatherName',
        header: 'Father Name',
        cell: ({ row }) => (
          <span className="text-xs text-slate-600">{row.original.fatherName || '—'}</span>
        ),
      },
      // 10. Husband Name
      {
        id: 'husbandName',
        accessorKey: 'husbandName',
        header: 'Husband Name',
        cell: ({ row }) => (
          <span className="text-xs text-slate-600">{row.original.husbandName || '—'}</span>
        ),
      },
      // 11. Designation
      {
        id: 'designation',
        accessorKey: 'designation',
        header: 'Designation',
        cell: ({ row }) => (
          <span className="text-xs text-slate-800 font-medium">{row.original.designation}</span>
        ),
      },
      // 12. Department
      {
        id: 'department',
        accessorKey: 'department',
        header: 'Department',
        cell: ({ row }) => (
          <span className="text-xs text-slate-600">{row.original.department}</span>
        ),
      },
      // 13. Location
      {
        id: 'workLocation',
        accessorKey: 'workLocation',
        header: 'Location',
        cell: ({ row }) => (
          <span className="text-xs text-slate-600">{row.original.workLocation || row.original.location || '—'}</span>
        ),
      },
      // 14. Status
      {
        id: 'status',
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => {
          const s = row.original.status;
          const map: Record<string, string> = {
            active: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
            resigned: 'bg-amber-50 text-amber-700 border border-amber-200',
            relieved: 'bg-sky-50 text-sky-700 border border-sky-200',
            inactive: 'bg-slate-50 text-slate-500 border border-slate-200',
          };
          const cls = map[s] || 'bg-slate-50 text-slate-500 border border-slate-200';
          return (
            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${cls}`}>
              {s}
            </span>
          );
        },
      },
      // 15. Actual Gross Salary / Rate
      {
        id: 'actualGrossSalary',
        accessorKey: 'actualGrossSalary',
        header: 'Gross Salary / Rate',
        cell: ({ row }) => {
          const val = row.original.actualGrossSalary;
          return (
            <span className="font-mono text-xs font-bold" style={{ color: '#14263F' }}>
              {val ? `₹${Number(val).toLocaleString('en-IN')}` : '—'}
            </span>
          );
        },
      },
      // 16. Notice Given Date
      {
        id: 'noticeGivenDate',
        accessorKey: 'noticeGivenDate',
        header: 'Notice Given Date',
        cell: ({ row }) => <span className="text-xs text-slate-600">{row.original.noticeGivenDate || '—'}</span>,
      },
      // 17. Spot Resignation Letter Date
      {
        id: 'spotResignationDate',
        accessorKey: 'spotResignationDate',
        header: 'Spot Resignation Date',
        cell: ({ row }) => <span className="text-xs text-slate-600">{row.original.spotResignationDate || '—'}</span>,
      },
      // 18. Relieving Date
      {
        id: 'relievingDate',
        accessorKey: 'relievingDate',
        header: 'Relieving Date',
        cell: ({ row }) => <span className="text-xs text-slate-600">{row.original.relievingDate || '—'}</span>,
      },
      // 19. Year And Month Completed
      {
        id: 'yearAndMonthCompleted',
        accessorKey: 'yearAndMonthCompleted',
        header: 'Tenure Completed',
        cell: ({ row }) => <span className="text-xs text-slate-600">{row.original.yearAndMonthCompleted || '—'}</span>,
      },
      // 20. Reason For Leaving
      {
        id: 'reasonForLeaving',
        accessorKey: 'reasonForLeaving',
        header: 'Reason For Leaving',
        cell: ({ row }) => <span className="text-xs text-slate-600">{row.original.reasonForLeaving || '—'}</span>,
      },
      // 21. Qualification
      {
        id: 'qualification',
        accessorKey: 'qualification',
        header: 'Qualification',
        cell: ({ row }) => <span className="text-xs text-slate-600">{row.original.qualification || '—'}</span>,
      },
      // 22. Mobile
      {
        id: 'mobile',
        accessorKey: 'mobile',
        header: 'Mobile',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-slate-600">{row.original.mobile}</span>
        ),
      },
      // 23. Email
      {
        id: 'email',
        accessorKey: 'email',
        header: 'Email',
        cell: ({ row }) => <span className="text-xs text-slate-600">{row.original.email || '—'}</span>,
      },
      // 24. PAN No (Masked)
      {
        id: 'pan',
        accessorKey: 'pan',
        header: 'PAN No',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-slate-600">
            {maskPan(row.original.pan || row.original.panNo)}
          </span>
        ),
      },
      // 25. AADHAR CARD (Masked)
      {
        id: 'aadharCard',
        accessorKey: 'aadharCard',
        header: 'AADHAR CARD',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-slate-600">
            {maskAadhaar(row.original.aadharCard)}
          </span>
        ),
      },
      // 26. Blood Group
      {
        id: 'bloodGroup',
        accessorKey: 'bloodGroup',
        header: 'Blood Group',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-slate-700 font-semibold">{row.original.bloodGroup || '—'}</span>
        ),
      },
      // 27. Bank Account No (Masked)
      {
        id: 'bankAccountNo',
        accessorKey: 'bankAccountNo',
        header: 'Bank Account No',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-slate-600">
            {maskBankAccount(row.original.bankAccountNo || row.original.bank?.accountNumberLast4)}
          </span>
        ),
      },
      // 28. IFSC Code
      {
        id: 'ifscCode',
        accessorKey: 'ifscCode',
        header: 'IFSC Code',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-slate-600">{row.original.ifscCode || row.original.bank?.ifsc || '—'}</span>
        ),
      },
      // 29. Bank Name
      {
        id: 'bankName',
        accessorKey: 'bankName',
        header: 'Bank Name',
        cell: ({ row }) => (
          <span className="text-xs text-slate-600">{row.original.bankName || row.original.bank?.bankName || '—'}</span>
        ),
      },
      // 30. ESI No (Masked)
      {
        id: 'esiNumber',
        accessorKey: 'esiNumber',
        header: 'ESI No',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-slate-600">
            {maskEsi(row.original.esiNumber || row.original.esiNo)}
          </span>
        ),
      },
      // 31. UAN No (Masked)
      {
        id: 'uan',
        accessorKey: 'uan',
        header: 'UAN No',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-slate-600">
            {maskUan(row.original.uan || row.original.uanNo)}
          </span>
        ),
      },
      // 32. PF No (Masked)
      {
        id: 'pfNo',
        accessorKey: 'pfNo',
        header: 'PF No',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-slate-600">{maskPf(row.original.pfNo)}</span>
        ),
      },
      // 33. Present Address
      {
        id: 'presentAddress',
        accessorKey: 'presentAddress',
        header: 'Present Address',
        cell: ({ row }) => (
          <span className="text-xs text-slate-600 truncate max-w-[200px] inline-block">
            {row.original.presentAddress || row.original.address || '—'}
          </span>
        ),
      },
      // 34. Permanent Address
      {
        id: 'permanentAddress',
        accessorKey: 'permanentAddress',
        header: 'Permanent Address',
        cell: ({ row }) => (
          <span className="text-xs text-slate-600 truncate max-w-[200px] inline-block">
            {row.original.permanentAddress || row.original.address || '—'}
          </span>
        ),
      },
      // 35. Reporting Head
      {
        id: 'reportingHead',
        accessorKey: 'reportingHead',
        header: 'Reporting Head',
        cell: ({ row }) => <span className="text-xs text-slate-600">{row.original.reportingHead || '—'}</span>,
      },
      // 36. Remarks
      {
        id: 'remarks',
        accessorKey: 'remarks',
        header: 'Remarks',
        cell: ({ row }) => (
          <span className="text-xs text-slate-500 italic truncate max-w-[150px] inline-block">
            {row.original.remarks || '—'}
          </span>
        ),
      },
      {
        id: 'pfEsiApplicability',
        header: 'PF / ESI',
        cell: ({ row }) => {
          const comp = clientById.get(row.original.currentClientId);
          const resolved = resolveEmployeeStatutoryApplicability({
            employeePfApplicable: row.original.pfApplicable,
            employeeEsiApplicable: row.original.esiApplicable,
            companyDefaultPfApplicable: comp?.defaultPfApplicable ?? null,
            companyDefaultEsiApplicable: comp?.defaultEsiApplicable ?? null,
          });
          const pill = (lbl: string, val: boolean | null) => (
            <span
              className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                val === null
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : val
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}
            >
              {lbl}: {val === null ? 'Unconf' : val ? 'Yes' : 'No'}
            </span>
          );
          return (
            <div className="flex items-center gap-1 whitespace-nowrap">
              {pill('PF', resolved.pfApplicable)}
              {pill('ESI', resolved.esiApplicable)}
            </div>
          );
        },
      },
      // Actions
      {
        id: 'actions',
        header: '',
        cell: ({ row }) => {
          const emp = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8">
                  <MoreHorizontal className="h-4 w-4" />
                  <span className="sr-only">Actions</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild>
                  <Link href={`/employees/${emp.id}`}>
                    <Eye className="h-4 w-4 mr-2" />
                    View Master Record
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => { setEditingEmployee(emp); setFormOpen(true); }}>
                  <Pencil className="h-4 w-4 mr-2" />
                  Edit Master Record
                </DropdownMenuItem>
                {emp.status === 'active' && (
                  <DropdownMenuItem onClick={() => setTransferEmployee(emp)}>
                    <ArrowLeftRight className="h-4 w-4 mr-2" />
                    Site Transfer
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                {emp.status === 'active' ? (
                  <>
                    <DropdownMenuItem
                      className="text-amber-700 focus:text-amber-700"
                      onClick={() => { setStatusEmployee(emp); setNewStatus('inactive'); }}
                    >
                      Deactivate
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="text-amber-800 focus:text-amber-800"
                      onClick={() => { setStatusEmployee(emp); setNewStatus('resigned'); }}
                    >
                      Mark Resigned
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="text-blue-800 focus:text-blue-800"
                      onClick={() => { setStatusEmployee(emp); setNewStatus('relieved'); }}
                    >
                      Mark Relieved
                    </DropdownMenuItem>
                  </>
                ) : (
                  <DropdownMenuItem
                    className="text-emerald-700 focus:text-emerald-700"
                    onClick={() => { setStatusEmployee(emp); setNewStatus('active'); }}
                  >
                    Reactivate Employee
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [allFilteredSelected, selectedIds, clientById]
  );

  const columnLabels: Record<string, string> = {
    slNo: '1. Sl No',
    employeeCode: '2. Employee ID',
    oldCode: '3. OLD CODE',
    currentClientName: '4. Company Name',
    name: '5. Employee Name',
    gender: '6. Gender',
    dateOfBirth: '7. DOB',
    dateOfJoining: '8. DOJ',
    fatherName: '9. Father Name',
    husbandName: '10. Husband Name',
    designation: '11. Designation',
    department: '12. Department',
    workLocation: '13. Location',
    status: '14. Status',
    actualGrossSalary: '15. Gross Salary / Rate',
    noticeGivenDate: '16. Notice Given Date',
    spotResignationDate: '17. Spot Resignation Date',
    relievingDate: '18. Relieving Date',
    yearAndMonthCompleted: '19. Tenure Completed',
    reasonForLeaving: '20. Reason For Leaving',
    qualification: '21. Qualification',
    mobile: '22. Mobile',
    email: '23. Email',
    pan: '24. PAN No',
    aadharCard: '25. AADHAR CARD',
    bloodGroup: '26. Blood Group',
    bankAccountNo: '27. Bank Account No',
    ifscCode: '28. IFSC Code',
    bankName: '29. Bank Name',
    esiNumber: '30. ESI No',
    uan: '31. UAN No',
    pfNo: '32. PF No',
    pfEsiApplicability: 'PF / ESI Applicability',
    presentAddress: '33. Present Address',
    permanentAddress: '34. Permanent Address',
    reportingHead: '35. Reporting Head',
    remarks: '36. Remarks',
  };

  const handleToggleAllColumns = (val: boolean) => {
    const next: VisibilityState = {};
    for (const key of Object.keys(columnLabels)) {
      next[key] = val;
    }
    next.actions = true;
    setColumnVisibility(next);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Employee Master Management"
        description="Complete 36-field employee repository across all client deployments"
        icon={Users}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              onClick={handleExport}
              className="h-9 px-4 text-xs font-medium rounded-lg"
              style={{ borderColor: '#E4E7EC', color: '#253247' }}
              title="Export all 36 fields to Excel"
            >
              <Download className="h-3.5 w-3.5 mr-1.5" />
              Export (36 Fields)
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setImportOpen(true)}
              className="h-9 px-4 text-xs font-medium rounded-lg"
              style={{ borderColor: '#E4E7EC', color: '#253247' }}
            >
              <Upload className="h-3.5 w-3.5 mr-1.5" />
              Import Excel
            </Button>
            <Button
              onClick={() => {
                setEditingEmployee(null);
                setFormOpen(true);
              }}
              className="h-9 px-4 text-xs font-semibold rounded-lg shadow-sm"
              style={{ background: '#14263F', color: '#FFFFFF' }}
            >
              <Plus className="h-4 w-4 mr-1.5" />
              Add Employee
            </Button>
          </div>
        }
      />

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Employee data could not be loaded: {error}
        </div>
      )}

      {/* Filter and Control Toolbar */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="flex flex-col sm:flex-row gap-3 flex-1 flex-wrap">
          <Input
            placeholder="Search by ID, Name, OLD CODE, Mobile, PAN, Aadhaar…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="sm:max-w-xs h-9 text-xs rounded-lg border"
            style={{ borderColor: '#E4E7EC' }}
          />

          <Select value={clientFilter} onValueChange={setClientFilter}>
            <SelectTrigger className="sm:w-56 h-9 text-xs rounded-lg border" style={{ borderColor: '#E4E7EC' }}>
              <SelectValue placeholder="Company / Client" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">All Client Companies</SelectItem>
              {clients.map((c) => (
                <SelectItem key={c.id} value={c.id} className="text-xs">
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={statusFilter}
            onValueChange={(v) => setStatusFilter(v as typeof statusFilter)}
          >
            <SelectTrigger className="sm:w-36 h-9 text-xs rounded-lg border" style={{ borderColor: '#E4E7EC' }}>
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">All Statuses</SelectItem>
              <SelectItem value="active" className="text-xs">Active</SelectItem>
              <SelectItem value="inactive" className="text-xs">Inactive</SelectItem>
              <SelectItem value="resigned" className="text-xs">Resigned</SelectItem>
              <SelectItem value="relieved" className="text-xs">Relieved</SelectItem>
            </SelectContent>
          </Select>

          <Select value={departmentFilter} onValueChange={setDepartmentFilter}>
            <SelectTrigger className="sm:w-44 h-9 text-xs rounded-lg border" style={{ borderColor: '#E4E7EC' }}>
              <SelectValue placeholder="Department" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">All Departments</SelectItem>
              {departments.map((d) => (
                <SelectItem key={d} value={d} className="text-xs">{d}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Column Visibility Controls */}
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="h-9 text-xs gap-1.5 shrink-0 rounded-lg border"
              style={{ borderColor: '#E4E7EC', color: '#253247' }}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Columns (36)
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 p-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <span className="text-xs font-semibold text-slate-800">Toggle Column Visibility</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleAllColumns(true)}
                  className="text-[11px] text-blue-600 hover:underline"
                >
                  All
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => setColumnVisibility(DEFAULT_VISIBLE_COLUMNS)}
                  className="text-[11px] text-slate-500 hover:underline"
                >
                  Default
                </button>
              </div>
            </div>
            <div className="max-h-72 overflow-y-auto space-y-1.5 py-2">
              {Object.entries(columnLabels).map(([colId, colLabel]) => {
                const isChecked = columnVisibility[colId] !== false;
                return (
                  <label
                    key={colId}
                    className="flex items-center gap-2 px-1.5 py-1 rounded hover:bg-slate-50 cursor-pointer text-xs text-slate-700"
                  >
                    <Checkbox
                      checked={isChecked}
                      onCheckedChange={(checked) => {
                        setColumnVisibility((prev) => ({
                          ...prev,
                          [colId]: Boolean(checked),
                        }));
                      }}
                    />
                    <span>{colLabel}</span>
                  </label>
                );
              })}
            </div>
          </PopoverContent>
        </Popover>
      </div>

      {selectedEmployees.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
          <span className="font-medium text-slate-800">
            <strong>{selectedEmployees.length}</strong> employee(s) selected
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setSelectedIds(new Set())}>
              Clear Selection
            </Button>
            <Button
              size="sm"
              className="h-8 text-xs"
              style={{ background: '#14263F', color: '#FFFFFF' }}
              onClick={() => setBulkAppOpen(true)}
            >
              Bulk Update PF / ESI Applicability
            </Button>
          </div>
        </div>
      )}

      {/* Table view */}
      {!loading && filtered.length === 0 && !search && clientFilter === 'all' && statusFilter === 'all' ? (
        <EmptyState
          icon={Users}
          title="No employees recorded"
          description="Add your first employee master record or bulk import via Excel."
          action={
            <Button
              onClick={() => {
                setEditingEmployee(null);
                setFormOpen(true);
              }}
              className="h-9 px-4 text-xs font-semibold rounded-lg shadow-sm"
              style={{ background: '#14263F', color: '#FFFFFF' }}
            >
              <Plus className="h-4 w-4 mr-1.5" />
              Add Employee
            </Button>
          }
        />
      ) : (
        <DataTable
          columns={columns}
          data={filtered}
          loading={loading}
          columnVisibility={columnVisibility}
          onColumnVisibilityChange={setColumnVisibility}
          emptyMessage={
            search ? `No employees match "${search}"` : 'No employees found matching the filters.'
          }
          hasMore={hasMore}
          onLoadMore={loadMore}
        />
      )}

      {/* Dialogs */}
      {formOpen && (
        <EmployeeFormDialog
          open={formOpen}
          onOpenChange={setFormOpen}
          employee={editingEmployee}
          clients={clients}
          defaultClientId={clientFilter !== 'all' ? clientFilter : undefined}
          onSaved={(savedEmp, isEdit) => {
            if (!isEdit && savedEmp) {
              if (clientFilter !== 'all' && savedEmp.current_client_id && clientFilter !== savedEmp.current_client_id) {
                setClientFilter(savedEmp.current_client_id);
              }
              if (statusFilter !== 'all' && savedEmp.status && statusFilter !== savedEmp.status) {
                setStatusFilter('all');
              }
            }
            refresh();
          }}
        />
      )}

      {Boolean(transferEmployee) && (
        <TransferDialog
          open={Boolean(transferEmployee)}
          onOpenChange={(open) => {
            if (!open) setTransferEmployee(null);
          }}
          employee={transferEmployee}
          clients={clients}
          onSaved={refresh}
        />
      )}

      {Boolean(statusEmployee) && (
        <EmployeeStatusDialog
          open={Boolean(statusEmployee)}
          onOpenChange={(open) => {
            if (!open) setStatusEmployee(null);
          }}
          employee={statusEmployee}
          newStatus={newStatus}
          onSaved={refresh}
        />
      )}

      {importOpen && (
        <ImportDialog
          open={importOpen}
          onOpenChange={setImportOpen}
          clients={clients}
          defaultClientId={clientFilter !== 'all' ? clientFilter : undefined}
          onImported={refresh}
        />
      )}

      {bulkAppOpen && (
        <BulkApplicabilityModal
          open={bulkAppOpen}
          onOpenChange={setBulkAppOpen}
          selectedEmployees={selectedEmployees}
          clients={clients}
          expectedClientId={clientFilter}
          onSaved={() => {
            setSelectedIds(new Set());
            refresh();
          }}
        />
      )}
    </div>
  );
}
