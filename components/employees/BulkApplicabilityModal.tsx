'use client';

import React, { useState, useMemo } from 'react';
import type { ClientCompany, Employee } from '@/lib/types/domain';
import { invalidateEmployeesCache } from '@/lib/hooks/useEmployees';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { ShieldCheck, AlertTriangle } from 'lucide-react';
import { resolveEmployeeStatutoryApplicability } from '@/lib/payroll/applicability';

export type BulkAppAction = 'unchanged' | 'yes' | 'no' | 'inherit';

interface BulkApplicabilityModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedEmployees: Employee[];
  clients: ClientCompany[];
  expectedClientId?: string;
  onSaved: () => void;
}

function formatCurrentVal(val: 0 | 1 | null | undefined, resolved: boolean | null): string {
  if (val === 1) return 'Yes (Override)';
  if (val === 0) return 'No (Override)';
  return `Inherit (${resolved === null ? 'Unconfigured' : resolved ? 'Yes' : 'No'})`;
}

function formatNextVal(action: BulkAppAction, current: 0 | 1 | null | undefined, companyDef: 0 | 1 | null | undefined): string {
  if (action === 'unchanged') return 'Unchanged';
  if (action === 'yes') return 'Yes (Override)';
  if (action === 'no') return 'No (Override)';
  const compLabel = companyDef === 1 ? 'Yes' : companyDef === 0 ? 'No' : 'Unconfigured';
  return `Inherit (${compLabel})`;
}

export function BulkApplicabilityModal({
  open,
  onOpenChange,
  selectedEmployees,
  clients,
  expectedClientId,
  onSaved,
}: BulkApplicabilityModalProps) {
  const [pfAction, setPfAction] = useState<BulkAppAction>('unchanged');
  const [esiAction, setEsiAction] = useState<BulkAppAction>('unchanged');
  const [reason, setReason] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);

  const handleReview = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (pfAction === 'unchanged' && esiAction === 'unchanged') {
      setError('Select a change for PF Applicable or ESI Applicable.');
      return;
    }
    if (!reason.trim()) {
      setError('Audit reason is mandatory.');
      return;
    }
    setShowPreview(true);
  };

  const handleConfirmSave = async () => {
    setError(null);
    setSaving(true);
    try {
      const res = await fetch('/api/v1/employees/bulk-applicability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeIds: selectedEmployees.map((e) => e.id),
          expectedClientId: expectedClientId && expectedClientId !== 'all' ? expectedClientId : undefined,
          pfAction,
          esiAction,
          reason: reason.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json?.error || 'Failed to apply bulk PF / ESI applicability update.');
        setSaving(false);
        return;
      }
      invalidateEmployeesCache();
      onSaved();
      onOpenChange(false);
    } catch (err: any) {
      setError(err?.message || 'Failed to apply bulk PF / ESI applicability update.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="w-4 h-4 text-[#14263F]" />
            Bulk Update PF / ESI Applicability ({selectedEmployees.length} Selected)
          </DialogTitle>
        </DialogHeader>

        {error && (
          <div className="p-2.5 rounded-lg border text-xs flex items-center gap-2 bg-red-50 border-red-200 text-red-800">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {!showPreview ? (
          <form onSubmit={handleReview} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">PF Applicable</Label>
                <select
                  value={pfAction}
                  onChange={(e) => setPfAction(e.target.value as BulkAppAction)}
                  className="w-full h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs"
                >
                  <option value="unchanged">Leave Unchanged</option>
                  <option value="yes">Yes (Employee Override)</option>
                  <option value="no">No (Employee Override)</option>
                  <option value="inherit">Inherit Company Default</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">ESI Applicable</Label>
                <select
                  value={esiAction}
                  onChange={(e) => setEsiAction(e.target.value as BulkAppAction)}
                  className="w-full h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs"
                >
                  <option value="unchanged">Leave Unchanged</option>
                  <option value="yes">Yes (Employee Override)</option>
                  <option value="no">No (Employee Override)</option>
                  <option value="inherit">Inherit Company Default</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Audit Reason *</Label>
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason for bulk updating PF / ESI applicability"
                className="h-9 text-xs"
                required
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                Review Changes ({selectedEmployees.length})
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="flex flex-col gap-3 min-h-0 flex-1">
            <div className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded border">
              Confirm bulk update for <strong>{selectedEmployees.length}</strong> employee(s). Reason:{' '}
              <strong>{reason}</strong>
            </div>

            <div className="overflow-auto border rounded-md flex-1 max-h-[45vh]">
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50 text-xs">
                    <TableHead>Code</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Company</TableHead>
                    <TableHead>PF Change</TableHead>
                    <TableHead>ESI Change</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {selectedEmployees.map((emp) => {
                    const comp = clientMap.get(emp.currentClientId);
                    const resolved = resolveEmployeeStatutoryApplicability({
                      employeePfApplicable: emp.pfApplicable,
                      employeeEsiApplicable: emp.esiApplicable,
                      companyDefaultPfApplicable: comp?.defaultPfApplicable ?? null,
                      companyDefaultEsiApplicable: comp?.defaultEsiApplicable ?? null,
                    });
                    return (
                      <TableRow key={emp.id} className="text-xs">
                        <TableCell className="font-mono">{emp.employeeCode}</TableCell>
                        <TableCell className="font-medium">{emp.name}</TableCell>
                        <TableCell>{emp.currentClientName || comp?.name || '-'}</TableCell>
                        <TableCell>
                          <span className="text-slate-500">
                            {formatCurrentVal(emp.pfApplicable, resolved.pfApplicable)}
                          </span>{' '}
                          →{' '}
                          <Badge variant="outline" className="text-[10px]">
                            {formatNextVal(pfAction, emp.pfApplicable, comp?.defaultPfApplicable)}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <span className="text-slate-500">
                            {formatCurrentVal(emp.esiApplicable, resolved.esiApplicable)}
                          </span>{' '}
                          →{' '}
                          <Badge variant="outline" className="text-[10px]">
                            {formatNextVal(esiAction, emp.esiApplicable, comp?.defaultEsiApplicable)}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setShowPreview(false)} disabled={saving}>
                Back
              </Button>
              <Button type="button" size="sm" onClick={handleConfirmSave} disabled={saving}>
                {saving ? 'Applying...' : `Confirm & Update ${selectedEmployees.length} Employees`}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
