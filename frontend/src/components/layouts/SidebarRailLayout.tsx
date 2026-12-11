import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Menu, ShieldCheck, X } from 'lucide-react';
import { cn } from '../../lib/cn';
import { NavItem } from './TopNavLayout';

export interface SidebarRailLayoutProps {
  items: NavItem[];
  activeId: string;
  onSelect: (id: string) => void;
  clinicianName: string;
  specialty: string;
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
  children,
}: SidebarRailLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-canvas text-ink-primary flex flex-col lg:flex-row">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Clinical Pine Left Rail (Desktop) */}
      <aside
        aria-label="Doctor sidebar"
        className="hidden lg:flex lg:w-60 lg:shrink-0 lg:flex-col bg-brand text-white border-r border-brand-hover"
      >
        <div className="flex h-16 items-center justify-between px-4 border-b border-white/15">
          <Link to="/" className="inline-flex items-center gap-2.5 focus-visible:outline-white rounded-btn">
            <span className="flex h-7 w-7 items-center justify-center rounded-btn bg-white text-brand font-bold text-sm">
              +
            </span>
            <span className="font-semibold tracking-tight text-white">Heli Care</span>
          </Link>
          <span className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-caption uppercase tracking-wider text-white">
            MD
          </span>
        </div>

        <div className="px-4 py-4 border-b border-white/15">
          <p className="text-body-sm font-semibold text-white">{clinicianName}</p>
          <p className="text-caption text-[#CBE3DC]">{specialty}</p>
          <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-caption text-[#E6F0ED]">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Verified Clinician</span>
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
                      'rounded-full px-1.5 py-0.5 font-mono text-caption',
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

        <div className="border-t border-white/15 p-4 text-caption text-[#CBE3DC] space-y-1.5">
          <p className="font-medium text-white/90">Role Switcher (Mock)</p>
          <div className="flex flex-wrap gap-2">
            <Link to="/patient" className="underline hover:text-white">Patient</Link>
            <Link to="/admin" className="underline hover:text-white">Admin</Link>
            <Link to="/design-system" className="underline hover:text-white">Design System</Link>
          </div>
        </div>
      </aside>

      {/* Mobile Pine Header */}
      <header className="lg:hidden sticky top-0 z-30 bg-brand text-white border-b border-brand-hover">
        <div className="flex h-14 items-center justify-between px-4">
          <Link to="/" className="inline-flex items-center gap-2 font-semibold text-white">
            <span className="flex h-6 w-6 items-center justify-center rounded bg-white text-brand font-bold text-xs">+</span>
            <span>Heli Care • MD Workbench</span>
          </Link>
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
                  <span className="flex items-center gap-2">{item.icon}{item.label}</span>
                  {item.badge && <span className="font-mono text-xs">{item.badge}</span>}
                </button>
              );
            })}
          </nav>
        )}
      </header>

      <div className="flex-1 flex flex-col min-w-0">
        <div className="border-b border-border-hairline bg-surface px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-caption text-ink-secondary">
            <span className="h-2 w-2 rounded-full bg-status-success" aria-hidden="true" />
            <span>Clinic Schedule Active • Synthetic mock workbench</span>
          </div>
          <div className="text-caption text-ink-secondary">
            Mon, 9 Dec • 3:05 PM IST
          </div>
        </div>
        <main id="main-content" className="flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
