'use client';

import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  type DashboardWidget,
  type DashboardWidgetSize,
  type DashboardWidgetType,
  WIDGET_TYPE_OPTIONS,
} from '@/lib/types/domain';

const schema = z.object({
  title: z.string().min(2, 'Enter a widget title').max(60),
  type: z.string(),
  size: z.enum(['sm', 'md', 'lg']),
});

type FormValues = z.infer<typeof schema>;

export function WidgetFormDialog({
  open,
  onOpenChange,
  initial,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: DashboardWidget | null;
  onSave: (values: { title: string; type: DashboardWidgetType; size: DashboardWidgetSize }) => void;
}) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { title: '', type: 'clientCompanies', size: 'sm' },
  });

  useEffect(() => {
    if (open) {
      reset({
        title: initial?.title ?? '',
        type: initial?.type ?? 'clientCompanies',
        size: initial?.size ?? 'sm',
      });
    }
  }, [open, initial, reset]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{initial ? 'Edit widget' : 'Add widget'}</DialogTitle>
          <DialogDescription>
            Widgets display live ERP payroll, attendance, and employee figures. Empty periods display zero.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={handleSubmit((values) => {
            onSave({
              title: values.title,
              type: values.type as DashboardWidgetType,
              size: values.size,
            });
          })}
        >
          <div className="space-y-1.5">
            <Label htmlFor="widget-title">Title</Label>
            <Input id="widget-title" {...register('title')} />
            {errors.title ? <p className="text-xs text-red-600">{errors.title.message}</p> : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="widget-type">Metric</Label>
            <select
              id="widget-type"
              className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
              {...register('type')}
            >
              {WIDGET_TYPE_OPTIONS.map((opt) => (
                <option key={opt.type} value={opt.type}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="widget-size">Size</Label>
            <select
              id="widget-size"
              className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
              {...register('size')}
            >
              <option value="sm">Small</option>
              <option value="md">Medium</option>
              <option value="lg">Large</option>
            </select>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit">{initial ? 'Save changes' : 'Add widget'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
