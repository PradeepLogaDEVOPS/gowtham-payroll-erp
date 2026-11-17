'use client';

import React from 'react';
import {
  Users,
  CheckCircle2,
  AlertCircle,
  Clock,
  RefreshCw,
  IndianRupee,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { formatINR } from '@/lib/salary/calculations';
import type { SalaryStructureKPIs } from '@/lib/types/domain';

interface SalaryDashboardKPIsProps {
  kpis: SalaryStructureKPIs;
  activeFilter?: string;
  onFilterClick?: (filterKey: string) => void;
}

export const SalaryDashboardKPIs = React.memo(function SalaryDashboardKPIs({
  kpis,
  activeFilter,
  onFilterClick,
}: SalaryDashboardKPIsProps) {
  const cards = [
    {
      id: 'active_employees',
      label: 'Total Active Employees',
      value: kpis.totalActiveEmployees,
      isCurrency: false,
      icon: Users,
      color: 'text-blue-600 dark:text-blue-400',
      bgColor: 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900',
      description: 'Total eligible active workforce',
    },
    {
      id: 'with_structure',
      label: 'With Salary Structure',
      value: kpis.employeesWithStructure,
      isCurrency: false,
      icon: CheckCircle2,
      color: 'text-emerald-600 dark:text-emerald-400',
      bgColor: 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900',
      description: 'Active salary structures assigned',
    },
    {
      id: 'without_structure',
      label: 'Without Salary Structure',
      value: kpis.employeesWithoutStructure,
      isCurrency: false,
      icon: AlertCircle,
      color: 'text-amber-600 dark:text-amber-400',
      bgColor: 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900',
      description: 'Requires salary structure setup',
    },
    {
      id: 'pending_approvals',
      label: 'Pending Approvals',
      value: kpis.pendingApprovals,
      isCurrency: false,
      icon: Clock,
      color: 'text-purple-600 dark:text-purple-400',
      bgColor: 'bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-900',
      description: 'Awaiting Admin / HR approval',
    },
    {
      id: 'recently_updated',
      label: 'Recently Updated',
      value: kpis.recentlyUpdated,
      isCurrency: false,
      icon: RefreshCw,
      color: 'text-cyan-600 dark:text-cyan-400',
      bgColor: 'bg-cyan-50 dark:bg-cyan-950/40 border-cyan-200 dark:border-cyan-900',
      description: 'Updated in last 30 days',
    },
    {
      id: 'total_gross',
      label: 'Monthly Gross Salary',
      value: kpis.totalMonthlyGross,
      isCurrency: true,
      icon: IndianRupee,
      color: 'text-indigo-600 dark:text-indigo-400',
      bgColor: 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-900',
      description: 'Total active monthly gross payroll',
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
      {cards.map((card) => {
        const Icon = card.icon;
        const isSelected = activeFilter === card.id;

        return (
          <Card
            key={card.id}
            className={`border transition-all duration-150 cursor-pointer hover:shadow-md ${
              isSelected ? 'ring-2 ring-primary border-primary shadow-sm' : card.bgColor
            }`}
            onClick={() => onFilterClick && onFilterClick(card.id)}
          >
            <CardContent className="p-3.5 flex flex-col justify-between h-full">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-semibold text-muted-foreground line-clamp-1">
                  {card.label}
                </span>
                <div className={`p-1.5 rounded-md bg-background/80 shadow-xs ${card.color}`}>
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <div>
                <div className={`text-xl font-bold tracking-tight ${card.color}`}>
                  {card.isCurrency ? formatINR(card.value) : card.value}
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-1">
                  {card.description}
                </p>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
});
