'use client';

import React, { useState, useEffect } from 'react';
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
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Settings2, Building2, ShieldCheck, Check } from 'lucide-react';
import type { CompanySalaryPolicy, ClientCompany } from '@/lib/types/domain';
import { DEFAULT_COMPANY_SALARY_POLICY } from '@/lib/salary/calculations';

interface CompanyPolicyModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companies: ClientCompany[];
  selectedCompanyId?: string;
  getPolicyForCompany: (companyId: string) => CompanySalaryPolicy;
  onSavePolicy: (policy: CompanySalaryPolicy) => Promise<void>;
}

export function CompanyPolicyModal({
  open,
  onOpenChange,
  companies,
  selectedCompanyId: propCompId,
  getPolicyForCompany,
  onSavePolicy,
}: CompanyPolicyModalProps) {
  const [companyId, setCompanyId] = useState<string>(
    propCompId && propCompId !== 'all' ? propCompId : companies[0]?.id || ''
  );
  const [policy, setPolicy] = useState<CompanySalaryPolicy>(DEFAULT_COMPANY_SALARY_POLICY);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (companyId) {
      const pol = getPolicyForCompany(companyId);
      const comp = companies.find((c) => c.id === companyId);
      setPolicy({
        ...pol,
        companyId,
        companyName: comp?.name || pol.companyName,
      });
    }
  }, [companyId, getPolicyForCompany, companies]);

  const handleSave = async () => {
    try {
      setSaving(true);
      await onSavePolicy(policy);
      onOpenChange(false);
    } catch (err) {
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[88vh] flex flex-col p-0">
        <DialogHeader className="p-4 border-b bg-muted/20">
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <Settings2 className="h-5 w-5 text-primary" />
            Company Salary & Attendance Policy Configuration
          </DialogTitle>
          <div className="text-xs text-muted-foreground">
            Configure company-specific salary calculation rules, payable days, and statutory limits.
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {/* Company Selector */}
          <div className="space-y-1.5">
            <Label className="font-semibold flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5 text-primary" />
              Target Client Company
            </Label>
            <Select value={companyId} onValueChange={(val) => setCompanyId(val)}>
              <SelectTrigger className="h-8">
                <SelectValue placeholder="-- Select Company --" />
              </SelectTrigger>
              <SelectContent>
                {companies.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Payable Days Formula */}
          <div className="grid grid-cols-2 gap-3 p-3 rounded-lg border bg-muted/20">
            <div className="space-y-1">
              <Label className="font-semibold">Payable Days Formula</Label>
              <Select
                value={policy.payableDayFormula}
                onValueChange={(val: any) =>
                  setPolicy({ ...policy, payableDayFormula: val })
                }
              >
                <SelectTrigger className="h-8">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="standard_26">Standard 26 Days / Mo</SelectItem>
                  <SelectItem value="standard_30">Standard 30 Days / Mo</SelectItem>
                  <SelectItem value="calendar_days">Calendar Days (28-31)</SelectItem>
                  <SelectItem value="working_days_only">Working Days Only</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="font-semibold">Overtime Multiplier</Label>
              <Input
                type="number"
                step="0.1"
                className="h-8"
                value={policy.otRateMultiplier}
                onChange={(e) =>
                  setPolicy({ ...policy, otRateMultiplier: Number(e.target.value) || 1.0 })
                }
              />
            </div>
          </div>

          {/* Leave Policies */}
          <div className="space-y-2 p-3 rounded-lg border">
            <div className="font-semibold text-foreground">Paid Leave & Holiday Eligibility</div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="flex items-center justify-between p-2 rounded bg-muted/30">
                <span>Paid Leave (PL) is Paid</span>
                <Switch
                  checked={policy.paidLeavePaid}
                  onCheckedChange={(val: boolean) => setPolicy({ ...policy, paidLeavePaid: val })}
                />
              </div>
              <div className="flex items-center justify-between p-2 rounded bg-muted/30">
                <span>Sick Leave (SL) is Paid</span>
                <Switch
                  checked={policy.sickLeavePaid}
                  onCheckedChange={(val: boolean) => setPolicy({ ...policy, sickLeavePaid: val })}
                />
              </div>
              <div className="flex items-center justify-between p-2 rounded bg-muted/30">
                <span>Casual Leave (CL) is Paid</span>
                <Switch
                  checked={policy.casualLeavePaid}
                  onCheckedChange={(val: boolean) => setPolicy({ ...policy, casualLeavePaid: val })}
                />
              </div>
              <div className="flex items-center justify-between p-2 rounded bg-muted/30">
                <span>Weekly Off (WO) is Paid</span>
                <Switch
                  checked={policy.weeklyOffPaid}
                  onCheckedChange={(val: boolean) => setPolicy({ ...policy, weeklyOffPaid: val })}
                />
              </div>
              <div className="flex items-center justify-between p-2 rounded bg-muted/30">
                <span>Holidays (H) are Paid</span>
                <Switch
                  checked={policy.holidayPaid}
                  onCheckedChange={(val: boolean) => setPolicy({ ...policy, holidayPaid: val })}
                />
              </div>
              <div className="flex items-center justify-between p-2 rounded bg-muted/30">
                <span>LWP Deduces Pay</span>
                <Switch
                  checked={policy.lwpDeducted}
                  onCheckedChange={(val: boolean) => setPolicy({ ...policy, lwpDeducted: val })}
                />
              </div>
            </div>
          </div>

          {/* Statutory Thresholds */}
          <div className="space-y-2 p-3 rounded-lg border">
            <div className="font-semibold text-foreground flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Statutory PF & ESI Ceilings
            </div>
            <div className="grid grid-cols-2 gap-3 text-[11px]">
              <div className="space-y-1">
                <Label className="text-[11px]">EPF Statutory Wage Ceiling (₹)</Label>
                <Input
                  type="number"
                  className="h-8"
                  value={policy.pfWageCeiling}
                  onChange={(e) =>
                    setPolicy({ ...policy, pfWageCeiling: Number(e.target.value) || 15000 })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px]">ESI Monthly Wage Limit (₹)</Label>
                <Input
                  type="number"
                  className="h-8"
                  value={policy.esiWageLimit}
                  onChange={(e) =>
                    setPolicy({ ...policy, esiWageLimit: Number(e.target.value) || 21000 })
                  }
                />
              </div>
            </div>
          </div>
        </div>

        <DialogFooter className="p-3 border-t bg-muted/20 gap-2">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button size="sm" disabled={saving} onClick={handleSave}>
            Save Policy
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
