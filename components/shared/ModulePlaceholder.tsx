'use client';

import { useEffect, useState } from 'react';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { PageHeader } from '@/components/shared/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import type { LucideIcon } from 'lucide-react';

export function ModulePlaceholder({
  title,
  description,
  collectionName,
  icon,
  phaseNote,
}: {
  title: string;
  description: string;
  collectionName: string;
  icon: LucideIcon;
  phaseNote: string;
}) {
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const supabase = getSupabaseBrowserClient();
        const { count: recCount, error: supError } = await supabase
          .from(collectionName)
          .select('*', { count: 'exact', head: true });

        if (!cancelled) {
          if (supError) {
            setCount(0);
          } else {
            setCount(recCount ?? 0);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not read table.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [collectionName]);

  return (
    <div>
      <PageHeader title={title} description={description} />
      <div className="p-6 space-y-6">
        <Card>
          <CardContent className="pt-6">
            <EmptyState
              icon={icon}
              title={`${title} Module`}
              description={`${description} ${phaseNote}`}
            />
          </CardContent>
        </Card>

        {loading ? (
          <Skeleton className="h-24 w-full" />
        ) : error ? (
          <Card className="border-red-200 bg-red-50">
            <CardContent className="pt-6 text-sm text-red-600">{error}</CardContent>
          </Card>
        ) : (
          <div className="text-xs text-slate-500">
            Total records in <code className="bg-slate-100 px-1 py-0.5 rounded">{collectionName}</code>: {count ?? 0}
          </div>
        )}
      </div>
    </div>
  );
}
