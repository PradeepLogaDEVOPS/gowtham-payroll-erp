'use client';

import React from 'react';
import { FileText, Calendar, Building2 } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { ModulePlaceholder } from '@/components/shared/ModulePlaceholder';
import { AttendanceReportsView } from '@/components/attendance/AttendanceReportsView';
import { useClients } from '@/lib/hooks/useClients';
import { useEmployees } from '@/lib/hooks/useEmployees';
import { useAttendance } from '@/lib/hooks/useAttendance';

export default function ReportsPage() {
  const { clients } = useClients();
  const { employees } = useEmployees({ status: 'all', pageSize: 500 });
  const { dailyRecords } = useAttendance();

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-purple-50 dark:bg-purple-950/40 text-purple-600 border border-purple-200 dark:border-purple-800">
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">
              Reports & Compliance Statements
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
            Attendance Reports & Statements
          </TabsTrigger>
          <TabsTrigger value="payslips" className="text-xs px-4 py-2">
            <FileText className="h-3.5 w-3.5 mr-1.5 text-slate-400" />
            Payslips & Salary Statements (Phase 4–5)
          </TabsTrigger>
        </TabsList>

        <TabsContent value="attendance" className="m-0 focus-visible:outline-none">
          <AttendanceReportsView
            clients={clients}
            employees={employees}
            dailyRecords={dailyRecords}
            initialCompanyId="all"
            initialDate="2026-11-01"
          />
        </TabsContent>

        <TabsContent value="payslips" className="m-0 focus-visible:outline-none">
          <ModulePlaceholder
            title="Payslips & Payroll Registers"
            description="Payslips are generated from finalized payroll snapshots only — they never recalculate independently."
            collectionName="payslips"
            icon={FileText}
            phaseNote="PDF templates and statutory payroll exports ship in Phase 4 & 5."
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
