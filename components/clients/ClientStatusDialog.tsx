'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { localStore } from '@/lib/local/store';
import { useAuth } from '@/lib/hooks/useAuth';
import { invalidateClientsCache } from '@/lib/hooks/useClients';
import { clientStatusSchema, type ClientStatusValues } from '@/lib/validations/client';
import type { ClientCompany } from '@/lib/types/domain';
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

interface ClientStatusDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: ClientCompany | null;
  targetStatus: 'active' | 'inactive';
  onSaved?: () => void;
}

export function ClientStatusDialog({
  open,
  onOpenChange,
  client,
  targetStatus,
  onSaved,
}: ClientStatusDialogProps) {
  const { user } = useAuth();
  const isDeactivating = targetStatus === 'inactive';

  const form = useForm<ClientStatusValues>({
    resolver: zodResolver(clientStatusSchema),
    defaultValues: { reason: '' },
  });

  async function onSubmit(values: ClientStatusValues) {
    if (!user || !client?.id) return;
    try {
      const res = await fetch('/api/v1/clients', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: client.id,
          status: targetStatus,
          reason: values.reason,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Failed to update client status');
      }

      const now = new Date().toISOString();
      localStore.updateDoc('clientCompanies', client.id, {
        status: targetStatus,
        updatedAt: now,
        updatedBy: user.uid,
      });

      toast({
        title: isDeactivating ? 'Client deactivated' : 'Client reactivated',
        description: `${client.name} has been ${isDeactivating ? 'deactivated' : 'reactivated'}.`,
      });
      invalidateClientsCache();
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
          <DialogTitle>
            {isDeactivating ? 'Deactivate' : 'Reactivate'} Client
          </DialogTitle>
          <DialogDescription asChild>
            <div className="text-sm text-slate-500">
              <span className="font-medium text-slate-900">{client?.name}</span>{' '}
              <Badge variant={isDeactivating ? 'destructive' : 'success'} className="ml-1">
                → {targetStatus}
              </Badge>
            </div>
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="reason"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Reason *</FormLabel>
                  <FormControl>
                    <Textarea
                      rows={3}
                      placeholder={
                        isDeactivating
                          ? 'e.g. Contract ended, client requested suspension…'
                          : 'e.g. Contract renewed, returning from suspension…'
                      }
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting}
                variant={isDeactivating ? 'destructive' : 'default'}
                className={!isDeactivating ? 'bg-slate-900 hover:bg-slate-800' : ''}
              >
                {isSubmitting
                  ? 'Saving…'
                  : isDeactivating
                  ? 'Deactivate'
                  : 'Reactivate'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
