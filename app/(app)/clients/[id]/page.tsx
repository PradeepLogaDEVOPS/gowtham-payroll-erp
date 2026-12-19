'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { type ColumnDef } from '@tanstack/react-table';
import type { ClientCompany, Employee, PayrollRun } from '@/lib/types/domain';
import { ClientFormDialog } from '@/components/clients/ClientFormDialog';
import { ClientStatusDialog } from '@/components/clients/ClientStatusDialog';
import dynamic from 'next/dynamic';

const EmployeeFormDialog = dynamic(
  () => import('@/components/employees/EmployeeFormDialog').then((mod) => mod.EmployeeFormDialog),
  { ssr: false }
);
import { DataTable } from '@/components/shared/DataTable';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  ArrowLeft,
  Pencil,
  ToggleLeft,
  ToggleRight,
  Building2,
  Users,
  Phone,
  Mail,
  MapPin,
  Calendar,
  CreditCard,
  Plus,
} from 'lucide-react';
import { formatDate, formatCurrency } from '@/lib/utils';

function InfoRow({ label, value }: { label: string; value?: string | number | null }) {
  return (
    <div className="grid grid-cols-2 gap-2 py-2 border-b border-slate-100 last:border-0">
      <span className="text-sm text-slate-500">{label}</span>
      <span className="text-sm text-slate-900 font-medium">{value ?? '—'}</span>
    </div>
  );
}

