import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Search, Stethoscope } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  DatePicker,
  EmptyState,
  Input,
  Modal,
  Select,
  Skeleton,
  SkeletonCard,
  Table,
  Tabs,
  Textarea,
  TimeSlotPicker,
  useToast,
} from '../components/ui';
import { BrandMark } from '../components/layouts/BrandMark';
import { getContrastRatio, PALETTE_CONTRAST_AUDIT } from '../lib/contrast';
import { formatDateAndTimeRange } from '../lib/formatDate';

interface ShowcaseAppointment {
  id: string;
  patientName: string;
  doctorName: string;
  date: string;
  timeRange: string;
  status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
}

const SHOWCASE_APPOINTMENTS: ShowcaseAppointment[] = [
  {
    id: 'apt-101',
    patientName: 'Aarav Patel',
    doctorName: 'Dr. Ananya Rao',
    date: '2026-12-09',
    timeRange: '16:00 – 16:30',
    status: 'scheduled',
  },
  {
    id: 'apt-102',
    patientName: 'Nisha Verma',
    doctorName: 'Dr. Ananya Rao',
    date: '2026-12-09',
    timeRange: '16:30 – 17:00',
    status: 'in_progress',
  },
  {
    id: 'apt-098',
    patientName: 'Aarav Patel',
    doctorName: 'Dr. Rohan Kulkarni',
    date: '2026-12-02',
    timeRange: '11:00 – 11:30',
    status: 'completed',
  },
];

const SAMPLE_SLOTS = [
  { id: '09:30', label: '9:30 AM', available: true },
  { id: '10:00', label: '10:00 AM', available: false },
  { id: '10:30', label: '10:30 AM', available: true },
  { id: '11:00', label: '11:00 AM', available: true },
  { id: '11:30', label: '11:30 AM', available: false },
  { id: '12:00', label: '12:00 PM', available: true },
];

const SWATCHES = [
  { name: 'Warm Limestone', token: '--bg-canvas', hex: '#FAF8F4' },
  { name: 'Elevated Surface', token: '--bg-surface', hex: '#FFFFFF' },
  { name: 'Warm Oatmeal', token: '--bg-subtle', hex: '#F2EFE8' },
  { name: 'Charcoal Spruce', token: '--ink-primary', hex: '#1C2622' },
  { name: 'Olive Slate', token: '--ink-secondary', hex: '#4C5B54' },
  { name: 'Deep Clinical Pine', token: '--brand-primary', hex: '#0F5C4D' },
  { name: 'Terracotta Clay', token: '--accent-warm', hex: '#A64428' },
  { name: 'Success Ink', token: '--status-success', hex: '#176042' },
  { name: 'Warning Ink', token: '--status-warning', hex: '#8A4F00' },
  { name: 'Danger Ink', token: '--status-danger', hex: '#B42318' },
];

