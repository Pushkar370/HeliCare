import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Menu, X } from 'lucide-react';
import { cn } from '../../lib/cn';
import { BrandMark } from './BrandMark';
import { Badge } from '../ui/Badge';

export interface NavItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  badge?: string;
}

export interface TopNavLayoutProps {
  items: NavItem[];
  activeId: string;
  onSelect: (id: string) => void;
  userLabel: string;
  unreadCount?: number;
  onBellClick?: () => void;
  children: React.ReactNode;
}

/**
 * Patient Portal Shell:
 * Spacious horizontal white top navigation over Mineral Alabaster (#F7F8F6).
 */
export function TopNavLayout({
  items,
  activeId,
  onSelect,
  userLabel,
  unreadCount = 0,
  onBellClick,
  children,
}: TopNavLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-canvas text-ink-primary flex flex-col">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b border-border-hairline bg-surface">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link to="/" className="rounded-btn focus-visible:outline-action">
              <BrandMark />
            </Link>
            <Badge tone="cobalt" className="hidden xl:inline-flex">
              Patient Portal
            </Badge>
          </div>

          <nav aria-label="Patient navigation" className="hidden lg:flex items-center gap-0.5">
            {items.map((item) => {
              const active = item.id === activeId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelect(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'hc-press inline-flex items-center gap-1.5 rounded-btn px-2.5 py-2 text-body-sm font-medium whitespace-nowrap',
                    active
                      ? 'bg-action-tint text-action'
                      : 'text-ink-secondary hover:bg-subtle hover:text-ink-primary',
                  )}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {item.badge && (
                    <span className="ml-1 rounded-full bg-action text-action-on px-1.5 py-0.2 text-[11px] font-mono">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <Link
              to="/design-system"
              className="hidden md:inline-flex whitespace-nowrap text-caption font-medium text-ink-secondary hover:text-ink-primary px-2 py-1 rounded-btn"
            >
              Design System
            </Link>
            <button
              type="button"
              onClick={onBellClick}
              aria-label={`Notifications (${unreadCount} unread)`}
              className="hc-press relative rounded-btn border border-border-hairline bg-surface p-2 text-ink-secondary hover:bg-subtle hover:text-ink-primary"
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-action px-1 text-[10px] font-mono font-semibold text-white">
                  {unreadCount}
                </span>
              )}
            </button>
            <div className="hidden sm:flex items-center gap-2 rounded-full border border-border-hairline bg-subtle/60 pl-2 pr-3 py-1 whitespace-nowrap shrink-0">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-action text-[11px] font-semibold text-white shrink-0">
                AP
              </span>
              <span className="text-caption font-medium text-ink-primary">{userLabel}</span>
            </div>
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-expanded={mobileOpen}
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="hc-press lg:hidden rounded-btn border border-border-hairline p-2 text-ink-primary hover:bg-subtle"
            >
              {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <nav
            aria-label="Mobile patient navigation"
            className="lg:hidden border-t border-border-hairline bg-surface px-4 py-3 space-y-1"
          >
            {items.map((item) => {
              const active = item.id === activeId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelect(item.id);
                    setMobileOpen(false);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex w-full items-center justify-between rounded-btn px-3 py-2.5 text-body-sm font-medium',
                    active ? 'bg-action-tint text-action' : 'text-ink-secondary hover:bg-subtle',
                  )}
                >
                  <span className="flex items-center gap-2">
                    {item.icon}
                    {item.label}
                  </span>
                  {item.badge && <Badge tone="cobalt">{item.badge}</Badge>}
                </button>
              );
            })}
            <div className="pt-2 mt-2 border-t border-border-hairline flex flex-wrap gap-3 text-caption text-ink-secondary">
              <Link to="/" className="hover:text-ink-primary">Landing</Link>
              <Link to="/doctor" className="hover:text-ink-primary">Doctor View</Link>
              <Link to="/admin" className="hover:text-ink-primary">Admin View</Link>
              <Link to="/design-system" className="hover:text-ink-primary">Design System</Link>
            </div>
          </nav>
        )}
      </header>

      <div className="border-b border-border-hairline bg-subtle/70">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-2 text-caption text-ink-secondary">
          <span>Mock preview • Synthetic patient data only (Phase 1 wireframe)</span>
          <div className="flex items-center gap-3">
            <Link to="/doctor" className="font-medium text-brand hover:underline">Switch to Doctor Workbench</Link>
            <Link to="/admin" className="font-medium text-ink-primary hover:underline">Admin Console</Link>
          </div>
        </div>
      </div>

      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 py-7">
        {children}
      </main>
    </div>
  );
}
