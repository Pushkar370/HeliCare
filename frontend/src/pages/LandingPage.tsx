import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import {
  ArrowRight,
  Code2,
  FileCheck2,
  KeyRound,
  Lock,
  Menu,
  Stethoscope,
  Video,
  X,
} from 'lucide-react';
import { BrandMark } from '../components/layouts/BrandMark';
import { Button, Card, CardContent, Tabs, useToast } from '../components/ui';
import { useAuth } from '../app/AuthContext';
import { LandingFaq } from '../features/landing/LandingFaq';
import {
  AdminRolePreview,
  DoctorRolePreview,
  PatientRolePreview,
} from '../features/landing/LandingRolePreviews';
import { isMotionDisabledByTest, prefersReducedMotion } from '../lib/motion';

gsap.registerPlugin(ScrollTrigger, useGSAP);

interface TrustStatement {
  id: string;
  title: string;
  detail: string;
}

const TRUST_STATEMENTS: TrustStatement[] = [
  {
    id: 'trust-audit',
    title: 'Every record access is logged',
    detail: 'Opening a patient record, prescription, or report upload writes an entry to the audit trail.',
  },
  {
    id: 'trust-video',
    title: 'Video visits are not recorded',
    detail: 'Consultations run in private per-appointment rooms without audio, video, or transcript capture.',
  },
  {
    id: 'trust-mfa',
    title: 'Two-step sign-in for doctors and admins',
    detail: 'Staff accounts verify a time-based authenticator code alongside their password before access.',
  },
];

const HOW_IT_WORKS_STEPS = [
  {
    step: '01',
    title: 'Choose a verified doctor',
    body: 'Search clinic doctors by specialty, language, and fee, then pick an open 30-minute IST slot from their schedule.',
    detail: 'Only active, credential-verified doctors appear in booking search.',
  },
  {
    step: '02',
    title: 'Reserve the slot and confirm consent',
    body: 'Email verification and versioned DPDP consents are checked before booking. Rescheduling or cancelling works up to 2 hours ahead.',
    detail: 'Two patients cannot lock the same slot at the same time.',
  },
  {
    step: '03',
    title: 'Join on video and receive your prescription',
    body: 'Inside the join window, test your mic and camera, meet your doctor on video, and view issued prescriptions or uploaded reports.',
    detail: 'Issued prescriptions stay locked; updates create linked follow-up versions.',
  },
];

const ARCHITECTURE_NOTES = [
  {
    title: 'No double-booked time slots',
    summary:
      'Even if two booking requests hit the server at the exact same millisecond, only one can save an active appointment in that window.',
    tech: 'PostgreSQL btree_gist exclusion constraints over active tstzrange intervals',
  },
  {
    title: 'Append-only audit trail',
    summary:
      'Log rows record who accessed or updated a patient record and when, without storing clinical text, passwords, or session tokens.',
    tech: 'PostgreSQL BEFORE UPDATE / DELETE triggers raising exceptions on audit_logs',
  },
  {
    title: 'Versioned prescriptions',
    summary:
      'Doctors work in drafts first. Once issued to a patient, a prescription becomes read-only and corrections create a linked new version.',
    tech: 'Immutable issued status with supersedes_id revision chaining',
  },
  {
    title: 'Session safety and server consent gates',
    summary:
      'Access tokens live only in memory, refresh cookies enforce CSRF and reuse detection, and consents block restricted endpoints on the server.',
    tech: 'Rotating HttpOnly refresh families, TOTP MFA, and Express route/ownership middleware',
  },
];

