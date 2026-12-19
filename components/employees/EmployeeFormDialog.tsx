'use client';

import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { localStore } from '@/lib/local/store';
import { useAuth } from '@/lib/hooks/useAuth';
import { invalidateEmployeesCache } from '@/lib/hooks/useEmployees';
import {
  employeeFormSchema,
  type EmployeeFormValues,
  BLOOD_GROUPS,
  EMPLOYEE_STATUSES,
} from '@/lib/validations/employee';
import { getNextEmployeeCode } from '@/lib/local/counters';
import { calculateTenure } from '@/lib/security/masking';
import type { ClientCompany, Employee } from '@/lib/types/domain';
import {
  flagToFormValue,
  formValueToFlag,
  resolveEmployeeStatutoryApplicability,
} from '@/lib/payroll/applicability';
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
  FormDescription,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/components/ui/use-toast';
import { showEmployeeSuccessToast } from '@/components/employees/employeeToast';
import {
  User,
  Briefcase,
  Phone,
  CreditCard,
  Sparkles,
  ShieldAlert,
} from 'lucide-react';

interface EmployeeFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee?: Employee | null;
  clients: ClientCompany[];
  defaultClientId?: string;
  onSaved?: (savedEmployee?: any, isEdit?: boolean) => void;
}

export function EmployeeFormDialog({
  open,
  onOpenChange,
  employee,
  clients,
  defaultClientId,
  onSaved,
}: EmployeeFormDialogProps) {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'basic' | 'exit' | 'contact' | 'statutory'>('basic');
  const isEdit = Boolean(employee);

  const form = useForm<EmployeeFormValues>({
    resolver: zodResolver(employeeFormSchema),
    defaultValues: {
      slNo: undefined,
      employeeCode: '',
      oldCode: '',
      currentClientId: '',
      name: '',
      gender: '',
      dateOfBirth: '',
      dateOfJoining: '',
      fatherName: '',
      husbandName: '',
      designation: '',
      department: '',
      workLocation: '',
      status: 'active',
      actualGrossSalary: '',
      noticeGivenDate: '',
      spotResignationDate: '',
      relievingDate: '',
      yearAndMonthCompleted: '',
      reasonForLeaving: '',
      qualification: '',
      mobile: '',
      email: '',
      pan: '',
      aadharCard: '',
      bloodGroup: '',
      bankAccountNo: '',
      ifscCode: '',
      bankName: '',
      esiNumber: '',
      uan: '',
      pfNo: '',
      pfApplicable: 'inherit',
      esiApplicable: 'inherit',
      presentAddress: '',
      permanentAddress: '',
      reportingHead: '',
      remarks: '',
      address: '',
    },
  });

  const { watch, setValue } = form;
  const dojWatch = watch('dateOfJoining');
  const relievingWatch = watch('relievingDate');
  const clientWatch = watch('currentClientId');

  // Auto-generate client-specific ERP Employee ID when client selection changes in Add mode
  useEffect(() => {
    if (!open || isEdit || !clientWatch) return;
    fetch(`/api/v1/employees?nextCode=true&clientId=${encodeURIComponent(clientWatch)}`)
      .then((r) => r.json())
      .then((json) => {
        if (json?.ok && json.nextCode) {
          setValue('employeeCode', json.nextCode, { shouldValidate: true });
        }
      })
      .catch(() => {});
  }, [open, isEdit, clientWatch, setValue]);

  // Auto-calculate tenure when DOJ or Relieving date changes
  useEffect(() => {
    if (dojWatch) {
      const autoTenure = calculateTenure(dojWatch, relievingWatch);
      const current = form.getValues('yearAndMonthCompleted');
      if (!current || current === '—' || current.includes('Year') || current.includes('Month')) {
        setValue('yearAndMonthCompleted', autoTenure);
      }
    }
  }, [dojWatch, relievingWatch, form, setValue]);

  useEffect(() => {
    if (employee) {
      form.reset({
        slNo: employee.slNo,
        employeeCode: employee.employeeCode ?? employee.employeeId ?? '',
        oldCode: employee.oldCode ?? '',
        currentClientId: employee.currentClientId ?? '',
        name: employee.name ?? '',
        gender: (employee.gender as any) ?? '',
        dateOfBirth: employee.dateOfBirth ?? employee.dob ?? '',
        dateOfJoining: employee.dateOfJoining ?? employee.doj ?? '',
        fatherName: employee.fatherName ?? '',
        husbandName: employee.husbandName ?? '',
        designation: employee.designation ?? '',
        department: employee.department ?? '',
        workLocation: employee.workLocation ?? employee.location ?? '',
        status: (employee.status as any) ?? 'active',
        actualGrossSalary: employee.actualGrossSalary ?? '',
        noticeGivenDate: employee.noticeGivenDate ?? '',
        spotResignationDate: employee.spotResignationDate ?? '',
        relievingDate: employee.relievingDate ?? '',
        yearAndMonthCompleted:
          employee.yearAndMonthCompleted ??
          calculateTenure(employee.dateOfJoining ?? employee.doj, employee.relievingDate),
        reasonForLeaving: employee.reasonForLeaving ?? '',
        qualification: employee.qualification ?? '',
        mobile: employee.mobile ?? '',
        email: employee.email ?? '',
        pan: employee.pan ?? employee.panNo ?? '',
        aadharCard: employee.aadharCard ?? '',
        bloodGroup: employee.bloodGroup ?? '',
        bankAccountNo: employee.bankAccountNo ?? employee.bank?.accountNumberLast4 ?? '',
        ifscCode: employee.ifscCode ?? employee.bank?.ifsc ?? '',
        bankName: employee.bankName ?? employee.bank?.bankName ?? '',
        esiNumber: employee.esiNumber ?? employee.esiNo ?? '',
        uan: employee.uan ?? employee.uanNo ?? '',
        pfNo: employee.pfNo ?? '',
        pfApplicable: flagToFormValue(employee.pfApplicable),
        esiApplicable: flagToFormValue(employee.esiApplicable),
        presentAddress: employee.presentAddress ?? employee.address ?? '',
        permanentAddress: employee.permanentAddress ?? employee.address ?? '',
        reportingHead: employee.reportingHead ?? '',
        remarks: employee.remarks ?? '',
        address: employee.address ?? '',
      });
    } else {
      form.reset({
        slNo: undefined,
        employeeCode: '',
        oldCode: '',
        currentClientId: defaultClientId && defaultClientId !== 'all' ? defaultClientId : '',
        name: '',
        gender: '',
        dateOfBirth: '',
        dateOfJoining: new Date().toISOString().split('T')[0],
        fatherName: '',
        husbandName: '',
        designation: '',
        department: '',
        workLocation: '',
        status: 'active',
        actualGrossSalary: '',
        noticeGivenDate: '',
        spotResignationDate: '',
        relievingDate: '',
        yearAndMonthCompleted: '',
        reasonForLeaving: '',
        qualification: '',
        mobile: '',
        email: '',
        pan: '',
        aadharCard: '',
        bloodGroup: '',
        bankAccountNo: '',
        ifscCode: '',
        bankName: '',
        esiNumber: '',
        uan: '',
        pfNo: '',
        presentAddress: '',
        permanentAddress: '',
        reportingHead: '',
        remarks: '',
        address: '',
      });

      // Automatically pre-fill the next sequential ERP Employee ID if a default client is selected
      if (open && defaultClientId && defaultClientId !== 'all') {
        fetch(`/api/v1/employees?nextCode=true&clientId=${encodeURIComponent(defaultClientId)}`)
          .then((r) => r.json())
          .then((json) => {
            if (json?.ok && json.nextCode) {
              setValue('employeeCode', json.nextCode, { shouldValidate: true });
            }
          })
          .catch(() => {});
      }
    }
    setActiveTab('basic');
  }, [employee, open, clients, defaultClientId, form, setValue]);

  async function handleAutoGenerateCode() {
    try {
      const currentCid = form.getValues('currentClientId');
      if (currentCid) {
        const res = await fetch(`/api/v1/employees?nextCode=true&clientId=${encodeURIComponent(currentCid)}`);
        const json = await res.json().catch(() => null);
        if (res.ok && json?.ok && json.nextCode) {
          setValue('employeeCode', json.nextCode, { shouldValidate: true });
          return;
        }
      }
      const code = await getNextEmployeeCode();
      setValue('employeeCode', code, { shouldValidate: true });
    } catch {
      setValue('employeeCode', 'EMP0001', { shouldValidate: true });
    }
  }

  function handleCopyPresentAddress() {
    const present = form.getValues('presentAddress');
    if (present) {
      setValue('permanentAddress', present, { shouldValidate: true });
    }
  }

  async function onSubmit(values: EmployeeFormValues) {
    const userUid = user?.uid || 'admin-local';
    try {
      const cleanCode = values.employeeCode.trim().toUpperCase();

      // Resolve client name
      const selectedClient = clients.find((c) => c.id === values.currentClientId);
      const currentClientName = selectedClient?.name ?? '';

      // Auto-assign Sl No if not present
      let slNo = values.slNo;
      if (!slNo) {
        if (employee?.slNo) {
          slNo = employee.slNo;
        } else {
          slNo = 1;
        }
      }

      const tenure =
        values.yearAndMonthCompleted ||
        calculateTenure(values.dateOfJoining, values.relievingDate);

      const dbPayload = {
        employee_code: cleanCode,
        old_code: values.oldCode || null,
        current_client_id: values.currentClientId,
        name: values.name.trim(),
        gender: values.gender || null,
        date_of_birth: values.dateOfBirth || null,
        date_of_joining: values.dateOfJoining,
        father_name: values.fatherName || null,
        husband_name: values.husbandName || null,
        designation: values.designation,
        department: values.department,
        work_location: values.workLocation || null,
        mobile: values.mobile.trim(),
        email: values.email || null,
        pan: values.pan || null,
        aadhar_card: values.aadharCard || null,
        blood_group: values.bloodGroup || null,
        bank_account_no: values.bankAccountNo || null,
        ifsc_code: values.ifscCode || null,
        bank_name: values.bankName || null,
        esi_number: values.esiNumber || null,
        uan: values.uan || null,
        pf_number: values.pfNo || null,
        pf_applicable: formValueToFlag(values.pfApplicable),
        esi_applicable: formValueToFlag(values.esiApplicable),
        present_address: values.presentAddress || null,
        permanent_address: values.permanentAddress || null,
        qualification: values.qualification || null,
        reporting_head: values.reportingHead || null,
        status: values.status || 'active',
        actual_gross_salary_paise: values.actualGrossSalary ? Math.round(Number(values.actualGrossSalary) * 100) : 0,
        notice_given_date: values.noticeGivenDate || null,
        spot_resignation_date: values.spotResignationDate || null,
        relieving_date: values.relievingDate || null,
        reason_for_leaving: values.reasonForLeaving || null,
        remarks: values.remarks || null,
      };

      const res = await fetch('/api/v1/employees', {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isEdit && employee?.id ? { id: employee.id, ...dbPayload } : dbPayload),
      });

      const json = await res.json();
      if (!res.ok || !json.ok) {
        if (res.status === 409) {
          form.setError('employeeCode', { message: json.error || 'Employee ID already in use.' });
          setActiveTab('basic');
          return;
        }
        throw new Error(json.error || 'Failed to save employee');
      }

      const saved = json.employee;
      const empId = saved?.id || (isEdit && employee?.id ? employee.id : `emp_${Date.now()}`);

      const now = new Date().toISOString();
      if (isEdit && employee?.id) {
        localStore.updateDoc('employees', employee.id, {
          ...values,
          slNo,
          employeeCode: cleanCode,
          employeeId: cleanCode,
          currentClientName,
          yearAndMonthCompleted: tenure,
          address: values.presentAddress || values.permanentAddress || values.address || '',
          updatedAt: now,
          updatedBy: userUid,
        });
        showEmployeeSuccessToast({ title: 'Employee updated', description: `${values.name} (${cleanCode}) updated successfully.` });
      } else {
        localStore.setDoc('employees', empId, {
          id: empId,
          ...values,
          slNo,
          employeeCode: cleanCode,
          employeeId: cleanCode,
          currentClientName,
          yearAndMonthCompleted: tenure,
          address: values.presentAddress || values.permanentAddress || values.address || '',
          createdAt: now,
          createdBy: userUid,
          updatedAt: now,
          updatedBy: userUid,
        });

        showEmployeeSuccessToast({ title: 'Employee added', description: `${values.name} (${cleanCode}) created successfully.` });
      }

      invalidateEmployeesCache();
      onOpenChange(false);
      onSaved?.(saved, isEdit);
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  }

  const { isSubmitting, errors } = form.formState;

  const basicFields = [
    'employeeCode', 'oldCode', 'currentClientId', 'name', 'gender',
    'dateOfBirth', 'dateOfJoining', 'fatherName', 'husbandName',
    'designation', 'department', 'workLocation', 'mobile'
  ];
  const exitFields = [
    'status', 'actualGrossSalary', 'noticeGivenDate', 'spotResignationDate',
    'relievingDate', 'yearAndMonthCompleted', 'reasonForLeaving', 'remarks'
  ];
  const contactFields = [
    'mobile', 'email', 'presentAddress', 'permanentAddress', 'qualification', 'reportingHead'
  ];
  const statutoryFields = [
    'pan', 'aadharCard', 'bloodGroup', 'bankAccountNo', 'ifscCode', 'bankName',
    'esiNumber', 'uan', 'pfNo'
  ];

  const onInvalid = (fieldErrors: typeof errors) => {
    const errorKeys = Object.keys(fieldErrors);
    if (errorKeys.length === 0) return;

    let targetTab: 'basic' | 'exit' | 'contact' | 'statutory' = 'basic';
    for (const key of errorKeys) {
      if (basicFields.includes(key)) { targetTab = 'basic'; break; }
      if (contactFields.includes(key)) { targetTab = 'contact'; break; }
      if (exitFields.includes(key)) { targetTab = 'exit'; break; }
      if (statutoryFields.includes(key)) { targetTab = 'statutory'; break; }
    }

    setActiveTab(targetTab);
    const firstKey = errorKeys[0] as keyof typeof fieldErrors;
    const firstMsg = fieldErrors[firstKey]?.message || 'Please check the required fields';
    toast({
      variant: 'destructive',
      title: 'Incomplete Required Fields',
      description: String(firstMsg),
    });
  };

  const basicHasError = Object.keys(errors).some((k) => basicFields.includes(k));
  const exitHasError = Object.keys(errors).some((k) => exitFields.includes(k));
  const contactHasError = Object.keys(errors).some((k) => contactFields.includes(k));
  const statutoryHasError = Object.keys(errors).some((k) => statutoryFields.includes(k));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center justify-between pr-6">
            <div>
              <DialogTitle className="text-xl font-bold text-slate-900">
                {isEdit ? `Edit Employee — ${employee?.name}` : 'Add New Employee Master'}
              </DialogTitle>
              <p className="text-xs text-slate-500 mt-1">
                36 Employee Master Fields · Gowtham Enterprises Facility Management ERP
              </p>
            </div>
            {employee?.slNo && (
              <span className="text-xs font-mono bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded">
                Sl No: #{employee.slNo}
              </span>
            )}
          </div>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit, onInvalid)} className="space-y-6">
            <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)} className="w-full">
              <TabsList className="grid grid-cols-2 sm:grid-cols-4 w-full h-auto p-1 bg-slate-100">
                <TabsTrigger value="basic" className="text-xs py-2 data-[state=active]:bg-white relative">
                  <User className="h-3.5 w-3.5 mr-1.5 text-blue-600" />
                  1. Basic & Deployment
                  {basicHasError && <span className="ml-1.5 h-2 w-2 rounded-full bg-red-500 inline-block" />}
                </TabsTrigger>
                <TabsTrigger value="exit" className="text-xs py-2 data-[state=active]:bg-white relative">
                  <Briefcase className="h-3.5 w-3.5 mr-1.5 text-indigo-600" />
                  2. Salary & Exit
                  {exitHasError && <span className="ml-1.5 h-2 w-2 rounded-full bg-red-500 inline-block" />}
                </TabsTrigger>
                <TabsTrigger value="contact" className="text-xs py-2 data-[state=active]:bg-white relative">
                  <Phone className="h-3.5 w-3.5 mr-1.5 text-emerald-600" />
                  3. Contact & Address
                  {contactHasError && <span className="ml-1.5 h-2 w-2 rounded-full bg-red-500 inline-block" />}
                </TabsTrigger>
                <TabsTrigger value="statutory" className="text-xs py-2 data-[state=active]:bg-white relative">
                  <CreditCard className="h-3.5 w-3.5 mr-1.5 text-amber-600" />
                  4. Bank & Statutory
                  {statutoryHasError && <span className="ml-1.5 h-2 w-2 rounded-full bg-red-500 inline-block" />}
                </TabsTrigger>
              </TabsList>

              {/* TAB 1: Basic & Employment Details */}
              <TabsContent value="basic" className="space-y-4 pt-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {/* 2. Employee ID */}
                  <FormField
                    control={form.control}
                    name="employeeCode"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">2. ERP Employee ID (Auto-Generated) *</FormLabel>
                        <div className="flex gap-1.5">
                          <FormControl>
                            <Input
                              placeholder="Auto-generated from company"
                              className="font-mono text-xs uppercase bg-slate-50 text-slate-700 cursor-not-allowed"
                              readOnly
                              {...field}
                            />
                          </FormControl>
                          {!isEdit && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={handleAutoGenerateCode}
                              className="shrink-0 text-xs px-2.5 h-10"
                              title="Auto-generate next sequential ERP ID"
                            >
                              <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                            </Button>
                          )}
                        </div>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 3. OLD CODE */}
                  <FormField
                    control={form.control}
                    name="oldCode"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">3. Client Employee ID / Legacy Ref (Optional)</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g. GE3P0007 (optional legacy client ID)" className="text-xs font-mono" {...field} />
                        </FormControl>
                        <FormDescription className="text-[10px] text-slate-400">
                          Optional legacy reference. ERP uses primary ERP Employee ID above.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 4. Company Name */}
                  <FormField
                    control={form.control}
                    name="currentClientId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">4. Company Name *</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger className="text-xs">
                              <SelectValue placeholder="Select Company / Client" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {clients.map((c) => (
                              <SelectItem key={c.id} value={c.id} className="text-xs">
                                {c.name} ({c.code})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 5. Employee Name */}
                  <FormField
                    control={form.control}
                    name="name"
                    render={({ field }) => (
                      <FormItem className="sm:col-span-2">
                        <FormLabel className="text-xs font-semibold">5. Employee Name *</FormLabel>
                        <FormControl>
                          <Input placeholder="Full Name as per records" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 6. Gender */}
                  <FormField
                    control={form.control}
                    name="gender"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">6. Gender *</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger className="text-xs">
                              <SelectValue placeholder="Select Gender" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="male" className="text-xs">Male</SelectItem>
                            <SelectItem value="female" className="text-xs">Female</SelectItem>
                            <SelectItem value="other" className="text-xs">Other</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 7. DOB */}
                  <FormField
                    control={form.control}
                    name="dateOfBirth"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">7. DOB (Date of Birth)</FormLabel>
                        <FormControl>
                          <Input type="date" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 8. DOJ */}
                  <FormField
                    control={form.control}
                    name="dateOfJoining"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">8. DOJ (Date of Joining) *</FormLabel>
                        <FormControl>
                          <Input type="date" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 9. Father Name */}
                  <FormField
                    control={form.control}
                    name="fatherName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">9. Father Name</FormLabel>
                        <FormControl>
                          <Input placeholder="Father's full name" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 10. Husband Name */}
                  <FormField
                    control={form.control}
                    name="husbandName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">10. Husband Name</FormLabel>
                        <FormControl>
                          <Input placeholder="If applicable" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 11. Designation */}
                  <FormField
                    control={form.control}
                    name="designation"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">11. Designation *</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g. Facility Supervisor" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 12. Department */}
                  <FormField
                    control={form.control}
                    name="department"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">12. Department *</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g. Operations / Housekeeping" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 13. Location */}
                  <FormField
                    control={form.control}
                    name="workLocation"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">13. Location</FormLabel>
                        <FormControl>
                          <Input placeholder="Site / Plant / Office" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 14. Status */}
                  <FormField
                    control={form.control}
                    name="status"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">14. Status *</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger className="text-xs">
                              <SelectValue placeholder="Select Status" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="active" className="text-xs">Active</SelectItem>
                            <SelectItem value="inactive" className="text-xs">Inactive</SelectItem>
                            <SelectItem value="resigned" className="text-xs">Resigned</SelectItem>
                            <SelectItem value="relieved" className="text-xs">Relieved</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 22. Mobile (accessible directly on Tab 1 for fast onboarding) */}
                  <FormField
                    control={form.control}
                    name="mobile"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">22. Mobile Number *</FormLabel>
                        <FormControl>
                          <Input placeholder="10-digit Mobile (e.g. 9840123456)" maxLength={15} className="font-mono text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 21. Qualification */}
                  <FormField
                    control={form.control}
                    name="qualification"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">21. Qualification</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g. 10th / 12th / ITI / Diploma" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 35. Reporting Head */}
                  <FormField
                    control={form.control}
                    name="reportingHead"
                    render={({ field }) => (
                      <FormItem className="sm:col-span-2">
                        <FormLabel className="text-xs font-semibold">35. Reporting Head</FormLabel>
                        <FormControl>
                          <Input placeholder="Reporting Manager / Site Supervisor" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 36. Remarks */}
                  <FormField
                    control={form.control}
                    name="remarks"
                    render={({ field }) => (
                      <FormItem className="sm:col-span-3">
                        <FormLabel className="text-xs font-semibold">36. Remarks</FormLabel>
                        <FormControl>
                          <Textarea rows={2} placeholder="Internal operational remarks or notes" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </TabsContent>

              {/* TAB 2: Compensation & Exit Tracking */}
              <TabsContent value="exit" className="space-y-4 pt-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* 15. Actual Gross Salary / Rate */}
                  <FormField
                    control={form.control}
                    name="actualGrossSalary"
                    render={({ field }) => (
                      <FormItem className="sm:col-span-2">
                        <FormLabel className="text-xs font-semibold">15. Actual Gross Salary / Rate</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g. 25000 (Monthly) or 850 (Daily Rate)" className="text-xs" {...field} />
                        </FormControl>
                        <FormDescription className="text-[11px]">
                          Enter monthly gross salary amount or agreed contract billing rate.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 16. Notice Given Date */}
                  <FormField
                    control={form.control}
                    name="noticeGivenDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">16. Notice Given Date</FormLabel>
                        <FormControl>
                          <Input type="date" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 17. Spot Resignation Letter Date */}
                  <FormField
                    control={form.control}
                    name="spotResignationDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">17. Spot Resignation Letter Date</FormLabel>
                        <FormControl>
                          <Input type="date" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 18. Relieving Date */}
                  <FormField
                    control={form.control}
                    name="relievingDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">18. Relieving Date</FormLabel>
                        <FormControl>
                          <Input type="date" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 19. Year And Month Completed */}
                  <FormField
                    control={form.control}
                    name="yearAndMonthCompleted"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">19. Year And Month Completed</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g. 1 Year 4 Months (auto-computed from DOJ)" className="text-xs" {...field} />
                        </FormControl>
                        <FormDescription className="text-[11px]">
                          Auto-calculated from DOJ and Relieving Date (or current date).
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 20. Reason For Leaving */}
                  <FormField
                    control={form.control}
                    name="reasonForLeaving"
                    render={({ field }) => (
                      <FormItem className="sm:col-span-2">
                        <FormLabel className="text-xs font-semibold">20. Reason For Leaving</FormLabel>
                        <FormControl>
                          <Textarea rows={2} placeholder="e.g. Personal reasons, Higher studies, Relocation" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </TabsContent>

              {/* TAB 3: Contact & Address */}
              <TabsContent value="contact" className="space-y-4 pt-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {/* 22. Mobile */}
                  <FormField
                    control={form.control}
                    name="mobile"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">22. Mobile *</FormLabel>
                        <FormControl>
                          <Input placeholder="10-digit mobile number" maxLength={10} className="text-xs font-mono" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 23. Email */}
                  <FormField
                    control={form.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">23. Email</FormLabel>
                        <FormControl>
                          <Input type="email" placeholder="employee@example.com" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 26. Blood Group */}
                  <FormField
                    control={form.control}
                    name="bloodGroup"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">26. Blood Group</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger className="text-xs">
                              <SelectValue placeholder="Select Blood Group" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {BLOOD_GROUPS.filter(Boolean).map((bg) => (
                              <SelectItem key={bg} value={bg} className="text-xs font-mono">
                                {bg}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 33. Present Address */}
                  <FormField
                    control={form.control}
                    name="presentAddress"
                    render={({ field }) => (
                      <FormItem className="sm:col-span-3">
                        <div className="flex items-center justify-between">
                          <FormLabel className="text-xs font-semibold">33. Present Address</FormLabel>
                        </div>
                        <FormControl>
                          <Textarea rows={2} placeholder="Current residential address with pincode" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 34. Permanent Address */}
                  <FormField
                    control={form.control}
                    name="permanentAddress"
                    render={({ field }) => (
                      <FormItem className="sm:col-span-3">
                        <div className="flex items-center justify-between">
                          <FormLabel className="text-xs font-semibold">34. Permanent Address</FormLabel>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={handleCopyPresentAddress}
                            className="text-[11px] h-6 px-2 text-blue-600 hover:text-blue-700"
                          >
                            Copy Present Address
                          </Button>
                        </div>
                        <FormControl>
                          <Textarea rows={2} placeholder="Native / permanent address with pincode" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </TabsContent>

              {/* TAB 4: Bank & Statutory (Restricted/Sensitive) */}
              <TabsContent value="statutory" className="space-y-4 pt-4">
                <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-xs text-amber-900 flex items-start gap-2.5">
                  <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-amber-950">Sensitive PII & Statutory Protection</p>
                    <p className="text-[11px] text-amber-800 leading-relaxed">
                      Statutory numbers and banking credentials are encrypted and masked in regular views. Only authorized administrators can view full digits.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* 24. PAN No */}
                  <FormField
                    control={form.control}
                    name="pan"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">24. PAN No</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g. ABCDE1234F" maxLength={10} className="font-mono text-xs uppercase" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 25. AADHAR CARD */}
                  <FormField
                    control={form.control}
                    name="aadharCard"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">25. AADHAR CARD</FormLabel>
                        <FormControl>
                          <Input placeholder="12-digit Aadhaar Number" maxLength={14} className="font-mono text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 27. Bank Account No */}
                  <FormField
                    control={form.control}
                    name="bankAccountNo"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">27. Bank Account No</FormLabel>
                        <FormControl>
                          <Input placeholder="Account Number" className="font-mono text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 28. IFSC Code */}
                  <FormField
                    control={form.control}
                    name="ifscCode"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">28. IFSC Code</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g. HDFC0001234" maxLength={11} className="font-mono text-xs uppercase" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 29. Bank Name */}
                  <FormField
                    control={form.control}
                    name="bankName"
                    render={({ field }) => (
                      <FormItem className="sm:col-span-2">
                        <FormLabel className="text-xs font-semibold">29. Bank Name</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g. HDFC Bank / State Bank of India / ICICI Bank" className="text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 30. ESI No */}
                  <FormField
                    control={form.control}
                    name="esiNumber"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">30. ESI No</FormLabel>
                        <FormControl>
                          <Input placeholder="10 or 17 digit IP Insurance No" className="font-mono text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 31. UAN No */}
                  <FormField
                    control={form.control}
                    name="uan"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold">31. UAN No</FormLabel>
                        <FormControl>
                          <Input placeholder="12-digit Universal Account No" maxLength={12} className="font-mono text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* 32. PF No */}
                  <FormField
                    control={form.control}
                    name="pfNo"
                    render={({ field }) => (
                      <FormItem className="sm:col-span-2">
                        <FormLabel className="text-xs font-semibold">32. PF No (Member ID)</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g. TN/MAS/1009876/0001" className="font-mono text-xs" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                {/* PF & ESI Applicability */}
                {(() => {
                  const selectedCompany = clients.find((c) => c.id === clientWatch);
                  const pfWatch = form.watch('pfApplicable');
                  const esiWatch = form.watch('esiApplicable');
                  const resolved = resolveEmployeeStatutoryApplicability({
                    employeePfApplicable: formValueToFlag(pfWatch),
                    employeeEsiApplicable: formValueToFlag(esiWatch),
                    companyDefaultPfApplicable: selectedCompany?.defaultPfApplicable ?? null,
                    companyDefaultEsiApplicable: selectedCompany?.defaultEsiApplicable ?? null,
                  });
                  const renderBadge = (val: boolean | null, source: string) => {
                    const label = val === null ? 'Unconfigured' : val ? 'Yes' : 'No';
                    const srcLabel =
                      source === 'employee_override'
                        ? 'Employee Override'
                        : source === 'company_default'
                        ? 'Company Default'
                        : 'Unconfigured';
                    const cls =
                      val === null
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : val
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-100 text-slate-700 border-slate-200';
                    return (
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-medium ${cls}`}>
                        Effective: <strong>{label}</strong> ({srcLabel})
                      </span>
                    );
                  };
                  return (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                      <div>
                        <p className="text-xs font-semibold text-slate-900">PF &amp; ESI Applicability</p>
                        <p className="text-[11px] text-slate-500">
                          Override company defaults individually or keep Inherit Company Default.
                        </p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <FormField
                          control={form.control}
                          name="pfApplicable"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs font-semibold">PF Applicable</FormLabel>
                              <Select value={field.value || 'inherit'} onValueChange={field.onChange}>
                                <FormControl>
                                  <SelectTrigger className="h-8 text-xs bg-white">
                                    <SelectValue />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  <SelectItem value="inherit">Inherit Company Default</SelectItem>
                                  <SelectItem value="yes">Yes (Employee Override)</SelectItem>
                                  <SelectItem value="no">No (Employee Override)</SelectItem>
                                </SelectContent>
                              </Select>
                              <div className="pt-1">{renderBadge(resolved.pfApplicable, resolved.pfSource)}</div>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={form.control}
                          name="esiApplicable"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel className="text-xs font-semibold">ESI Applicable</FormLabel>
                              <Select value={field.value || 'inherit'} onValueChange={field.onChange}>
                                <FormControl>
                                  <SelectTrigger className="h-8 text-xs bg-white">
                                    <SelectValue />
                                  </SelectTrigger>
                                </FormControl>
                                <SelectContent>
                                  <SelectItem value="inherit">Inherit Company Default</SelectItem>
                                  <SelectItem value="yes">Yes (Employee Override)</SelectItem>
                                  <SelectItem value="no">No (Employee Override)</SelectItem>
                                </SelectContent>
                              </Select>
                              <div className="pt-1">{renderBadge(resolved.esiApplicable, resolved.esiSource)}</div>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                    </div>
                  );
                })()}
              </TabsContent>
            </Tabs>

            <DialogFooter className="gap-2 sm:gap-0 pt-3 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={isSubmitting}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting}
                className="bg-slate-900 hover:bg-slate-800 text-xs px-6"
              >
                {isSubmitting ? 'Saving Master Data…' : isEdit ? 'Save Changes' : 'Create Employee Master'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
