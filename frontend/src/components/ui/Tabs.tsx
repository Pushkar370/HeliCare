import React, { useId, useRef } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface TabItem {
  id: string;
  label: string;
  disabled?: boolean;
  loading?: boolean;
  error?: string;
  content: React.ReactNode;
}

export interface TabsProps {
  items: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  ariaLabel: string;
  className?: string;
}

export function Tabs({ items, activeId, onChange, ariaLabel, className }: TabsProps) {
  const baseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (e: React.KeyboardEvent, idx: number) => {
    const enabledIndices = items
      .map((item, i) => (!item.disabled ? i : -1))
      .filter((i) => i !== -1);
    if (enabledIndices.length === 0) return;

    const currentEnabledPos = enabledIndices.indexOf(idx);
    let nextIdx: number | null = null;

    if (e.key === 'ArrowRight') {
      nextIdx = enabledIndices[(currentEnabledPos + 1) % enabledIndices.length];
    } else if (e.key === 'ArrowLeft') {
      nextIdx =
        enabledIndices[(currentEnabledPos - 1 + enabledIndices.length) % enabledIndices.length];
    } else if (e.key === 'Home') {
      nextIdx = enabledIndices[0];
    } else if (e.key === 'End') {
      nextIdx = enabledIndices[enabledIndices.length - 1];
    }

    if (nextIdx !== null) {
      e.preventDefault();
      onChange(items[nextIdx].id);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  const activeItem = items.find((i) => i.id === activeId) ?? items[0];

  return (
    <div className={cn('w-full', className)}>
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="flex flex-wrap gap-1 border-b border-border-hairline"
      >
        {items.map((item, idx) => {
          const isSelected = item.id === activeItem.id;
          return (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              id={`${baseId}-tab-${item.id}`}
              role="tab"
              type="button"
              aria-selected={isSelected}
              aria-controls={`${baseId}-panel-${item.id}`}
              tabIndex={isSelected ? 0 : -1}
              disabled={item.disabled}
              onClick={() => onChange(item.id)}
              onKeyDown={(e) => handleKeyDown(e, idx)}
              className={cn(
                'hc-press relative inline-flex items-center gap-1.5 px-3.5 py-2.5 text-body-sm font-medium border-b-2 -mb-px',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action',
                isSelected
                  ? 'border-brand text-brand'
                  : 'border-transparent text-ink-secondary hover:text-ink-primary hover:border-border-control',
                item.disabled &&
                  'cursor-not-allowed text-ink-disabled opacity-70 hover:text-ink-disabled hover:border-transparent',
                item.error && !isSelected && 'text-status-danger',
              )}
            >
              {item.loading && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              {item.error && <AlertCircle className="h-3.5 w-3.5 text-status-danger" aria-hidden="true" />}
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {items.map((item) => {
        const isSelected = item.id === activeItem.id;
        return (
          <div
            key={item.id}
            id={`${baseId}-panel-${item.id}`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-${item.id}`}
            hidden={!isSelected}
            tabIndex={0}
            className="pt-4 focus-visible:outline-none"
          >
            {isSelected && (
              <>
                {item.error && (
                  <div
                    role="alert"
                    className="mb-3 flex items-center gap-2 rounded-control border border-status-danger/30 bg-status-danger-bg px-3.5 py-2.5 text-body-sm text-status-danger"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{item.error}</span>
                  </div>
                )}
                {item.loading ? (
                  <div className="flex items-center gap-2 py-6 text-body-sm text-ink-secondary" aria-busy="true">
                    <Loader2 className="h-4 w-4 animate-spin text-brand" aria-hidden="true" />
                    <span>Loading section...</span>
                  </div>
                ) : (
                  item.content
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
