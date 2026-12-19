'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/hooks/useAuth';
import { canViewSensitivePii } from '@/lib/auth/roles';
import {
  maskAadhaar,
  maskBankAccount,
  maskPan,
  maskUan,
  maskPf,
  maskEsi,
  calculateTenure,
} from '@/lib/security/masking';
import type {
  Employee,
  ClientCompany,
  EmployeeAssignment,
  RecordStatus,
} from '@/lib/types/domain';
import { EmployeeFormDialog } from '@/components/employees/EmployeeFormDialog';
import { TransferDialog } from '@/components/employees/TransferDialog';
import { EmployeeStatusDialog } from '@/components/employees/EmployeeStatusDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EmployeeAttendanceHistoryTab } from '@/components/employees/EmployeeAttendanceHistoryTab';
import {
  ArrowLeft,
  Pencil,
  ArrowLeftRight,
  User,
  Briefcase,
  Clock,
  CreditCard,
  Phone,
  Eye,
  EyeOff,
  Building2,
  Calendar,
  CalendarDays,
  AlertCircle,
  FileText,
} from 'lucide-react';

function InfoRow({
  label,
  value,
  fieldNo,
  isMono,
}: {
  label: string;
  value?: string | number | null;
  fieldNo?: number;
  isMono?: boolean;
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 sm:gap-4 py-2.5 border-b border-slate-100 last:border-0 items-center">
      <div className="flex items-center gap-1.5">
        {fieldNo && (
          <span className="text-[10px] font-mono text-slate-400 bg-slate-50 px-1 py-0.5 rounded">
            #{fieldNo}
          </span>
        )}
        <span className="text-xs text-slate-500 font-medium">{label}</span>
      </div>
      <span className={`text-xs text-slate-900 font-medium break-all ${isMono ? 'font-mono' : ''}`}>
        {value || '—'}
      </span>
    </div>
  );
}

