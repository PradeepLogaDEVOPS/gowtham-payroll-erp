'use client';

import { PageHeader } from '@/components/shared/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import type { LucideIcon } from 'lucide-react';

export function ModulePlaceholder({
  title,
  description,
  icon,
  phaseNote,
}: {
  title: string;
  description: string;
  icon: LucideIcon;
  phaseNote: string;
}) {
  return (
    <div className="space-y-5">
      <PageHeader title={title} description={description} />
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <EmptyState
          icon={icon}
          title={`${title} is not available yet`}
          description={`${description} ${phaseNote}`}
        />
      </section>
    </div>
  );
}
