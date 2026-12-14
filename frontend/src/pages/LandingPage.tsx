import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  CalendarCheck,
  Lock,
  Menu,
  ShieldCheck,
  Stethoscope,
  Video,
  X,
} from 'lucide-react';
import { BrandMark } from '../components/layouts/BrandMark';
import { Badge, Button, Card, CardContent, Tabs } from '../components/ui';

export function LandingPage() {
  const [mobileMenu, setMobileMenu] = useState(false);
  const [roleTab, setRoleTab] = useState('patient');

  return (
    <div className="min-h-screen bg-canvas text-ink-primary flex flex-col">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Obsidian Slate Hero Band (#0C141D — reserved for Phase 8 GLSL/Three.js shader backdrop) */}
      <div className="bg-hero-bg text-hero-ink border-b border-hero-border">
        <header className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex h-18 items-center justify-between gap-4">
            <Link to="/" className="rounded-btn focus-visible:outline-hero-accent">
              <BrandMark light />
            </Link>

            <nav aria-label="Landing navigation" className="hidden md:flex items-center gap-6 text-body-sm font-medium text-hero-muted">
              <a href="#roles" className="hover:text-hero-ink transition-colors">Dashboards</a>
              <a href="#safeguards" className="hover:text-hero-ink transition-colors">Architecture</a>
              <Link to="/design-system" className="hover:text-hero-ink transition-colors">Design System</Link>
            </nav>

            <div className="hidden md:flex items-center gap-3">
              <Link to="/login">
                <Button variant="secondary" size="sm" className="bg-hero-surface text-hero-ink border-hero-border hover:bg-hero-border/50">
                  Sign in
                </Button>
              </Link>
              <Link to="/register">
                <Button variant="primary" size="sm">
                  Book a Visit
                </Button>
              </Link>
            </div>

            <button
              type="button"
              onClick={() => setMobileMenu((v) => !v)}
              aria-expanded={mobileMenu}
              aria-label={mobileMenu ? 'Close menu' : 'Open menu'}
              className="md:hidden hc-press rounded-btn border border-hero-border p-2 text-hero-ink"
            >
              {mobileMenu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>

          {mobileMenu && (
            <div className="md:hidden border-t border-hero-border py-4 space-y-3">
              <div className="flex flex-col gap-2 text-body-sm text-hero-muted">
                <a href="#roles" onClick={() => setMobileMenu(false)} className="py-1 hover:text-hero-ink">Dashboards</a>
                <a href="#safeguards" onClick={() => setMobileMenu(false)} className="py-1 hover:text-hero-ink">Architecture</a>
                <Link to="/design-system" className="py-1 hover:text-hero-ink">Design System</Link>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <Link to="/login"><Button size="sm" variant="secondary">Sign in</Button></Link>
                <Link to="/register"><Button size="sm" variant="primary">Register</Button></Link>
                <Link to="/patient"><Button size="sm" variant="pine">Patient Portal</Button></Link>
              </div>
            </div>
          )}
        </header>

        <section
          aria-labelledby="hero-heading"
          className="mx-auto max-w-6xl px-4 sm:px-6 pt-12 pb-16 lg:pt-16 lg:pb-24"
        >
          <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-hero-border bg-hero-surface px-3 py-1 text-caption text-hero-accent">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Telehealth &amp; Outpatient Clinic Platform • Synthetic Showcase</span>
              </div>

              <h1
                id="hero-heading"
                className="font-serif text-display-hero font-normal tracking-tight text-hero-ink"
              >
                Modern outpatient care, structured for clinical clarity.
              </h1>

              <p className="max-w-xl text-body-md text-hero-muted leading-relaxed">
                Heli Care unifies atomic slot scheduling, browser video consultations, structured prescriptions, and
                immutable audit trails across three purpose-built workspaces for patients, doctors, and clinic admins.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link to="/patient">
                  <Button size="lg" rightIcon={<ArrowRight className="h-4 w-4" />}>
                    Explore Patient Portal
                  </Button>
                </Link>
                <Link to="/design-system">
                  <Button
                    size="lg"
                    variant="secondary"
                    className="bg-hero-surface text-hero-ink border-hero-border hover:bg-hero-border/60"
                  >
                    Inspect Design System
                  </Button>
                </Link>
              </div>

              <dl className="grid grid-cols-3 gap-4 border-t border-hero-border pt-6 max-w-lg">
                <div>
                  <dt className="text-caption text-hero-muted">Role Workspaces</dt>
                  <dd className="mt-1 font-mono text-title-md font-semibold text-hero-ink">3 distinct</dd>
                </div>
                <div>
                  <dt className="text-caption text-hero-muted">Slot Integrity</dt>
                  <dd className="mt-1 font-mono text-title-md font-semibold text-hero-accent">PG Exclusion</dd>
                </div>
                <div>
                  <dt className="text-caption text-hero-muted">Demo Data</dt>
                  <dd className="mt-1 font-mono text-title-md font-semibold text-hero-ink">100% Mock</dd>
                </div>
              </dl>
            </div>

            {/* Live framed UI preview on the obsidian hero */}
            <div className="lg:col-span-5">
              <div className="rounded-modal border border-hero-border bg-hero-surface p-5 shadow-modal space-y-4">
                <div className="flex items-center justify-between border-b border-hero-border pb-3">
                  <div>
                    <p className="text-caption text-hero-muted">Upcoming Video Consultation</p>
                    <p className="mt-0.5 text-body-md font-semibold text-hero-ink">Dr. Ananya Rao • General Medicine</p>
                  </div>
                  <span className="rounded-full bg-[#0F5C4D] px-2.5 py-0.5 text-caption font-medium text-white">
                    Verified
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 rounded-control border border-hero-border bg-hero-bg/70 p-3.5">
                  <div>
                    <p className="text-caption text-hero-muted">Window</p>
                    <p className="mt-0.5 text-body-sm font-medium text-hero-ink">9 Dec, 4:00 – 4:30 PM</p>
                  </div>
                  <div>
                    <p className="text-caption text-hero-muted">Room Token</p>
                    <p className="mt-0.5 font-mono text-body-sm font-medium text-hero-accent">Scoped • 15m TTL</p>
                  </div>
                </div>

                <div className="space-y-2 text-body-sm text-hero-muted">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5">
                    <span>Atomic slot lock</span>
                    <span className="font-mono text-caption text-hero-ink break-all">no_overlapping_doctor_appointments</span>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5">
                    <span>Prescription &amp; SOAP note</span>
                    <span className="font-mono text-caption text-hero-ink">Linked to apt-101</span>
                  </div>
                </div>

                <div className="pt-1 flex gap-2.5">
                  <Link to="/doctor" className="flex-1">
                    <Button variant="pine" className="w-full" leftIcon={<Stethoscope className="h-4 w-4" />}>
                      Doctor View
                    </Button>
                  </Link>
                  <Link to="/admin" className="flex-1">
                    <Button
                      variant="secondary"
                      className="w-full bg-hero-bg text-hero-ink border-hero-border hover:bg-hero-border/50"
                    >
                      Admin View
                    </Button>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Main Light Mineral Content */}
      <main id="main-content" className="flex-1">
        {/* Role Architecture Switcher */}
        <section id="roles" aria-labelledby="roles-heading" className="mx-auto max-w-6xl px-4 sm:px-6 py-16 space-y-8">
          <div className="max-w-2xl space-y-2">
            <Badge tone="pine">Three Purpose-Built Dashboards</Badge>
            <h2 id="roles-heading" className="font-serif text-display-section font-normal text-ink-primary">
              One platform, tailored ergonomics for every participant.
            </h2>
            <p className="text-body-md text-ink-secondary">
              Patients, clinicians, and administrators work at completely different information densities. Each role has
              its own navigation geometry and workflow surface.
            </p>
          </div>

          <Card>
            <CardContent className="pt-5">
              <Tabs
                ariaLabel="Preview platform roles"
                activeId={roleTab}
                onChange={setRoleTab}
                items={[
                  {
                    id: 'patient',
                    label: 'Patient Portal (Top-Nav)',
                    content: (
                      <div className="grid gap-6 md:grid-cols-3 items-center pt-2">
                        <div className="md:col-span-2 space-y-2">
                          <h3 className="text-title-md font-semibold text-ink-primary">
                            Calm discovery, transparent slot booking, plain-language records
                          </h3>
                          <p className="text-body-sm text-ink-secondary">
                            Horizontal navigation with generous breathing room, Trust Cobalt primary actions, one-click
                            video room entry, and clear medication schedules.
                          </p>
                        </div>
                        <div className="flex md:justify-end">
                          <Link to="/patient">
                            <Button rightIcon={<ArrowRight className="h-4 w-4" />}>Open Patient Wireframe</Button>
                          </Link>
                        </div>
                      </div>
                    ),
                  },
                  {
                    id: 'doctor',
                    label: 'Doctor Workbench (Pine Rail)',
                    content: (
                      <div className="grid gap-6 md:grid-cols-3 items-center pt-2">
                        <div className="md:col-span-2 space-y-2">
                          <h3 className="text-title-md font-semibold text-ink-primary">
                            Clinical Pine left rail + split-pane charting &amp; e-prescription composer
                          </h3>
                          <p className="text-body-sm text-ink-secondary">
                            Persistent `#0F5C4D` rail keeps today&apos;s live queue and active patient notes side by side,
                            minimizing context switches during consultations.
                          </p>
                        </div>
                        <div className="flex md:justify-end">
                          <Link to="/doctor">
                            <Button variant="pine" rightIcon={<ArrowRight className="h-4 w-4" />}>
                              Open Doctor Wireframe
                            </Button>
                          </Link>
                        </div>
                      </div>
                    ),
                  },
                  {
                    id: 'admin',
                    label: 'Admin Operations (Charcoal Bar)',
                    content: (
                      <div className="grid gap-6 md:grid-cols-3 items-center pt-2">
                        <div className="md:col-span-2 space-y-2">
                          <h3 className="text-title-md font-semibold text-ink-primary">
                            High-density clinic KPIs, doctor credential verification, and audit logs
                          </h3>
                          <p className="text-body-sm text-ink-secondary">
                            Compact Spruce Charcoal header with collapsible sidebar, specialty throughput bars, and
                            sortable compliance tables.
                          </p>
                        </div>
                        <div className="flex md:justify-end">
                          <Link to="/admin">
                            <Button variant="secondary" rightIcon={<ArrowRight className="h-4 w-4" />}>
                              Open Admin Wireframe
                            </Button>
                          </Link>
                        </div>
                      </div>
                    ),
                  },
                ]}
              />
            </CardContent>
          </Card>
        </section>

        {/* Clinical Pine Trust Band */}
        <section id="safeguards" aria-labelledby="safeguards-heading" className="bg-brand text-white py-16 border-y border-brand-hover">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-8">
            <div className="max-w-2xl space-y-2">
              <p className="text-body-sm font-medium text-[#CBE3DC]">
                Engineering &amp; privacy foundations
              </p>
              <h2 id="safeguards-heading" className="font-serif text-display-section font-normal text-white">
                Built around real clinical reliability constraints.
              </h2>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              {[
                {
                  icon: <CalendarCheck className="h-5 w-5" />,
                  title: 'Zero Double-Booking',
                  body: 'PostgreSQL GiST exclusion constraints enforce slot uniqueness atomically across concurrent patient requests.',
                },
                {
                  icon: <Video className="h-5 w-5" />,
                  title: 'Scoped Video Rooms',
                  body: 'Managed WebRTC tokens are minted only for the matched patient and doctor inside the active appointment window.',
                },
                {
                  icon: <Lock className="h-5 w-5" />,
                  title: 'First-Party Session Security',
                  body: 'In-memory JWT access tokens paired with CSRF-protected HttpOnly refresh rotation and append-only audit logs.',
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="rounded-card border border-white/15 bg-white/5 p-5 space-y-2.5"
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-btn bg-white/10 text-white" aria-hidden="true">
                    {item.icon}
                  </div>
                  <h3 className="text-title-md font-semibold text-white">{item.title}</h3>
                  <p className="text-body-sm text-[#CBE3DC] leading-relaxed">{item.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Showcase CTA */}
        <section className="mx-auto max-w-6xl px-4 sm:px-6 py-14">
          <div className="rounded-card border border-border-hairline bg-surface p-6 sm:p-8 shadow-card flex flex-col md:flex-row md:items-center md:justify-between gap-6">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 text-caption font-medium text-brand">
                <Activity className="h-4 w-4" aria-hidden="true" />
                <span>Phase 1 Wireframe &amp; Design System</span>
              </div>
              <h2 className="text-title-lg font-semibold text-ink-primary">
                Inspect every component state and WCAG AA contrast ratio.
              </h2>
              <p className="text-body-sm text-ink-secondary">
                All data shown across dashboards is synthetic placeholder data. Backend APIs and live video arrive in Phases 2–5.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 shrink-0">
              <Link to="/design-system">
                <Button variant="primary">Open /design-system</Button>
              </Link>
              <Link to="/patient">
                <Button variant="secondary">Launch Demo</Button>
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border-hairline bg-surface py-8">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-caption text-ink-secondary">
          <div className="flex items-center gap-3">
            <BrandMark />
            <span>• Synthetic Healthcare Portfolio Platform</span>
          </div>
          <div className="flex flex-wrap gap-4">
            <Link to="/legal/privacy" className="hover:text-ink-primary">Privacy Policy</Link>
            <Link to="/legal/terms" className="hover:text-ink-primary">Terms of Use</Link>
            <Link to="/legal/telehealth-consent" className="hover:text-ink-primary">Telehealth Consent</Link>
            <Link to="/design-system" className="hover:text-ink-primary">Design System</Link>
            <Link to="/patient" className="hover:text-ink-primary">Patient</Link>
            <Link to="/doctor" className="hover:text-ink-primary">Doctor</Link>
            <Link to="/admin" className="hover:text-ink-primary">Admin</Link>
          </div>
        </div>
        <p className="mx-auto max-w-6xl px-4 sm:px-6 mt-3 text-[12px] text-ink-muted">
          Only strictly essential first-party authentication cookies are used. Legal pages contain template placeholders subject to counsel review.
        </p>
      </footer>
    </div>
  );
}
