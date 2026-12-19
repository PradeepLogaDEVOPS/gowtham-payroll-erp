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
      iconColor: '#14263F',
      iconBg: 'rgba(20,38,63,0.07)',
      description: 'Total eligible active employees',
    },
    {
      id: 'with_structure',
      label: 'With Salary Structure',
      value: kpis.employeesWithStructure,
      isCurrency: false,
      icon: CheckCircle2,
      iconColor: '#059669',
      iconBg: 'rgba(5,150,105,0.08)',
      description: 'Active salary structures assigned',
    },
    {
      id: 'without_structure',
      label: 'Without Salary Structure',
      value: kpis.employeesWithoutStructure,
      isCurrency: false,
      icon: AlertCircle,
      iconColor: '#D97706',
      iconBg: 'rgba(217,119,6,0.08)',
      description: 'Requires salary structure setup',
    },
    {
      id: 'pending_approvals',
      label: 'Pending Approvals',
      value: kpis.pendingApprovals,
      isCurrency: false,
      icon: Clock,
      iconColor: '#7C3AED',
      iconBg: 'rgba(124,58,237,0.08)',
      description: 'Awaiting Admin / HR approval',
    },
    {
      id: 'recently_updated',
      label: 'Recently Updated',
      value: kpis.recentlyUpdated,
      isCurrency: false,
      icon: RefreshCw,
      iconColor: '#0284C7',
      iconBg: 'rgba(2,132,199,0.08)',
      description: 'Updated in last 30 days',
    },
    {
      id: 'total_gross',
      label: 'Monthly Gross Salary',
      value: kpis.totalMonthlyGross,
      isCurrency: true,
      icon: IndianRupee,
      iconColor: '#14263F',
      iconBg: 'rgba(197,164,109,0.15)',
      description: 'Total active monthly gross payroll',
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
      {cards.map((card) => {
        const Icon = card.icon;
        const isSelected = activeFilter === card.id;

        return (
          <div
            key={card.id}
            className={`bg-white rounded-xl border p-4 flex flex-col justify-between transition-all duration-150 cursor-pointer hover:shadow-md ${
              isSelected ? 'ring-2 ring-[#14263F] border-[#14263F]' : ''
            }`}
            style={{ borderColor: isSelected ? '#14263F' : '#E4E7EC', boxShadow: '0 1px 3px rgba(20,38,63,0.08)' }}
            onClick={() => onFilterClick && onFilterClick(card.id)}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold uppercase tracking-wide truncate" style={{ color: '#758196' }}>
                {card.label}
              </span>
              <div className="p-1.5 rounded-lg shrink-0" style={{ background: card.iconBg }}>
                <Icon className="h-4 w-4" style={{ color: card.iconColor }} />
              </div>
            </div>
            <div>
              <div className="text-xl font-bold tracking-tight" style={{ color: '#14263F' }}>
                {card.isCurrency ? formatINR(card.value) : card.value}
              </div>
              <p className="text-[11px] mt-0.5 truncate" style={{ color: '#758196' }}>
                {card.description}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
});
