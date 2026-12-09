import { cn } from '../../lib/cn';

export interface SkeletonProps {
  className?: string;
}

export function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'rounded-control bg-subtle animate-pulse border border-border-hairline/60',
        className,
      )}
    />
  );
}

export function SkeletonCard() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading card content"
      className="rounded-card border border-border-hairline bg-surface p-5 shadow-card space-y-3"
    >
      <div className="flex items-center justify-between">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-5 w-16 rounded-full" />
      </div>
      <Skeleton className="h-6 w-3/4" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  );
}

export function SkeletonTableRows({ rows = 4, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, rIdx) => (
        <tr key={rIdx} className="border-b border-border-hairline">
          {Array.from({ length: cols }).map((__, cIdx) => (
            <td key={cIdx} className="px-4 py-3">
              <Skeleton className={cn('h-4', cIdx === 0 ? 'w-28' : 'w-20')} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
