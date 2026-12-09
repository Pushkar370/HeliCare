import { useMemo, useState } from 'react';
import {
  Calendar,
  FileText,
  Home,
  Pill,
  Search,
  Stethoscope,
  Video,
} from 'lucide-react';
import { TopNavLayout } from '../components/layouts/TopNavLayout';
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
  Textarea,
  TimeSlotPicker,
  useToast,
} from '../components/ui';
import {
  MOCK_APPOINTMENTS,
  MOCK_DOCTORS,
  MOCK_PRESCRIPTIONS,
  MOCK_RECORDS,
  MockDoctor,
} from '../data/mockData';
import { formatDateAndTimeRange, formatFriendlyDate } from '../lib/formatDate';

const BOOKING_SLOTS = [
  { id: '10:00', label: '10:00 AM', available: true },
  { id: '10:30', label: '10:30 AM', available: false },
  { id: '11:00', label: '11:00 AM', available: true },
  { id: '11:30', label: '11:30 AM', available: true },
  { id: '16:00', label: '4:00 PM', available: false },
  { id: '16:30', label: '4:30 PM', available: true },
];

export function PatientDashboardPage() {
  const { pushToast } = useToast();
  const [section, setSection] = useState('overview');
  const [search, setSearch] = useState('');
  const [specialty, setSpecialty] = useState('all');
  const [bookingDoctor, setBookingDoctor] = useState<MockDoctor | null>(null);
  const [bookingDate, setBookingDate] = useState('2026-12-10');
  const [bookingSlot, setBookingSlot] = useState<string | null>('11:00');
  const [bookingReason, setBookingReason] = useState('');

  const verifiedDoctors = useMemo(() => {
    return MOCK_DOCTORS.filter((d) => d.verified).filter((d) => {
      const matchSearch =
        d.name.toLowerCase().includes(search.toLowerCase()) ||
        d.specialty.toLowerCase().includes(search.toLowerCase());
      const matchSpec = specialty === 'all' || d.specialty.toLowerCase() === specialty;
      return matchSearch && matchSpec;
    });
  }, [search, specialty]);

  const patientAppointments = MOCK_APPOINTMENTS.filter((a) => a.patientCode === 'PAT-0421');

  const navItems = [
    { id: 'overview', label: 'Overview', icon: <Home className="h-4 w-4" /> },
    { id: 'doctors', label: 'Find a Doctor', icon: <Stethoscope className="h-4 w-4" /> },
    { id: 'appointments', label: 'Appointments', icon: <Calendar className="h-4 w-4" />, badge: '2' },
    { id: 'prescriptions', label: 'Prescriptions', icon: <Pill className="h-4 w-4" /> },
    { id: 'records', label: 'Health Records', icon: <FileText className="h-4 w-4" /> },
  ];

  return (
    <TopNavLayout
      items={navItems}
      activeId={section}
      onSelect={setSection}
      userLabel="Aarav Patel (Mock)"
      unreadCount={2}
      onBellClick={() =>
        pushToast({
          tone: 'info',
          title: '2 unread reminders (Mock)',
          description: 'Video consult with Dr. Ananya Rao opens today at 15:50.',
        })
      }
    >
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div>
            <p className="text-caption font-medium text-action">Patient Portal</p>
            <h1 className="text-display-section font-semibold text-ink-primary">
              Good afternoon, Aarav
            </h1>
            <p className="mt-1 text-body-sm text-ink-secondary">
              Manage upcoming consultations, prescriptions, and synthetic clinic records.
            </p>
          </div>
          <Button onClick={() => setSection('doctors')} leftIcon={<Search className="h-4 w-4" />}>
            Book Consultation
          </Button>
        </div>

        {(section === 'overview' || section === 'appointments') && (
          <section aria-labelledby="next-visit-heading" className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2 border-action/30">
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge tone="cobalt">Next Video Consultation</Badge>
                  <span className="text-caption font-medium text-ink-secondary">
                    9 Dec, 4:00 PM – 4:30 PM
                  </span>
                </div>
                <CardTitle className="mt-2">Dr. Ananya Rao — General Medicine</CardTitle>
                <CardDescription>
                  Reason: Persistent seasonal cough &amp; mild fever for 3 days
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="rounded-control border border-border-hairline bg-subtle/60 p-3.5 text-body-sm text-ink-secondary">
                  Video room opens 10 minutes before your slot. Keep camera and mic permissions ready.
                </div>
              </CardContent>
              <CardFooter>
                <Button
                  leftIcon={<Video className="h-4 w-4" />}
                  onClick={() =>
                    pushToast({
                      tone: 'info',
                      title: 'Video room preview (Phase 5)',
                      description: 'Managed WebRTC consultation launches in Phase 5.',
                    })
                  }
                >
                  Join Video Consult
                </Button>
                <Button
                  variant="ghost"
                  onClick={() =>
                    pushToast({ tone: 'warning', title: 'Cancellation flow (Mock)' })
                  }
                >
                  Reschedule
                </Button>
              </CardFooter>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Care Summary</CardTitle>
                <CardDescription>Synthetic profile snapshot</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-body-sm">
                <div className="flex justify-between border-b border-border-hairline pb-2">
                  <span className="text-ink-secondary">Patient ID</span>
                  <span className="font-mono font-medium">PAT-0421</span>
                </div>
                <div className="flex justify-between border-b border-border-hairline pb-2">
                  <span className="text-ink-secondary">DPDP Consent</span>
                  <Badge tone="success">Granted v1.0</Badge>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-secondary">Active Prescriptions</span>
                  <span className="font-mono font-medium">{MOCK_PRESCRIPTIONS.length}</span>
                </div>
              </CardContent>
            </Card>
          </section>
        )}

        {(section === 'overview' || section === 'doctors') && (
          <section aria-labelledby="discover-heading" className="space-y-4">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <h2 id="discover-heading" className="text-title-lg font-semibold text-ink-primary">
                  Verified Clinic Doctors
                </h2>
                <p className="text-body-sm text-ink-secondary">
                  Select a practitioner to inspect open 30-minute consultation slots.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full md:w-auto md:min-w-[420px]">
                <Input
                  label="Search doctor"
                  placeholder="Name or specialty"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  leftAddon={<Search className="h-4 w-4" />}
                />
                <Select
                  label="Specialty"
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                  options={[
                    { value: 'all', label: 'All Specialties' },
                    { value: 'general medicine', label: 'General Medicine' },
                    { value: 'cardiology', label: 'Cardiology' },
                    { value: 'dermatology', label: 'Dermatology' },
                  ]}
                />
              </div>
            </div>

            {verifiedDoctors.length === 0 ? (
              <EmptyState
                title="No matching doctors"
                description="Try clearing your specialty filter or search keyword."
                actionLabel="Reset Filters"
                onAction={() => {
                  setSearch('');
                  setSpecialty('all');
                }}
              />
            ) : (
              <div className="grid gap-4 md:grid-cols-3">
                {verifiedDoctors.map((doc) => (
                  <Card key={doc.id} interactive>
                    <CardHeader>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <CardTitle>{doc.name}</CardTitle>
                          <CardDescription>{doc.specialty}</CardDescription>
                        </div>
                        <Badge tone="pine">Verified</Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-2 text-body-sm">
                      <p className="text-ink-secondary">{doc.qualifications}</p>
                      <p className="font-mono text-caption text-ink-secondary">
                        {doc.experienceYears} yrs • {doc.licenseNumber}
                      </p>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {doc.languages.map((lang) => (
                          <Badge key={lang} tone="neutral">
                            {lang}
                          </Badge>
                        ))}
                      </div>
                    </CardContent>
                    <CardFooter>
                      <div>
                        <p className="font-mono text-body-sm font-semibold text-ink-primary">
                          ₹{doc.feeInr}
                        </p>
                        <p className="text-caption text-ink-secondary">{doc.nextSlot}</p>
                      </div>
                      <Button size="sm" onClick={() => setBookingDoctor(doc)}>
                        Book Slot
                      </Button>
                    </CardFooter>
                  </Card>
                ))}
              </div>
            )}
          </section>
        )}

        {(section === 'overview' || section === 'prescriptions' || section === 'records') && (
          <section aria-labelledby="rx-rec-heading" className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle id="rx-rec-heading">Recent Prescriptions</CardTitle>
                  <Badge tone="neutral">Sample Rx</Badge>
                </div>
                <CardDescription>Issued digital prescriptions linked to past appointments.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {MOCK_PRESCRIPTIONS.map((rx) => (
                  <div key={rx.id} className="rounded-control border border-border-hairline p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-ink-primary">{rx.doctorName}</span>
                      <span className="text-caption text-ink-secondary">{formatFriendlyDate(rx.issuedAt)}</span>
                    </div>
                    <p className="text-body-sm text-ink-secondary">Diagnosis: {rx.diagnosis}</p>
                    <ul className="divide-y divide-border-hairline border-t border-border-hairline pt-2 text-body-sm">
                      {rx.items.map((item) => (
                        <li key={item.medication} className="py-2 flex flex-col sm:flex-row sm:justify-between gap-1">
                          <span className="font-medium text-ink-primary">{item.medication}</span>
                          <span className="font-mono text-caption text-ink-secondary">
                            {item.dosage} • {item.frequency} ({item.duration})
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Health Records &amp; Visit Summaries</CardTitle>
                <CardDescription>Recorded vitals and consultation notes (mock).</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {MOCK_RECORDS.map((rec) => (
                  <div key={rec.id} className="rounded-control border border-border-hairline p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink-primary">{rec.title}</span>
                      <span className="text-caption text-ink-secondary shrink-0">{formatFriendlyDate(rec.date)}</span>
                    </div>
                    <p className="text-caption text-brand font-medium">{rec.clinician}</p>
                    <p className="text-body-sm text-ink-secondary">{rec.summary}</p>
                    {rec.vitals && (
                      <p className="font-mono text-caption text-ink-primary pt-1">{rec.vitals}</p>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          </section>
        )}

        {section === 'appointments' && (
          <section aria-label="Appointment history" className="space-y-3">
            <h2 className="text-title-lg font-semibold text-ink-primary">All Appointments</h2>
            <div className="grid gap-3">
              {patientAppointments.map((apt) => (
                <Card key={apt.id}>
                  <CardContent className="pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-ink-primary">{apt.doctorName} • {apt.specialty}</p>
                      <p className="text-caption text-ink-secondary">
                        {(() => {
                          const [s, e] = apt.timeRange.split('–').map((x) => x.trim());
                          return formatDateAndTimeRange(apt.date, s, e);
                        })()}
                      </p>
                      <p className="text-body-sm text-ink-secondary mt-1">{apt.reason}</p>
                    </div>
                    <Badge tone={apt.status === 'completed' ? 'success' : 'cobalt'}>{apt.status}</Badge>
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>
        )}
      </div>

      <Modal
        open={Boolean(bookingDoctor)}
        onClose={() => setBookingDoctor(null)}
        title={bookingDoctor ? `Book with ${bookingDoctor.name}` : 'Book Slot'}
        description="Synthetic booking modal demonstrating DatePicker + TimeSlotPicker."
        footer={
          <>
            <Button variant="secondary" onClick={() => setBookingDoctor(null)}>
              Cancel
            </Button>
            <Button
              disabled={!bookingSlot}
              onClick={() => {
                pushToast({
                  tone: 'success',
                  title: 'Appointment requested (Mock)',
                  description: `${bookingDoctor?.name} on ${formatFriendlyDate(bookingDate)} at ${bookingSlot}.`,
                });
                setBookingDoctor(null);
              }}
            >
              Confirm Mock Slot
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <DatePicker label="Consultation Date" value={bookingDate} onChange={setBookingDate} />
          <TimeSlotPicker
            label="Available 30-min Slots"
            slots={BOOKING_SLOTS}
            selectedId={bookingSlot}
            onSelect={setBookingSlot}
          />
          <Textarea
            label="Reason for visit"
            value={bookingReason}
            onChange={(e) => setBookingReason(e.target.value)}
            placeholder="Brief symptom summary (mock only)"
          />
        </div>
      </Modal>
    </TopNavLayout>
  );
}
