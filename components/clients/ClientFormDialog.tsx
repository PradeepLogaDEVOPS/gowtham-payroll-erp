'use client';

import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { localStore } from '@/lib/local/store';
import { useAuth } from '@/lib/hooks/useAuth';
import { invalidateClientsCache } from '@/lib/hooks/useClients';
import { clientFormSchema, type ClientFormValues } from '@/lib/validations/client';
import type { ClientCompany } from '@/lib/types/domain';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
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

interface ClientFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client?: ClientCompany | null;
  onSaved?: () => void;
}

export function ClientFormDialog({
  open,
  onOpenChange,
  client,
  onSaved,
}: ClientFormDialogProps) {
  const { user } = useAuth();
  const isEdit = Boolean(client);

  const form = useForm<ClientFormValues>({
    resolver: zodResolver(clientFormSchema),
    defaultValues: {
      name: '',
      code: '',
      employeeIdPrefix: '',
      contactPerson: '',
      phone: '',
      email: '',
      address: '',
      contractStartDate: '',
      contractEndDate: '',
      billingDetails: '',
      status: 'active',
    },
  });

  useEffect(() => {
    if (client) {
      form.reset({
        name: client.name ?? '',
        code: client.code ?? '',
        employeeIdPrefix: (client as any).employeeIdPrefix ?? '',
        contactPerson: client.contactPerson ?? '',
        phone: client.phone ?? '',
        email: client.email ?? '',
        address: client.address ?? '',
        contractStartDate: client.contractStartDate ?? '',
        contractEndDate: client.contractEndDate ?? '',
        billingDetails: client.billingDetails ?? '',
        status: client.status ?? 'active',
      });
    } else {
      form.reset({
        name: '',
        code: '',
        contactPerson: '',
        phone: '',
        email: '',
        address: '',
        contractStartDate: '',
        contractEndDate: '',
        billingDetails: '',
        status: 'active',
      });
    }
  }, [client, form]);

  async function onSubmit(values: ClientFormValues) {
    if (!user) return;
    try {
      const upperCode = values.code.trim().toUpperCase();

      const payload = {
        code: upperCode,
        name: values.name.trim(),
        employeeIdPrefix: values.employeeIdPrefix?.trim().toUpperCase() || '',
        contactPerson: values.contactPerson.trim(),
        phone: values.phone.trim(),
        email: values.email?.trim() || '',
        address: values.address?.trim() || null,
        gstin: values.gstin?.trim() || null,
        contractStartDate: values.contractStartDate || null,
        contractEndDate: values.contractEndDate || null,
        billingDetails: values.billingDetails?.trim() || null,
        status: values.status || 'active',
      };

      const res = await fetch('/api/v1/clients', {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isEdit && client?.id ? { id: client.id, ...payload } : payload),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        if (res.status === 409) {
          form.setError('code', { message: json.error || 'This client code is already in use.' });
          return;
        }
        throw new Error(json.error || 'Failed to save client');
      }

      const savedClient = json.client;
      const clientId = savedClient?.id || (isEdit && client?.id ? client.id : `comp_${Date.now()}`);

      // Sync localStore for offline access
      const now = new Date().toISOString();
      if (isEdit && client?.id) {
        localStore.updateDoc('clientCompanies', client.id, {
          ...values,
          code: upperCode,
          updatedAt: now,
          updatedBy: user.uid,
        });
      } else {
        localStore.setDoc('clientCompanies', clientId, {
          id: clientId,
          ...values,
          code: upperCode,
          employeeCount: 0,
          activeEmployeeCount: 0,
          createdAt: now,
          createdBy: user.uid,
          updatedAt: now,
          updatedBy: user.uid,
        });
      }

      toast({
        title: isEdit ? 'Client updated' : 'Client added',
        description: `${values.name} has been ${isEdit ? 'updated' : 'added'}.`,
      });

      invalidateClientsCache();
      onOpenChange(false);
      onSaved?.();
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  }

  const { isSubmitting } = form.formState;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit Client Company' : 'Add Client Company'}</DialogTitle>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem className="sm:col-span-2">
                    <FormLabel>Company Name *</FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. Acme Facilities Pvt Ltd" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="code"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Client Code *</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="e.g. GE-001"
                        {...field}
                        onChange={(e) => field.onChange(e.target.value.toUpperCase())}
                        disabled={isEdit}
                      />
                    </FormControl>
                    {isEdit && (
                      <p className="text-xs text-slate-400">Client code cannot be changed after creation.</p>
                    )}
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="status"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Status</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select status" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="active">Active</SelectItem>
                        <SelectItem value="inactive">Inactive</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="employeeIdPrefix"
                render={({ field }) => (
                  <FormItem className="sm:col-span-2">
                    <FormLabel>ERP Employee ID Prefix (Optional)</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Auto-derived if blank (e.g. PAH, ASH, GOW → GOW-EMP0001)"
                        {...field}
                        onChange={(e) => field.onChange(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                      />
                    </FormControl>
                    <p className="text-xs text-slate-400">
                      Used for automatic sequential employee IDs (e.g. {(field.value || form.watch('name')?.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'EMP')}-EMP0001).
                    </p>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="contactPerson"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Contact Person *</FormLabel>
                    <FormControl>
                      <Input placeholder="Full name" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="phone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Phone *</FormLabel>
                    <FormControl>
                      <Input placeholder="10-digit mobile" maxLength={10} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem className="sm:col-span-2">
                    <FormLabel>Email</FormLabel>
                    <FormControl>
                      <Input type="email" placeholder="contact@company.com" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="contractStartDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Contract Start Date *</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="contractEndDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Contract End Date</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="address"
                render={({ field }) => (
                  <FormItem className="sm:col-span-2">
                    <FormLabel>Address</FormLabel>
                    <FormControl>
                      <Textarea rows={2} placeholder="Full address" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="billingDetails"
                render={({ field }) => (
                  <FormItem className="sm:col-span-2">
                    <FormLabel>Billing Details</FormLabel>
                    <FormControl>
                      <Textarea rows={2} placeholder="GST number, billing address, payment terms…" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting} className="bg-slate-900 hover:bg-slate-800">
                {isSubmitting ? 'Saving…' : isEdit ? 'Save Changes' : 'Add Client'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