export default function ClientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [client, setClient] = useState<ClientCompany | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [payrollRuns, setPayrollRuns] = useState<PayrollRun[]>([]);
  const [loadingClient, setLoadingClient] = useState(true);
  const [loadingEmployees, setLoadingEmployees] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [employeeFormOpen, setEmployeeFormOpen] = useState(false);
  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [targetStatus, setTargetStatus] = useState<'active' | 'inactive'>('inactive');

  async function loadClient(signal?: AbortSignal) {
    setLoadingClient(true);
    try {
      const res = await fetch(`/api/v1/clients?id=${encodeURIComponent(id)}`, { signal });
      if (res.ok && !signal?.aborted) {
        const json = await res.json();
        const found = json.client || json.clients?.find((c: any) => c.id === id);
        if (found && !signal?.aborted) {
          setClient({
            id: found.id,
            name: found.name,
            code: found.code,
            companyCode: found.code,
            contactPerson: found.contact_person || found.contactPerson,
            phone: found.phone,
            email: found.email,
            address: found.address,
            gstin: found.gstin,
            contractStartDate: found.contract_start_date || found.contractStartDate,
            contractEndDate: found.contract_end_date || found.contractEndDate,
            billingDetails: found.billing_details || found.billingDetails,
            activeEmployeeCount: found.active_employee_count ?? found.activeEmployeeCount ?? 0,
            totalEmployeeCount: found.employee_count ?? found.totalEmployeeCount ?? 0,
            status: found.status,
            createdAt: found.created_at || found.createdAt,
            updatedAt: found.updated_at || found.updatedAt,
          } as unknown as ClientCompany);
          return;
        }
      }
      if (!signal?.aborted) {
        router.replace('/clients');
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError' && !signal?.aborted) {
        router.replace('/clients');
      }
    } finally {
      if (!signal?.aborted) {
        setLoadingClient(false);
      }
    }
  }

  async function loadEmployees(signal?: AbortSignal) {
    setLoadingEmployees(true);
    try {
      const res = await fetch(`/api/v1/employees?clientId=${encodeURIComponent(id)}&status=all&limit=200`, { signal });
      if (res.ok && !signal?.aborted) {
        const json = await res.json();
        if (json.ok && Array.isArray(json.employees) && !signal?.aborted) {
          setEmployees(
            json.employees.map((r: any) => ({
              id: r.id,
              employeeCode: r.employee_code || r.employeeCode,
              name: r.name,
              designation: r.designation,
              department: r.department,
              workLocation: r.work_location || r.workLocation,
              mobile: r.mobile,
              status: r.status,
              currentClientId: r.current_client_id || r.currentClientId,
              dateOfJoining: r.date_of_joining || r.dateOfJoining,
            } as unknown as Employee))
          );
          return;
        }
      }
      if (!signal?.aborted) {
        setEmployees([]);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError' && !signal?.aborted) {
        setEmployees([]);
      }
    } finally {
      if (!signal?.aborted) {
        setLoadingEmployees(false);
      }
    }
  }

  async function loadPayroll(signal?: AbortSignal) {
    try {
      const res = await fetch(`/api/v1/payroll/runs?clientId=${encodeURIComponent(id)}`, { signal });
      const json = await res.json().catch(() => null);
      if (signal?.aborted) return;
      if (!res.ok || !json?.ok || !Array.isArray(json.runs)) {
        throw new Error(json?.error || `Unable to load payroll history (${res.status})`);
      }

      if (!signal?.aborted) {
        setPayrollRuns(
          json.runs.slice(0, 12).map((r: any) => ({
            id: r.id,
            payrollPeriod: r.payroll_period,
            clientId: r.client_id,
            status: r.status,
            totalGross: r.total_gross_paise || 0,
            totalNetPayable: r.total_net_payable_paise || 0,
            employeeCount: r.employee_count || 0,
            createdAt: r.created_at,
          } as unknown as PayrollRun))
        );
      }
    } catch (error: any) {
      if (error?.name !== 'AbortError' && !signal?.aborted) {
        console.error('Unable to load client payroll history:', error);
        setPayrollRuns([]);
      }
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    loadClient(controller.signal);
    loadEmployees(controller.signal);
    loadPayroll(controller.signal);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const employeeColumns: ColumnDef<Employee>[] = [
    {
      accessorKey: 'employeeCode',
      header: 'Code',
      cell: ({ row }) => (
        <span className="font-mono text-xs bg-slate-100 px-2 py-0.5 rounded">
          {row.original.employeeCode}
        </span>
      ),
    },
    {
      accessorKey: 'name',
      header: 'Name',
      cell: ({ row }) => (
        <Link
          href={`/employees/${row.original.id}`}
          className="font-medium text-slate-900 hover:text-blue-700 hover:underline"
        >
          {row.original.name}
        </Link>
      ),
    },
    {
      accessorKey: 'designation',
      header: 'Designation',
    },
    {
      accessorKey: 'department',
      header: 'Department',
    },
    {
      accessorKey: 'workLocation',
      header: 'Work Location',
      cell: ({ row }) => <span className="text-slate-500">{row.original.workLocation || '—'}</span>,
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => (
        <Badge variant={row.original.status === 'active' ? 'success' : 'secondary'}>
          {row.original.status}
        </Badge>
      ),
    },
  ];

  const payrollColumns: ColumnDef<PayrollRun>[] = [
    {
      accessorKey: 'payrollPeriod',
      header: 'Period',
      cell: ({ row }) => <span className="font-medium">{row.original.payrollPeriod}</span>,
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => <Badge variant="secondary">{row.original.status}</Badge>,
    },
    {
      accessorKey: 'employeeCount',
      header: 'Employees',
    },
    {
      accessorKey: 'totalGross',
      header: 'Gross',
      cell: ({ row }) => formatCurrency(row.original.totalGross),
    },
    {
      accessorKey: 'totalNetPayable',
      header: 'Net Payable',
      cell: ({ row }) => (
        <span className="font-semibold text-emerald-800">
          {formatCurrency(row.original.totalNetPayable)}
        </span>
      ),
    },
  ];

  if (loadingClient) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (!client) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => router.back()}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900">{client.name}</h1>
              <Badge variant={client.status === 'active' ? 'success' : 'secondary'}>
                {client.status}
              </Badge>
              <span className="font-mono text-xs bg-slate-100 px-2 py-0.5 rounded text-slate-600">
                {client.code}
              </span>
            </div>
            <p className="text-slate-500 text-sm mt-0.5">
              {client.activeEmployeeCount ?? 0} active employees
            </p>
          </div>
        </div>
        <div className="flex gap-2 shrink-0">
          <Button variant="outline" onClick={() => setFormOpen(true)}>
            <Pencil className="h-4 w-4" />
            Edit
          </Button>
          {client.status === 'active' ? (
            <Button
              variant="outline"
              className="text-red-600 hover:bg-red-50 border-red-200"
              onClick={() => {
                setTargetStatus('inactive');
                setStatusDialogOpen(true);
              }}
            >
              <ToggleLeft className="h-4 w-4" />
              Deactivate
            </Button>
          ) : (
            <Button
              variant="outline"
              className="text-emerald-700 hover:bg-emerald-50 border-emerald-200"
              onClick={() => {
                setTargetStatus('active');
                setStatusDialogOpen(true);
              }}
            >
              <ToggleRight className="h-4 w-4" />
              Reactivate
            </Button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">
            <Building2 className="h-4 w-4 mr-1" />
            Overview
          </TabsTrigger>
          <TabsTrigger value="employees">
            <Users className="h-4 w-4 mr-1" />
            Employees ({employees.length})
          </TabsTrigger>
          <TabsTrigger value="payroll">
            <CreditCard className="h-4 w-4 mr-1" />
            Payroll History
          </TabsTrigger>
        </TabsList>

        {/* Overview */}
        <TabsContent value="overview" className="mt-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-slate-500 uppercase tracking-wide">
                  Contact Information
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-0">
                <InfoRow label="Contact Person" value={client.contactPerson} />
                <InfoRow label="Phone" value={client.phone} />
                <InfoRow label="Email" value={client.email} />
                <InfoRow label="Address" value={client.address} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-slate-500 uppercase tracking-wide">
                  Contract Details
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-0">
                <InfoRow
                  label="Contract Start"
                  value={
                    client.contractStartDate
                      ? new Date(client.contractStartDate).toLocaleDateString('en-IN')
                      : '—'
                  }
                />
                <InfoRow
                  label="Contract End"
                  value={
                    client.contractEndDate
                      ? new Date(client.contractEndDate).toLocaleDateString('en-IN')
                      : 'Ongoing'
                  }
                />
                <InfoRow label="Billing Details" value={client.billingDetails} />
                <InfoRow label="Status" value={client.status} />
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Employees */}
        <TabsContent value="employees" className="mt-4 space-y-4">
          <div className="flex justify-between items-center">
            <p className="text-xs text-slate-500 font-medium">Employees assigned to {client.name} ({employees.length} employees)</p>
            <Button
              size="sm"
              className="bg-slate-900 hover:bg-slate-800 text-xs"
              onClick={() => setEmployeeFormOpen(true)}
            >
              <Plus className="h-3.5 w-3.5 mr-1" />
              Add Employee
            </Button>
          </div>
          <DataTable
            columns={employeeColumns}
            data={employees}
            loading={loadingEmployees}
            emptyMessage="No employees assigned to this client yet. Click 'Add Employee' to onboard employees."
          />
        </TabsContent>

        {/* Payroll History */}
        <TabsContent value="payroll" className="mt-4">
          <DataTable
            columns={payrollColumns}
            data={payrollRuns}
            emptyMessage="No payroll runs for this client yet."
          />
        </TabsContent>
      </Tabs>

      <ClientFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        client={client}
        onSaved={loadClient}
      />

      <ClientStatusDialog
        open={statusDialogOpen}
        onOpenChange={setStatusDialogOpen}
        client={client}
        targetStatus={targetStatus}
        onSaved={loadClient}
      />

      {employeeFormOpen && (
        <EmployeeFormDialog
          open={employeeFormOpen}
          onOpenChange={setEmployeeFormOpen}
          clients={client ? [client] : []}
          onSaved={() => {
            loadEmployees();
            loadClient();
          }}
        />
      )}
    </div>
  );
}
