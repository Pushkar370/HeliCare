import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { BrandMark } from '../../components/layouts/BrandMark';
import { Card, CardContent } from '../../components/ui';
import { cn } from '../../lib/cn';

export interface AuthShellProps {
  title: string;
  subtitle: string;
  maxWidth?: 'md' | 'lg';
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export function AuthShell({
  title,
  subtitle,
  maxWidth = 'md',
  footer,
  children,
}: AuthShellProps) {
  return (
    <div className="min-h-screen bg-canvas text-ink-primary flex flex-col">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="border-b border-border-hairline bg-surface">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="rounded-btn focus-visible:outline-action">
            <BrandMark />
          </Link>
          <div className="flex items-center gap-4 text-body-sm font-medium">
            <Link to="/" className="text-ink-secondary hover:text-ink-primary">
              Overview
            </Link>
            <Link to="/login" className="text-action hover:underline">
              Sign in
            </Link>
            <Link to="/register" className="text-ink-primary hover:text-brand">
              Register
            </Link>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto flex w-full flex-1 flex-col items-center justify-center px-4 py-10 sm:py-12"
      >
        <div className={cn('w-full space-y-5', maxWidth === 'lg' ? 'max-w-lg' : 'max-w-md')}>
          <div className="space-y-1.5 text-center sm:text-left">
            <h1 className="text-display-section font-semibold text-ink-primary">{title}</h1>
            <p className="text-body-sm text-ink-secondary">{subtitle}</p>
          </div>

          <Card>
            <CardContent className="p-6 sm:p-7">{children}</CardContent>
          </Card>

          {footer && <div className="text-center text-body-sm text-ink-secondary">{footer}</div>}

          <p className="flex items-center justify-center gap-1.5 text-caption text-ink-muted">
            <ShieldCheck className="h-3.5 w-3.5 text-brand shrink-0" aria-hidden="true" />
            <span>Session access tokens stay in memory only • All clinic times shown in IST</span>
          </p>
        </div>
      </main>
    </div>
  );
}