export function DesignSystemPage() {
  const { pushToast } = useToast();
  const [dateVal, setDateVal] = useState('2026-12-10');
  const [slotId, setSlotId] = useState<string | null>('10:30');
  const [selectVal, setSelectVal] = useState('cardiology');
  const [activeTab, setActiveTab] = useState('overview');
  const [modalOpen, setModalOpen] = useState(false);
  const [modalError, setModalError] = useState(false);
  const [modalLoading, setModalLoading] = useState(false);

  return (
    <div className="min-h-screen bg-canvas text-ink-primary">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b border-border-hairline bg-surface">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <Link to="/">
              <BrandMark />
            </Link>
            <Badge tone="pine" className="hidden sm:inline-flex">Design System v1</Badge>
          </div>
          <nav aria-label="Wireframe routes" className="flex items-center gap-3 text-caption sm:text-body-sm font-medium whitespace-nowrap">
            <Link to="/" className="text-ink-secondary hover:text-ink-primary">Landing</Link>
            <Link to="/patient" className="text-ink-secondary hover:text-ink-primary">Patient</Link>
            <Link to="/doctor" className="text-ink-secondary hover:text-ink-primary">Doctor</Link>
            <Link to="/admin" className="text-ink-secondary hover:text-ink-primary">Admin</Link>
          </nav>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-6xl px-4 sm:px-6 py-10 space-y-12">
        {/* Intro */}
        <section className="space-y-3 border-b border-border-hairline pb-8">
          <p className="text-caption font-semibold uppercase tracking-wide text-warm">
            Warm Clinical Healthcare • Light Mode v1
          </p>
          <h1 className="text-display-section font-bold tracking-tight text-ink-primary">
            Heli Care Component Library &amp; Token Audit
          </h1>
          <p className="max-w-2xl text-body-md text-ink-secondary">
            Every primitive is built from scratch with self-hosted typography, semantic CSS tokens ready for future dark
            mode, CSS-only transitions, WCAG AA contrast verification, and full state coverage.
          </p>
        </section>

        {/* 1. Tokens & Typography */}
        <section aria-labelledby="tokens-heading" className="space-y-6">
          <h2 id="tokens-heading" className="text-title-lg font-semibold text-ink-primary">
            1. Color Tokens &amp; Self-Hosted Typography
          </h2>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {SWATCHES.map((s) => (
              <div key={s.token} className="rounded-card border border-border-hairline bg-surface p-3 shadow-card">
                <div
                  className="h-12 w-full rounded-control border border-border-hairline"
                  style={{ backgroundColor: s.hex }}
                />
                <p className="mt-2 text-body-sm font-semibold text-ink-primary">{s.name}</p>
                <p className="font-mono text-caption text-ink-secondary">{s.hex}</p>
                <p className="font-mono text-caption text-ink-muted">{s.token}</p>
              </div>
            ))}
          </div>

          <Card>
            <CardContent className="pt-5 grid gap-6 md:grid-cols-3">
              <div>
                <p className="text-caption font-semibold text-brand">Display Accent (Hero/Moments Only)</p>
                <p className="mt-1 font-serif text-3xl text-ink-primary">
                  Instrument Serif — Calm clinical clarity.
                </p>
                <p className="mt-2 text-caption text-ink-secondary">Reserved strictly for landing headings &amp; key callouts.</p>
              </div>
              <div>
                <p className="text-caption font-semibold text-brand">UI &amp; Clinical Body</p>
                <p className="mt-1 text-title-md font-semibold text-ink-primary">
                  Plus Jakarta Sans — Readable schedules, notes, and forms.
                </p>
                <p className="mt-2 text-body-sm text-ink-secondary">400, 500, 600, 700 weights bundled via @fontsource.</p>
              </div>
              <div>
                <p className="text-caption font-semibold text-brand">Tabular Clinical Data</p>
                <p className="mt-1 font-mono text-body-md font-medium text-ink-primary tabular-nums">
                  16:00–16:30 • BP 118/76 • SYN-MED-4082
                </p>
                <p className="mt-2 text-caption text-ink-secondary">JetBrains Mono keeps slot times &amp; vitals aligned.</p>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* 2. WCAG AA Contrast Table */}
        <section aria-labelledby="contrast-heading" className="space-y-4">
          <div>
            <h2 id="contrast-heading" className="text-title-lg font-semibold text-ink-primary">
              2. WCAG AA Contrast Verification Table
            </h2>
            <p className="mt-1 text-body-sm text-ink-secondary">
              Computed live from palette hex values. Three initial pairings (Success ink, Warning ink, and Control
              border) were darkened so every text and UI control meets WCAG 2.1 AA.
            </p>
          </div>
          {/* Mobile stacked contrast cards (< md) — zero clipped columns at 375px */}
          <div className="md:hidden space-y-2.5">
            {PALETTE_CONTRAST_AUDIT.map((pair) => {
              const ratio = getContrastRatio(pair.fg, pair.bg);
              const pass = ratio >= pair.minRatio;
              return (
                <div
                  key={pair.label}
                  className="rounded-card border border-border-hairline bg-surface p-3.5 shadow-card space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-body-sm font-semibold text-ink-primary">{pair.label}</p>
                    <Badge tone={pass ? 'success' : 'danger'}>{pass ? 'PASS AA' : 'FAIL'}</Badge>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-ink-secondary">
                    <span className="inline-flex items-center gap-1.5 font-mono">
                      <span className="h-3 w-3 rounded-sm border border-border-hairline" style={{ backgroundColor: pair.fg }} />
                      {pair.fg} on
                      <span className="h-3 w-3 rounded-sm border border-border-hairline" style={{ backgroundColor: pair.bg }} />
                      {pair.bg}
                    </span>
                    <span className="font-mono font-semibold text-ink-primary tabular-nums">
                      {ratio.toFixed(2)}:1 (&ge; {pair.minRatio.toFixed(1)}:1)
                    </span>
                  </div>
                  <p className="text-caption text-ink-secondary">{pair.note}</p>
                </div>
              );
            })}
          </div>

          {/* Desktop contrast audit table (md+) */}
          <div
            tabIndex={0}
            role="region"
            aria-label="WCAG AA contrast pairings audit table"
            className="hidden md:block overflow-x-auto rounded-card border border-border-hairline bg-surface shadow-card focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-action"
          >
            <table className="w-full border-collapse text-left text-body-sm">
              <thead className="border-b border-border-hairline bg-subtle text-caption font-semibold text-ink-secondary">
                <tr>
                  <th className="px-4 py-3">Pairing</th>
                  <th className="px-4 py-3">Foreground / Background</th>
                  <th className="px-4 py-3">Ratio</th>
                  <th className="px-4 py-3">Threshold</th>
                  <th className="px-4 py-3">Status &amp; Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-hairline">
                {PALETTE_CONTRAST_AUDIT.map((pair) => {
                  const ratio = getContrastRatio(pair.fg, pair.bg);
                  const pass = ratio >= pair.minRatio;
                  return (
                    <tr key={pair.label}>
                      <td className="px-4 py-2.5 font-medium text-ink-primary">{pair.label}</td>
                      <td className="px-4 py-2.5 font-mono text-caption text-ink-secondary">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-3 w-3 rounded-sm border border-border-hairline" style={{ backgroundColor: pair.fg }} />
                          {pair.fg}
                          <span>on</span>
                          <span className="h-3 w-3 rounded-sm border border-border-hairline" style={{ backgroundColor: pair.bg }} />
                          {pair.bg}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-caption font-semibold tabular-nums">
                        {ratio.toFixed(2)}:1
                      </td>
                      <td className="px-4 py-2.5 font-mono text-caption text-ink-secondary">
                        &ge; {pair.minRatio.toFixed(1)}:1
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={pass ? 'success' : 'danger'}>{pass ? 'PASS AA' : 'FAIL'}</Badge>
                          <span className="text-caption text-ink-secondary">{pair.note}</span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* 3. Buttons & Badges */}
        <section aria-labelledby="buttons-heading" className="space-y-4">
          <h2 id="buttons-heading" className="text-title-lg font-semibold text-ink-primary">
            3. Buttons &amp; Badges (All States)
          </h2>
          <Card>
            <CardContent className="pt-5 space-y-5">
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="primary">Primary Action</Button>
                <Button variant="pine" leftIcon={<Stethoscope className="h-4 w-4" />}>Clinical Pine</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="danger">Cancel Visit</Button>
              </div>
              <div className="flex flex-wrap items-center gap-3 border-t border-border-hairline pt-4">
                <Button variant="primary" disabled>Disabled</Button>
                <Button variant="primary" loading>Booking Slot</Button>
                <Button variant="secondary" error>Error State</Button>
                <Button variant="primary" size="sm">Small (sm)</Button>
                <Button variant="primary" size="lg">Large (lg)</Button>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 border-t border-border-hairline pt-4">
                <Badge tone="neutral">Neutral</Badge>
                <Badge tone="pine">Verified Doctor</Badge>
                <Badge tone="cobalt">Video Consult</Badge>
                <Badge tone="success">Confirmed</Badge>
                <Badge tone="warning">Pending Review</Badge>
                <Badge tone="danger">Cancelled</Badge>
                <Badge tone="cobalt" loading>Syncing Room</Badge>
                <Badge tone="neutral" disabled>Archived</Badge>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* 4. Form Controls, Date & Time Pickers */}
        <section aria-labelledby="forms-heading" className="space-y-4">
          <h2 id="forms-heading" className="text-title-lg font-semibold text-ink-primary">
            4. Inputs, Selects, Date &amp; Time Slot Pickers
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Text Inputs &amp; Select States</CardTitle>
                <CardDescription>Default, loading, disabled, and validation error states.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <Input
                  label="Search clinicians (Default)"
                  placeholder="Specialty, name, or language"
                  leftAddon={<Search className="h-4 w-4" />}
                  hint="Matches verified practitioners only"
                />
                <Input
                  label="Checking email availability (Loading)"
                  defaultValue="aarav.patel@patient.example"
                  loading
                />
                <Input
                  label="License Number (Disabled)"
                  defaultValue="SYN-MED-4082"
                  disabled
                />
                <Input
                  label="Patient Phone (Error)"
                  defaultValue="123"
                  error="Enter a valid 10-digit synthetic contact number."
                />
                <Select
                  label="Department Filter"
                  value={selectVal}
                  onChange={(e) => setSelectVal(e.target.value)}
                  options={[
                    { value: 'general', label: 'General Medicine' },
                    { value: 'cardiology', label: 'Cardiology' },
                    { value: 'dermatology', label: 'Dermatology' },
                  ]}
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select
                    label="Select (Disabled)"
                    disabled
                    value="general"
                    onChange={() => {}}
                    options={[{ value: 'general', label: 'General Medicine' }]}
                  />
                  <Select
                    label="Select (Error)"
                    value=""
                    placeholder="Choose mode"
                    onChange={() => {}}
                    error="Consultation mode is required."
                    options={[{ value: 'video', label: 'Video Consult' }]}
                  />
                </div>
                <Textarea
                  label="Reason for visit"
                  placeholder="Describe symptoms briefly for the clinician"
                  hint="Do not enter real personal identifiers in this demo."
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Date &amp; Clinical Time Pickers</CardTitle>
                <CardDescription>Keyboard-friendly date input and atomic slot grid.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <DatePicker
                  label="Appointment Date (Active)"
                  value={dateVal}
                  onChange={setDateVal}
                  hint="Clinic operates Monday–Saturday"
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  <DatePicker label="Date (Loading)" value={dateVal} onChange={() => {}} loading />
                  <DatePicker
                    label="Date (Error)"
                    value="2026-12-06"
                    onChange={() => {}}
                    error="Clinic closed on Sundays."
                  />
                </div>
                <TimeSlotPicker
                  label="Select 30-min Slot (Active)"
                  slots={SAMPLE_SLOTS}
                  selectedId={slotId}
                  onSelect={setSlotId}
                  hint="Crossed-out times are already booked"
                />
                <TimeSlotPicker
                  label="Slot Picker (Loading)"
                  slots={SAMPLE_SLOTS}
                  selectedId={null}
                  onSelect={() => {}}
                  loading
                />
                <TimeSlotPicker
                  label="Slot Picker (Error / Disabled)"
                  slots={SAMPLE_SLOTS}
                  selectedId={null}
                  onSelect={() => {}}
                  disabled
                  error="Selected slot was claimed by another patient."
                />
              </CardContent>
            </Card>
          </div>
        </section>

        {/* 5. Cards, Skeletons, Empty States */}
        <section aria-labelledby="cards-heading" className="space-y-4">
          <h2 id="cards-heading" className="text-title-lg font-semibold text-ink-primary">
            5. Cards, Skeletons &amp; Empty States
          </h2>
          <div className="grid gap-4 md:grid-cols-3">
            <Card interactive>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>Interactive Card</CardTitle>
                  <Badge tone="success">Ready</Badge>
                </div>
                <CardDescription>Hover lifts border contrast cleanly.</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-body-sm text-ink-secondary">
                  Used for doctor summaries and upcoming visits.
                </p>
              </CardContent>
              <CardFooter>
                <span className="font-mono text-caption text-ink-secondary">₹700</span>
                <Button size="sm">Inspect</Button>
              </CardFooter>
            </Card>

            <Card disabled>
              <CardHeader>
                <CardTitle>Disabled Card</CardTitle>
                <CardDescription>Doctor currently on leave.</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-body-sm">Booking suspended until return date.</p>
              </CardContent>
            </Card>

            <Card error="Unable to sync consultation status">
              <CardHeader>
                <CardTitle>Error Card</CardTitle>
                <CardDescription>Actionable clinical warning header.</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-body-sm text-ink-secondary">Retry connection to refresh room token.</p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <SkeletonCard />
            <EmptyState
              title="No prescriptions yet"
              description="Digital prescriptions issued after a consultation will appear here."
              actionLabel="Find a Doctor"
              onAction={() => pushToast({ tone: 'info', title: 'Redirecting to directory (demo)' })}
            />
            <EmptyState
              state="error"
              title="Failed to load records"
              description="The synthetic API endpoint timed out. Retry safely."
              actionLabel="Retry Fetch"
              onAction={() => pushToast({ tone: 'success', title: 'Connection restored' })}
            />
          </div>
          <div className="flex items-center gap-3">
            <span className="text-caption text-ink-secondary">Inline skeleton primitives:</span>
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-4 w-16 rounded-full" />
          </div>
        </section>

        {/* 6. Tabs, Table, Modal, Toasts */}
        <section aria-labelledby="overlays-heading" className="space-y-6">
          <h2 id="overlays-heading" className="text-title-lg font-semibold text-ink-primary">
            6. Tabs, Data Tables, Modals &amp; Toasts
          </h2>

          <Card>
            <CardContent className="pt-5">
              <Tabs
                ariaLabel="Component state demo tabs"
                activeId={activeTab}
                onChange={setActiveTab}
                items={[
                  {
                    id: 'overview',
                    label: 'Default Tab',
                    content: (
                      <p className="text-body-sm text-ink-secondary">
                        Use Left/Right arrow keys while focused on any tab header to move across tabs.
                      </p>
                    ),
                  },
                  {
                    id: 'loading',
                    label: 'Loading Tab',
                    loading: true,
                    content: null,
                  },
                  {
                    id: 'error',
                    label: 'Error Tab',
                    error: 'Sample error state: could not fetch lab PDF metadata.',
                    content: (
                      <p className="text-body-sm text-ink-secondary">Fallback guidance below error alert.</p>
                    ),
                  },
                  {
                    id: 'disabled',
                    label: 'Disabled Tab',
                    disabled: true,
                    content: null,
                  },
                ]}
              />
            </CardContent>
          </Card>

          <div className="space-y-4">
            <Table<ShowcaseAppointment>
              caption="Sample appointment table showing sorting and status pills"
              data={SHOWCASE_APPOINTMENTS}
              rowKey={(r) => r.id}
              onRowClick={(r) => pushToast({ tone: 'info', title: `Selected ${r.patientName}`, description: r.timeRange })}
              columns={[
                {
                  key: 'time',
                  header: 'Time',
                  sortable: true,
                  sortValue: (r) => r.timeRange,
                  render: (r) => {
                    const [s, e] = r.timeRange.split('–').map((x) => x.trim());
                    return <span className="text-body-sm text-ink-primary">{formatDateAndTimeRange(r.date, s, e)}</span>;
                  },
                },
                {
                  key: 'patient',
                  header: 'Patient',
                  sortable: true,
                  sortValue: (r) => r.patientName,
                  render: (r) => <span className="font-medium">{r.patientName}</span>,
                },
                {
                  key: 'doctor',
                  header: 'Clinician',
                  render: (r) => r.doctorName,
                },
                {
                  key: 'status',
                  header: 'Status',
                  render: (r) => (
                    <Badge
                      tone={
                        r.status === 'completed'
                          ? 'success'
                          : r.status === 'in_progress'
                            ? 'cobalt'
                            : r.status === 'cancelled'
                              ? 'danger'
                              : 'pine'
                      }
                    >
                      {r.status}
                    </Badge>
                  ),
                },
              ]}
            />
            <Table<ShowcaseAppointment>
              caption="Loading skeleton table example"
              data={[]}
              rowKey={(r) => r.id}
              loading
              columns={[
                { key: 'a', header: 'Time', render: () => null },
                { key: 'b', header: 'Patient', render: () => null },
                { key: 'c', header: 'Clinician', render: () => null },
                { key: 'd', header: 'Status', render: () => null },
              ]}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Modal &amp; Toast Triggers</CardTitle>
              <CardDescription>Click to inspect dialog focus trap, Escape closing, and live region toasts.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Button onClick={() => { setModalError(false); setModalOpen(true); }}>Open Booking Modal</Button>
              <Button
                variant="secondary"
                onClick={() => pushToast({ tone: 'success', title: 'Appointment confirmed', description: 'Synthetic slot 10:30 locked.' })}
              >
                Success Toast
              </Button>
              <Button
                variant="secondary"
                onClick={() => pushToast({ tone: 'warning', title: 'Video consult opens in 10m' })}
              >
                Warning Toast
              </Button>
              <Button
                variant="secondary"
                onClick={() => pushToast({ tone: 'error', title: 'Slot conflict (409)', description: 'Another patient booked this window.' })}
              >
                Error Toast
              </Button>
              <Button
                variant="secondary"
                onClick={() => pushToast({ tone: 'loading', title: 'Issuing consultation token...' })}
              >
                Loading Toast
              </Button>
            </CardContent>
          </Card>
        </section>
      </main>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Confirm Telehealth Appointment"
        description="Review synthetic visit details before locking the slot."
        error={modalError ? 'Simulated 409 conflict: this slot was just claimed.' : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalError((e) => !e)}>
              Toggle Error
            </Button>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={modalLoading}
              leftIcon={<CheckCircle2 className="h-4 w-4" />}
              onClick={() => {
                setModalLoading(true);
                window.setTimeout(() => {
                  setModalLoading(false);
                  setModalOpen(false);
                  pushToast({ tone: 'success', title: 'Appointment booked' });
                }, 600);
              }}
            >
              Confirm Booking
            </Button>
          </>
        }
      >
        <div className="rounded-control border border-border-hairline bg-subtle/60 p-3.5 text-body-sm space-y-1">
          <p className="font-semibold text-ink-primary">Dr. Ananya Rao • General Medicine</p>
          <p className="text-body-sm text-ink-secondary">10 Dec, 10:30 AM – 11:00 AM • Video Consult</p>
        </div>
      </Modal>
    </div>
  );
}
