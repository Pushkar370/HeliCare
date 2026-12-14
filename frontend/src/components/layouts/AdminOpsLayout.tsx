import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, ChevronsLeft, ChevronsRight, LogOut, Menu, X } from 'lucide-react';
import { cn } from '../../lib/cn';
import { NavItem } from './TopNavLayout';

export interface AdminOpsLayoutProps {
  items: NavItem[];
  activeId: string;
  onSelect: (id: string) => void;
  adminLabel?: string;
  unreadCount?: number;
  onBellClick?: () => void;
  bellPanel?: React.ReactNode;
  onLogout?: () => void;
  children: React.ReactNode;
}

/**
 * Admin Operations Shell:
 * Compact Deep Spruce Charcoal (#111C18) top ops bar + collapsible bordered sidebar.
 */
export function AdminOpsLayout({
  items,
  activeId,
  onSelect,
  adminLabel = 'Clinic Admin',
  unreadCount = 0,
  onBellClick,
  bellPanel,
  onLogout,
  children,
}: AdminOpsLayoutProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-canvas text-ink-primary flex flex-col">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Compact Charcoal Operations Header */}
      <header className="sticky top-0 z-30 h-14 bg-ink-primary text-white border-b border-white/10">
        <div className="flex h-full items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-expanded={mobileOpen}
              aria-label={mobileOpen ? 'Close admin sidebar' : 'Open admin sidebar'}
              className="lg:hidden hc-press rounded-btn p-1.5 text-white hover:bg-white/10"
            >
              {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <Link to="/admin" className="inline-flex items-center gap-2 font-semibold text-white whitespace-nowrap">
              <span className="flex h-6 w-6 items-center justify-center rounded bg-hero-accent text-hero-bg font-bold text-xs">
                +
              </span>
              <span>Heli Care</span>
            </Link>
            <span className="hidden sm:inline-block rounded border border-white/20 px-2 py-0.5 font-mono text-caption text-[#D7DFDA]">
              OPS CONSOLE
            </span>
            <span className="hidden md:inline-flex items-center rounded-full border border-white/20 bg-white/10 px-2.5 py-0.5 text-caption font-medium text-white whitespace-nowrap">
              Demo data
            </span>
          </div>

          <div className="flex items-center gap-2.5 text-caption text-white whitespace-nowrap relative">
            <span className="hidden sm:inline text-[#D7DFDA] max-w-[160px] truncate">
              {adminLabel}
            </span>
            {onBellClick && (
              <div className="relative">
                <button
                  type="button"
                  onClick={onBellClick}
                  aria-label={`Notifications (${unreadCount} unread)`}
                  className="hc-press relative rounded-btn border border-white/20 p-1.5 text-white hover:bg-white/10"
                >
                  <Bell className="h-4 w-4" aria-hidden="true" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-hero-accent px-1 text-caption leading-none font-mono font-semibold text-hero-bg">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>
                {bellPanel}
              </div>
            )}
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                aria-label="Sign out"
                className="hc-press inline-flex items-center gap-1.5 rounded-btn border border-white/20 px-2.5 py-1.5 text-caption font-medium text-white hover:bg-white/10 whitespace-nowrap"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Desktop Collapsible Sidebar */}
        <aside
          aria-label="Admin navigation"
          className={cn(
            'hidden lg:flex flex-col shrink-0 border-r border-border-hairline bg-surface transition-[width] duration-200 ease-out-ui',
            collapsed ? 'w-[68px]' : 'w-60',
          )}
        >
          <div className="flex items-center justify-between px-3 py-2.5 border-b border-border-hairline">
            {!collapsed && (
              <span className="text-caption font-semibold text-ink-secondary">
                Clinic Administration
              </span>
            )}
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hc-press ml-auto rounded-btn p-1.5 text-ink-secondary hover:bg-subtle hover:text-ink-primary"
            >
              {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
            </button>
          </div>
          <nav className="flex-1 p-2 space-y-1">
            {items.map((item) => {
              const active = item.id === activeId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelect(item.id)}
                  aria-current={active ? 'page' : undefined}
                  title={collapsed ? item.label : undefined}
                  className={cn(
                    'hc-press flex w-full items-center gap-2.5 rounded-btn px-2.5 py-2 text-body-sm font-medium',
                    active
                      ? 'bg-ink-primary text-white'
                      : 'text-ink-secondary hover:bg-subtle hover:text-ink-primary',
                    collapsed && 'justify-center',
                  )}
                >
                  {item.icon}
                  {!collapsed && <span className="flex-1 text-left truncate">{item.label}</span>}
                  {!collapsed && item.badge && (
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.5 font-mono text-caption leading-none',
                        active ? 'bg-white/20 text-white' : 'bg-subtle text-ink-primary',
                      )}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <nav
            aria-label="Mobile admin navigation"
            className="lg:hidden fixed inset-x-0 top-14 z-20 border-b border-border-hairline bg-surface p-3 shadow-elevated space-y-1"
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
                    'flex w-full items-center justify-between rounded-btn px-3 py-2 text-body-sm font-medium',
                    active ? 'bg-ink-primary text-white' : 'text-ink-secondary hover:bg-subtle',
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
          </nav>
        )}

        <main id="main-content" className="flex-1 min-w-0 p-4 sm:p-5">
          {children}
        </main>
      </div>
    </div>
  );
}
