'use client';

import React, { useState, useEffect, useMemo } from 'react';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { IndianRupee, User, Building2, Calendar, AlertCircle, CheckCircle2, Sliders, Sparkles, Search } from 'lucide-react';
import { formatINR } from '@/lib/salary/calculations';
import { calculateReferenceRates } from '@/lib/salary/rateCalculator';
import { calculateMonthCalendarMetrics, type MonthCalendarMetrics } from '@/lib/attendance/workCalendarHelper';
import {
  EARNING_COMPONENT_CATALOG,
  type EarningComponentCode,
  getConfiguredComponentCodes,
  getComponentAmountPaise,
} from '@/lib/salary/dynamicComponents';
import type { MonthlyAttendanceMappingPreview, YearMonthTrackingRow } from '@/lib/salary/monthlyAttendanceMapping';
import type { SalaryComponentDefinition } from '@/lib/types/domain';

interface EmployeeOption {
  id: string;
  employee_code: string;
  name: string;
  current_client_id: string;
  client_name?: string;
  current_client_name?: string;
  designation?: string;
  department?: string;
}

interface ClientOption {
  id: string;
  name: string;
  code: string;
  status?: string;
}

interface ActualEarningsMasterDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employees: EmployeeOption[];
  clients?: ClientOption[];
  existingStructures?: any[];
  initialData?: any | null;
  components?: SalaryComponentDefinition[];
  onConfigureComponent?: (componentCode: string) => void;
  onSaved: () => void;
}

