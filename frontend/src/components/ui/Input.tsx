import React, { useId } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string;
  loading?: boolean;
  leftAddon?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, hint, error, loading = false, disabled = false, leftAddon, className, id, ...props }, ref) => {
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const hintId = hint ? `${inputId}-hint` : undefined;
    const errorId = error ? `${inputId}-error` : undefined;
    const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

    return (
      <div className={cn('flex flex-col gap-1.5', className)}>
        <label htmlFor={inputId} className="text-body-sm font-medium text-ink-primary">
          {label}
          {props.required && (
            <span className="ml-0.5 text-status-danger" aria-hidden="true">
              *
            </span>
          )}
        </label>
        <div className="relative flex items-center">
          {leftAddon && (
            <span className="pointer-events-none absolute left-3 text-ink-muted" aria-hidden="true">
              {leftAddon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            disabled={disabled || loading}
            aria-invalid={Boolean(error) || undefined}
            aria-busy={loading || undefined}
            aria-describedby={describedBy}
            className={cn(
              'h-10 w-full rounded-control border bg-surface px-3 text-body-md text-ink-primary placeholder:text-ink-muted',
              'transition-[border-color,box-shadow,background-color] duration-150 ease-out-ui',
              'border-border-control hover:border-ink-primary',
              'focus:outline-none focus:border-action focus:ring-2 focus:ring-action/25',
              'disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-disabled disabled:border-border-hairline',
              leftAddon ? 'pl-9' : '',
              loading ? 'pr-9' : '',
              error ? 'border-status-danger focus:border-status-danger focus:ring-status-danger/25' : '',
            )}
            {...props}
          />
          {loading && (
            <Loader2
              className="pointer-events-none absolute right-3 h-4 w-4 animate-spin text-ink-muted"
              aria-hidden="true"
            />
          )}
        </div>
        {error && (
          <p id={errorId} role="alert" className="flex items-center gap-1.5 text-caption font-medium text-status-danger">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
        {!error && hint && (
          <p id={hintId} className="text-caption text-ink-secondary">
            {hint}
          </p>
        )}
      </div>
    );
  },
);

Input.displayName = 'Input';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  hint?: string;
  error?: string;
  loading?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ label, hint, error, loading = false, disabled = false, className, id, rows = 3, ...props }, ref) => {
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const hintId = hint ? `${inputId}-hint` : undefined;
    const errorId = error ? `${inputId}-error` : undefined;
    const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

    return (
      <div className={cn('flex flex-col gap-1.5', className)}>
        <label htmlFor={inputId} className="text-body-sm font-medium text-ink-primary">
          {label}
        </label>
        <textarea
          ref={ref}
          id={inputId}
          rows={rows}
          disabled={disabled || loading}
          aria-invalid={Boolean(error) || undefined}
          aria-busy={loading || undefined}
          aria-describedby={describedBy}
          className={cn(
            'w-full rounded-control border bg-surface px-3 py-2 text-body-md text-ink-primary placeholder:text-ink-muted',
            'transition-[border-color,box-shadow,background-color] duration-150 ease-out-ui',
            'border-border-control hover:border-ink-primary',
            'focus:outline-none focus:border-action focus:ring-2 focus:ring-action/25',
            'disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-disabled disabled:border-border-hairline',
            error ? 'border-status-danger focus:border-status-danger focus:ring-status-danger/25' : '',
          )}
          {...props}
        />
        {error && (
          <p id={errorId} role="alert" className="flex items-center gap-1.5 text-caption font-medium text-status-danger">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
        {!error && hint && (
          <p id={hintId} className="text-caption text-ink-secondary">
            {hint}
          </p>
        )}
      </div>
    );
  },
);

Textarea.displayName = 'Textarea';
