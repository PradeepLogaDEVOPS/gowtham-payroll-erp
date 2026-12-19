'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import { type ColumnDef } from '@tanstack/react-table';
import { useClients } from '@/lib/hooks/useClients';
import type { ClientCompany } from '@/lib/types/domain';
import dynamic from 'next/dynamic';
import { DataTable } from '@/components/shared/DataTable';

const ClientFormDialog = dynamic(
  () => import('@/components/clients/ClientFormDialog').then((mod) => mod.ClientFormDialog),
  { ssr: false }
);
const ClientStatusDialog = dynamic(
  () => import('@/components/clients/ClientStatusDialog').then((mod) => mod.ClientStatusDialog),
  { ssr: false }
);
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
import {
  Plus,
  MoreHorizontal,
  Pencil,
  Eye,
  ToggleLeft,
  ToggleRight,
  Building2,
} from 'lucide-react';
import { formatDate } from '@/lib/utils';
import { compareClientCodes } from '@/lib/utils/clientSorting';
import { EmptyState } from '@/components/shared/EmptyState';

export default function ClientsPage() {
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<ClientCompany | null>(null);
  const [statusDialogClient, setStatusDialogClient] = useState<ClientCompany | null>(null);
  const [targetStatus, setTargetStatus] = useState<'active' | 'inactive'>('inactive');

  const { clients, loading, error, hasMore, loadMore, refresh } = useClients({
    status: statusFilter,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = !q
      ? [...clients]
      : clients.filter(
          (c) =>
            c.name?.toLowerCase().includes(q) ||
            c.code?.toLowerCase().includes(q) ||
            c.contactPerson?.toLowerCase().includes(q)
        );
    return list.sort((a, b) => compareClientCodes(a.code, b.code));
  }, [clients, search]);

  function openEdit(client: ClientCompany) {
    setEditingClient(client);
    setFormOpen(true);
  }

  function openStatusChange(client: ClientCompany, to: 'active' | 'inactive') {
    setStatusDialogClient(client);
    setTargetStatus(to);
  }

  const columns: ColumnDef<ClientCompany>[] = useMemo(
    () => [
      {
        accessorKey: 'code',
        header: 'Code',
        sortingFn: (rowA, rowB) => compareClientCodes(rowA.original.code, rowB.original.code),
        cell: ({ row }) => (
          <span className="font-mono text-xs bg-slate-100 px-2 py-0.5 rounded">
            {row.original.code}
          </span>
        ),
      },
      {
        accessorKey: 'name',
        header: 'Company Name',
        cell: ({ row }) => (
          <Link
            href={`/clients/${row.original.id}`}
            className="font-semibold hover:underline transition-colors"
            style={{ color: '#14263F' }}
          >
            {row.original.name}
          </Link>
        ),
      },
      {
        accessorKey: 'contactPerson',
        header: 'Contact Person',
      },
      {
        accessorKey: 'phone',
        header: 'Phone',
        cell: ({ row }) => (
          <span style={{ color: '#758196' }}>{row.original.phone}</span>
        ),
      },
      {
        accessorKey: 'activeEmployeeCount',
        header: 'Active Employees',
        cell: ({ row }) => (
          <span className="font-bold" style={{ color: '#14263F' }}>
            {row.original.activeEmployeeCount ?? 0}
          </span>
        ),
      },
      {
        accessorKey: 'contractStartDate',
        header: 'Contract Start',
        cell: ({ row }) => (
          <span className="text-sm" style={{ color: '#758196' }}>
            {row.original.contractStartDate
              ? new Date(row.original.contractStartDate).toLocaleDateString('en-IN')
              : '—'}
          </span>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${
              row.original.status === 'active'
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : 'bg-slate-50 text-slate-500 border border-slate-200'
            }`}
          >
            {row.original.status === 'active' ? 'Active' : 'Inactive'}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '',
        cell: ({ row }) => {
          const client = row.original;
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
                  <Link href={`/clients/${client.id}`}>
                    <Eye className="h-4 w-4 mr-2" />
                    View
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => openEdit(client)}>
                  <Pencil className="h-4 w-4 mr-2" />
                  Edit
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {client.status === 'active' ? (
                  <DropdownMenuItem
                    className="text-red-600 focus:text-red-600"
                    onClick={() => openStatusChange(client, 'inactive')}
                  >
                    <ToggleLeft className="h-4 w-4 mr-2" />
                    Deactivate
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem
                    className="text-emerald-700 focus:text-emerald-700"
                    onClick={() => openStatusChange(client, 'active')}
                  >
                    <ToggleRight className="h-4 w-4 mr-2" />
                    Reactivate
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    []
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Client Companies"
        description={`Manage your ${clients.length > 0 ? clients.length + '+' : ''} client companies`}
        icon={Building2}
        actions={
          <Button
            onClick={() => {
              setEditingClient(null);
              setFormOpen(true);
            }}
            className="h-9 px-4 text-sm font-semibold rounded-lg shadow-sm"
            style={{ background: '#14263F', color: '#FFFFFF' }}
          >
            <Plus className="h-4 w-4 mr-1.5" />
            Add Client
          </Button>
        }
      />

      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Client data could not be loaded: {error}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <Input
          placeholder="Search by name, code or contact…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="sm:max-w-xs h-9 rounded-lg border text-sm"
          style={{ borderColor: '#E4E7EC' }}
        />
        <Select
          value={statusFilter}
          onValueChange={(v) => setStatusFilter(v as typeof statusFilter)}
        >
          <SelectTrigger className="sm:w-36 h-9 rounded-lg border text-sm" style={{ borderColor: '#E4E7EC' }}>
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="inactive">Inactive</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Table */}
      {!loading && !error && filtered.length === 0 && !search ? (
        <EmptyState
          icon={Building2}
          title="No client companies yet"
          description="Add your first client company to get started."
          action={
            <Button
              onClick={() => {
                setEditingClient(null);
                setFormOpen(true);
              }}
              className="h-9 px-4 text-sm font-semibold rounded-lg shadow-sm"
              style={{ background: '#14263F', color: '#FFFFFF' }}
            >
              <Plus className="h-4 w-4 mr-1.5" />
              Add Client
            </Button>
          }
        />
      ) : (
        <DataTable
          columns={columns}
          data={filtered}
          loading={loading}
          emptyMessage={search ? `No clients match "${search}"` : 'No clients found.'}
          hasMore={hasMore}
          onLoadMore={loadMore}
        />
      )}

      {formOpen && (
        <ClientFormDialog
          open={formOpen}
          onOpenChange={setFormOpen}
          client={editingClient}
          onSaved={refresh}
        />
      )}

      {Boolean(statusDialogClient) && (
        <ClientStatusDialog
          open={Boolean(statusDialogClient)}
          onOpenChange={(open) => {
            if (!open) setStatusDialogClient(null);
          }}
          client={statusDialogClient}
          targetStatus={targetStatus}
          onSaved={refresh}
        />
      )}
    </div>
  );
}
