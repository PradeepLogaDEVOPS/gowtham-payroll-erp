'use client';

import React from 'react';
import { FileText, Calendar } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { ReportsPayslipsHub } from '@/components/reports/ReportsPayslipsHub';
import { AttendanceReportsView } from '@/components/attendance/AttendanceReportsView';
import { useClients } from '@/lib/hooks/useClients';
import { useEmployees } from '@/lib/hooks/useEmployees';
import { useAttendance } from '@/lib/hooks/useAttendance';

export default function ReportsPage() {
  const [reportClientId, setReportClientId] = React.useState<string>('all');
  const [reportMonth, setReportMonth] = React.useState<string>('2026-11');
  const handleDateChange = React.useCallback((date: string) => {
    if (date && date.length >= 7) {
      setReportMonth(date.slice(0, 7));
    }
  }, []);
  const { clients } = useClients();
  const { employees } = useEmployees({
    clientId: reportClientId,
    status: 'all',
    pageSize: 500,
    fields: 'summary',
  });
  const { dailyRecords, loading: attLoading } = useAttendance({
    clientId: reportClientId !== 'all' ? reportClientId : undefined,
    month: reportMonth,
  });

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-purple-50 dark:bg-purple-950/40 text-purple-600 border border-purple-200 dark:border-purple-800">
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">
              Reports &amp; Compliance Statements
            </h1>
            <p className="text-xs text-slate-500">
              Company-wise daily attendance reports, present/absent registers, overtime logs, and statutory audit printouts.
            </p>
          </div>
        </div>
      </div>

      <Tabs defaultValue="attendance" className="space-y-3">
        <TabsList className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1 rounded-xl shadow-sm h-11 w-full justify-start gap-1">
          <TabsTrigger value="attendance" className="text-xs px-4 py-2">
            <Calendar className="h-3.5 w-3.5 mr-1.5 text-blue-600" />
            Attendance Reports &amp; Statements
          </TabsTrigger>
          <TabsTrigger value="payslips" className="text-xs px-4 py-2">
            <FileText className="h-3.5 w-3.5 mr-1.5 text-slate-400" />
            Payslips &amp; Payroll Registers
          </TabsTrigger>
        </TabsList>

        <TabsContent value="attendance" className="m-0 focus-visible:outline-none">
          <AttendanceReportsView
            clients={clients}
            employees={employees}
            dailyRecords={dailyRecords}
            loading={attLoading}
            initialCompanyId="all"
            initialDate="2026-11-01"
            onCompanyChange={setReportClientId}
            onDateChange={handleDateChange}
          />
        </TabsContent>

        <TabsContent value="payslips" className="m-0 focus-visible:outline-none">
          <ReportsPayslipsHub clients={clients} employees={employees} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
