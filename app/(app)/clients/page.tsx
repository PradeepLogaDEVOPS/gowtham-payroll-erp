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
import { EmptyState } from '@/components/shared/EmptyState';

export default function ClientsPage() {
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<ClientCompany | null>(null);
  const [statusDialogClient, setStatusDialogClient] = useState<ClientCompany | null>(null);
  const [targetStatus, setTargetStatus] = useState<'active' | 'inactive'>('inactive');

  const { clients, loading, hasMore, loadMore, refresh } = useClients({
    status: statusFilter,
  });

  const filtered = useMemo(() => {
    if (!search.trim()) return clients;
    const q = search.toLowerCase();
    return clients.filter(
      (c) =>
        c.name?.toLowerCase().includes(q) ||
        c.code?.toLowerCase().includes(q) ||
        c.contactPerson?.toLowerCase().includes(q)
    );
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
            className="font-medium text-slate-900 hover:text-blue-700 hover:underline transition-colors"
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
          <span className="text-slate-600">{row.original.phone}</span>
        ),
      },
      {
        accessorKey: 'activeEmployeeCount',
        header: 'Active Employees',
        cell: ({ row }) => (
          <span className="font-semibold text-slate-900">
            {row.original.activeEmployeeCount ?? 0}
          </span>
        ),
      },
      {
        accessorKey: 'contractStartDate',
        header: 'Contract Start',
        cell: ({ row }) => (
          <span className="text-slate-500 text-sm">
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
          <Badge variant={row.original.status === 'active' ? 'success' : 'secondary'}>
            {row.original.status === 'active' ? 'Active' : 'Inactive'}
          </Badge>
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
        actions={
          <Button
            onClick={() => {
              setEditingClient(null);
              setFormOpen(true);
            }}
            className="bg-slate-900 hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            Add Client
          </Button>
        }
      />

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <Input
          placeholder="Search by name, code or contact…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="sm:max-w-xs"
        />
        <Select
          value={statusFilter}
          onValueChange={(v) => setStatusFilter(v as typeof statusFilter)}
        >
          <SelectTrigger className="sm:w-36">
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
      {!loading && filtered.length === 0 && !search ? (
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
              className="bg-slate-900 hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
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
