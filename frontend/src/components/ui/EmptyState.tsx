import React from 'react';
import { AlertTriangle, Inbox, Loader2 } from 'lucide-react';
import { cn } from '../../lib/cn';
import { Button } from './Button';

export interface EmptyStateProps {
  title: string;
  description: string;
  state?: 'empty' | 'loading' | 'error';
  icon?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  className?: string;
}

export function EmptyState({
  title,
  description,
  state = 'empty',
  icon,
  actionLabel,
  onAction,
  actionDisabled = false,
  className,
}: EmptyStateProps) {
  const isError = state === 'error';
  const isLoading = state === 'loading';

  return (
    <div
      role={isError ? 'alert' : 'status'}
      aria-busy={isLoading || undefined}
      className={cn(
        'flex flex-col items-center justify-center rounded-card border px-6 py-10 text-center',
        isError ? 'border-status-danger/40 bg-status-danger-bg/40' : 'border-border-hairline bg-surface',
        className,
      )}
    >
      <div
        className={cn(
          'mb-3 flex h-11 w-11 items-center justify-center rounded-full border',
          isError
            ? 'border-status-danger/25 bg-status-danger-bg text-status-danger'
            : 'border-border-hairline bg-subtle text-brand',
        )}
        aria-hidden="true"
      >
        {isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : isError ? (
          <AlertTriangle className="h-5 w-5" />
        ) : (
          icon ?? <Inbox className="h-5 w-5" />
        )}
      </div>
      <h3 className="text-title-md font-semibold text-ink-primary">{title}</h3>
      <p className="mt-1 max-w-md text-body-sm text-ink-secondary">{description}</p>
      {actionLabel && onAction && (
        <div className="mt-4">
          <Button
            variant={isError ? 'danger' : 'secondary'}
            size="sm"
            loading={isLoading}
            disabled={actionDisabled}
            onClick={onAction}
          >
            {actionLabel}
          </Button>
        </div>
      )}
    </div>
  );
}
