'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { localStore } from '@/lib/local/store';
import { useAuth } from '@/lib/hooks/useAuth';
import { invalidateEmployeesCache } from '@/lib/hooks/useEmployees';
import { transferSchema, type TransferValues } from '@/lib/validations/employee';
import type { ClientCompany, Employee } from '@/lib/types/domain';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from '@/components/ui/use-toast';
import { showEmployeeSuccessToast } from '@/components/employees/employeeToast';

interface TransferDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee: Employee | null;
  clients: ClientCompany[];
  onSaved?: () => void;
}

export function TransferDialog({
  open,
  onOpenChange,
  employee,
  clients,
  onSaved,
}: TransferDialogProps) {
  const { user } = useAuth();

  const form = useForm<TransferValues>({
    resolver: zodResolver(transferSchema),
    defaultValues: {
      newClientId: '',
      newWorkLocation: '',
      effectiveDate: '',
      reason: '',
    },
  });

  async function onSubmit(values: TransferValues) {
    if (!user || !employee?.id) return;
    try {
      const newClient = clients.find((c) => c.id === values.newClientId);

      const res = await fetch('/api/v1/deployments/transfer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: employee.id,
          newClientId: values.newClientId,
          newLocation: values.newWorkLocation || 'Default',
          newDesignation: employee.designation || 'Staff',
          newDepartment: employee.department || 'Operations',
          effectiveDate: values.effectiveDate,
          reason: values.reason,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Failed to transfer employee');
      }

      const now = new Date().toISOString();
      localStore.updateDoc('employees', employee.id, {
        currentClientId: values.newClientId,
        currentClientName: newClient?.name ?? '',
        workLocation: values.newWorkLocation ?? '',
        updatedAt: now,
        updatedBy: user.uid,
      });

      showEmployeeSuccessToast({
        title: 'Employee transferred',
        description: `${employee.name} has been transferred to ${newClient?.name}.`,
      });
      invalidateEmployeesCache();
      form.reset();
      onOpenChange(false);
      onSaved?.();
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Transfer failed',
        description: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  }

  const { isSubmitting } = form.formState;
  const eligibleClients = clients.filter(
    (c) => c.status === 'active' && c.id !== employee?.currentClientId
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) form.reset();
        onOpenChange(v);
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Transfer Employee</DialogTitle>
          <DialogDescription>
            Moving <span className="font-medium text-slate-900">{employee?.name}</span> from{' '}
            <span className="font-medium text-slate-700">{employee?.currentClientName}</span>
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField control={form.control} name="newClientId" render={({ field }) => (
              <FormItem>
                <FormLabel>New Client Company *</FormLabel>
                <Select onValueChange={field.onChange} value={field.value}>
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue placeholder="Select destination client" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {eligibleClients.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="newWorkLocation" render={({ field }) => (
              <FormItem>
                <FormLabel>New Work Location</FormLabel>
                <FormControl>
                  <Input placeholder="e.g. Mumbai Office" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="effectiveDate" render={({ field }) => (
              <FormItem>
                <FormLabel>Effective Date *</FormLabel>
                <FormControl>
                  <Input type="date" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="reason" render={({ field }) => (
              <FormItem>
                <FormLabel>Reason *</FormLabel>
                <FormControl>
                  <Textarea rows={2} placeholder="Business requirement, employee request…" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting} className="bg-slate-900 hover:bg-slate-800">
                {isSubmitting ? 'Transferring…' : 'Confirm Transfer'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
