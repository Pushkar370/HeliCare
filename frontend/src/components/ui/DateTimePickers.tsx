import React, { useId, useRef } from 'react';
import { AlertCircle, Calendar, Clock, Loader2 } from 'lucide-react';
import { cn } from '../../lib/cn';
import { Skeleton } from './Skeleton';

export interface DatePickerProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  hint?: string;
  error?: string;
  disabled?: boolean;
  loading?: boolean;
  className?: string;
}

export function DatePicker({
  label,
  value,
  onChange,
  min,
  max,
  hint,
  error,
  disabled = false,
  loading = false,
  className,
}: DatePickerProps) {
  const id = useId();
  const errorId = error ? `${id}-err` : undefined;
  const hintId = hint ? `${id}-hint` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-body-sm font-medium text-ink-primary">
        {label}
      </label>
      <div className="relative flex items-center">
        <Calendar className="pointer-events-none absolute left-3 h-4 w-4 text-ink-secondary" aria-hidden="true" />
        <input
          id={id}
          type="date"
          value={value}
          min={min}
          max={max}
          disabled={disabled || loading}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={Boolean(error) || undefined}
          aria-busy={loading || undefined}
          aria-describedby={describedBy}
          className={cn(
            'h-10 w-full rounded-control border bg-surface pl-9 pr-9 font-mono text-body-sm text-ink-primary',
            'transition-[border-color,box-shadow,background-color] duration-150 ease-out-ui',
            'border-border-control hover:border-ink-primary',
            'focus:outline-none focus:border-action focus:ring-2 focus:ring-action/25',
            'disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-disabled disabled:border-border-hairline',
            error ? 'border-status-danger focus:border-status-danger focus:ring-status-danger/25' : '',
          )}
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
}

export interface TimeSlot {
  id: string;
  label: string;
  available: boolean;
}

export interface TimeSlotPickerProps {
  label: string;
  slots: TimeSlot[];
  selectedId: string | null;
  onSelect: (slotId: string) => void;
  hint?: string;
  error?: string;
  disabled?: boolean;
  loading?: boolean;
  className?: string;
}

export function TimeSlotPicker({
  label,
  slots,
  selectedId,
  onSelect,
  hint,
  error,
  disabled = false,
  loading = false,
  className,
}: TimeSlotPickerProps) {
  const groupId = useId();
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (idx: number, event: React.KeyboardEvent<HTMLButtonElement>) => {
    const enabledIndices = slots
      .map((s, i) => (!disabled && s.available ? i : -1))
      .filter((i) => i >= 0);
    if (enabledIndices.length === 0) return;

    const currentPos = enabledIndices.indexOf(idx);
    let nextIdx: number | undefined;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIdx = enabledIndices[(currentPos + 1) % enabledIndices.length];
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIdx = enabledIndices[(currentPos - 1 + enabledIndices.length) % enabledIndices.length];
    } else if (event.key === 'Home') {
      nextIdx = enabledIndices[0];
    } else if (event.key === 'End') {
      nextIdx = enabledIndices[enabledIndices.length - 1];
    }

    if (nextIdx !== undefined) {
      event.preventDefault();
      btnRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div className={cn('flex flex-col gap-2', className)} role="group" aria-labelledby={groupId}>
      <div className="flex items-center justify-between gap-2">
        <span id={groupId} className="flex items-center gap-1.5 text-body-sm font-medium text-ink-primary">
          <Clock className="h-4 w-4 text-ink-secondary" aria-hidden="true" />
          {label}
        </span>
        {loading && (
          <span className="inline-flex items-center gap-1 text-caption text-ink-secondary">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Checking availability
          </span>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2" aria-busy="true">
          {Array.from({ length: 8 }).map((_, idx) => (
            <Skeleton key={idx} className="h-9 w-full" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
          {slots.map((slot, idx) => {
            const isSelected = selectedId === slot.id;
            const slotDisabled = disabled || !slot.available;
            return (
              <button
                key={slot.id}
                ref={(el) => {
                  btnRefs.current[idx] = el;
                }}
                type="button"
                disabled={slotDisabled}
                aria-pressed={isSelected}
                onClick={() => onSelect(slot.id)}
                onKeyDown={(e) => handleKeyDown(idx, e)}
                className={cn(
                  'hc-press h-9 rounded-btn border px-2 font-mono text-caption font-medium tabular-nums',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action',
                  isSelected
                    ? 'border-action bg-action text-action-on shadow-card'
                    : 'border-border-control bg-surface text-ink-primary hover:border-action hover:bg-action-tint',
                  slotDisabled &&
                    'cursor-not-allowed border-border-hairline bg-subtle text-ink-disabled line-through hover:bg-subtle hover:border-border-hairline',
                  error && !isSelected && !slotDisabled && 'border-status-danger/60',
                )}
              >
                {slot.label}
              </button>
            );
          })}
        </div>
      )}

      {error && (
        <p role="alert" className="flex items-center gap-1.5 text-caption font-medium text-status-danger">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
      {!error && hint && <p className="text-caption text-ink-secondary">{hint}</p>}
    </div>
  );
}
