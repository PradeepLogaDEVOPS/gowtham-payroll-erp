import React from 'react';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';

interface StatsCardProps {
  label: string;
  value: string | number;
  subtitle?: string;
  icon: LucideIcon;
  iconColor?: string;
  iconBg?: string;
  trend?: { value: string; positive: boolean };
  loading?: boolean;
  className?: string;
}

export function StatsCard({
  label,
  value,
  subtitle,
  icon: Icon,
  iconColor = '#14263F',
  iconBg = 'rgba(20,38,63,0.07)',
  trend,
  loading,
  className,
}: StatsCardProps) {
  return (
    <div
      className={cn('bg-white rounded-xl p-5 transition-shadow duration-200', className)}
      style={{ border: '1px solid #E4E7EC', boxShadow: '0 1px 3px rgba(20,38,63,0.08)' }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: '#758196' }}>
            {label}
          </p>
          {loading ? (
            <div className="h-8 w-24 bg-slate-100 rounded animate-pulse" />
          ) : (
            <p
              className="text-2xl font-bold leading-tight truncate"
              style={{ color: '#14263F', fontFamily: "'Manrope', 'Inter', sans-serif" }}
            >
              {value}
            </p>
          )}
          {subtitle && !loading && (
            <p className="text-xs mt-1 truncate" style={{ color: '#758196' }}>{subtitle}</p>
          )}
          {trend && !loading && (
            <div
              className={cn(
                'inline-flex items-center gap-1 text-xs font-semibold mt-2 px-1.5 py-0.5 rounded',
                trend.positive
                  ? 'text-emerald-700 bg-emerald-50'
                  : 'text-red-600 bg-red-50'
              )}
            >
              <span>{trend.positive ? '↑' : '↓'}</span>
              <span>{trend.value}</span>
            </div>
          )}
        </div>

        <div
          className="p-2.5 rounded-xl shrink-0"
          style={{ background: iconBg }}
        >
          <Icon size={20} style={{ color: iconColor }} />
        </div>
      </div>
    </div>
  );
}
