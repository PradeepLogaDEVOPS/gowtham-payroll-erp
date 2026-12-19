'use client';

import React from 'react';
import {
  Building2,
  Users,
  UserCheck,
  UserX,
  Clock,
  CalendarOff,
  AlertCircle,
  TrendingUp,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import type { AttendanceDashboardKPIs } from '@/lib/types/domain';

interface AttendanceKPIsProps {
  kpis: AttendanceDashboardKPIs;
  selectedDate: string;
  monthName?: string;
  year?: number;
  companyLabel?: string;
  loading?: boolean;
  onCardClick?: (cardKey: string, cardTitle: string) => void;
}

export const AttendanceKPIs = React.memo(function AttendanceKPIs({
  kpis,
  selectedDate,
  companyLabel = 'All Companies',
  loading = false,
  onCardClick,
}: AttendanceKPIsProps) {
  const cards = [
    {
      key: 'companies',
      title: 'Total Companies',
      value: kpis.totalCompanies ?? 0,
      subtext: companyLabel === 'All Companies' ? 'Deployed client units' : 'Selected company',
      icon: Building2,
      color: 'text-blue-600 dark:text-blue-400',
      bgColor: 'bg-blue-50 dark:bg-blue-950/40',
      borderColor: 'border-blue-200 dark:border-blue-900',
    },
    {
      key: 'active',
      title: 'Total Active Employees',
      value: kpis.totalActiveEmployees,
      subtext: 'Eligible employees',
      icon: Users,
      color: 'text-indigo-600 dark:text-indigo-400',
      bgColor: 'bg-indigo-50 dark:bg-indigo-950/40',
      borderColor: 'border-indigo-200 dark:border-indigo-900',
    },
    {
      key: 'present',
      title: 'Total Present',
      value: kpis.presentToday,
      subtext: `${kpis.totalActiveEmployees > 0 ? Math.round((kpis.presentToday / kpis.totalActiveEmployees) * 100) : 0}% of active`,
      icon: UserCheck,
      color: 'text-emerald-600 dark:text-emerald-400',
      bgColor: 'bg-emerald-50 dark:bg-emerald-950/40',
      borderColor: 'border-emerald-200 dark:border-emerald-900',
    },
    {
      key: 'absent',
      title: 'Total Absent',
      value: kpis.absentToday,
      subtext: 'Requires follow-up',
      icon: UserX,
      color: 'text-rose-600 dark:text-rose-400',
      bgColor: 'bg-rose-50 dark:bg-rose-950/40',
      borderColor: 'border-rose-200 dark:border-rose-900',
    },
    {
      key: 'halfDay',
      title: 'Total Half Day',
      value: kpis.halfDayToday,
      subtext: '0.5 payable day',
      icon: Clock,
      color: 'text-amber-600 dark:text-amber-400',
      bgColor: 'bg-amber-50 dark:bg-amber-950/40',
      borderColor: 'border-amber-200 dark:border-amber-900',
    },
    {
      key: 'leave',
      title: 'Total Leave',
      value: kpis.onLeaveToday,
      subtext: 'PL, SL, CL, LWP',
      icon: CalendarOff,
      color: 'text-purple-600 dark:text-purple-400',
      bgColor: 'bg-purple-50 dark:bg-purple-950/40',
      borderColor: 'border-purple-200 dark:border-purple-900',
    },
    {
      key: 'unmarked',
      title: 'Attendance Not Marked',
      value: kpis.unmarkedToday,
      subtext: kpis.unmarkedToday > 0 ? 'Pending daily entry' : 'All marked',
      icon: AlertCircle,
      color: kpis.unmarkedToday > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-500',
      bgColor: kpis.unmarkedToday > 0 ? 'bg-amber-100/70 dark:bg-amber-950/60' : 'bg-slate-100 dark:bg-slate-800',
      borderColor: kpis.unmarkedToday > 0 ? 'border-amber-300 dark:border-amber-800' : 'border-slate-200 dark:border-slate-700',
    },
  ];

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-2.5">
      {cards.map((c) => {
        const Icon = c.icon;
        return (
          <Card
            key={c.title}
            onClick={() => onCardClick && onCardClick(c.key, c.title)}
            className={`border ${c.borderColor} shadow-xs hover:shadow-md transition-all ${
              onCardClick ? 'cursor-pointer hover:border-blue-400' : ''
            }`}
          >
            <CardContent className="p-3 flex flex-col justify-between h-full">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate pr-1">
                  {c.title}
                </span>
                <div className={`p-1 rounded-md ${c.bgColor} shrink-0`}>
                  <Icon className={`h-3.5 w-3.5 ${c.color}`} />
                </div>
              </div>
              <div className="mt-1.5">
                {loading ? (
                  <div className="h-7 w-12 rounded bg-slate-200 dark:bg-slate-700 animate-pulse" />
                ) : (
                  <div className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                    {c.value}
                  </div>
                )}
                <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {loading ? 'Loading…' : c.subtext}
                </p>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
});