export function ActualEarningsMasterDialog({
  open,
  onOpenChange,
  employees,
  clients,
  existingStructures = [],
  initialData,
  components = [],
  onConfigureComponent,
  onSaved,
}: ActualEarningsMasterDialogProps) {
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [selectedEmpId, setSelectedEmpId] = useState<string>('');
  const [empSearch, setEmpSearch] = useState<string>('');
  const [dbClients, setDbClients] = useState<ClientOption[]>([]);
  const [companyEmployees, setCompanyEmployees] = useState<EmployeeOption[]>([]);
  const [companyStructures, setCompanyStructures] = useState<any[]>([]);
  const [loadingCompanyEmps, setLoadingCompanyEmps] = useState<boolean>(false);
  const [effectiveFrom, setEffectiveFrom] = useState<string>(new Date().toISOString().slice(0, 10));
  const [effectiveTo, setEffectiveTo] = useState<string>('');
  const [basic, setBasic] = useState<number>(0);
  const [da, setDa] = useState<number>(0);
  const [hra, setHra] = useState<number>(0);
  const [otherAllowance, setOtherAllowance] = useState<number>(0);
  const [elWages, setElWages] = useState<number>(0);
  const [conveyance, setConveyance] = useState<number>(0);
  const [variableTransport, setVariableTransport] = useState<number>(0);
  const [washingAllowance, setWashingAllowance] = useState<number>(0);
  const [enabledComponents, setEnabledComponents] = useState<EarningComponentCode[]>(['basic', 'da']);
  const [ratePerDay, setRatePerDay] = useState<number>(0);
  const [incentiveRatePerHour, setIncentiveRatePerHour] = useState<number>(0);
  const [isRateOverridden, setIsRateOverridden] = useState<boolean>(false);
  const [calculationYear, setCalculationYear] = useState<number>(() => new Date().getFullYear());
  const [yearCalendarMetrics, setYearCalendarMetrics] = useState<MonthCalendarMetrics[]>([]);
  const [loadingYearCalendar, setLoadingYearCalendar] = useState<boolean>(false);
  const [mappingYear, setMappingYear] = useState<number>(() => new Date().getFullYear());
  const [mappingMonth, setMappingMonth] = useState<number>(() => new Date().getMonth() + 1);
  const [attendanceMapping, setAttendanceMapping] = useState<{
    preview: MonthlyAttendanceMappingPreview;
    yearTracking: YearMonthTrackingRow[];
  } | null>(null);
  const [loadingMapping, setLoadingMapping] = useState<boolean>(false);
  const [confirmingMapping, setConfirmingMapping] = useState<boolean>(false);
  const [sourceIdEdit, setSourceIdEdit] = useState<string>('');
  const [mappingNotice, setMappingNotice] = useState<string | null>(null);
  const [status, setStatus] = useState<string>('active');
  const [remarks, setRemarks] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (initialData) {
      const initEmpId = initialData.employee_id || initialData.employeeId || '';
      const matchedInitEmp = employees.find((e) => e.id === initEmpId);
      const initClientId =
        initialData.client_id ||
        initialData.clientId ||
        matchedInitEmp?.current_client_id ||
        '';
      setSelectedClientId(initClientId);
      setSelectedEmpId(initEmpId);
      setEmpSearch('');
      setEffectiveFrom(initialData.effective_from || initialData.effectiveFrom || new Date().toISOString().slice(0, 10));
      setEffectiveTo(initialData.effective_to || initialData.effectiveTo || '');
      setBasic(Number(initialData.basic_paise ? initialData.basic_paise / 100 : initialData.basic || 0));
      setDa(Number(initialData.da_paise ? initialData.da_paise / 100 : initialData.da || 0));
      setHra(Number(initialData.hra_paise ? initialData.hra_paise / 100 : initialData.hra || 0));
      setOtherAllowance(Number(initialData.other_allowance_paise ? initialData.other_allowance_paise / 100 : initialData.otherAllowance || 0));
      setElWages(Number(initialData.el_wages_paise ? initialData.el_wages_paise / 100 : initialData.elWages || 0));
      setConveyance(Number(initialData.conveyance_paise ? initialData.conveyance_paise / 100 : initialData.conveyance || 0));
      const initVarTrans = initialData.variable_transport_paise
        ? Number(initialData.variable_transport_paise) / 100
        : getComponentAmountPaise(initialData, 'variable_transport') / 100;
      const initWash = initialData.washing_allowance_paise
        ? Number(initialData.washing_allowance_paise) / 100
        : getComponentAmountPaise(initialData, 'washing_allowance') / 100;
      setVariableTransport(initVarTrans);
      setWashingAllowance(initWash);
      const initCodes = getConfiguredComponentCodes(initialData);
      setEnabledComponents(initCodes.length > 0 ? initCodes : ['basic', 'da']);
      setRatePerDay(Number(initialData.rate_per_day_paise ? initialData.rate_per_day_paise / 100 : initialData.ratePerDay || 0));
      setIncentiveRatePerHour(Number(initialData.incentive_rate_per_hour_paise ? initialData.incentive_rate_per_hour_paise / 100 : initialData.incentiveRatePerHour || 0));
      setStatus(initialData.status || 'active');
      setRemarks(initialData.remarks || '');
      setError(null);
    } else {
      setSelectedClientId('');
      setSelectedEmpId('');
      setEmpSearch('');
      setCompanyEmployees([]);
      setCompanyStructures([]);
      setEffectiveFrom(new Date().toISOString().slice(0, 10));
      setEffectiveTo('');
      setBasic(0);
      setDa(0);
      setHra(0);
      setOtherAllowance(0);
      setElWages(0);
      setConveyance(0);
      setVariableTransport(0);
      setWashingAllowance(0);
      setEnabledComponents(['basic', 'da']);
      setRatePerDay(0);
      setIncentiveRatePerHour(0);
      setIsRateOverridden(false);
      setStatus('active');
      setRemarks('');
      setError(null);
    }
  }, [initialData, employees, open]);

  // Load active client companies directly from database API when modal opens
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetch('/api/v1/clients?status=active', { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.ok && Array.isArray(data.clients)) {
          setDbClients(data.clients);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [open]);

  // Active client companies loaded dynamically
  const activeClients = useMemo(() => {
    const source = dbClients.length > 0 ? dbClients : clients || [];
    return source.filter((c) => !c.status || c.status === 'active');
  }, [dbClients, clients]);

  // Fetch company-filtered employees & existing active structures strictly by selectedClientId
  useEffect(() => {
    if (!open || !selectedClientId) {
      setCompanyEmployees([]);
      setCompanyStructures([]);
      return;
    }
    const controller = new AbortController();
    setLoadingCompanyEmps(true);
    Promise.all([
      fetch(`/api/v1/employees?clientId=${encodeURIComponent(selectedClientId)}&status=active&limit=500`, {
        signal: controller.signal,
      }).then((r) => (r.ok ? r.json() : null)),
      fetch(`/api/v1/salary?clientId=${encodeURIComponent(selectedClientId)}`, {
        signal: controller.signal,
      }).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([empJson, salJson]) => {
        const fetchedEmps = (empJson?.employees || empJson?.data || []) as EmployeeOption[];
        setCompanyEmployees(
          fetchedEmps
            .map((e: any) => ({
              ...e,
              id: e.id,
              employee_code: e.employee_code || e.employeeCode,
              name: e.name,
              current_client_id: e.current_client_id || e.currentClientId || '',
              current_client_name: e.current_client_name || e.currentClientName,
              designation: e.designation,
              department: e.department,
            }))
            .filter((e) => e.current_client_id === selectedClientId)
        );
        setCompanyStructures(
          (salJson?.structures || []).filter(
            (s: any) => (s.client_id || s.clientId) === selectedClientId
          )
        );
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') {
          setCompanyEmployees([]);
          setCompanyStructures([]);
          setError('Failed to load employees for the selected Client Company.');
        }
      })
      .finally(() => setLoadingCompanyEmps(false));

    return () => controller.abort();
  }, [open, selectedClientId]);

  const handleCompanyChange = (newClientId: string) => {
    setSelectedClientId(newClientId);
    setSelectedEmpId('');
    setEmpSearch('');
    setBasic(0);
    setDa(0);
    setHra(0);
    setOtherAllowance(0);
    setElWages(0);
    setConveyance(0);
    setRatePerDay(0);
    setIncentiveRatePerHour(0);
    setIsRateOverridden(false);
    setRemarks('');
    setError(null);
  };

  // Exclude employees who already have an overlapping active salary master (when creating new)
  const availableCompanyEmployees = useMemo(() => {
    const effFrom = effectiveFrom || '1970-01-01';
    const effTo = effectiveTo || '9999-12-31';
    const activeStructs = companyStructures.length > 0 ? companyStructures : existingStructures;

    const overlappingEmpIds = new Set<string>();
    if (!initialData) {
      for (const s of activeStructs) {
        const isActive = s.is_active === 1 || s.status === 'active';
        if (!isActive) continue;
        const sFrom = s.effective_from_date || s.effective_from || s.effectiveFrom || '1970-01-01';
        const sTo = s.effective_to || s.effectiveTo || '9999-12-31';
        if (sFrom <= effTo && sTo >= effFrom) {
          overlappingEmpIds.add(s.employee_id || s.employeeId);
        }
      }
    }

    const q = empSearch.trim().toLowerCase();
    return companyEmployees.filter((emp) => {
      if (!initialData && overlappingEmpIds.has(emp.id)) return false;
      if (!q) return true;
      return (
        (emp.employee_code || '').toLowerCase().includes(q) ||
        (emp.name || '').toLowerCase().includes(q)
      );
    });
  }, [companyEmployees, companyStructures, existingStructures, effectiveFrom, effectiveTo, initialData, empSearch]);

  const selectedEmployee = useMemo(() => {
    if (!selectedEmpId) return null;
    return companyEmployees.find((e) => e.id === selectedEmpId && e.current_client_id === selectedClientId) || null;
  }, [companyEmployees, selectedEmpId, selectedClientId]);

  const verifiedClient = useMemo(() => {
    if (!selectedEmployee?.current_client_id) return null;
    return clients?.find((c) => c.id === selectedEmployee.current_client_id) || null;
  }, [clients, selectedEmployee]);

  const verifiedClientName = useMemo(() => {
    if (!selectedEmployee) return '';
    return (
      selectedEmployee.current_client_name ||
      selectedEmployee.client_name ||
      verifiedClient?.name ||
      ''
    );
  }, [selectedEmployee, verifiedClient]);

  const isCompEnabled = (code: EarningComponentCode) => enabledComponents.includes(code);

  const toggleComponent = (code: EarningComponentCode) => {
    setEnabledComponents((prev) => {
      if (prev.includes(code)) {
        if (prev.length <= 1) return prev;
        if (code === 'basic') setBasic(0);
        if (code === 'da') setDa(0);
        if (code === 'hra') setHra(0);
        if (code === 'variable_transport') setVariableTransport(0);
        if (code === 'washing_allowance') setWashingAllowance(0);
        if (code === 'other_allowance') setOtherAllowance(0);
        if (code === 'el_wages') setElWages(0);
        if (code === 'conveyance') setConveyance(0);
        return prev.filter((c) => c !== code);
      }
      return EARNING_COMPONENT_CATALOG.map((m) => m.code).filter(
        (c) => c === code || prev.includes(c)
      );
    });
  };

  const basicPlusDa = useMemo(() => {
    return (isCompEnabled('basic') ? Number(basic) || 0 : 0) + (isCompEnabled('da') ? Number(da) || 0 : 0);
  }, [basic, da, enabledComponents]);

  const totalActualEarnings = useMemo(() => {
    return (
      (isCompEnabled('basic') ? Number(basic) || 0 : 0) +
      (isCompEnabled('da') ? Number(da) || 0 : 0) +
      (isCompEnabled('hra') ? Number(hra) || 0 : 0) +
      (isCompEnabled('variable_transport') ? Number(variableTransport) || 0 : 0) +
      (isCompEnabled('washing_allowance') ? Number(washingAllowance) || 0 : 0) +
      (isCompEnabled('other_allowance') ? Number(otherAllowance) || 0 : 0) +
      (isCompEnabled('el_wages') ? Number(elWages) || 0 : 0) +
      (isCompEnabled('conveyance') ? Number(conveyance) || 0 : 0)
    );
  }, [basic, da, hra, variableTransport, washingAllowance, otherAllowance, elWages, conveyance, enabledComponents]);

  // Load 12-month company calendar metrics for the selected calculation year
  useEffect(() => {
    if (!open) return;
    const buildFallbackYear = (yr: number) =>
      Array.from({ length: 12 }, (_, idx) =>
        calculateMonthCalendarMetrics(`${yr}-${String(idx + 1).padStart(2, '0')}`, [0])
      );

    if (!selectedClientId) {
      setYearCalendarMetrics(buildFallbackYear(calculationYear));
      return;
    }

    const controller = new AbortController();
    setLoadingYearCalendar(true);
    fetch(
      `/api/v1/attendance/calendar?year=${calculationYear}&clientId=${encodeURIComponent(selectedClientId)}`,
      { signal: controller.signal }
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.ok && Array.isArray(json.months) && json.months.length === 12) {
          setYearCalendarMetrics(json.months);
        } else {
          setYearCalendarMetrics(buildFallbackYear(calculationYear));
        }
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') {
          setYearCalendarMetrics(buildFallbackYear(calculationYear));
        }
      })
      .finally(() => setLoadingYearCalendar(false));

    return () => controller.abort();
  }, [open, selectedClientId, calculationYear]);

  // Automatic month-wise attendance mapping fetch when company, employee, year, or month changes
  const fetchMonthlyMapping = React.useCallback(
    async (signal?: AbortSignal) => {
      if (!open || !selectedClientId || !selectedEmpId) {
        setAttendanceMapping(null);
        return;
      }
      setLoadingMapping(true);
      setMappingNotice(null);
      try {
        const params = new URLSearchParams({
          clientId: selectedClientId,
          employeeId: selectedEmpId,
          year: String(mappingYear),
          month: String(mappingMonth),
          totalActual: String(totalActualEarnings),
          basicPlusDa: String(basicPlusDa),
        });
        if (initialData?.id) params.set('salaryStructureId', String(initialData.id));
        const res = await fetch(`/api/v1/salary/attendance-mapping?${params.toString()}`, { signal });
        if (res.ok) {
          const json = await res.json();
          if (json?.ok && json.preview) {
            setAttendanceMapping({ preview: json.preview, yearTracking: json.yearTracking || [] });
            setSourceIdEdit(json.preview.sourceEmployeeId || '');
          }
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setAttendanceMapping(null);
        }
      } finally {
        setLoadingMapping(false);
      }
    },
    [open, selectedClientId, selectedEmpId, mappingYear, mappingMonth, totalActualEarnings, basicPlusDa, initialData?.id]
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchMonthlyMapping(controller.signal);
    return () => controller.abort();
  }, [fetchMonthlyMapping]);

  const handleConfirmMonthlyMapping = async () => {
    if (!selectedClientId || !selectedEmpId || !attendanceMapping?.preview) return;
    const isAlreadyConfirmed = attendanceMapping.preview.mappingStatus === 'Confirmed';
    if (
      isAlreadyConfirmed &&
      typeof window !== 'undefined' &&
      !window.confirm(`Mapping for ${attendanceMapping.preview.period} is already Confirmed. Overwrite with updated mapping?`)
    ) {
      return;
    }
    setConfirmingMapping(true);
    setMappingNotice(null);
    try {
      const res = await fetch('/api/v1/salary/attendance-mapping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: selectedClientId,
          employeeId: selectedEmpId,
          salaryStructureId: initialData?.id || undefined,
          year: mappingYear,
          month: mappingMonth,
          sourceEmployeeId: sourceIdEdit.trim() || undefined,
          confirmOverwrite: isAlreadyConfirmed,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Failed to confirm monthly attendance mapping');
      }
      setMappingNotice(`Confirmed mapping for ${json.preview.period}`);
      await fetchMonthlyMapping();
    } catch (err: any) {
      setMappingNotice(err?.message || 'Error confirming mapping');
    } finally {
      setConfirmingMapping(false);
    }
  };

  // Dynamic scheduled working days based on effectiveFrom month & company work calendar
  const activeSchedWorkingDays = useMemo(() => {
    const monthStr = (effectiveFrom || '').slice(0, 7) || `${calculationYear}-09`;
    const matched = yearCalendarMetrics.find((m) => m.monthStr === monthStr);
    if (matched) return matched.scheduledWorkingDays;
    return calculateMonthCalendarMetrics(monthStr, [0]).scheduledWorkingDays;
  }, [effectiveFrom, calculationYear, yearCalendarMetrics]);

  // 12-Month Reference Rate Preview for the selected Calculation Year
  const twelveMonthPreview = useMemo(() => {
    const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return yearCalendarMetrics.map((m) => {
      const calc = calculateReferenceRates(
        {
          actualBasic: basic,
          actualDa: da,
          actualBasicPlusDa: basicPlusDa,
          actualHra: hra,
          actualOtherAllowance: otherAllowance,
          actualElWages: elWages,
          totalActual: totalActualEarnings,
          scheduledWorkingDays: m.scheduledWorkingDays,
        },
        components
      );
      return {
        ...m,
        monthName: MONTH_SHORT[(m.month || 1) - 1] || m.monthStr,
        ratePerDay: calc.ratePerDay,
        incentiveRatePerHour: calc.incentiveRatePerHour,
      };
    });
  }, [yearCalendarMetrics, basic, da, basicPlusDa, hra, otherAllowance, elWages, totalActualEarnings, components]);

  // Reference rate calculation using active formulas from Salary Component definitions
  const autoCalculatedRates = useMemo(() => {
    return calculateReferenceRates(
      {
        actualBasic: basic,
        actualDa: da,
        actualBasicPlusDa: basicPlusDa,
        actualHra: hra,
        actualOtherAllowance: otherAllowance,
        actualElWages: elWages,
        totalActual: totalActualEarnings,
        scheduledWorkingDays: activeSchedWorkingDays,
      },
      components
    );
  }, [basic, da, basicPlusDa, hra, otherAllowance, elWages, totalActualEarnings, activeSchedWorkingDays, components]);

  // Recalculate reference rates when salary components change, unless manually overridden
  useEffect(() => {
    if (!isRateOverridden) {
      setRatePerDay(autoCalculatedRates.ratePerDay);
      setIncentiveRatePerHour(autoCalculatedRates.incentiveRatePerHour);
    }
  }, [autoCalculatedRates, isRateOverridden]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedClientId) {
      setError('Please select a Client Company.');
      return;
    }
    if (!selectedEmpId) {
      setError('Please select an employee.');
      return;
    }
    if (!selectedEmployee?.current_client_id || selectedEmployee.current_client_id !== selectedClientId) {
      setError('Selected employee does not belong to the selected Client Company.');
      return;
    }
    if (!verifiedClientName) {
      setError('Cannot save Salary Master: Selected employee has no verified Client Company mapping in Employee Master.');
      return;
    }
    if (!effectiveFrom) {
      setError('Please select a valid Effective From date.');
      return;
    }
    if (totalActualEarnings <= 0) {
      setError('Total actual earnings must be greater than zero.');
      return;
    }

    // Frontend duplicate guard when creating a new salary master
    if (!initialData) {
      const knownStructures = companyStructures.length > 0 ? companyStructures : existingStructures;
      const newTo = effectiveTo || '9999-12-31';
      const duplicate = knownStructures.find((s: any) => {
        if (!s || s.employee_id !== selectedEmpId) return false;
        if (s.client_id && s.client_id !== selectedClientId) return false;
        if (!(s.is_active === 1 || s.status === 'active')) return false;
        const sFrom = String(s.effective_from_date || s.effective_from || '').slice(0, 10);
        const sTo = s.effective_to ? String(s.effective_to).slice(0, 10) : '9999-12-31';
        if (!sFrom) return false;
        return sFrom === effectiveFrom || (sFrom <= newTo && sTo >= effectiveFrom);
      });

      if (duplicate) {
        const dupFrom = String(duplicate.effective_from_date || duplicate.effective_from || '').slice(0, 10);
        setError(
          `Duplicate salary structure blocked: ${selectedEmployee.name} already has an active salary master for this company (effective from ${dupFrom}). Use Edit or Salary Revision instead.`
        );
        return;
      }
    }

    try {
      setSubmitting(true);
      const payload = {
        employeeId: selectedEmpId,
        clientId: selectedClientId,
        salaryType: 'monthly_fixed',
        basicPaise: isCompEnabled('basic') ? Math.round(Number(basic) * 100) : 0,
        daPaise: isCompEnabled('da') ? Math.round(Number(da) * 100) : 0,
        hraPaise: isCompEnabled('hra') ? Math.round(Number(hra) * 100) : 0,
        otherAllowancePaise: isCompEnabled('other_allowance') ? Math.round(Number(otherAllowance) * 100) : 0,
        elWagesPaise: isCompEnabled('el_wages') ? Math.round(Number(elWages) * 100) : 0,
        conveyancePaise: isCompEnabled('conveyance') ? Math.round(Number(conveyance) * 100) : 0,
        variableTransportPaise: isCompEnabled('variable_transport') ? Math.round(Number(variableTransport) * 100) : 0,
        washingAllowancePaise: isCompEnabled('washing_allowance') ? Math.round(Number(washingAllowance) * 100) : 0,
        components: enabledComponents.map((code, idx) => {
          const meta = EARNING_COMPONENT_CATALOG.find((m) => m.code === code)!;
          const amountRupees =
            code === 'basic' ? basic
            : code === 'da' ? da
            : code === 'hra' ? hra
            : code === 'variable_transport' ? variableTransport
            : code === 'washing_allowance' ? washingAllowance
            : code === 'other_allowance' ? otherAllowance
            : code === 'el_wages' ? elWages
            : conveyance;
          return {
            code,
            name: meta.label,
            category: 'earning' as const,
            calcType: code === 'variable_transport' || code === 'washing_allowance' ? ('formula' as const) : ('fixed' as const),
            amountPaise: Math.round(Number(amountRupees || 0) * 100),
            formulaExpression: 'configured',
            sortOrder: meta.sortOrder || idx + 1,
          };
        }),
        totalActualEarningsPaise: Math.round(totalActualEarnings * 100),
        grossSalaryPaise: Math.round(totalActualEarnings * 100),
        ratePerDayPaise: Math.round(Number(ratePerDay || 0) * 100),
        incentiveRatePerHourPaise: Math.round(Number(incentiveRatePerHour || 0) * 100),
        effectiveFrom,
        effectiveTo: effectiveTo || null,
        status,
        remarks: remarks.trim() || undefined,
        overwrite: !!initialData,
      };

      const res = await fetch('/api/v1/salary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Failed to save salary structure');
      }

      onSaved();
      onOpenChange(false);
    } catch (err: any) {
      setError(err?.message || 'Error saving salary structure');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2" style={{ color: '#14263F' }}>
            <IndianRupee className="h-5 w-5 text-[#C5A46D]" />
            {initialData ? 'Edit Salary Master Structure' : 'Create Employee Salary Master'}
          </DialogTitle>
        </DialogHeader>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {/* 1. Client Company Selection */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-700">Select Client Company *</Label>
            <Select
              value={selectedClientId}
              onValueChange={handleCompanyChange}
              disabled={!!initialData}
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="Select Client Company..." />
              </SelectTrigger>
              <SelectContent className="max-h-60">
                {activeClients.map((client) => (
                  <SelectItem key={client.id} value={client.id}>
                    {client.name} ({client.code})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* 2. Employee Selection */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-700">Select Employee *</Label>
            <Select
              value={selectedEmpId}
              onValueChange={(val) => setSelectedEmpId(val)}
              disabled={!selectedClientId || !!initialData || loadingCompanyEmps}
            >
              <SelectTrigger className="h-9 text-xs">
                <SelectValue
                  placeholder={
                    !selectedClientId
                      ? 'Select company first'
                      : loadingCompanyEmps
                      ? 'Loading employees...'
                      : 'Choose Employee...'
                  }
                />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                {selectedClientId && !initialData && (
                  <div className="p-1.5 border-b sticky top-0 bg-white z-10">
                    <div className="relative">
                      <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2 top-2" />
                      <Input
                        type="text"
                        value={empSearch}
                        onChange={(e) => setEmpSearch(e.target.value)}
                        onKeyDown={(e) => e.stopPropagation()}
                        placeholder="Search ID or Name..."
                        className="h-7 pl-7 text-xs"
                      />
                    </div>
                  </div>
                )}
                {availableCompanyEmployees.length === 0 ? (
                  <div className="py-3 px-2 text-center text-[11px] text-slate-500">
                    {loadingCompanyEmps ? 'Loading employees...' : 'No eligible employees found'}
                  </div>
                ) : (
                  availableCompanyEmployees.map((emp) => (
                    <SelectItem key={emp.id} value={emp.id}>
                      {emp.employee_code} — {emp.name}
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
          </div>

          {/* Selected Employee Info Box */}
          {selectedEmployee && (
            <div className="p-3 rounded-lg border bg-slate-50 grid grid-cols-2 gap-2 text-[11px] border-slate-200">
              <div>
                <span className="text-slate-500 block">Designation:</span>
                <span className="font-semibold text-slate-800">{selectedEmployee.designation || 'Staff'}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Client Company:</span>
                {verifiedClientName ? (
                  <span className="font-semibold text-slate-800 flex items-center gap-1">
                    <Building2 className="h-3.5 w-3.5 text-[#C5A46D] shrink-0" />
                    {verifiedClientName}
                  </span>
                ) : (
                  <span className="font-semibold text-rose-600 flex items-center gap-1">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    Missing Client Mapping
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Dates & Status */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-[11px] font-medium text-slate-700">Effective From *</Label>
              <Input
                type="date"
                className="h-8 text-xs"
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-medium text-slate-700">Effective To (Optional)</Label>
              <Input
                type="date"
                className="h-8 text-xs"
                value={effectiveTo}
                onChange={(e) => setEffectiveTo(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-medium text-slate-700">Salary Status</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="draft">Draft</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Actual Earnings Component Cards */}
          <div className="border rounded-xl p-3.5 space-y-3 bg-white" style={{ borderColor: '#E4E7EC' }}>
            <div className="flex items-center justify-between border-b pb-2" style={{ borderColor: '#F1F5F9' }}>
              <span className="font-bold text-xs" style={{ color: '#14263F' }}>
                Actual Earnings Breakdown (Monthly)
              </span>
              <div className="flex items-center gap-1.5">
                <Badge className="text-[10px] bg-[#14263F]/10 text-[#14263F] border-[#14263F]/20">
                  {enabledComponents.length} Configured Component{enabledComponents.length === 1 ? '' : 's'}
                </Badge>
                <Badge variant="outline" className="text-[10px] bg-indigo-50 text-indigo-700 border-indigo-200 font-normal">
                  + Reference Subtotal
                </Badge>
              </div>
            </div>

            {/* Dynamic Component Selector */}
            <div className="space-y-1.5 pb-2 border-b border-slate-100">
              <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider block">
                Configured Components for This Employee
              </span>
              <div className="flex flex-wrap gap-1.5">
                {EARNING_COMPONENT_CATALOG.map((cmp) => {
                  const active = isCompEnabled(cmp.code);
                  return (
                    <button
                      key={cmp.code}
                      type="button"
                      onClick={() => toggleComponent(cmp.code)}
                      className={`px-2 py-1 rounded-md text-[10px] font-medium border transition-colors ${
                        active
                          ? 'bg-[#14263F] text-white border-[#14263F]'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {active ? '✓ ' : '+ '}
                      {cmp.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {/* Basic */}
              {isCompEnabled('basic') && (
              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <Label className="text-xs font-semibold text-slate-700">1. Basic</Label>
                  <span className="text-[10px] text-slate-400">Fixed Master</span>
                </div>
                <div className="relative">
                  <span className="absolute left-2.5 top-2 text-slate-400 text-xs">₹</span>
                  <Input
                    type="number"
                    min="0"
                    step="1"
                    className="h-8 text-xs pl-6"
                    value={basic}
                    onChange={(e) => setBasic(Number(e.target.value) || 0)}
                  />
                </div>
              </div>
              )}

              {/* DA */}
              {isCompEnabled('da') && (
              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <Label className="text-xs font-semibold text-slate-700">2. DA (Dearness)</Label>
                  <span className="text-[10px] text-slate-400">Recurring</span>
                </div>
                <div className="relative">
                  <span className="absolute left-2.5 top-2 text-slate-400 text-xs">₹</span>
                  <Input
                    type="number"
                    min="0"
                    step="1"
                    className="h-8 text-xs pl-6"
                    value={da}
                    onChange={(e) => setDa(Number(e.target.value) || 0)}
                  />
                </div>
              </div>
              )}

              {/* Basic + DA Reference Subtotal */}
              <div className="sm:col-span-2 p-2.5 rounded-lg border border-indigo-100 bg-indigo-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-xs">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Label className="text-xs font-bold text-indigo-950">Basic + DA</Label>
                    <Badge className="text-[10px] bg-indigo-100 text-indigo-800 border-indigo-200 font-medium px-2 py-0.5">
                      Auto Calculated
                    </Badge>
                  </div>
                  <span className="text-[10px] text-indigo-600 block">
                    Reference Subtotal: Actual Basic + Actual DA (not an additional component)
                  </span>
                </div>
                <div className="relative shrink-0">
                  <span className="absolute left-2.5 top-2 text-indigo-400 text-xs font-semibold">₹</span>
                  <Input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    className="h-8 text-xs pl-6 font-mono font-bold text-indigo-950 bg-white border-indigo-200 cursor-not-allowed select-none w-36 text-right shadow-xs"
                    value={basicPlusDa.toLocaleString('en-IN')}
                  />
                </div>
              </div>

              {/* HRA */}
              {isCompEnabled('hra') && (
              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <Label className="text-xs font-semibold text-slate-700">HRA (Rent)</Label>
                  <span className="text-[10px] text-slate-400">Recurring</span>
                </div>
                <div className="relative">
                  <span className="absolute left-2.5 top-2 text-slate-400 text-xs">₹</span>
                  <Input
                    type="number"
                    min="0"
                    step="1"
                    className="h-8 text-xs pl-6"
                    value={hra}
                    onChange={(e) => setHra(Number(e.target.value) || 0)}
                  />
                </div>
              </div>
              )}

              {/* Variable Transport Allowance */}
              {isCompEnabled('variable_transport') && (
              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <Label className="text-xs font-semibold text-slate-700">Variable Transport Allowance</Label>
                  <span className="text-[10px] text-slate-400">Pro-rata / Cal. Days</span>
                </div>
                <div className="relative">
                  <span className="absolute left-2.5 top-2 text-slate-400 text-xs">₹</span>
                  <Input
                    type="number"
                    min="0"
                    step="1"
                    className="h-8 text-xs pl-6"
                    value={variableTransport}
                    onChange={(e) => setVariableTransport(Number(e.target.value) || 0)}
                  />
                </div>
              </div>
              )}

              {/* Washing Allowance */}
              {isCompEnabled('washing_allowance') && (
              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <Label className="text-xs font-semibold text-slate-700">Washing Allowance</Label>
                  <span className="text-[10px] text-slate-400">ROUND(/ Cal. Days)</span>
                </div>
                <div className="relative">
                  <span className="absolute left-2.5 top-2 text-slate-400 text-xs">₹</span>
                  <Input
                    type="number"
                    min="0"
                    step="1"
                    className="h-8 text-xs pl-6"
                    value={washingAllowance}
                    onChange={(e) => setWashingAllowance(Number(e.target.value) || 0)}
                  />
                </div>
              </div>
              )}

              {/* Other Allowance */}
              {isCompEnabled('other_allowance') && (
              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <Label className="text-xs font-semibold text-slate-700">Other Allowance</Label>
                  <Badge variant="outline" className="text-[9px] text-[#C5A46D] border-[#C5A46D]/40">
                    Overridable
                  </Badge>
                </div>
                <div className="relative">
                  <span className="absolute left-2.5 top-2 text-slate-400 text-xs">₹</span>
                  <Input
                    type="number"
                    min="0"
                    step="1"
                    className="h-8 text-xs pl-6"
                    value={otherAllowance}
                    onChange={(e) => setOtherAllowance(Number(e.target.value) || 0)}
                  />
                </div>
              </div>
              )}

              {/* EL Wages */}
              {isCompEnabled('el_wages') && (
              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <Label className="text-xs font-semibold text-slate-700">EL Wages (Earned Leave)</Label>
                  <Badge variant="outline" className="text-[9px] text-[#C5A46D] border-[#C5A46D]/40">
                    Overridable
                  </Badge>
                </div>
                <div className="relative">
                  <span className="absolute left-2.5 top-2 text-slate-400 text-xs">₹</span>
                  <Input
                    type="number"
                    min="0"
                    step="1"
                    className="h-8 text-xs pl-6"
                    value={elWages}
                    onChange={(e) => setElWages(Number(e.target.value) || 0)}
                  />
                </div>
              </div>
              )}

              {/* Conveyance Allowance */}
              {isCompEnabled('conveyance') && (
              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <Label className="text-xs font-semibold text-slate-700">Conveyance Allowance</Label>
                  <span className="text-[10px] text-slate-400">Pro-rata / 30 days</span>
                </div>
                <div className="relative">
                  <span className="absolute left-2.5 top-2 text-slate-400 text-xs">₹</span>
                  <Input
                    type="number"
                    min="0"
                    step="1"
                    className="h-8 text-xs pl-6"
                    value={conveyance}
                    onChange={(e) => setConveyance(Number(e.target.value) || 0)}
                  />
                </div>
              </div>
              )}
            </div>

            {/* Total Actual Earnings Banner */}
            <div
              className="p-3 rounded-lg flex items-center justify-between mt-2"
              style={{ background: 'rgba(20,38,63,0.05)', border: '1px solid rgba(20,38,63,0.12)' }}
            >
              <div>
                <span className="text-[11px] font-semibold block text-slate-700">Total Actual Earnings</span>
                <span className="text-[10px] text-slate-500">
                  Sum of {enabledComponents.length} configured component{enabledComponents.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="text-right">
                <span className="text-base font-extrabold text-[#14263F]">{formatINR(totalActualEarnings)}</span>
                <span className="text-[10px] text-slate-500 block">per month</span>
              </div>
            </div>

            {/* Reference Fields: Rate Per Day & Incentive Rate Per Hour */}
            <div className="space-y-2 mt-3 pt-3 border-t border-slate-200">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                  <span className="text-xs font-bold text-slate-800">
                    Calculation Reference Inputs (Formula Driven)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-medium text-slate-600">Year:</span>
                    <Select
                      value={String(calculationYear)}
                      onValueChange={(v) => setCalculationYear(parseInt(v, 10))}
                    >
                      <SelectTrigger className="h-6 w-[76px] text-[11px] bg-white">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[2025, 2026, 2027, 2028].map((yr) => (
                          <SelectItem key={yr} value={String(yr)} className="text-xs">
                            {yr}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {isRateOverridden ? (
                    <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-800 border-amber-300">
                      Manually Overridden
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-800 border-emerald-300 flex items-center gap-1">
                      <Sparkles className="h-2.5 w-2.5 text-emerald-600" /> Auto Calculated
                    </Badge>
                  )}
                  {isRateOverridden && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-[10px] text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50"
                      onClick={() => {
                        setIsRateOverridden(false);
                        setRatePerDay(autoCalculatedRates.ratePerDay);
                        setIncentiveRatePerHour(autoCalculatedRates.incentiveRatePerHour);
                      }}
                    >
                      Reset to Formula
                    </Button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Rate Per Day Reference Field */}
                <div className="space-y-1.5 p-3 rounded-lg bg-amber-50/70 border border-amber-200">
                  <div className="flex justify-between items-center">
                    <Label className="text-xs font-semibold text-amber-950">Rate Per Day (₹)</Label>
                    <div className="flex items-center gap-1">
                      {onConfigureComponent && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-5 px-1.5 text-[10px] gap-1 text-amber-800 hover:text-amber-950 hover:bg-amber-100"
                          onClick={() => onConfigureComponent('rate_per_day')}
                          title="Configure Rate Per Day Formula"
                        >
                          <Sliders className="h-2.5 w-2.5" /> Config
                        </Button>
                      )}
                      <Badge variant="outline" className="text-[9px] text-amber-800 border-amber-300 bg-amber-100/60">
                        Reference Field
                      </Badge>
                    </div>
                  </div>
                  <div className="relative">
                    <span className="absolute left-2.5 top-2 text-amber-700 text-xs font-bold">₹</span>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      className="h-8 text-xs pl-6 border-amber-200 bg-white focus-visible:ring-amber-500 font-semibold"
                      value={ratePerDay}
                      onChange={(e) => {
                        setIsRateOverridden(true);
                        setRatePerDay(Number(e.target.value) || 0);
                      }}
                      placeholder="e.g. 659"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-amber-900/80">
                    <span className="truncate font-mono" title={autoCalculatedRates.ratePerDayFormulaText}>
                      Formula: {autoCalculatedRates.ratePerDayFormulaText}
                    </span>
                  </div>
                  <p className="text-[9px] text-amber-700/80 italic">
                    Daily wage reference rate. Not included in Total Actual.
                  </p>
                </div>

                {/* Incentive Rate Per Hour Reference Field */}
                <div className="space-y-1.5 p-3 rounded-lg bg-blue-50/70 border border-blue-200">
                  <div className="flex justify-between items-center">
                    <Label className="text-xs font-semibold text-blue-950">Incentive Rate / Hr (₹)</Label>
                    <div className="flex items-center gap-1">
                      {onConfigureComponent && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-5 px-1.5 text-[10px] gap-1 text-blue-800 hover:text-blue-950 hover:bg-blue-100"
                          onClick={() => onConfigureComponent('incentive_rate_per_hour')}
                          title="Configure Incentive Rate Formula"
                        >
                          <Sliders className="h-2.5 w-2.5" /> Config
                        </Button>
                      )}
                      <Badge variant="outline" className="text-[9px] text-blue-800 border-blue-300 bg-blue-100/60">
                        Reference Field
                      </Badge>
                    </div>
                  </div>
                  <div className="relative">
                    <span className="absolute left-2.5 top-2 text-blue-700 text-xs font-bold">₹</span>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      className="h-8 text-xs pl-6 border-blue-200 bg-white focus-visible:ring-blue-500 font-semibold"
                      value={incentiveRatePerHour}
                      onChange={(e) => {
                        setIsRateOverridden(true);
                        setIncentiveRatePerHour(Number(e.target.value) || 0);
                      }}
                      placeholder="e.g. 71"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-blue-900/80">
                    <span className="truncate font-mono" title={autoCalculatedRates.incentiveRateFormulaText}>
                      Formula: {autoCalculatedRates.incentiveRateFormulaText}
                    </span>
                  </div>
                  <p className="text-[9px] text-blue-700/80 italic">
                    Paharpur rule: (Basic + DA) / Scheduled Working Days / 8. Not included in Total Actual.
                  </p>
                </div>
              </div>

              {/* 12-Month Reference Rate Preview Table */}
              <div className="mt-2 rounded-lg border border-slate-200 bg-white overflow-hidden">
                <div className="flex items-center justify-between px-3 py-1.5 bg-slate-50 border-b border-slate-200">
                  <span className="text-[11px] font-semibold text-slate-700">
                    12-Month Reference Rate Preview ({calculationYear})
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {loadingYearCalendar
                      ? 'Loading company calendar...'
                      : isRateOverridden
                      ? 'Formula preview shown below (manual override active above)'
                      : 'Formula Derived (Company Calendar)'}
                  </span>
                </div>
                <div className="max-h-48 overflow-y-auto">
                  <table className="w-full text-[11px] text-left">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 sticky top-0">
                      <tr>
                        <th className="py-1 px-2 font-medium">Month</th>
                        <th className="py-1 px-2 font-medium text-right">Cal Days</th>
                        <th className="py-1 px-2 font-medium text-right">W/O</th>
                        <th className="py-1 px-2 font-medium text-right">Holidays</th>
                        <th className="py-1 px-2 font-medium text-right">Sched W/D</th>
                        <th className="py-1 px-2 font-medium text-right">Rate/Day</th>
                        <th className="py-1 px-2 font-medium text-right">Inc. Rate/Hr</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {twelveMonthPreview.map((row) => {
                        const isActiveEffMonth = row.monthStr === (effectiveFrom || '').slice(0, 7);
                        return (
                          <tr
                            key={row.monthStr}
                            className={isActiveEffMonth ? 'bg-amber-50/60 font-medium' : 'hover:bg-slate-50/70'}
                          >
                            <td className="py-1 px-2 text-slate-800">{row.monthName} {row.year}</td>
                            <td className="py-1 px-2 text-right tabular-nums text-slate-600">{row.totalCalendarDays}</td>
                            <td className="py-1 px-2 text-right tabular-nums text-slate-600">{row.weeklyOffDays}</td>
                            <td className="py-1 px-2 text-right tabular-nums text-slate-600">{row.holidayDays}</td>
                            <td className="py-1 px-2 text-right tabular-nums font-semibold text-slate-800">{row.scheduledWorkingDays}</td>
                            <td className="py-1 px-2 text-right tabular-nums font-semibold text-amber-800">₹{row.ratePerDay}</td>
                            <td className="py-1 px-2 text-right tabular-nums font-semibold text-blue-800">₹{row.incentiveRatePerHour}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>

          {/* Monthly Attendance Mapping & 12-Month Tracking */}
          {selectedClientId && selectedEmpId && (
            <div className="space-y-2.5 p-3 rounded-lg border border-slate-200 bg-slate-50/70">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-indigo-600" />
                  <span className="text-xs font-bold text-slate-800">Monthly Attendance Mapping</span>
                  {attendanceMapping?.preview && (
                    <Badge
                      variant="outline"
                      className={`text-[10px] ${
                        attendanceMapping.preview.mappingStatus === 'Confirmed'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                          : attendanceMapping.preview.mappingStatus === 'Not Imported'
                          ? 'bg-rose-50 text-rose-800 border-rose-300'
                          : attendanceMapping.preview.mappingStatus === 'Warning'
                          ? 'bg-amber-50 text-amber-800 border-amber-300'
                          : 'bg-blue-50 text-blue-800 border-blue-300'
                      }`}
                    >
                      {attendanceMapping.preview.mappingStatus}
                    </Badge>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Select value={String(mappingYear)} onValueChange={(v) => setMappingYear(parseInt(v, 10))}>
                    <SelectTrigger className="h-6 w-[74px] text-[11px] bg-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[2025, 2026, 2027, 2028].map((yr) => (
                        <SelectItem key={yr} value={String(yr)} className="text-xs">
                          {yr}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select value={String(mappingMonth)} onValueChange={(v) => setMappingMonth(parseInt(v, 10))}>
                    <SelectTrigger className="h-6 w-[108px] text-[11px] bg-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {['January','February','March','April','May','June','July','August','September','October','November','December'].map((mName, idx) => (
                        <SelectItem key={idx + 1} value={String(idx + 1)} className="text-xs">
                          {mName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {loadingMapping ? (
                <div className="text-[11px] text-slate-500 py-2">Loading month-wise attendance mapping...</div>
              ) : attendanceMapping?.preview ? (
                <div className="space-y-2">
                  {attendanceMapping.preview.payrollBlocked && (
                    <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded p-2 font-medium">
                      Not Imported: No attendance uploaded for {attendanceMapping.preview.period}. Attendance-dependent payroll calculations are blocked until valid attendance is imported.
                    </div>
                  )}

                  {attendanceMapping.preview.warnings.length > 0 && !attendanceMapping.preview.payrollBlocked && (
                    <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">
                      {attendanceMapping.preview.warnings.map((w, i) => (
                        <div key={i}>{w}</div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] bg-white p-2.5 rounded border border-slate-200">
                    <div>
                      <span className="text-slate-400 block text-[10px]">ERP / Source ID</span>
                      <span className="font-semibold text-slate-800">
                        {attendanceMapping.preview.erpEmployeeId} / {attendanceMapping.preview.sourceEmployeeId}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Cal / Sched W/D</span>
                      <span className="font-semibold text-slate-800">
                        {attendanceMapping.preview.calendarDays} / {attendanceMapping.preview.scheduledWorkingDays}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">P / A / WO / PH / HD / L</span>
                      <span className="font-semibold text-slate-800">
                        {attendanceMapping.preview.presentDays} / {attendanceMapping.preview.absentDays} / {attendanceMapping.preview.weeklyOffs} / {attendanceMapping.preview.publicHolidays} / {attendanceMapping.preview.halfDays} / {attendanceMapping.preview.leaveDays}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Payable / OT Hrs</span>
                      <span className="font-semibold text-indigo-700">
                        {attendanceMapping.preview.payableDays}d / {attendanceMapping.preview.otHours}h
                      </span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-slate-400 block text-[10px]">Import Reference</span>
                      <span className="text-slate-700 truncate block">
                        {attendanceMapping.preview.importReference || 'Not Imported'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Month Rate/Day & Inc/Hr</span>
                      <span className="font-semibold text-amber-800">
                        ₹{attendanceMapping.preview.ratePerDay} / ₹{attendanceMapping.preview.incentiveRatePerHour}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Last Updated</span>
                      <span className="text-slate-600 truncate block">
                        {attendanceMapping.preview.lastUpdated ? attendanceMapping.preview.lastUpdated.slice(0, 10) : '—'}
                      </span>
                    </div>
                  </div>

                  {!attendanceMapping.preview.payrollBlocked && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] text-slate-500">Source ID:</span>
                        <Input
                          type="text"
                          value={sourceIdEdit}
                          onChange={(e) => setSourceIdEdit(e.target.value)}
                          className="h-6 w-28 text-[11px] bg-white"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        {mappingNotice && <span className="text-[10px] text-indigo-700">{mappingNotice}</span>}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={confirmingMapping}
                          onClick={handleConfirmMonthlyMapping}
                          className="h-6 px-2.5 text-[11px] bg-white border-indigo-300 text-indigo-700 hover:bg-indigo-50"
                        >
                          {confirmingMapping
                            ? 'Confirming...'
                            : attendanceMapping.preview.mappingStatus === 'Confirmed'
                            ? 'Update Confirmed Mapping'
                            : 'Confirm Monthly Mapping'}
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* 12-Month Tracking View (Click any month to switch) */}
                  <div className="rounded border border-slate-200 bg-white overflow-hidden">
                    <div className="px-2.5 py-1 bg-slate-50 border-b border-slate-200 text-[10px] font-semibold text-slate-600">
                      12-Month Attendance Tracking ({mappingYear}) — click a month to inspect
                    </div>
                    <div className="max-h-36 overflow-y-auto">
                      <table className="w-full text-[10px] text-left">
                        <thead className="bg-slate-50 text-slate-500 border-b sticky top-0">
                          <tr>
                            <th className="py-1 px-2">Month</th>
                            <th className="py-1 px-2">Import</th>
                            <th className="py-1 px-2 text-right">Sched</th>
                            <th className="py-1 px-2 text-right">Actual</th>
                            <th className="py-1 px-2 text-right">Payable</th>
                            <th className="py-1 px-2 text-right">OT</th>
                            <th className="py-1 px-2">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {attendanceMapping.yearTracking.map((row) => (
                            <tr
                              key={row.period}
                              onClick={() => setMappingMonth(row.month)}
                              className={`cursor-pointer ${
                                row.month === mappingMonth ? 'bg-indigo-50/70 font-semibold' : 'hover:bg-slate-50'
                              }`}
                            >
                              <td className="py-1 px-2">{row.monthLabel}</td>
                              <td className="py-1 px-2">{row.importStatus}</td>
                              <td className="py-1 px-2 text-right tabular-nums">{row.scheduledWorkingDays}</td>
                              <td className="py-1 px-2 text-right tabular-nums">{row.actualWorkingDays}</td>
                              <td className="py-1 px-2 text-right tabular-nums">{row.payableDays}</td>
                              <td className="py-1 px-2 text-right tabular-nums">{row.otHours}h</td>
                              <td className="py-1 px-2">{row.mappingStatus}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {/* Remarks */}
          <div className="space-y-1">
            <Label className="text-[11px] font-medium text-slate-700">Remarks / Revision Notes</Label>
            <Input
              type="text"
              placeholder="e.g. Approved initial appointment salary structure"
              className="h-8 text-xs"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
            />
          </div>

          <DialogFooter className="pt-2 gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={submitting}
              className="h-8 text-xs font-semibold shadow-sm"
              style={{ background: '#14263F', color: '#FFFFFF' }}
            >
              {submitting ? 'Saving...' : initialData ? 'Update Structure' : 'Create Salary Structure'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
