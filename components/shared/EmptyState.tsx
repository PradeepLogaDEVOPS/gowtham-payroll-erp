import React from 'react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center py-16 px-6 text-center rounded-xl border border-dashed',
        className
      )}
      style={{ borderColor: '#E4E7EC', background: '#F5F7FA' }}
    >
      <div
        className="p-4 rounded-2xl mb-4"
        style={{ background: 'rgba(20,38,63,0.06)' }}
      >
        <Icon size={28} style={{ color: '#14263F', opacity: 0.4 }} />
      </div>
      <h3
        className="text-base font-semibold mb-1"
        style={{ color: '#253247' }}
      >
        {title}
      </h3>
      {description && (
        <p className="text-sm max-w-sm" style={{ color: '#758196' }}>
          {description}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
