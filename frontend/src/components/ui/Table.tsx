import React, { useState } from 'react';
import { AlertCircle, ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '../../lib/cn';
import { Skeleton, SkeletonTableRows } from './Skeleton';
import { EmptyState } from './EmptyState';

export interface TableColumn<T> {
  key: string;
  header: string;
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
  align?: 'left' | 'right';
}

export interface TableProps<T> {
  columns: TableColumn<T>[];
  data: T[];
  rowKey: (row: T) => string;
  caption: string;
  loading?: boolean;
  error?: string;
  disabled?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  onRowClick?: (row: T) => void;
  dense?: boolean;
}

export function Table<T>({
  columns,
  data,
  rowKey,
  caption,
  loading = false,
  error,
  disabled = false,
  emptyTitle = 'No records available',
  emptyDescription = 'Nothing matches the current view.',
  onRowClick,
  dense = false,
}: TableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const toggleSort = (col: TableColumn<T>) => {
    if (!col.sortable || disabled || loading) return;
    if (sortKey === col.key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(col.key);
      setSortDir('asc');
    }
  };

  const sortedData = React.useMemo(() => {
    if (!sortKey) return data;
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return data;
    const getter = col.sortValue;
    return [...data].sort((a, b) => {
      const av = getter(a);
      const bv = getter(b);
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
  }, [data, columns, sortKey, sortDir]);

  if (error) {
    return (
      <EmptyState
        state="error"
        title="Unable to load table"
        description={error}
      />
    );
  }

  const sortableCols = columns.filter((c) => c.sortable);

  return (
    <div
      aria-disabled={disabled || undefined}
      className={cn(
        'w-full min-w-0 rounded-card border border-border-hairline bg-surface shadow-card overflow-hidden',
        disabled && 'opacity-70 pointer-events-none bg-subtle',
      )}
    >
      {/* Mobile Stacked Rows (< md) — prevents clipped columns at 375px */}
      <div className="md:hidden">
        {sortableCols.length > 0 && !loading && sortedData.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border-hairline bg-subtle px-3.5 py-2.5">
            <span className="text-caption font-medium text-ink-secondary">Sort:</span>
            {sortableCols.map((col) => {
              const isSorted = sortKey === col.key;
              return (
                <button
                  key={col.key}
                  type="button"
                  onClick={() => toggleSort(col)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-btn border px-2 py-1 text-caption font-medium',
                    isSorted
                      ? 'border-action bg-action-tint text-action'
                      : 'border-border-hairline bg-surface text-ink-secondary',
                  )}
                >
                  <span>{col.header}</span>
                  {isSorted ? (
                    sortDir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                  ) : (
                    <ArrowUpDown className="h-3 w-3 opacity-60" />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {loading ? (
          <div className="divide-y divide-border-hairline">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="p-3.5 space-y-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-4 w-24" />
              </div>
            ))}
          </div>
        ) : sortedData.length === 0 ? (
          <div className="p-5 flex items-center gap-2 text-body-sm text-ink-secondary">
            <AlertCircle className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
            <div>
              <span className="font-medium text-ink-primary">{emptyTitle}.</span>{' '}
              <span>{emptyDescription}</span>
            </div>
          </div>
        ) : (
          <ul aria-label={caption} className="divide-y divide-border-hairline">
            {sortedData.map((row) => (
              <li
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={cn(
                  'p-3.5 space-y-2',
                  onRowClick && 'cursor-pointer hover:bg-subtle/60',
                )}
              >
                {columns.map((col) => (
                  <div key={col.key} className="flex items-start justify-between gap-3 text-body-sm">
                    <span className="text-caption font-medium text-ink-secondary shrink-0">
                      {col.header}
                    </span>
                    <div className="text-right text-ink-primary min-w-0 break-words">
                      {col.render(row)}
                    </div>
                  </div>
                ))}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Desktop Semantic Table (md+) */}
      <div
        tabIndex={0}
        role="region"
        aria-label={caption}
        className="hidden md:block w-full overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-action"
      >
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">{caption}</caption>
          <thead className="border-b border-border-hairline bg-subtle">
            <tr>
              {columns.map((col) => {
                const isSorted = sortKey === col.key;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={isSorted ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                    className={cn(
                      'text-caption font-semibold text-ink-secondary whitespace-nowrap',
                      dense ? 'px-3 py-2.5' : 'px-4 py-3',
                      col.align === 'right' && 'text-right',
                    )}
                  >
                    {col.sortable ? (
                      <button
                        type="button"
                        disabled={disabled || loading}
                        onClick={() => toggleSort(col)}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-btn px-1 -mx-1 py-0.5 hover:text-ink-primary',
                          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action',
                        )}
                      >
                        <span>{col.header}</span>
                        {isSorted ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-border-hairline text-body-sm text-ink-primary">
            {loading ? (
              <SkeletonTableRows rows={4} cols={columns.length} />
            ) : sortedData.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="p-6">
                  <div className="flex items-center justify-center gap-2 text-body-sm text-ink-secondary">
                    <AlertCircle className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                    <div>
                      <span className="font-medium text-ink-primary">{emptyTitle}.</span>{' '}
                      <span>{emptyDescription}</span>
                    </div>
                  </div>
                </td>
              </tr>
            ) : (
              sortedData.map((row) => (
                <tr
                  key={rowKey(row)}
                  tabIndex={onRowClick ? 0 : undefined}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  onKeyDown={
                    onRowClick
                      ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onRowClick(row);
                          }
                        }
                      : undefined
                  }
                  className={cn(
                    'transition-colors duration-150 ease-out-ui',
                    onRowClick &&
                      'cursor-pointer hover:bg-subtle/70 focus-visible:outline-none focus-visible:bg-action-tint',
                  )}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={cn(
                        dense ? 'px-3 py-2.5' : 'px-4 py-3',
                        col.align === 'right' && 'text-right',
                      )}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
