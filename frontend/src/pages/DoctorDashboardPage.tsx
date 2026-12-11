import { useState } from 'react';
import {
  CalendarClock,
  ClipboardList,
  FilePlus2,
  Pill,
  Users,
  Video,
} from 'lucide-react';
import { SidebarRailLayout } from '../components/layouts/SidebarRailLayout';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Select,
  Textarea,
  useToast,
} from '../components/ui';
import { formatDateAndTimeRange, formatFriendlyDate } from '../lib/formatDate';

const DOCTOR_QUEUE_PREVIEW = [
  {
    id: 'apt-101',
    patientName: 'Aarav Patel',
    patientCode: 'PAT-0421',
    date: '2026-12-09',
    timeRange: '16:00 – 16:30',
    mode: 'video' as const,
    status: 'scheduled' as const,
    reason: 'Persistent seasonal cough & mild fever for 3 days',
  },
  {
    id: 'apt-102',
    patientName: 'Nisha Verma',
    patientCode: 'PAT-0819',
    date: '2026-12-09',
    timeRange: '16:30 – 17:00',
    mode: 'in_clinic' as const,
    status: 'in_progress' as const,
    reason: 'Follow-up blood pressure review',
  },
  {
    id: 'apt-103',
    patientName: 'Devika Nair',
    patientCode: 'PAT-0334',
    date: '2026-12-09',
    timeRange: '17:00 – 17:30',
    mode: 'video' as const,
    status: 'scheduled' as const,
    reason: 'Annual thyroid panel discussion',
  },
];

const DOCTOR_RECORDS_PREVIEW = [
  {
    id: 'rec-201',
    date: '2026-12-02',
    title: 'Preventive Cardiology Follow-Up',
    clinician: 'Dr. Rohan Kulkarni',
    summary: 'Patient reports good exercise tolerance. Advised 150 min/week brisk walking and repeat lipid panel in 12 weeks.',
  },
  {
    id: 'rec-202',
    date: '2026-11-18',
    title: 'Complete Blood Count & Lipid Panel',
    clinician: 'Heli Care Diagnostics',
    summary: 'Hemoglobin 14.2 g/dL, Fasting glucose 91 mg/dL, LDL 118 mg/dL. Baseline values within reference range.',
  },
];

