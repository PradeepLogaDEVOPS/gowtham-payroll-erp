'use client';

import React, { useState, useMemo } from 'react';
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Search,
  MoreVertical,
  Eye,
  Edit,
  TrendingUp,
  History,
  CheckCircle,
  XCircle,
  PlayCircle,
  PauseCircle,
  Clock,
  Trash2,
  Send,
  Building2,
  FileSpreadsheet,
} from 'lucide-react';
import { formatINR } from '@/lib/salary/calculations';
import type {
  SalaryStructureRecord,
  SalaryStructureStatus,
  SalaryType,
  UserRole,
} from '@/lib/types/domain';
import { canApproveSalaryStructure, canManageSalaryStructure } from '@/lib/auth/roles';

interface SalaryStructureTableProps {
  structures: SalaryStructureRecord[];
  onView: (structure: SalaryStructureRecord) => void;
  onEdit: (structure: SalaryStructureRecord) => void;
  onRevise: (structure: SalaryStructureRecord) => void;
  onSubmitForApproval: (structureId: string) => void;
  onApprove: (structureId: string) => void;
  onReject?: (structureId: string, reason: string) => void;
  onActivate?: (structureId: string) => void;
  onDeactivate?: (structureId: string) => void;
  onViewHistory: (employeeId: string) => void;
  onDelete: (structureId: string) => void;
  userRole?: UserRole;
  selectedCompanyId?: string;
}

