import React, { useId } from 'react';
import { AlertCircle, ChevronDown, Loader2 } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  options: SelectOption[];
  placeholder?: string;
  hint?: string;
  error?: string;
  loading?: boolean;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      label,
      options,
      placeholder,
      hint,
      error,
      loading = false,
      disabled = false,
      className,
      id,
      ...props
    },
    ref,
  ) => {
    const generatedId = useId();
    const selectId = id ?? generatedId;
    const hintId = hint ? `${selectId}-hint` : undefined;
    const errorId = error ? `${selectId}-error` : undefined;
    const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

    return (
      <div className={cn('flex flex-col gap-1.5', className)}>
        <label htmlFor={selectId} className="text-body-sm font-medium text-ink-primary">
          {label}
          {props.required && (
            <span className="ml-0.5 text-status-danger" aria-hidden="true">
              *
            </span>
          )}
        </label>
        <div className="relative">
          <select
            ref={ref}
            id={selectId}
            disabled={disabled || loading}
            aria-invalid={Boolean(error) || undefined}
            aria-busy={loading || undefined}
            aria-describedby={describedBy}
            className={cn(
              'h-10 w-full appearance-none rounded-control border bg-surface pl-3 pr-9 text-body-md text-ink-primary',
              'transition-[border-color,box-shadow,background-color] duration-150 ease-out-ui',
              'border-border-control hover:border-ink-primary',
              'focus:outline-none focus:border-action focus:ring-2 focus:ring-action/25',
              'disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-disabled disabled:border-border-hairline',
              error ? 'border-status-danger focus:border-status-danger focus:ring-status-danger/25' : '',
            )}
            {...props}
          >
            {placeholder && (
              <option value="" disabled>
                {placeholder}
              </option>
            )}
            {options.map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))}
          </select>
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-secondary" aria-hidden="true">
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </span>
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

Select.displayName = 'Select';