export function DoctorDashboardPage() {
  const { pushToast } = useToast();
  const [section, setSection] = useState('workbench');
  const [selectedAptId, setSelectedAptId] = useState('apt-102');
  const [soapNote, setSoapNote] = useState(
    'Patient reports adherence to lifestyle advice. Resting BP within target.',
  );
  const [medication, setMedication] = useState('Atorvastatin');
  const [dosage, setDosage] = useState('10 mg');
  const [frequency, setFrequency] = useState('Once nightly');
  const [duration, setDuration] = useState('30 days');
  const [dayStart, setDayStart] = useState('09:30');
  const [dayEnd, setDayEnd] = useState('17:30');

  const queue = DOCTOR_QUEUE_PREVIEW;
  const activeApt = queue.find((q) => q.id === selectedAptId) ?? queue[0];

  const navItems = [
    { id: 'workbench', label: 'Clinical Workbench', icon: <ClipboardList className="h-4 w-4" />, badge: '3' },
    { id: 'schedule', label: 'Availability & Slots', icon: <CalendarClock className="h-4 w-4" /> },
    { id: 'patients', label: 'Assigned Records', icon: <Users className="h-4 w-4" /> },
  ];

  return (
    <SidebarRailLayout
      items={navItems}
      activeId={section}
      onSelect={setSection}
      clinicianName="Dr. Ananya Rao"
      specialty="General Medicine • SYN-MED-4082"
    >
      {section === 'workbench' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-title-lg font-semibold text-ink-primary">
                Today&apos;s Consultation Workbench
              </h1>
              <p className="text-body-sm text-ink-secondary">
                Select a queued visit on the left to chart clinical notes and issue linked prescriptions.
              </p>
            </div>
            <Button
              variant="pine"
              leftIcon={<Video className="h-4 w-4" />}
              onClick={() =>
                pushToast({
                  tone: 'info',
                  title: `Opening video room for ${activeApt.patientName}`,
                  description: 'Live WebRTC room activates in Phase 5.',
                })
              }
            >
              Launch Consult Room
            </Button>
          </div>

          <div className="grid gap-5 xl:grid-cols-12">
            {/* Left Queue Pane */}
            <div className="xl:col-span-4 space-y-3" role="list" aria-label="Today's appointment queue">
              {queue.map((apt) => {
                const selected = apt.id === activeApt.id;
                return (
                  <button
                    key={apt.id}
                    type="button"
                    onClick={() => setSelectedAptId(apt.id)}
                    className={`hc-press w-full text-left rounded-card border p-4 transition-colors ${
                      selected
                        ? 'border-brand bg-brand-tint/40 shadow-card'
                        : 'border-border-hairline bg-surface hover:border-border-control'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-caption font-semibold text-brand">
                        {(() => {
                          const [s, e] = apt.timeRange.split('–').map((x) => x.trim());
                          return formatDateAndTimeRange(apt.date, s, e);
                        })()}
                      </span>
                      <Badge tone={apt.status === 'in_progress' ? 'cobalt' : 'neutral'}>
                        {apt.status}
                      </Badge>
                    </div>
                    <p className="mt-1.5 font-semibold text-ink-primary">{apt.patientName}</p>
                    <p className="text-caption text-ink-secondary">
                      {apt.patientCode} • {apt.mode === 'video' ? 'Video Consult' : 'In-Clinic'}
                    </p>
                    <p className="mt-2 text-body-sm text-ink-secondary line-clamp-2">{apt.reason}</p>
                  </button>
                );
              })}
            </div>

            {/* Right Clinical Charting + Prescription Pane */}
            <div className="xl:col-span-8 space-y-5">
              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle>{activeApt.patientName}</CardTitle>
                      <CardDescription>
                        <span className="font-mono">{activeApt.patientCode}</span> • <span className="font-mono">{activeApt.id}</span> •{' '}
                        {(() => {
                          const [s, e] = activeApt.timeRange.split('–').map((x) => x.trim());
                          return formatDateAndTimeRange(activeApt.date, s, e);
                        })()}
                      </CardDescription>
                    </div>
                    <Badge tone="pine">{activeApt.mode === 'video' ? 'Telehealth' : 'In-Clinic'}</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Input label="Blood Pressure (mmHg)" defaultValue="120/78" />
                    <Input label="Heart Rate (bpm)" defaultValue="72" />
                    <Input label="Temp (°C)" defaultValue="36.8" />
                  </div>
                  <Textarea
                    label="SOAP Clinical Assessment"
                    rows={4}
                    value={soapNote}
                    onChange={(e) => setSoapNote(e.target.value)}
                    hint="Linked directly to appointment record on save."
                  />
                  <div className="flex flex-wrap gap-2.5">
                    <Button
                      variant="pine"
                      leftIcon={<FilePlus2 className="h-4 w-4" />}
                      onClick={() =>
                        pushToast({
                          tone: 'success',
                          title: 'Clinical note saved',
                          description: `Linked to ${activeApt.patientCode}.`,
                        })
                      }
                    >
                      Save Note
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() =>
                        pushToast({
                          tone: 'success',
                          title: 'Appointment marked completed',
                        })
                      }
                    >
                      Mark Completed
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <Pill className="h-4 w-4 text-brand" aria-hidden="true" />
                    <CardTitle>Issue Linked Prescription</CardTitle>
                  </div>
                  <CardDescription>Structured medication line items for {activeApt.patientName}.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Input
                      label="Medication Name"
                      value={medication}
                      onChange={(e) => setMedication(e.target.value)}
                    />
                    <Input
                      label="Dosage"
                      value={dosage}
                      onChange={(e) => setDosage(e.target.value)}
                    />
                    <Input
                      label="Frequency"
                      value={frequency}
                      onChange={(e) => setFrequency(e.target.value)}
                    />
                    <Input
                      label="Duration"
                      value={duration}
                      onChange={(e) => setDuration(e.target.value)}
                    />
                  </div>
                  <Button
                    onClick={() =>
                      pushToast({
                        tone: 'success',
                        title: 'Prescription issued',
                        description: `${medication} (${dosage}) sent to patient portal.`,
                      })
                    }
                  >
                    Issue Prescription
                  </Button>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      )}

      {section === 'schedule' && (
        <Card>
          <CardHeader>
            <CardTitle>Weekly Availability Rules</CardTitle>
            <CardDescription>Configure recurring clinic hours and slot duration.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 max-w-xl">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Shift Start" value={dayStart} onChange={(e) => setDayStart(e.target.value)} />
              <Input label="Shift End" value={dayEnd} onChange={(e) => setDayEnd(e.target.value)} />
            </div>
            <Select
              label="Default Slot Duration"
              defaultValue="30"
              options={[
                { value: '15', label: '15 minutes' },
                { value: '20', label: '20 minutes' },
                { value: '30', label: '30 minutes' },
                { value: '45', label: '45 minutes' },
              ]}
            />
            <Button
              variant="pine"
              onClick={() =>
                pushToast({ tone: 'success', title: 'Schedule updated', description: `${dayStart}–${dayEnd}` })
              }
            >
              Save Availability
            </Button>
          </CardContent>
        </Card>
      )}

      {section === 'patients' && (
        <div className="space-y-3">
          <h1 className="text-title-lg font-semibold text-ink-primary">Assigned Patient Records</h1>
          {DOCTOR_RECORDS_PREVIEW.map((r) => (
            <Card key={r.id}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>{r.title}</CardTitle>
                  <span className="text-caption text-ink-secondary">{formatFriendlyDate(r.date)}</span>
                </div>
                <CardDescription>{r.clinician}</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-body-sm text-ink-secondary">{r.summary}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </SidebarRailLayout>
  );
}
