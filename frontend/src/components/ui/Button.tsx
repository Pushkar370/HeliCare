import React from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/cn';

export type ButtonVariant = 'primary' | 'pine' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  error?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-action text-action-on border border-action hover:bg-action-hover hover:border-action-hover shadow-card',
  pine:
    'bg-brand text-brand-on border border-brand hover:bg-brand-hover hover:border-brand-hover shadow-card',
  secondary:
    'bg-surface text-ink-primary border border-border-control hover:bg-subtle hover:border-ink-secondary shadow-card',
  ghost:
    'bg-transparent text-ink-primary border border-transparent hover:bg-subtle',
  danger:
    'bg-status-danger text-white border border-status-danger hover:bg-[#931C13] hover:border-[#931C13] shadow-card',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-9 px-3 text-body-sm gap-1.5',
  md: 'h-10 px-4 text-body-md gap-2',
  lg: 'h-11 px-5 text-body-md gap-2',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      loading = false,
      error = false,
      disabled = false,
      leftIcon,
      rightIcon,
      children,
      className,
      type = 'button',
      ...props
    },
    ref,
  ) => {
    const isDisabled = disabled || loading;

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={loading || undefined}
        aria-invalid={error || undefined}
        className={cn(
          'hc-press inline-flex items-center justify-center rounded-btn font-medium whitespace-nowrap select-none',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action',
          'disabled:cursor-not-allowed disabled:opacity-55 disabled:bg-subtle disabled:text-ink-disabled disabled:border-border-hairline disabled:shadow-none disabled:hover:bg-subtle disabled:hover:border-border-hairline',
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[size],
          error && !isDisabled && 'ring-2 ring-status-danger ring-offset-1',
          className,
        )}
        {...props}
      >
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
        ) : (
          leftIcon && <span className="shrink-0" aria-hidden="true">{leftIcon}</span>
        )}
        <span className="inline-flex items-center justify-center gap-1.5">{children}</span>
        {!loading && rightIcon && (
          <span className="shrink-0" aria-hidden="true">
            {rightIcon}
          </span>
        )}
      </button>
    );
  },
);

Button.displayName = 'Button';
