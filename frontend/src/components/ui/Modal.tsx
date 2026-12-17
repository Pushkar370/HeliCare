import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { cn } from '../../lib/cn';
import { prefersReducedMotion } from '../../lib/motion';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  error?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
}

export function Modal({
  open,
  onClose,
  title,
  description,
  error,
  children,
  footer,
  size = 'md',
}: ModalProps) {
  const titleId = useId();
  const descId = useId();
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setClosing(false);
      return;
    }
    if (!rendered) return;
    if (prefersReducedMotion()) {
      setRendered(false);
      setClosing(false);
      return;
    }
    setClosing(true);
    const timer = window.setTimeout(() => {
      setRendered(false);
      setClosing(false);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [open, rendered]);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('keydown', handleKey);
      previousFocusRef.current?.focus();
    };
  }, [open, onClose]);

  if (!rendered) return null;

  const widthClass = size === 'sm' ? 'max-w-md' : size === 'lg' ? 'max-w-2xl' : 'max-w-lg';
  const dataState = closing ? 'closed' : 'open';

  return (
    <div
      data-state={dataState}
      className="hc-dialog-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink-primary/45 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        data-state={dataState}
        className={cn(
          'hc-dialog-panel w-full rounded-modal border border-border-hairline bg-surface shadow-modal',
          widthClass,
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border-hairline px-5 py-4">
          <div>
            <h2 id={titleId} className="text-title-md font-semibold text-ink-primary">
              {title}
            </h2>
            {description && (
              <p id={descId} className="mt-1 text-body-sm text-ink-secondary">
                {description}
              </p>
            )}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="hc-press rounded-btn p-1.5 text-ink-secondary hover:bg-subtle hover:text-ink-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3">
          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-control border border-status-danger/30 bg-status-danger-bg px-3 py-2 text-body-sm text-status-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          {children}
        </div>

        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-border-hairline px-5 py-3.5 bg-subtle/40 rounded-b-modal">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
