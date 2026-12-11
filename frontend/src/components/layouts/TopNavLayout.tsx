import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, LogOut, Menu, User, X } from 'lucide-react';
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
  bellPanel?: React.ReactNode;
  onProfileClick?: () => void;
  onLogout?: () => void;
  banner?: React.ReactNode;
  children: React.ReactNode;
}

function getInitials(name: string): string {
  const parts = name
    .replace(/\(.*?\)/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'HC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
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
  bellPanel,
  onProfileClick,
  onLogout,
  banner,
  children,
}: TopNavLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const initials = getInitials(userLabel);

  return (
    <div className="min-h-screen bg-canvas text-ink-primary flex flex-col">
      <a href="#main-content" className="skip-link no-print">
        Skip to main content
      </a>

      <header className="no-print sticky top-0 z-30 border-b border-border-hairline bg-surface">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <Link to="/patient" className="rounded-btn focus-visible:outline-action">
              <BrandMark />
            </Link>
            <Badge tone="cobalt" className="hidden xl:inline-flex">
              Patient Portal
            </Badge>
            <Badge tone="neutral" className="hidden sm:inline-flex">
              Demo data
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
                    <span className="ml-1 rounded-full bg-action text-action-on px-1.5 py-0.5 text-caption leading-none font-mono">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 relative">
            <div className="relative">
              <button
                type="button"
                onClick={onBellClick}
                aria-label={`Notifications (${unreadCount} unread)`}
                className="hc-press relative rounded-btn border border-border-hairline bg-surface p-2 text-ink-secondary hover:bg-subtle hover:text-ink-primary"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-action px-1 text-caption leading-none font-mono font-semibold text-white">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>
              {bellPanel}
            </div>

            {onProfileClick ? (
              <button
                type="button"
                onClick={onProfileClick}
                className={cn(
                  'hc-press hidden sm:flex items-center gap-2 rounded-full border pl-1.5 pr-3 py-1 whitespace-nowrap shrink-0',
                  activeId === 'profile'
                    ? 'border-action bg-action-tint/60'
                    : 'border-border-hairline bg-subtle/60 hover:bg-subtle',
                )}
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-action text-caption font-semibold text-white shrink-0">
                  {initials}
                </span>
                <span className="text-caption font-medium text-ink-primary max-w-[140px] truncate">
                  {userLabel}
                </span>
              </button>
            ) : (
              <div className="hidden sm:flex items-center gap-2 rounded-full border border-border-hairline bg-subtle/60 pl-1.5 pr-3 py-1 whitespace-nowrap shrink-0">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-action text-caption font-semibold text-white shrink-0">
                  {initials}
                </span>
                <span className="text-caption font-medium text-ink-primary max-w-[140px] truncate">
                  {userLabel}
                </span>
              </div>
            )}

            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                aria-label="Sign out"
                title="Sign out"
                className="hc-press hidden sm:inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-btn border border-border-hairline bg-surface px-2.5 py-1.5 text-caption font-medium text-ink-secondary hover:bg-subtle hover:text-ink-primary"
              >
                <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Sign out</span>
              </button>
            )}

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
            <div className="pt-2 mt-2 border-t border-border-hairline flex flex-wrap items-center justify-between gap-2">
              {onProfileClick && (
                <button
                  type="button"
                  onClick={() => {
                    onProfileClick();
                    setMobileOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-btn px-3 py-2 text-caption font-medium text-ink-secondary hover:bg-subtle hover:text-ink-primary"
                >
                  <User className="h-3.5 w-3.5" aria-hidden="true" />
                  My Profile ({userLabel})
                </button>
              )}
              {onLogout && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onLogout();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-btn px-3 py-2 text-caption font-medium text-status-danger hover:bg-status-danger-bg/50"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign out
                </button>
              )}
            </div>
          </nav>
        )}
      </header>

      {banner && <div className="no-print">{banner}</div>}

      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 py-7">
        {children}
      </main>
    </div>
  );
}
