'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { localStore } from '@/lib/local/store';
import { useAuth } from '@/lib/hooks/useAuth';
import { invalidateEmployeesCache } from '@/lib/hooks/useEmployees';
import { employeeStatusSchema, type EmployeeStatusValues } from '@/lib/validations/employee';
import type { Employee, RecordStatus } from '@/lib/types/domain';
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
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/components/ui/use-toast';
import { showEmployeeSuccessToast } from '@/components/employees/employeeToast';

interface EmployeeStatusDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee: Employee | null;
  newStatus: RecordStatus;
  onSaved?: () => void;
}

const ACTION_LABELS: Record<RecordStatus, string> = {
  active: 'Reactivate',
  inactive: 'Deactivate',
  resigned: 'Mark as Resigned',
  relieved: 'Mark as Relieved',
  archived: 'Archive',
};

export function EmployeeStatusDialog({
  open,
  onOpenChange,
  employee,
  newStatus,
  onSaved,
}: EmployeeStatusDialogProps) {
  const { user } = useAuth();

  const form = useForm<EmployeeStatusValues>({
    resolver: zodResolver(employeeStatusSchema),
    defaultValues: { reason: '', newStatus },
  });

  async function onSubmit(values: EmployeeStatusValues) {
    if (!user || !employee?.id) return;
    try {
      const res = await fetch('/api/v1/employees', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: employee.id,
          status: values.newStatus,
          reason: values.reason,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Failed to update employee status');
      }

      const now = new Date().toISOString();
      localStore.updateDoc('employees', employee.id, {
        status: values.newStatus,
        updatedAt: now,
        updatedBy: user.uid,
      });

      showEmployeeSuccessToast({
        title: `Employee ${ACTION_LABELS[values.newStatus].toLowerCase()}d`,
        description: `${employee.name} has been ${ACTION_LABELS[values.newStatus].toLowerCase()}d.`,
      });
      invalidateEmployeesCache();
      form.reset();
      onOpenChange(false);
      onSaved?.();
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  }

  const { isSubmitting } = form.formState;
  const actionLabel = ACTION_LABELS[newStatus];
  const isDestructive = newStatus === 'inactive' || newStatus === 'archived';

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
          <DialogTitle>{actionLabel} Employee</DialogTitle>
          <DialogDescription asChild>
            <div className="text-sm text-slate-500">
              <span className="font-medium text-slate-900">{employee?.name}</span>
              {' '}({employee?.employeeCode}){' '}
              <Badge variant={isDestructive ? 'destructive' : 'success'} className="ml-1">
                → {newStatus}
              </Badge>
            </div>
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            {newStatus === 'archived' && (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 px-3 py-2 rounded">
                Archiving removes the employee from active views but preserves all historical payroll records.
              </p>
            )}
            <FormField control={form.control} name="reason" render={({ field }) => (
              <FormItem>
                <FormLabel>Reason *</FormLabel>
                <FormControl>
                  <Textarea rows={3} placeholder="Reason for status change…" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting}
                variant={isDestructive ? 'destructive' : 'default'}
                className={!isDestructive ? 'bg-slate-900 hover:bg-slate-800' : ''}
              >
                {isSubmitting ? 'Saving…' : actionLabel}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