export function SalaryStructureTable({
  structures,
  onView,
  onEdit,
  onRevise,
  onSubmitForApproval,
  onApprove,
  onReject,
  onActivate,
  onDeactivate,
  onViewHistory,
  onDelete,
  userRole = 'superAdmin',
  selectedCompanyId,
}: SalaryStructureTableProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [salaryTypeFilter, setSalaryTypeFilter] = useState<string>('all');

  // Pagination state for 3,000+ salary structures
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Reject dialog state
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const filtered = useMemo(() => {
    return structures.filter((s) => {
      // Company filter
      if (selectedCompanyId && selectedCompanyId !== 'all' && s.companyId !== selectedCompanyId) {
        return false;
      }
      // Status filter
      if (statusFilter !== 'all' && s.status !== statusFilter) {
        return false;
      }
      // Salary type filter
      if (salaryTypeFilter !== 'all' && s.salaryType !== salaryTypeFilter) {
        return false;
      }
      // Search
      if (search.trim()) {
        const q = search.toLowerCase();
        const matchName = s.employeeName?.toLowerCase().includes(q);
        const matchCode = s.employeeCode?.toLowerCase().includes(q);
        const matchComp = s.companyName?.toLowerCase().includes(q);
        const matchDept = s.department?.toLowerCase().includes(q);
        const matchDesig = s.designation?.toLowerCase().includes(q);
        if (!matchName && !matchCode && !matchComp && !matchDept && !matchDesig) {
          return false;
        }
      }
      return true;
    });
  }, [structures, selectedCompanyId, statusFilter, salaryTypeFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginated = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, currentPage, pageSize]);

  React.useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, salaryTypeFilter, selectedCompanyId]);

  const getStatusBadge = (status: SalaryStructureStatus) => {
    switch (status) {
      case 'active':
        return (
          <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-300">
            Active
          </Badge>
        );
      case 'pending_approval':
        return (
          <Badge className="bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300 border-purple-300">
            Pending Approval
          </Badge>
        );
      case 'draft':
        return (
          <Badge variant="outline" className="text-muted-foreground">
            Draft
          </Badge>
        );
      case 'superseded':
        return (
          <Badge variant="secondary" className="text-amber-800 bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300">
            Superseded
          </Badge>
        );
      case 'rejected':
        return (
          <Badge variant="destructive" className="bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-300">
            Rejected
          </Badge>
        );
      case 'inactive':
        return (
          <Badge variant="outline" className="text-muted-foreground border-dashed">
            Inactive
          </Badge>
        );
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  return (
    <div className="space-y-3">
      {/* Search & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4" style={{ color: '#758196' }} />
          <Input
            placeholder="Search by Employee, Code, Dept..."
            className="pl-8 h-9 text-xs rounded-lg border"
            style={{ borderColor: '#E4E7EC' }}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Status filter tabs */}
          <div className="flex items-center gap-1 bg-white border p-1 rounded-xl text-xs" style={{ borderColor: '#E4E7EC' }}>
            {['all', 'active', 'pending_approval', 'draft', 'rejected', 'inactive', 'superseded'].map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                  statusFilter === st
                    ? 'text-white shadow-sm font-semibold'
                    : 'hover:bg-[#F5F7FA]'
                }`}
                style={statusFilter === st ? { background: '#14263F' } : { color: '#758196' }}
              >
                {st === 'all'
                  ? 'All'
                  : st === 'pending_approval'
                  ? 'Pending'
                  : st.charAt(0).toUpperCase() + st.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="border rounded-xl overflow-hidden bg-white shadow-sm" style={{ borderColor: '#E4E7EC', boxShadow: '0 1px 3px rgba(20,38,63,0.08)' }}>
        <Table className="text-xs">
          <TableHeader>
            <TableRow className="border-b" style={{ background: '#F5F7FA', borderColor: '#E4E7EC' }}>
              <TableHead className="w-12 text-xs font-semibold uppercase tracking-wide" style={{ color: '#758196' }}>#</TableHead>
              <TableHead className="text-xs font-semibold uppercase tracking-wide" style={{ color: '#758196' }}>Employee</TableHead>
              <TableHead className="text-xs font-semibold uppercase tracking-wide" style={{ color: '#758196' }}>Company</TableHead>
              <TableHead className="text-xs font-semibold uppercase tracking-wide" style={{ color: '#758196' }}>Designation & Dept</TableHead>
              <TableHead className="text-xs font-semibold uppercase tracking-wide" style={{ color: '#758196' }}>Salary Type</TableHead>
              <TableHead className="text-right text-xs font-semibold uppercase tracking-wide" style={{ color: '#758196' }}>Gross Salary</TableHead>
              <TableHead className="text-right text-xs font-semibold uppercase tracking-wide" style={{ color: '#758196' }}>Deductions</TableHead>
              <TableHead className="text-right text-xs font-semibold uppercase tracking-wide" style={{ color: '#758196' }}>Est. Net</TableHead>
              <TableHead className="text-right text-xs font-semibold uppercase tracking-wide" style={{ color: '#758196' }}>Employer CTC</TableHead>
              <TableHead className="text-center text-xs font-semibold uppercase tracking-wide" style={{ color: '#758196' }}>Status</TableHead>
              <TableHead className="text-center text-xs font-semibold uppercase tracking-wide" style={{ color: '#758196' }}>Effective</TableHead>
              <TableHead className="text-right w-12 text-xs font-semibold uppercase tracking-wide" style={{ color: '#758196' }}>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {paginated.length === 0 ? (
              <TableRow>
                <TableCell colSpan={12} className="text-center py-8 text-muted-foreground">
                  No salary structures match the selected criteria.
                </TableCell>
              </TableRow>
            ) : (
              paginated.map((s, idx) => (
                <TableRow key={s.id} className="hover:bg-[#F5F7FA] transition-colors border-b last:border-0" style={{ borderColor: '#E4E7EC' }}>
                  <TableCell className="font-mono text-muted-foreground">
                    {(currentPage - 1) * pageSize + idx + 1}
                  </TableCell>
                  <TableCell>
                    <div className="font-semibold text-foreground">{s.employeeName}</div>
                    <div className="font-mono text-[11px] text-muted-foreground">
                      {s.employeeCode} {s.version > 1 && `• v${s.version}`}
                    </div>
                  </TableCell>
                  <TableCell className="max-w-[140px] truncate" title={s.companyName}>
                    {s.companyName}
                  </TableCell>
                  <TableCell>
                    <div>{s.designation}</div>
                    <div className="text-[11px] text-muted-foreground">{s.department}</div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className="text-[10px] uppercase font-normal">
                      {s.salaryType.replace('_', ' ')}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right font-semibold text-blue-700 dark:text-blue-300">
                    {formatINR(s.grossSalary)}
                  </TableCell>
                  <TableCell className="text-right text-rose-600 dark:text-rose-400">
                    -{formatINR(s.totalDeductions)}
                  </TableCell>
                  <TableCell className="text-right font-bold text-emerald-700 dark:text-emerald-300">
                    {formatINR(s.estimatedNetSalary)}
                  </TableCell>
                  <TableCell className="text-right font-semibold text-purple-700 dark:text-purple-300">
                    {formatINR(s.employerCost)}
                  </TableCell>
                  <TableCell className="text-center">{getStatusBadge(s.status)}</TableCell>
                  <TableCell className="text-center text-[11px] text-muted-foreground">
                    {s.effectiveFrom}
                  </TableCell>
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-7 w-7">
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="text-xs">
                        <DropdownMenuLabel>Actions</DropdownMenuLabel>
                        <DropdownMenuItem onClick={() => onView(s)} className="gap-2">
                          <Eye className="h-3.5 w-3.5" /> View Breakdown
                        </DropdownMenuItem>

                        {/* Revise if active */}
                        {s.status === 'active' && canManageSalaryStructure(userRole) && (
                          <DropdownMenuItem onClick={() => onRevise(s)} className="gap-2 text-primary font-medium">
                            <TrendingUp className="h-3.5 w-3.5" /> Revise Salary Structure
                          </DropdownMenuItem>
                        )}

                        {/* Edit if draft or pending */}
                        {(s.status === 'draft' || s.status === 'pending_approval') && (
                          <DropdownMenuItem onClick={() => onEdit(s)} className="gap-2">
                            <Edit className="h-3.5 w-3.5" /> Edit Components
                          </DropdownMenuItem>
                        )}

                        {/* Submit for approval if draft */}
                        {s.status === 'draft' && (
                          <DropdownMenuItem
                            onClick={() => onSubmitForApproval(s.id)}
                            className="gap-2 text-purple-600"
                          >
                            <Send className="h-3.5 w-3.5" /> Submit for Approval
                          </DropdownMenuItem>
                        )}

                        {/* Approve & activate if pending */}
                        {s.status === 'pending_approval' && canApproveSalaryStructure(userRole) && (
                          <>
                            <DropdownMenuItem
                              onClick={() => onApprove(s.id)}
                              className="gap-2 text-emerald-600 font-semibold"
                            >
                              <CheckCircle className="h-3.5 w-3.5" /> Approve & Activate
                            </DropdownMenuItem>
                            {onReject && (
                              <DropdownMenuItem
                                onClick={() => {
                                  setRejectTargetId(s.id);
                                  setRejectReason('');
                                  setRejectDialogOpen(true);
                                }}
                                className="gap-2 text-rose-600 font-medium"
                              >
                                <XCircle className="h-3.5 w-3.5" /> Reject Structure
                              </DropdownMenuItem>
                            )}
                          </>
                        )}

                        {/* Activate directly if inactive */}
                        {s.status === 'inactive' && onActivate && canApproveSalaryStructure(userRole) && (
                          <DropdownMenuItem
                            onClick={() => onActivate(s.id)}
                            className="gap-2 text-emerald-600 font-medium"
                          >
                            <PlayCircle className="h-3.5 w-3.5" /> Activate Structure
                          </DropdownMenuItem>
                        )}

                        {/* Deactivate if active */}
                        {s.status === 'active' && onDeactivate && canManageSalaryStructure(userRole) && (
                          <DropdownMenuItem
                            onClick={() => onDeactivate(s.id)}
                            className="gap-2 text-amber-600 font-medium"
                          >
                            <PauseCircle className="h-3.5 w-3.5" /> Deactivate Structure
                          </DropdownMenuItem>
                        )}

                        <DropdownMenuItem onClick={() => onViewHistory(s.employeeId)} className="gap-2">
                          <History className="h-3.5 w-3.5" /> Revision History
                        </DropdownMenuItem>

                        <DropdownMenuSeparator />

                        {/* Delete draft */}
                        {s.status === 'draft' && (
                          <DropdownMenuItem
                            onClick={() => onDelete(s.id)}
                            className="gap-2 text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Delete Draft
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground px-1 pt-1">
        <div className="flex items-center gap-3">
          <span>
            Showing {filtered.length > 0 ? (currentPage - 1) * pageSize + 1 : 0}-
            {Math.min(currentPage * pageSize, filtered.length)} of {filtered.length}
            {filtered.length !== structures.length && ` (filtered from ${structures.length})`}
          </span>
          <div className="flex items-center gap-1.5">
            <span>Rows:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="h-7 text-xs rounded border bg-background px-1.5"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={250}>250</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span>
            Total Gross:{' '}
            <strong className="text-foreground">
              {formatINR(filtered.reduce((acc, curr) => acc + (curr.grossSalary || 0), 0))}
            </strong>
          </span>

          {totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
                className="h-7 text-xs px-2.5"
              >
                Prev
              </Button>
              <span className="text-[11px]">
                {currentPage} / {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages}
                className="h-7 text-xs px-2.5"
              >
                Next
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Reject Confirmation Dialog */}
      <Dialog open={rejectDialogOpen} onOpenChange={setRejectDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base text-rose-600 flex items-center gap-2">
              <XCircle className="h-5 w-5" /> Reject Salary Structure
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <p className="text-muted-foreground">
              Please enter the reason for rejecting this salary structure. The reason will be recorded in the audit history.
            </p>
            <Input
              placeholder="e.g. Incorrect Basic salary or missing statutory document..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="text-xs"
            />
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setRejectDialogOpen(false);
                setRejectTargetId(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={!rejectReason.trim()}
              onClick={() => {
                if (rejectTargetId && rejectReason.trim() && onReject) {
                  onReject(rejectTargetId, rejectReason.trim());
                  setRejectDialogOpen(false);
                  setRejectTargetId(null);
                }
              }}
            >
              Confirm Rejection
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
