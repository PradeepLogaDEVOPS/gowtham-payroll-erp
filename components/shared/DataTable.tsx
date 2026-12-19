'use client';

import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
  type VisibilityState,
  type OnChangeFn,
} from '@tanstack/react-table';
import { useState } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react';
import { cn } from '@/lib/utils';

interface DataTableProps<TData> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: ColumnDef<TData, any>[];
  data: TData[];
  loading?: boolean;
  skeletonRows?: number;
  emptyMessage?: string;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  className?: string;
  columnVisibility?: VisibilityState;
  onColumnVisibilityChange?: OnChangeFn<VisibilityState>;
  totalCount?: number;
}

export function DataTable<TData>({
  columns,
  data,
  loading = false,
  skeletonRows = 6,
  emptyMessage = 'No records found.',
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  className,
  columnVisibility,
  onColumnVisibilityChange,
  totalCount,
}: DataTableProps<TData>) {
  const [sorting, setSorting] = useState<SortingState>([]);

  const table = useReactTable({
    data,
    columns,
    state: {
      sorting,
      ...(columnVisibility ? { columnVisibility } : {}),
    },
    onSortingChange: setSorting,
    onColumnVisibilityChange,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    manualPagination: true,
  });

  if (loading && data.length === 0) {
    return (
      <div className={cn('rounded-xl overflow-hidden bg-white', className)} style={{ border: '1px solid #E4E7EC', boxShadow: '0 1px 3px rgba(20,38,63,0.08)' }}>
        <Table>
          <TableHeader>
            <TableRow className="border-b hover:bg-transparent" style={{ background: '#F5F7FA', borderColor: '#E4E7EC' }}>
              {columns.map((col, i) => (
                <TableHead
                  key={i}
                  className="text-xs font-semibold uppercase tracking-wide py-3 px-4"
                  style={{ color: '#758196' }}
                >
                  <Skeleton className="h-3.5 w-20" />
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: skeletonRows }).map((_, i) => (
              <TableRow key={i} className="border-b" style={{ borderColor: '#E4E7EC' }}>
                {columns.map((__, j) => (
                  <TableCell key={j} className="py-3 px-4">
                    <Skeleton className="h-4 w-full" />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    );
  }

  return (
    <div className={cn('space-y-3', className)}>
      {/* Record count */}
      {totalCount !== undefined && (
        <p className="text-xs" style={{ color: '#758196' }}>
          Showing <span className="font-semibold" style={{ color: '#253247' }}>{data.length}</span>
          {totalCount > data.length && (
            <> of <span className="font-semibold" style={{ color: '#253247' }}>{totalCount.toLocaleString('en-IN')}</span></>
          )}
          {' '}records
        </p>
      )}

      <div className="rounded-xl overflow-hidden bg-white" style={{ border: '1px solid #E4E7EC', boxShadow: '0 1px 3px rgba(20,38,63,0.08)' }}>
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow
                key={headerGroup.id}
                className="border-b hover:bg-transparent"
                style={{ background: '#F5F7FA', borderColor: '#E4E7EC' }}
              >
                {headerGroup.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  const sortDir = header.column.getIsSorted();
                  return (
                    <TableHead
                      key={header.id}
                      className="text-xs font-semibold uppercase tracking-wide py-3 px-4"
                      style={{ color: '#758196' }}
                    >
                      {header.isPlaceholder ? null : (
                        <button
                          type="button"
                          onClick={canSort ? header.column.getToggleSortingHandler() : undefined}
                          className={cn(
                            'flex items-center gap-1',
                            canSort && 'cursor-pointer hover:text-[#14263F] transition-colors'
                          )}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {canSort && (
                            <span className="ml-1 opacity-50">
                              {sortDir === 'asc' ? (
                                <ArrowUp className="h-3 w-3" />
                              ) : sortDir === 'desc' ? (
                                <ArrowDown className="h-3 w-3" />
                              ) : (
                                <ArrowUpDown className="h-3 w-3" />
                              )}
                            </span>
                          )}
                        </button>
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="h-32 text-center text-sm"
                  style={{ color: '#758196' }}
                >
                  {emptyMessage}
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  className="border-b last:border-0 hover:bg-[#F5F7FA] transition-colors duration-100" style={{ borderColor: '#E4E7EC' }}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id} className="py-3 px-4">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {(hasMore || loadingMore) && onLoadMore && (
        <div className="flex justify-center pt-1">
          <Button
            variant="outline"
            size="sm"
            onClick={onLoadMore}
            disabled={loadingMore}
            className="min-w-[140px] h-9 px-4 text-sm font-medium rounded-lg" style={{ borderColor: '#E4E7EC', color: '#253247' }}
          >
            {loadingMore ? 'Loading…' : 'Load more records'}
          </Button>
        </div>
      )}
    </div>
  );
}
