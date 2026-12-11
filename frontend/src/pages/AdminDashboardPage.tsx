import { useState } from 'react';
import {
  BarChart3,
  CalendarRange,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { AdminOpsLayout } from '../components/layouts/AdminOpsLayout';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Table,
  useToast,
} from '../components/ui';
import { formatDateAndTimeRange } from '../lib/formatDate';

interface AdminDoctorRow {
  id: string;
  name: string;
  specialty: string;
  licenseNumber: string;
  verified: boolean;
}

interface AdminAppointmentRow {
  id: string;
  date: string;
  timeRange: string;
  patientName: string;
  doctorName: string;
  mode: string;
  status: string;
}

interface AdminAuditRow {
  id: string;
  timestamp: string;
  actor: string;
  role: string;
  action: string;
  resource: string;
}

const ADMIN_DOCTORS_PREVIEW: AdminDoctorRow[] = [
  { id: 'doc-1', name: 'Dr. Ananya Rao', specialty: 'General Medicine', licenseNumber: 'SYN-MED-4082', verified: true },
  { id: 'doc-2', name: 'Dr. Rohan Kulkarni', specialty: 'Cardiology', licenseNumber: 'SYN-CRD-2190', verified: true },
  { id: 'doc-4', name: 'Dr. Kabir Sen', specialty: 'Pediatrics', licenseNumber: 'SYN-PED-9045', verified: false },
];

const ADMIN_APPOINTMENTS_PREVIEW: AdminAppointmentRow[] = [
  { id: 'apt-101', date: '2026-12-09', timeRange: '16:00 – 16:30', patientName: 'Aarav Patel', doctorName: 'Dr. Ananya Rao', mode: 'video', status: 'scheduled' },
  { id: 'apt-102', date: '2026-12-09', timeRange: '16:30 – 17:00', patientName: 'Nisha Verma', doctorName: 'Dr. Ananya Rao', mode: 'in_clinic', status: 'in_progress' },
  { id: 'apt-098', date: '2026-12-02', timeRange: '11:00 – 11:30', patientName: 'Aarav Patel', doctorName: 'Dr. Rohan Kulkarni', mode: 'video', status: 'completed' },
];

const ADMIN_AUDIT_PREVIEW: AdminAuditRow[] = [
  { id: 'aud-901', timestamp: '2026-12-09 14:48:12', actor: 'dr.ananya@clinic.example', role: 'doctor', action: 'RECORD_VIEWED', resource: 'patient:PAT-0421' },
  { id: 'aud-902', timestamp: '2026-12-09 14:39:05', actor: 'aarav.patel@patient.example', role: 'patient', action: 'APPOINTMENT_CREATED', resource: 'apt:apt-101' },
];

const SPECIALTY_VOLUME = [
  { label: 'General Medicine', count: 142, pct: 82 },
  { label: 'Cardiology', count: 94, pct: 56 },
  { label: 'Dermatology', count: 78, pct: 46 },
  { label: 'Pediatrics', count: 52, pct: 32 },
];