export function LandingPage() {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const lenisRef = useRef<Lenis | null>(null);
  const navigate = useNavigate();
  const { isDemoMode, loginDemoRole } = useAuth();
  const { pushToast } = useToast();

  const [mobileMenu, setMobileMenu] = useState(false);
  const [roleTab, setRoleTab] = useState('patient');
  const [demoLoadingRole, setDemoLoadingRole] = useState<'patient' | 'doctor' | 'admin' | null>(null);

  const handleDemoEnter = async (role: 'patient' | 'doctor' | 'admin') => {
    setDemoLoadingRole(role);
    try {
      await loginDemoRole(role);
      navigate(role === 'patient' ? '/patient' : role === 'doctor' ? '/doctor' : '/admin');
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Demo login unavailable',
        description: err instanceof Error ? err.message : 'Unable to enter demo workspace.',
      });
    } finally {
      setDemoLoadingRole(null);
    }
  };

  const scrollToSection = (e: React.MouseEvent<HTMLAnchorElement>, targetId: string) => {
    setMobileMenu(false);
    if (lenisRef.current) {
      e.preventDefault();
      lenisRef.current.reset();
      lenisRef.current.scrollTo(targetId, { offset: -24 });
    }
  };

  // Smooth scrolling via Lenis on landing page only; disabled for reduced motion or test flag
  useEffect(() => {
    if (prefersReducedMotion() || isMotionDisabledByTest()) return;

    const lenis = new Lenis({
      lerp: 0.1,
      smoothWheel: true,
      syncTouch: false,
      autoRaf: false,
      anchors: false,
      respectReducedMotion: true,
    });
    lenisRef.current = lenis;

    lenis.on('scroll', ScrollTrigger.update);

    const tick = (time: number) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);

    return () => {
      lenisRef.current = null;
      gsap.ticker.remove(tick);
      lenis.off('scroll', ScrollTrigger.update);
      lenis.destroy();
    };
  }, []);

  // Honor hash links such as /#try-demo navigated from auth pages
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash || hash.length < 2) return;
    const timer = window.setTimeout(() => {
      if (lenisRef.current) {
        lenisRef.current.scrollTo(hash, { offset: -24, immediate: true });
      } else {
        document.getElementById(hash.slice(1))?.scrollIntoView();
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, []);

  // Restrained GSAP hero reveal, section entrances, and 3-step scrubbed progress line
  useGSAP(
    () => {
      if (prefersReducedMotion() || isMotionDisabledByTest()) return;

      // 1. Single hero line-by-line entrance (~740ms total, ease-out, compositor-only)
      gsap.from('.hero-line', {
        yPercent: 95,
        opacity: 0,
        duration: 0.62,
        stagger: 0.06,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });

      gsap.from('.hero-stagger', {
        y: 16,
        opacity: 0,
        duration: 0.56,
        stagger: 0.07,
        delay: 0.14,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });

      // 2. Section groups (16-22px fade & rise once when scrolled into view)
      const groups = gsap.utils.toArray<HTMLElement>('.hc-reveal-group');
      for (const group of groups) {
        const items = group.querySelectorAll<HTMLElement>('.hc-reveal-item');
        if (items.length === 0) continue;

        // Visible by default if already above fold or if ScrollTrigger never runs
        const alreadyVisible = group.getBoundingClientRect().top < window.innerHeight * 0.92;
        if (alreadyVisible) continue;

        gsap.set(items, { opacity: 0, y: 20 });
        ScrollTrigger.create({
          trigger: group,
          start: 'top 88%',
          once: true,
          onEnter: () => {
            gsap.to(items, {
              opacity: 1,
              y: 0,
              duration: 0.52,
              stagger: 0.07,
              ease: 'power3.out',
              clearProps: 'transform,opacity',
            });
          },
        });
      }

      // 3. How It Works scrubbed horizontal progress line (no pin)
      const progressLine = document.querySelector<HTMLElement>('.how-progress-fill');
      const howSection = document.querySelector<HTMLElement>('#how-it-works');
      if (progressLine && howSection) {
        gsap.fromTo(
          progressLine,
          { scaleX: 0.12 },
          {
            scaleX: 1,
            ease: 'none',
            scrollTrigger: {
              trigger: howSection,
              start: 'top 80%',
              end: 'bottom 60%',
              scrub: 0.35,
            },
          },
        );
      }
    },
    { scope: rootRef },
  );

  return (
    <div ref={rootRef} className="min-h-screen bg-canvas text-ink-primary flex flex-col overflow-x-clip">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {isDemoMode && (
        <div
          role="status"
          className="border-b border-border-hairline bg-[#FDF3DF] px-4 py-2 text-center text-caption font-semibold text-[#1C2622]"
        >
          Demo — synthetic data only · do not enter real patient info
        </div>
      )}

      {/* Warm Limestone Hero Band */}
      <div className="bg-canvas text-ink-primary border-b border-border-hairline">
        <header className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex h-18 items-center justify-between gap-4">
            <Link to="/" className="rounded-btn focus-visible:outline-action">
              <BrandMark />
            </Link>

            <nav
              aria-label="Landing navigation"
              className="hidden lg:flex items-center gap-5 text-body-sm font-medium text-ink-secondary"
            >
              <a href="#how-it-works" onClick={(e) => scrollToSection(e, '#how-it-works')} className="hover:text-ink-primary transition-colors whitespace-nowrap">
                How it works
              </a>
              <a href="#workspaces" onClick={(e) => scrollToSection(e, '#workspaces')} className="hover:text-ink-primary transition-colors whitespace-nowrap">
                Workspaces
              </a>
              <a href="#security" onClick={(e) => scrollToSection(e, '#security')} className="hover:text-ink-primary transition-colors whitespace-nowrap">
                Security
              </a>
              <a href="#how-its-built" onClick={(e) => scrollToSection(e, '#how-its-built')} className="hover:text-ink-primary transition-colors whitespace-nowrap">
                Architecture
              </a>
              <a href="#try-demo" onClick={(e) => scrollToSection(e, '#try-demo')} className="hover:text-ink-primary transition-colors whitespace-nowrap">
                Try demo
              </a>
              <a href="#faq" onClick={(e) => scrollToSection(e, '#faq')} className="hover:text-ink-primary transition-colors whitespace-nowrap">
                FAQ
              </a>
            </nav>

            <div className="hidden sm:flex items-center gap-3">
              <Link to="/login">
                <Button variant="secondary" size="sm">
                  Sign in
                </Button>
              </Link>
              <Link to="/register">
                <Button variant="primary" size="sm">
                  Book a consultation
                </Button>
              </Link>
            </div>

            <button
              type="button"
              onClick={() => setMobileMenu((v) => !v)}
              aria-expanded={mobileMenu}
              aria-label={mobileMenu ? 'Close menu' : 'Open menu'}
              className="lg:hidden hc-press rounded-btn border border-border-hairline bg-surface p-2 text-ink-primary"
            >
              {mobileMenu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>

          {mobileMenu && (
            <div className="lg:hidden border-t border-border-hairline py-4 space-y-3">
              <div className="flex flex-col gap-2 text-body-sm text-ink-secondary">
                <a href="#how-it-works" onClick={() => setMobileMenu(false)} className="py-1 hover:text-ink-primary">
                  How it works
                </a>
                <a href="#workspaces" onClick={() => setMobileMenu(false)} className="py-1 hover:text-ink-primary">
                  Workspaces
                </a>
                <a href="#security" onClick={() => setMobileMenu(false)} className="py-1 hover:text-ink-primary">
                  Security
                </a>
                <a href="#how-its-built" onClick={() => setMobileMenu(false)} className="py-1 hover:text-ink-primary">
                  Architecture
                </a>
                <a href="#try-demo" onClick={() => setMobileMenu(false)} className="py-1 hover:text-ink-primary">
                  Try demo
                </a>
                <a href="#faq" onClick={() => setMobileMenu(false)} className="py-1 hover:text-ink-primary">
                  FAQ
                </a>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <Link to="/login">
                  <Button size="sm" variant="secondary">
                    Sign in
                  </Button>
                </Link>
                <Link to="/register">
                  <Button size="sm" variant="primary">
                    Book a consultation
                  </Button>
                </Link>
              </div>
            </div>
          )}
        </header>

        <section
          aria-labelledby="hero-heading"
          className="mx-auto max-w-6xl px-4 sm:px-6 pt-10 pb-14 lg:pt-16 lg:pb-22"
        >
          <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7 min-w-0 space-y-6">
              <p className="hero-stagger text-caption font-semibold uppercase tracking-wide text-warm">
                Telehealth &amp; Outpatient Clinic Platform
              </p>

              <h1
                id="hero-heading"
                className="font-serif text-display-hero font-normal tracking-tight text-ink-primary"
              >
                <span className="block overflow-hidden">
                  <span className="hero-line block">Book a doctor,{' '}</span>
                </span>
                <span className="block overflow-hidden">
                  <span className="hero-line block">see them on video,{' '}</span>
                </span>
                <span className="block overflow-hidden">
                  <span className="hero-line block">keep your records.</span>
                </span>
              </h1>

              <p className="hero-stagger max-w-xl text-body-md text-ink-secondary leading-relaxed">
                Heli Care gives patients, doctors and clinic admins their own space. Video visits aren&apos;t recorded,
                and every access to a health record is logged.
              </p>

              <div className="hero-stagger flex flex-wrap items-center gap-3 pt-1">
                {isDemoMode ? (
                  <a href="#try-demo" onClick={(e) => scrollToSection(e, '#try-demo')}>
                    <Button size="lg" rightIcon={<ArrowRight className="h-4 w-4" />}>
                      Try the live demo
                    </Button>
                  </a>
                ) : (
                  <Link to="/register">
                    <Button size="lg" rightIcon={<ArrowRight className="h-4 w-4" />}>
                      Book a consultation
                    </Button>
                  </Link>
                )}
                <a href="#workspaces" onClick={(e) => scrollToSection(e, '#workspaces')}>
                  <Button size="lg" variant="secondary">
                    Explore for clinics
                  </Button>
                </a>
              </div>
            </div>

            {/* Patient-Facing Appointment Preview Card */}
            <div className="hero-stagger lg:col-span-5 min-w-0">
              <div className="rounded-modal border border-border-hairline bg-surface p-5 shadow-card space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border-hairline pb-3">
                  <div className="min-w-0">
                    <p className="text-caption text-ink-secondary">Upcoming appointment</p>
                    <p className="mt-0.5 text-body-md font-semibold text-ink-primary break-words">
                      Dr. Ananya Rao • General Medicine
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-status-success-bg px-2.5 py-0.5 text-caption font-medium text-status-success">
                    Confirmed
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-control border border-border-hairline bg-subtle p-3.5">
                  <div className="min-w-0">
                    <p className="text-caption text-ink-secondary">Consultation time (IST)</p>
                    <p className="mt-0.5 font-mono text-body-sm font-medium text-ink-primary break-words">
                      9 Dec, 4:00 – 4:30 PM
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-caption text-ink-secondary">Format</p>
                    <p className="mt-0.5 text-body-sm font-medium text-warm break-words">
                      Video visit - Not recorded
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5 text-body-sm text-ink-secondary">
                  <p className="break-words">
                    Your pre-call camera and microphone check opens 10 minutes before the appointment.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Trust Strip — Three Plain Safeguard Statements */}
      <section aria-label="Key platform safeguards" className="border-b border-border-hairline bg-surface">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8">
          <div className="hc-reveal-group grid grid-cols-1 md:grid-cols-3 gap-6">
            {TRUST_STATEMENTS.map((item) => (
              <div key={item.id} className="hc-reveal-item space-y-1.5">
                <p className="text-body-md font-semibold text-ink-primary">{item.title}</p>
                <p className="text-body-sm text-ink-secondary leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <main id="main-content" className="flex-1">
        {/* How It Works — 3 Steps with Scrubbed Horizontal Progress Line (no pinning) */}
        <section
          id="how-it-works"
          aria-labelledby="how-heading"
          className="scroll-mt-20 mx-auto max-w-6xl px-4 sm:px-6 py-16 space-y-10"
        >
          <div className="max-w-2xl space-y-2">
            <p className="text-caption font-semibold uppercase tracking-wide text-action">Workflow</p>
            <h2 id="how-heading" className="font-serif text-display-section font-normal text-ink-primary">
              From booking an open slot to your written prescription.
            </h2>
            <p className="text-body-md text-ink-secondary">
              Verified clinic scheduling, video visits, and medical records organized for patients and staff.
            </p>
          </div>

          <div className="space-y-6">
            <div className="hidden md:block h-1 w-full rounded-full bg-border-hairline overflow-hidden" aria-hidden="true">
              <div className="how-progress-fill h-full w-full origin-left rounded-full bg-brand" />
            </div>

            <div className="hc-reveal-group grid gap-5 md:grid-cols-3">
              {HOW_IT_WORKS_STEPS.map((item) => (
                <Card key={item.step} className="hc-reveal-item hc-hover-lift h-full flex flex-col">
                  <CardContent className="p-6 flex-1 flex flex-col justify-between space-y-4">
                    <div className="space-y-2.5">
                      <span className="inline-block font-mono text-caption font-semibold uppercase tracking-wide text-warm">
                        Step {item.step}
                      </span>
                      <h3 className="text-title-md font-semibold text-ink-primary">{item.title}</h3>
                      <p className="text-body-sm text-ink-secondary leading-relaxed">{item.body}</p>
                    </div>
                    <p className="pt-3 border-t border-border-hairline text-caption text-ink-secondary">
                      {item.detail}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* Role Workspaces Showcase (Built from real UI components) */}
        <section
          id="workspaces"
          aria-labelledby="workspaces-heading"
          className="scroll-mt-20 border-y border-border-hairline bg-subtle py-16"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-8">
            <div className="max-w-2xl space-y-2">
              <p className="text-caption font-semibold uppercase tracking-wide text-brand">Three Dashboards</p>
              <h2 id="workspaces-heading" className="font-serif text-display-section font-normal text-ink-primary">
                Separate interfaces for patients, doctors, and clinic admins.
              </h2>
              <p className="text-body-md text-ink-secondary">
                Each role has its own route tree, navigation pattern, density, and strictly server-enforced API permissions.
              </p>
            </div>

            <div className="hc-reveal-group grid grid-cols-1 gap-5 lg:grid-cols-3">
              <div className="hc-reveal-item hc-hover-lift min-w-0">
                <PatientRolePreview />
              </div>
              <div className="hc-reveal-item hc-hover-lift min-w-0">
                <DoctorRolePreview />
              </div>
              <div className="hc-reveal-item hc-hover-lift min-w-0">
                <AdminRolePreview />
              </div>
            </div>

            <Card>
              <CardContent className="pt-5">
                <Tabs
                  ariaLabel="Compare platform role portals"
                  activeId={roleTab}
                  onChange={setRoleTab}
                  items={[
                    {
                      id: 'patient',
                      label: 'Patient Portal (Top-Nav)',
                      content: (
                        <div className="grid gap-6 md:grid-cols-3 items-center pt-2">
                          <div className="md:col-span-2 space-y-1.5">
                            <h3 className="text-title-md font-semibold text-ink-primary">
                              Self-service booking, print-ready prescriptions, and DPDP rights
                            </h3>
                            <p className="text-body-sm text-ink-secondary">
                              View IST consultation windows, reschedule or cancel 2+ hours ahead, upload lab PDFs/images,
                              manage consents, and export personal data archives.
                            </p>
                          </div>
                          <div className="flex md:justify-end">
                            <Link to="/patient">
                              <Button rightIcon={<ArrowRight className="h-4 w-4" />}>Open Patient Portal</Button>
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
                          <div className="md:col-span-2 space-y-1.5">
                            <h3 className="text-title-md font-semibold text-ink-primary">
                              Split-pane clinical charting alongside live video rooms
                            </h3>
                            <p className="text-body-sm text-ink-secondary">
                              Access patient history only for confirmed, active, or completed appointments; draft and issue
                              versioned prescriptions; configure recurring IST schedules and time off.
                            </p>
                          </div>
                          <div className="flex md:justify-end">
                            <Link to="/doctor">
                              <Button variant="pine" rightIcon={<ArrowRight className="h-4 w-4" />}>
                                Open Doctor Workbench
                              </Button>
                            </Link>
                          </div>
                        </div>
                      ),
                    },
                    {
                      id: 'admin',
                      label: 'Admin Console (Operations)',
                      content: (
                        <div className="grid gap-6 md:grid-cols-3 items-center pt-2">
                          <div className="md:col-span-2 space-y-1.5">
                            <h3 className="text-title-md font-semibold text-ink-primary">
                              Invite-based clinician onboarding, aggregate KPIs &amp; governance
                            </h3>
                            <p className="text-body-sm text-ink-secondary">
                              Issue single-use clinician invites, verify medical registrations, review non-clinical audit logs
                              and DPDP closure requests, without viewing clinical notes or diagnoses.
                            </p>
                          </div>
                          <div className="flex md:justify-end">
                            <Link to="/admin">
                              <Button variant="secondary" rightIcon={<ArrowRight className="h-4 w-4" />}>
                                Open Admin Console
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
          </div>
        </section>

        {/* Security & Privacy Band */}
        <section
          id="security"
          aria-labelledby="security-heading"
          className="scroll-mt-20 bg-brand text-white py-16 border-b border-brand-hover"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-8">
            <div className="max-w-2xl space-y-2">
              <p className="text-caption font-medium uppercase tracking-wide text-[#D3E6DF]">Security &amp; Privacy</p>
              <h2 id="security-heading" className="font-serif text-display-section font-normal text-white">
                Safeguards built into every visit and record.
              </h2>
              <p className="text-body-sm text-[#D3E6DF] leading-relaxed">
                Each control reflects implemented server and database behavior verified by automated security suites.
              </p>
            </div>

            <div className="hc-reveal-group grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  icon: <KeyRound className="h-5 w-5" />,
                  title: 'Mandatory TOTP MFA',
                  body: 'Required for all doctor and admin accounts at sign-in and before sensitive actions, with single-use recovery codes and replay prevention.',
                },
                {
                  icon: <FileCheck2 className="h-5 w-5" />,
                  title: 'Immutable Audit Logs',
                  body: 'PostgreSQL triggers block updates and deletes on audit_logs. Entries log reads and writes without storing clinical text or tokens.',
                },
                {
                  icon: <Lock className="h-5 w-5" />,
                  title: 'Versioned Consents',
                  body: 'Tracks DPDP data processing, telehealth terms, and video consent history. Withdrawing consent immediately blocks dependent actions.',
                },
                {
                  icon: <Video className="h-5 w-5" />,
                  title: 'Unrecorded Video & TLS',
                  body: 'Access tokens remain in memory alongside CSRF-checked HttpOnly refresh cookies, short-lived call tokens, and no call recording.',
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="hc-reveal-item rounded-card border border-white/20 bg-brand-hover/50 p-5 space-y-2.5"
                >
                  <div
                    className="flex h-9 w-9 items-center justify-center rounded-btn border border-white/20 bg-brand text-white"
                    aria-hidden="true"
                  >
                    {item.icon}
                  </div>
                  <h3 className="text-title-md font-semibold text-white">{item.title}</h3>
                  <p className="text-body-sm text-[#D3E6DF] leading-relaxed">{item.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Developer Section — How It's Built */}
        <section
          id="how-its-built"
          aria-labelledby="built-heading"
          className="scroll-mt-20 border-b border-border-hairline bg-surface py-16"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-8">
            <div className="max-w-2xl space-y-2">
              <p className="text-caption font-semibold uppercase tracking-wide text-action">For Technical Readers</p>
              <h2 id="built-heading" className="font-serif text-display-section font-normal text-ink-primary">
                How it&apos;s built.
              </h2>
              <p className="text-body-md text-ink-secondary">
                Plain-English engineering choices backing scheduling reliability, prescription integrity, and access control.
              </p>
            </div>

            <div className="hc-reveal-group grid gap-5 md:grid-cols-2">
              {ARCHITECTURE_NOTES.map((item) => (
                <Card key={item.title} className="hc-reveal-item h-full flex flex-col">
                  <CardContent className="p-6 flex-1 flex flex-col justify-between space-y-4">
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-ink-primary">
                        <Code2 className="h-4 w-4 text-action shrink-0" aria-hidden="true" />
                        <h3 className="text-title-md font-semibold">{item.title}</h3>
                      </div>
                      <p className="text-body-sm text-ink-secondary leading-relaxed">{item.summary}</p>
                    </div>
                    <p className="pt-3 border-t border-border-hairline font-mono text-[12px] text-ink-secondary break-words">
                      {item.tech}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* Try the Demo + FAQ */}
        <section
          id="try-demo"
          aria-labelledby="demo-heading"
          className="scroll-mt-20 border-b border-border-hairline bg-subtle py-16"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="hc-reveal-group">
              <div className="hc-reveal-item rounded-card border border-border-hairline bg-surface p-6 sm:p-8 shadow-card space-y-6">
                <div className="max-w-2xl space-y-2">
                  <p className="text-caption font-semibold uppercase tracking-wide text-brand">Try the demo</p>
                  <h2 id="demo-heading" className="font-serif text-display-section font-normal text-ink-primary">
                    Explore every workspace with synthetic data.
                  </h2>
                  <p className="text-body-sm text-ink-secondary leading-relaxed">
                    All profiles, bookings, prescriptions, and audit entries in this environment use synthetic demo data.
                    Sign in to any role workspace or inspect the component library directly.
                  </p>
                </div>
                <div className="flex flex-wrap gap-3">
                  {isDemoMode ? (
                    <>
                      <Button
                        type="button"
                        variant="primary"
                        loading={demoLoadingRole === 'patient'}
                        onClick={() => void handleDemoEnter('patient')}
                      >
                        Try as Demo Patient
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        loading={demoLoadingRole === 'doctor'}
                        leftIcon={<Stethoscope className="h-4 w-4" aria-hidden="true" />}
                        onClick={() => void handleDemoEnter('doctor')}
                      >
                        Try as Demo Doctor
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        loading={demoLoadingRole === 'admin'}
                        onClick={() => void handleDemoEnter('admin')}
                      >
                        Try as Demo Admin
                      </Button>
                    </>
                  ) : (
                    <>
                      <Link to="/patient">
                        <Button variant="primary">Patient Portal</Button>
                      </Link>
                      <Link to="/doctor">
                        <Button variant="secondary" leftIcon={<Stethoscope className="h-4 w-4" aria-hidden="true" />}>
                          Doctor Workbench
                        </Button>
                      </Link>
                      <Link to="/admin">
                        <Button variant="secondary">Admin Console</Button>
                      </Link>
                      <Link to="/register">
                        <Button variant="secondary">Create patient account</Button>
                      </Link>
                    </>
                  )}
                  <Link to="/design-system">
                    <Button variant="ghost">Inspect /design-system</Button>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section
          id="faq"
          aria-labelledby="faq-heading"
          className="scroll-mt-20 mx-auto max-w-6xl px-4 sm:px-6 py-16"
        >
          <div className="hc-reveal-group grid gap-8 lg:grid-cols-12 items-start">
            <div className="hc-reveal-item lg:col-span-4 space-y-2">
              <p className="text-caption font-semibold uppercase tracking-wide text-ink-secondary">Questions</p>
              <h2 id="faq-heading" className="font-serif text-display-section font-normal text-ink-primary">
                Frequently asked questions.
              </h2>
              <p className="text-body-sm text-ink-secondary leading-relaxed">
                Straight answers about how scheduling conflicts, video privacy, prescriptions, and synthetic data work.
              </p>
            </div>
            <div className="hc-reveal-item lg:col-span-8">
              <LandingFaq />
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border-hairline bg-surface py-8">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-caption text-ink-secondary">
          <div className="flex flex-wrap items-center gap-2.5">
            <BrandMark />
            <span className="rounded border border-border-hairline bg-subtle px-2 py-0.5 font-mono text-[11px] font-medium text-ink-secondary">
              Demo
            </span>
            <span>Outpatient Telehealth &amp; Clinic Platform</span>
          </div>
          <div className="flex flex-wrap gap-4">
            <Link to="/legal/privacy" className="hover:text-ink-primary underline-offset-2 hover:underline">
              Privacy Policy
            </Link>
            <Link to="/legal/terms" className="hover:text-ink-primary underline-offset-2 hover:underline">
              Terms of Use
            </Link>
            <Link
              to="/legal/telehealth-consent"
              className="hover:text-ink-primary underline-offset-2 hover:underline"
            >
              Telehealth Consent
            </Link>
            <Link to="/design-system" className="hover:text-ink-primary">
              Design System
            </Link>
            <Link to="/patient" className="hover:text-ink-primary">
              Patient
            </Link>
            <Link to="/doctor" className="hover:text-ink-primary">
              Doctor
            </Link>
            <Link to="/admin" className="hover:text-ink-primary">
              Admin
            </Link>
          </div>
        </div>
        <p className="mx-auto max-w-6xl px-4 sm:px-6 mt-3 text-[12px] text-ink-muted">
          Only strictly essential first-party authentication cookies are used. Legal pages contain template placeholders
          subject to counsel review.
        </p>
      </footer>
    </div>
  );
}

export default LandingPage;
