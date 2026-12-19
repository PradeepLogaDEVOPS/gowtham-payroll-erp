import React from 'react';
import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

interface PageHeaderProps {
  title: string;
  description?: string;
  actions?: ReactNode;
  badge?: string;
  icon?: LucideIcon;
  className?: string;
}

export function PageHeader({ title, description, actions, badge, icon: Icon, className }: PageHeaderProps) {
  return (
    <div
      className={cn(
        'flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 mb-6',
        className
      )}
    >
      <div className="flex items-center gap-3 min-w-0">
        {Icon && (
          <div className="p-2 rounded-xl shrink-0" style={{ background: 'rgba(20,38,63,0.06)' }}>
            <Icon className="h-5 w-5" style={{ color: '#14263F' }} />
          </div>
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1
              className="text-xl font-bold leading-tight"
              style={{ color: '#14263F', fontFamily: "'Manrope', 'Inter', sans-serif" }}
            >
              {title}
            </h1>
            {badge && (
              <span
                className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold"
                style={{
                  background: 'rgba(197,164,109,0.12)',
                  color: '#C5A46D',
                  border: '1px solid rgba(197,164,109,0.3)',
                }}
              >
                {badge}
              </span>
            )}
          </div>
          {description && (
            <p className="text-sm mt-0.5" style={{ color: '#758196' }}>
              {description}
            </p>
          )}
        </div>
      </div>
      {actions && <div className="shrink-0 flex items-center gap-2 flex-wrap">{actions}</div>}
    </div>
  );
}