export function AdminDashboardPage() {
  const { pushToast } = useToast();
  const [section, setSection] = useState('analytics');
  const [doctors, setDoctors] = useState<AdminDoctorRow[]>(ADMIN_DOCTORS_PREVIEW);

  const toggleVerify = (doc: AdminDoctorRow) => {
    setDoctors((prev) =>
      prev.map((d) => (d.id === doc.id ? { ...d, verified: !d.verified } : d)),
    );
    pushToast({
      tone: doc.verified ? 'warning' : 'success',
      title: doc.verified ? `Suspended ${doc.name}` : `Verified ${doc.name}`,
      description: `Audit event logged for ${doc.licenseNumber}.`,
    });
  };

  const navItems = [
    { id: 'analytics', label: 'Analytics & KPIs', icon: <BarChart3 className="h-4 w-4" /> },
    {
      id: 'doctors',
      label: 'Doctor Verification',
      icon: <UserCheck className="h-4 w-4" />,
      badge: String(doctors.filter((d) => !d.verified).length),
    },
    { id: 'appointments', label: 'Appointments Monitor', icon: <CalendarRange className="h-4 w-4" /> },
    { id: 'audit', label: 'Audit Logs', icon: <ShieldAlert className="h-4 w-4" /> },
  ];

  return (
    <AdminOpsLayout items={navItems} activeId={section} onSelect={setSection}>
      <div className="space-y-5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-title-lg font-semibold text-ink-primary">
              Clinic Operations Console
            </h1>
            <p className="text-body-sm text-ink-secondary">
              Dense operational telemetry, practitioner credential approvals, and immutable access logs.
            </p>
          </div>
          <Badge tone="neutral">Demo data</Badge>
        </div>

        {/* Dense 4-Metric KPI Strip */}
        <section aria-label="Clinic KPI summary" className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: 'Total Bookings (30d)', value: '366', delta: '+14% vs prior' },
            { label: 'Completion Rate', value: '94.2%', delta: '18 cancelled • 3 no-show' },
            {
              label: 'Verified Clinicians',
              value: `${doctors.filter((d) => d.verified).length} / ${doctors.length}`,
              delta: '1 pending license check',
            },
            { label: 'Slot Conflicts Prevented', value: '0 leaked', delta: 'GiST exclusion active' },
          ].map((kpi) => (
            <Card key={kpi.label}>
              <CardContent className="pt-4 pb-4">
                <p className="text-caption font-medium text-ink-secondary">{kpi.label}</p>
                <p className="mt-1 font-mono text-title-lg font-semibold text-ink-primary tabular-nums">
                  {kpi.value}
                </p>
                <p className="mt-1 text-caption text-brand">{kpi.delta}</p>
              </CardContent>
            </Card>
          ))}
        </section>

        {(section === 'analytics' || section === 'doctors') && (
          <div className="grid gap-5 xl:grid-cols-12 min-w-0 items-stretch">
            <Card className="xl:col-span-5 min-w-0">
              <CardHeader>
                <CardTitle>Specialty Demand</CardTitle>
                <CardDescription>Completed &amp; scheduled consults by department.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3.5">
                {SPECIALTY_VOLUME.map((item) => (
                  <div key={item.label} className="space-y-1">
                    <div className="flex justify-between text-body-sm">
                      <span className="font-medium text-ink-primary">{item.label}</span>
                      <span className="font-mono text-caption text-ink-secondary tabular-nums">
                        {item.count} visits
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-subtle overflow-hidden">
                      <div
                        className="h-full rounded-full bg-brand transition-[width] duration-300 ease-out-ui"
                        style={{ width: `${item.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>

            <div className="xl:col-span-7 min-w-0 space-y-2">
              <h2 className="text-title-md font-semibold text-ink-primary">
                Doctor Credential Queue
              </h2>
              <Table<AdminDoctorRow>
                dense
                caption="Doctor verification queue"
                data={doctors}
                rowKey={(d) => d.id}
                columns={[
                  {
                    key: 'name',
                    header: 'Clinician',
                    sortable: true,
                    sortValue: (d) => d.name,
                    render: (d) => (
                      <div>
                        <p className="font-medium text-ink-primary">{d.name}</p>
                        <p className="font-mono text-caption text-ink-secondary">{d.licenseNumber}</p>
                      </div>
                    ),
                  },
                  { key: 'specialty', header: 'Specialty', render: (d) => d.specialty },
                  {
                    key: 'status',
                    header: 'Status',
                    render: (d) => (
                      <Badge tone={d.verified ? 'success' : 'warning'}>
                        {d.verified ? 'Verified' : 'Pending'}
                      </Badge>
                    ),
                  },
                  {
                    key: 'action',
                    header: 'Action',
                    align: 'right',
                    render: (d) => (
                      <Button
                        size="sm"
                        variant={d.verified ? 'secondary' : 'pine'}
                        onClick={() => toggleVerify(d)}
                      >
                        {d.verified ? 'Suspend' : 'Verify'}
                      </Button>
                    ),
                  },
                ]}
              />
            </div>
          </div>
        )}

        {(section === 'analytics' || section === 'appointments') && (
          <section className="space-y-2 min-w-0">
            <h2 className="text-title-md font-semibold text-ink-primary">
              Clinic-Wide Appointments Monitor
            </h2>
            <Table<AdminAppointmentRow>
              dense
              caption="Clinic-wide appointments monitor"
              data={ADMIN_APPOINTMENTS_PREVIEW}
              rowKey={(a) => a.id}
              columns={[
                {
                  key: 'time',
                  header: 'Date & Slot',
                  render: (a) => {
                    const [s, e] = a.timeRange.split('–').map((x) => x.trim());
                    return (
                      <span className="text-body-sm text-ink-primary whitespace-nowrap">
                        {formatDateAndTimeRange(a.date, s, e)}
                      </span>
                    );
                  },
                },
                { key: 'patient', header: 'Patient', render: (a) => a.patientName },
                { key: 'doctor', header: 'Doctor', render: (a) => a.doctorName },
                {
                  key: 'mode',
                  header: 'Mode',
                  render: (a) => <Badge tone="neutral">{a.mode}</Badge>,
                },
                {
                  key: 'status',
                  header: 'Status',
                  render: (a) => (
                    <Badge tone={a.status === 'completed' ? 'success' : 'cobalt'}>{a.status}</Badge>
                  ),
                },
              ]}
            />
          </section>
        )}

        {(section === 'analytics' || section === 'audit') && (
          <section className="space-y-2 min-w-0">
            <h2 className="text-title-md font-semibold text-ink-primary">
              Immutable Audit Log Stream
            </h2>
            <Table<AdminAuditRow>
              dense
              caption="Audit log entries"
              data={ADMIN_AUDIT_PREVIEW}
              rowKey={(e) => e.id}
              columns={[
                {
                  key: 'ts',
                  header: 'Timestamp',
                  sortable: true,
                  sortValue: (e) => e.timestamp,
                  render: (e) => {
                    const [d, t] = e.timestamp.split(' ');
                    return <span className="text-body-sm text-ink-primary whitespace-nowrap">{formatDateAndTimeRange(d, t?.slice(0, 5) ?? '')}</span>;
                  },
                },
                { key: 'actor', header: 'Actor', render: (e) => e.actor },
                { key: 'role', header: 'Role', render: (e) => <Badge tone="neutral">{e.role}</Badge> },
                {
                  key: 'action',
                  header: 'Action',
                  render: (e) => <span className="font-mono text-caption font-semibold">{e.action}</span>,
                },
                {
                  key: 'resource',
                  header: 'Resource',
                  render: (e) => <span className="font-mono text-caption text-ink-secondary">{e.resource}</span>,
                },
              ]}
            />
          </section>
        )}
      </div>
    </AdminOpsLayout>
  );
}
