import React, { createContext, useCallback, useContext, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Loader2, X } from 'lucide-react';
import { cn } from '../../lib/cn';
import { prefersReducedMotion } from '../../lib/motion';

export type ToastTone = 'info' | 'success' | 'warning' | 'error' | 'loading';

export interface ToastPayload {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
  leaving?: boolean;
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastPayload, 'id' | 'leaving'>) => string;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastPayload[]>([]);

  const dismissToast = useCallback((id: string) => {
    if (prefersReducedMotion()) {
      setToasts((prev) => prev.filter((t) => t.id !== id));
      return;
    }
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 160);
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastPayload, 'id' | 'leaving'>) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      if (toast.tone !== 'loading') {
        window.setTimeout(() => {
          dismissToast(id);
        }, 4500);
      }
      return id;
    },
    [dismissToast],
  );

  return (
    <ToastContext.Provider value={{ pushToast, dismissToast }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
      >
        {toasts.map((t) => (
          <ToastCard key={t.id} toast={t} onDismiss={() => dismissToast(t.id)} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}

const TONE_STYLE: Record<ToastTone, string> = {
  info: 'border-border-hairline bg-surface text-ink-primary',
  success: 'border-status-success/30 bg-status-success-bg text-status-success',
  warning: 'border-status-warning/30 bg-status-warning-bg text-status-warning',
  error: 'border-status-danger/30 bg-status-danger-bg text-status-danger',
  loading: 'border-action/30 bg-action-tint text-action',
};

export function ToastCard({ toast, onDismiss }: { toast: ToastPayload; onDismiss?: () => void }) {
  const Icon =
    toast.tone === 'success'
      ? CheckCircle2
      : toast.tone === 'warning'
        ? AlertTriangle
        : toast.tone === 'error'
          ? AlertCircle
          : toast.tone === 'loading'
            ? Loader2
            : Info;

  return (
    <div
      role={toast.tone === 'error' ? 'alert' : 'status'}
      data-state={toast.leaving ? 'closed' : 'open'}
      className={cn(
        'hc-toast-item pointer-events-auto flex items-start gap-3 rounded-card border px-4 py-3 shadow-elevated',
        TONE_STYLE[toast.tone],
      )}
    >
      <Icon
        className={cn('mt-0.5 h-4 w-4 shrink-0', toast.tone === 'loading' && 'animate-spin')}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        <p className="text-body-sm font-semibold">{toast.title}</p>
        {toast.description && <p className="mt-0.5 text-caption opacity-90">{toast.description}</p>}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="hc-press rounded-btn p-1 opacity-75 hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