export default function EmployeeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { userDoc } = useAuth();

  const [employee, setEmployee] = useState<Employee | null>(null);
  const [assignments, setAssignments] = useState<EmployeeAssignment[]>([]);
  const [clients, setClients] = useState<ClientCompany[]>([]);
  const [loading, setLoading] = useState(true);
  const [showSensitive, setShowSensitive] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [newStatus, setNewStatus] = useState<RecordStatus>('inactive');

  const canReveal = canViewSensitivePii(userDoc?.role);

  async function loadData(signal?: AbortSignal) {
    setLoading(true);
    try {
      // 1. Primary path: Fetch from SQLite API
      const [empRes, clientsRes] = await Promise.all([
        fetch(`/api/v1/employees?id=${encodeURIComponent(id)}`, { signal }),
        fetch(`/api/v1/clients`, { signal }),
      ]);

      if (signal?.aborted) return;

      let empData: any = null;
      if (empRes.ok) {
        const json = await empRes.json();
        empData = json.employee || json.employees?.[0];
      }

      if (clientsRes.ok && !signal?.aborted) {
        const cJson = await clientsRes.json();
        setClients(cJson.clients || []);
      }

      if (empData && !signal?.aborted) {
        const d = empData;
        setEmployee({
          id: d.id,
          employeeCode: d.employee_code || d.employeeCode,
          oldCode: d.old_code || d.oldCode,
          name: d.name,
          gender: d.gender,
          dateOfBirth: d.date_of_birth || d.dateOfBirth,
          dateOfJoining: d.date_of_joining || d.dateOfJoining,
          fatherName: d.father_name || d.fatherName,
          husbandName: d.husband_name || d.husbandName,
          designation: d.designation,
          department: d.department,
          currentClientId: d.current_client_id || d.currentClientId,
          currentClientName: d.current_client_name || d.currentClientName,
          workLocation: d.work_location || d.workLocation,
          status: d.status,
          actualGrossSalary: d.actual_gross_salary_paise ? d.actual_gross_salary_paise / 100 : (d.actualGrossSalary || null),
          noticeGivenDate: d.notice_given_date || d.noticeGivenDate,
          spotResignationDate: d.spot_resignation_date || d.spotResignationDate,
          relievingDate: d.relieving_date || d.relievingDate,
          yearAndMonthCompleted: d.year_and_month_completed || d.yearAndMonthCompleted,
          reasonForLeaving: d.reason_for_leaving || d.reasonForLeaving,
          qualification: d.qualification,
          mobile: d.mobile,
          email: d.email,
          pan: d.pan || d.panNo,
          panNo: d.pan || d.panNo,
          aadharCard: d.aadhar_card || d.aadharCard,
          bloodGroup: d.blood_group || d.bloodGroup,
          bankAccountNo: d.bank_account_no || d.bankAccountNo,
          ifscCode: d.ifsc_code || d.ifscCode,
          bankName: d.bank_name || d.bankName,
          esiNumber: d.esi_number || d.esiNumber || d.esiNo,
          esiNo: d.esi_number || d.esiNumber || d.esiNo,
          uan: d.uan || d.uanNo,
          uanNo: d.uan || d.uanNo,
          pfNo: d.pf_number || d.pfNo,
          presentAddress: d.present_address || d.presentAddress || d.address,
          permanentAddress: d.permanent_address || d.permanentAddress || d.address,
          address: d.present_address || d.permanent_address || d.address,
          reportingHead: d.reporting_head || d.reportingHead,
          remarks: d.remarks,
          createdAt: d.created_at || d.createdAt,
          updatedAt: d.updated_at || d.updatedAt,
        } as unknown as Employee);
        return;
      }

      // 2. Secondary fallback: localStore
      try {
        const { localStore } = await import('@/lib/local/store');
        const localDoc = localStore.getDoc('employees', id);
        if (localDoc && !signal?.aborted) {
          setEmployee(localDoc as Employee);
          return;
        }
      } catch {
        // ignore
      }

      if (!signal?.aborted) {
        router.replace('/employees');
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError' && !signal?.aborted) {
        router.replace('/employees');
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    loadData(controller.signal);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!employee) return null;

  const tenure =
    employee.yearAndMonthCompleted ||
    calculateTenure(employee.dateOfJoining ?? employee.doj, employee.relievingDate);

  const statusBadgeVariant =
    employee.status === 'active'
      ? 'success'
      : employee.status === 'resigned'
      ? 'warning'
      : employee.status === 'relieved'
      ? 'info'
      : 'secondary';

  return (
    <div className="space-y-6">
      {/* Back button */}
      <div>
        <Button
          variant="ghost"
          size="sm"
          className="text-slate-500 hover:text-slate-900 -ml-2 text-xs"
          onClick={() => router.push('/employees')}
        >
          <ArrowLeft className="h-3.5 w-3.5 mr-1" />
          Back to Employees
        </Button>
      </div>

      {/* Header Profile Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
        <div className="flex items-center gap-4">
          <div className="h-14 w-14 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold text-xl shrink-0">
            {employee.name.charAt(0).toUpperCase()}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold text-slate-900 leading-tight">{employee.name}</h1>
              <Badge variant={statusBadgeVariant as any} className="capitalize text-xs">
                {employee.status}
              </Badge>
              {employee.slNo && (
                <span className="text-[11px] font-mono bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded">
                  Sl No #{employee.slNo}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 mt-1 text-xs text-slate-500 flex-wrap">
              <span className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-slate-700 font-semibold">
                ID: {employee.employeeCode || employee.employeeId}
              </span>
              {employee.oldCode && (
                <span className="font-mono text-slate-400">OLD: {employee.oldCode}</span>
              )}
              <span>·</span>
              <span className="font-medium text-slate-700">{employee.designation}</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1 text-slate-600">
                <Building2 className="h-3 w-3 text-slate-400" />
                {employee.currentClientName || 'Unassigned'}
              </span>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={() => setFormOpen(true)}
          >
            <Pencil className="h-3.5 w-3.5 mr-1.5" />
            Edit Master
          </Button>

          {employee.status === 'active' && (
            <Button
              variant="outline"
              size="sm"
              className="text-xs"
              onClick={() => setTransferOpen(true)}
            >
              <ArrowLeftRight className="h-3.5 w-3.5 mr-1.5" />
              Site Transfer
            </Button>
          )}

          {employee.status === 'active' ? (
            <Button
              variant="outline"
              size="sm"
              className="text-xs text-amber-700 hover:bg-amber-50 border-amber-200"
              onClick={() => {
                setNewStatus('inactive');
                setStatusOpen(true);
              }}
            >
              Deactivate
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="text-xs text-emerald-700 hover:bg-emerald-50 border-emerald-200"
              onClick={() => {
                setNewStatus('active');
                setStatusOpen(true);
              }}
            >
              Reactivate
            </Button>
          )}
        </div>
      </div>

      {/* 36 Master Fields Tabs */}
      <Tabs defaultValue="basic" className="space-y-4">
        <TabsList className="grid grid-cols-2 sm:grid-cols-6 w-full h-auto p-1 bg-slate-100">
          <TabsTrigger value="basic" className="text-xs py-2 data-[state=active]:bg-white">
            <User className="h-3.5 w-3.5 mr-1.5 text-blue-600" />
            Basic & Deployment
          </TabsTrigger>
          <TabsTrigger value="exit" className="text-xs py-2 data-[state=active]:bg-white">
            <Briefcase className="h-3.5 w-3.5 mr-1.5 text-indigo-600" />
            Salary & Exit
          </TabsTrigger>
          <TabsTrigger value="contact" className="text-xs py-2 data-[state=active]:bg-white">
            <Phone className="h-3.5 w-3.5 mr-1.5 text-emerald-600" />
            Contact & Address
          </TabsTrigger>
          <TabsTrigger value="statutory" className="text-xs py-2 data-[state=active]:bg-white">
            <CreditCard className="h-3.5 w-3.5 mr-1.5 text-amber-600" />
            Bank & Statutory
          </TabsTrigger>
          <TabsTrigger value="transfers" className="text-xs py-2 data-[state=active]:bg-white">
            <Clock className="h-3.5 w-3.5 mr-1.5 text-slate-600" />
            Transfers ({assignments.length})
          </TabsTrigger>
          <TabsTrigger value="attendance" className="text-xs py-2 data-[state=active]:bg-white">
            <CalendarDays className="h-3.5 w-3.5 mr-1.5 text-blue-600" />
            Attendance History
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: Basic & Employment Details */}
        <TabsContent value="basic">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs uppercase tracking-wide text-slate-500 font-semibold">
                  Personal Identity
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-0">
                <InfoRow fieldNo={1} label="Sl No" value={employee.slNo ? `#${employee.slNo}` : '—'} />
                <InfoRow fieldNo={2} label="ERP Employee ID" value={employee.employeeCode || employee.employeeId} isMono />
                <InfoRow fieldNo={3} label="Client ID (Legacy Ref)" value={employee.oldCode} isMono />
                <InfoRow fieldNo={5} label="Employee Name" value={employee.name} />
                <InfoRow fieldNo={6} label="Gender" value={employee.gender ? employee.gender.toUpperCase() : '—'} />
                <InfoRow fieldNo={7} label="DOB (Date of Birth)" value={employee.dateOfBirth || employee.dob} />
                <InfoRow fieldNo={9} label="Father Name" value={employee.fatherName} />
                <InfoRow fieldNo={10} label="Husband Name" value={employee.husbandName} />
                <InfoRow fieldNo={21} label="Qualification" value={employee.qualification} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs uppercase tracking-wide text-slate-500 font-semibold">
                  Client Deployment
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-0">
                <InfoRow fieldNo={4} label="Company Name" value={employee.currentClientName} />
                <InfoRow fieldNo={8} label="DOJ (Date of Joining)" value={employee.dateOfJoining || employee.doj} />
                <InfoRow fieldNo={11} label="Designation" value={employee.designation} />
                <InfoRow fieldNo={12} label="Department" value={employee.department} />
                <InfoRow fieldNo={13} label="Location" value={employee.workLocation || employee.location} />
                <InfoRow fieldNo={14} label="Status" value={employee.status?.toUpperCase()} />
                <InfoRow fieldNo={35} label="Reporting Head" value={employee.reportingHead} />
                <InfoRow fieldNo={36} label="Remarks" value={employee.remarks} />
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* TAB 2: Compensation & Exit Tracking */}
        <TabsContent value="exit">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs uppercase tracking-wide text-slate-500 font-semibold">
                  Salary & Remuneration
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-0">
                <InfoRow
                  fieldNo={15}
                  label="Actual Gross Salary / Rate"
                  value={
                    employee.actualGrossSalary
                      ? `₹${Number(employee.actualGrossSalary).toLocaleString('en-IN')}`
                      : '—'
                  }
                  isMono
                />
                <InfoRow fieldNo={8} label="Date of Joining" value={employee.dateOfJoining || employee.doj} />
                <InfoRow fieldNo={19} label="Year And Month Completed" value={tenure} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs uppercase tracking-wide text-slate-500 font-semibold">
                  Exit & Separation Tracking
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-0">
                <InfoRow fieldNo={16} label="Notice Given Date" value={employee.noticeGivenDate} />
                <InfoRow fieldNo={17} label="Spot Resignation Letter Date" value={employee.spotResignationDate} />
                <InfoRow fieldNo={18} label="Relieving Date" value={employee.relievingDate} />
                <InfoRow fieldNo={20} label="Reason For Leaving" value={employee.reasonForLeaving} />
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* TAB 3: Contact & Address */}
        <TabsContent value="contact">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs uppercase tracking-wide text-slate-500 font-semibold">
                  Contact Information
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-0">
                <InfoRow fieldNo={22} label="Mobile Number" value={employee.mobile} isMono />
                <InfoRow fieldNo={23} label="Email Address" value={employee.email} />
                <InfoRow fieldNo={26} label="Blood Group" value={employee.bloodGroup} isMono />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-xs uppercase tracking-wide text-slate-500 font-semibold">
                  Address Details
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-0">
                <InfoRow
                  fieldNo={33}
                  label="Present Address"
                  value={employee.presentAddress || employee.address}
                />
                <InfoRow
                  fieldNo={34}
                  label="Permanent Address"
                  value={employee.permanentAddress || employee.address}
                />
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* TAB 4: Bank & Statutory (PII Protected) */}
        <TabsContent value="statutory">
          <Card>
            <CardHeader className="pb-3 border-b border-slate-100 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-xs uppercase tracking-wide text-slate-500 font-semibold">
                  Statutory & Banking Credentials (Restricted Access)
                </CardTitle>
                <p className="text-xs text-slate-400 mt-0.5">
                  Masked by default in accordance with Indian PII & statutory guidelines.
                </p>
              </div>
              {canReveal && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowSensitive((v) => !v)}
                  className="text-xs h-8"
                >
                  {showSensitive ? (
                    <>
                      <EyeOff className="h-3.5 w-3.5 mr-1.5" />
                      Mask Numbers
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5 mr-1.5" />
                      Reveal Full Digits
                    </>
                  )}
                </Button>
              )}
            </CardHeader>

            <CardContent className="pt-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2">
                <InfoRow
                  fieldNo={24}
                  label="PAN No"
                  value={showSensitive ? employee.pan || employee.panNo : maskPan(employee.pan || employee.panNo)}
                  isMono
                />
                <InfoRow
                  fieldNo={25}
                  label="AADHAR CARD"
                  value={showSensitive ? employee.aadharCard : maskAadhaar(employee.aadharCard)}
                  isMono
                />
                <InfoRow
                  fieldNo={27}
                  label="Bank Account No"
                  value={
                    showSensitive
                      ? employee.bankAccountNo || employee.bank?.accountNumberLast4
                      : maskBankAccount(employee.bankAccountNo || employee.bank?.accountNumberLast4)
                  }
                  isMono
                />
                <InfoRow
                  fieldNo={28}
                  label="IFSC Code"
                  value={employee.ifscCode || employee.bank?.ifsc}
                  isMono
                />
                <InfoRow
                  fieldNo={29}
                  label="Bank Name"
                  value={employee.bankName || employee.bank?.bankName}
                />
                <InfoRow
                  fieldNo={30}
                  label="ESI No"
                  value={
                    showSensitive
                      ? employee.esiNumber || employee.esiNo
                      : maskEsi(employee.esiNumber || employee.esiNo)
                  }
                  isMono
                />
                <InfoRow
                  fieldNo={31}
                  label="UAN No"
                  value={
                    showSensitive
                      ? employee.uan || employee.uanNo
                      : maskUan(employee.uan || employee.uanNo)
                  }
                  isMono
                />
                <InfoRow
                  fieldNo={32}
                  label="PF No (Member ID)"
                  value={showSensitive ? employee.pfNo : maskPf(employee.pfNo)}
                  isMono
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 5: Transfer History */}
        <TabsContent value="transfers">
          {assignments.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center text-slate-400 text-sm">
                No site transfer history recorded for this employee.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {assignments.map((a) => (
                <Card key={a.id}>
                  <CardContent className="py-3">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="font-medium text-slate-900 text-sm">{a.clientName}</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {a.workLocation || '—'} · From {a.startDate}{' '}
                          {a.endDate ? `→ ${a.endDate}` : '→ Present'}
                        </p>
                        {a.reason && (
                          <p className="text-xs text-slate-400 mt-1 italic">{a.reason}</p>
                        )}
                      </div>
                      {!a.endDate ? (
                        <Badge variant="success">Current</Badge>
                      ) : (
                        <Badge variant="secondary">Past</Badge>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* TAB 6: Attendance History */}
        <TabsContent value="attendance">
          <EmployeeAttendanceHistoryTab employeeId={id} employee={employee} />
        </TabsContent>
      </Tabs>

      {/* Dialogs */}
      <EmployeeFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        employee={employee}
        clients={clients}
        onSaved={loadData}
      />
      <TransferDialog
        open={transferOpen}
        onOpenChange={setTransferOpen}
        employee={employee}
        clients={clients}
        onSaved={loadData}
      />
      <EmployeeStatusDialog
        open={statusOpen}
        onOpenChange={setStatusOpen}
        employee={employee}
        newStatus={newStatus}
        onSaved={loadData}
      />
    </div>
  );
}
