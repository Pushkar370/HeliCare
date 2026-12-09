import React from 'react';
import { AlertCircle } from 'lucide-react';
import { cn } from '../../lib/cn';
import { SkeletonCard } from './Skeleton';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  interactive?: boolean;
  disabled?: boolean;
  loading?: boolean;
  error?: string;
}

export function Card({
  interactive = false,
  disabled = false,
  loading = false,
  error,
  children,
  className,
  ...props
}: CardProps) {
  if (loading) {
    return <SkeletonCard />;
  }

  return (
    <div
      aria-disabled={disabled || undefined}
      aria-invalid={Boolean(error) || undefined}
      className={cn(
        'min-w-0 flex flex-col rounded-card border bg-surface shadow-card',
        'transition-[border-color,box-shadow,transform] duration-150 ease-out-ui',
        error ? 'border-status-danger' : 'border-border-hairline',
        interactive &&
          !disabled &&
          'hover:border-border-control hover:shadow-elevated focus-within:ring-2 focus-within:ring-action/25',
        disabled && 'bg-subtle text-ink-disabled opacity-75 pointer-events-none',
        className,
      )}
      {...props}
    >
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 border-b border-status-danger/20 bg-status-danger-bg px-4 py-2 text-caption font-medium text-status-danger rounded-t-card"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {children}
    </div>
  );
}

export function CardHeader({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('px-5 pt-5 pb-3', className)}>{children}</div>;
}

export function CardTitle({ children, className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3 className={cn('text-title-md font-semibold text-ink-primary', className)} {...props}>
      {children}
    </h3>
  );
}

export function CardDescription({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn('mt-1 text-body-sm text-ink-secondary', className)}>{children}</p>;
}

export function CardContent({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('px-5 pb-5', className)}>{children}</div>;
}

export function CardFooter({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('mt-auto flex items-center justify-between gap-3 border-t border-border-hairline px-5 py-3.5', className)}>
      {children}
    </div>
  );
}
