import React from 'react';
import { cn } from '../../lib/cn';

export type BadgeTone = 'neutral' | 'pine' | 'cobalt' | 'terracotta' | 'success' | 'warning' | 'danger';

export interface BadgeProps {
  tone?: BadgeTone;
  loading?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-subtle text-ink-primary border-border-hairline',
  pine: 'bg-brand-tint text-brand border-brand/20',
  cobalt: 'bg-brand-tint text-brand border-brand/20',
  terracotta: 'bg-warm-tint text-warm border-warm/20',
  success: 'bg-status-success-bg text-status-success border-status-success/20',
  warning: 'bg-status-warning-bg text-status-warning border-status-warning/20',
  danger: 'bg-status-danger-bg text-status-danger border-status-danger/20',
};

export function Badge({ tone = 'neutral', loading = false, disabled = false, children, className }: BadgeProps) {
  return (
    <span
      aria-disabled={disabled || undefined}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-caption font-medium whitespace-nowrap',
        TONE_CLASSES[tone],
        disabled && 'bg-subtle text-ink-disabled border-border-hairline opacity-80',
        className,
      )}
    >
      {loading && (
        <span
          className="h-1.5 w-1.5 rounded-full bg-current animate-pulse"
          aria-hidden="true"
        />
      )}
      {children}
    </span>
  );
}
