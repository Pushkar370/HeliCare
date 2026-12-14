import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, LogOut, Menu, ShieldCheck, User, X } from 'lucide-react';
import { cn } from '../../lib/cn';
import { NavItem } from './TopNavLayout';
import { Badge } from '../ui/Badge';

export interface SidebarRailLayoutProps {
  items: NavItem[];
  activeId: string;
  onSelect: (id: string) => void;
  clinicianName: string;
  specialty: string;
  isVerified?: boolean;
  unreadCount?: number;
  onBellClick?: () => void;
  bellPanel?: React.ReactNode;
  onProfileClick?: () => void;
  onLogout?: () => void;
  children: React.ReactNode;
}

/**
 * Doctor Workbench Shell:
 * Persistent Clinical Pine (#0F5C4D) left rail with high-clarity clinical surface.
 */
export function SidebarRailLayout({
  items,
  activeId,
  onSelect,
  clinicianName,
  specialty,
  isVerified = true,
  unreadCount = 0,
  onBellClick,
  bellPanel,
  onProfileClick,
  onLogout,
  children,
}: SidebarRailLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-canvas text-ink-primary flex flex-col lg:flex-row">
      <a href="#main-content" className="skip-link no-print">
        Skip to main content
      </a>

      {/* Clinical Pine Left Rail (Desktop) */}
      <aside
        aria-label="Doctor sidebar"
        className="no-print hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col bg-brand text-white border-r border-brand-hover"
      >
        <div className="flex h-16 items-center justify-between px-4 border-b border-white/15">
          <Link to="/doctor" className="inline-flex items-center gap-2.5 focus-visible:outline-white rounded-btn">
            <span className="flex h-7 w-7 items-center justify-center rounded-btn bg-white text-brand font-bold text-sm">
              +
            </span>
            <span className="font-semibold tracking-tight text-white">Heli Care</span>
          </Link>
          <span className="rounded bg-white/15 px-2 py-0.5 font-mono text-caption uppercase tracking-wider text-white">
            MD
          </span>
        </div>

        <div className="px-4 py-4 border-b border-white/15 space-y-1.5">
          <p className="text-body-sm font-semibold text-white truncate">{clinicianName}</p>
          <p className="text-caption text-[#CBE3DC] truncate">{specialty}</p>
          <div className="pt-1">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-caption text-white">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{isVerified ? 'Verified Clinician' : 'Pending Review'}</span>
            </span>
          </div>
        </div>

        <nav aria-label="Doctor navigation" className="flex-1 px-3 py-4 space-y-1">
          {items.map((item) => {
            const active = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'hc-press flex w-full items-center justify-between rounded-btn px-3 py-2.5 text-body-sm font-medium',
                  active
                    ? 'bg-white text-brand shadow-card'
                    : 'text-[#E6F0ED] hover:bg-white/10 hover:text-white',
                )}
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.badge && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-0.5 font-mono text-caption leading-none',
                      active ? 'bg-brand-tint text-brand' : 'bg-white/15 text-white',
                    )}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/15 p-4 space-y-2.5">
          {onProfileClick && (
            <button
              type="button"
              onClick={onProfileClick}
              className="flex w-full items-center gap-2 rounded-btn px-2.5 py-2 text-body-sm font-medium text-[#E6F0ED] hover:bg-white/10 hover:text-white"
            >
              <User className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Clinician Profile</span>
            </button>
          )}
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="flex w-full items-center gap-2 rounded-btn px-2.5 py-2 text-body-sm font-medium text-[#E6F0ED] hover:bg-white/10 hover:text-white"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Pine Header */}
      <header className="no-print lg:hidden sticky top-0 z-30 bg-brand text-white border-b border-brand-hover">
        <div className="flex h-14 items-center justify-between px-4 gap-2">
          <Link to="/doctor" className="inline-flex items-center gap-2 font-semibold text-white min-w-0">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-white text-brand font-bold text-xs">
              +
            </span>
            <span className="truncate">MD Workbench</span>
          </Link>
          <div className="flex items-center gap-2">
            {onBellClick && (
              <button
                type="button"
                onClick={onBellClick}
                aria-label={`Notifications (${unreadCount} unread)`}
                className="hc-press relative rounded-btn p-1.5 hover:bg-white/15"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-white px-1 text-caption leading-none font-mono font-semibold text-brand">
                    {unreadCount}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-expanded={mobileOpen}
              aria-label={mobileOpen ? 'Close doctor menu' : 'Open doctor menu'}
              className="hc-press rounded-btn p-1.5 hover:bg-white/15"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
        {mobileOpen && (
          <nav aria-label="Mobile doctor navigation" className="border-t border-white/15 px-3 py-3 space-y-1">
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
                    'flex w-full items-center justify-between rounded-btn px-3 py-2 text-body-sm font-medium',
                    active ? 'bg-white text-brand' : 'text-[#E6F0ED] hover:bg-white/10',
                  )}
                >
                  <span className="flex items-center gap-2">
                    {item.icon}
                    {item.label}
                  </span>
                  {item.badge && <span className="font-mono text-caption">{item.badge}</span>}
                </button>
              );
            })}
            {onLogout && (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onLogout();
                }}
                className="flex w-full items-center gap-2 rounded-btn px-3 py-2 text-body-sm font-medium text-[#E6F0ED] hover:bg-white/10"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Sign out</span>
              </button>
            )}
          </nav>
        )}
      </header>

      <div className="flex-1 flex flex-col min-w-0">
        <div className="no-print border-b border-border-hairline bg-surface px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-caption text-ink-secondary">
            <span className="h-2 w-2 rounded-full bg-status-success shrink-0" aria-hidden="true" />
            <span>Clinician Portal • IST timezone</span>
            <Badge tone="neutral">Demo data</Badge>
          </div>
          <div className="hidden lg:flex items-center gap-2 relative">
            {onBellClick && (
              <div className="relative">
                <button
                  type="button"
                  onClick={onBellClick}
                  aria-label={`Notifications (${unreadCount} unread)`}
                  className="hc-press relative rounded-btn border border-border-hairline bg-surface p-2 text-ink-secondary hover:bg-subtle hover:text-ink-primary"
                >
                  <Bell className="h-4 w-4" aria-hidden="true" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1 text-caption leading-none font-mono font-semibold text-white">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>
                {bellPanel}
              </div>
            )}
          </div>
        </div>
        <main id="main-content" className="flex-1 p-4 sm:p-6 min-w-0">
          {children}
        </main>
      </div>
    </div>
  );
}
