import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Bell,
  Calendar,
  ChevronRight,
  FileText,
  Pill,
  Stethoscope,
  Video,
} from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  EmptyState,
  QueryErrorState,
  SkeletonCard,
} from '../../components/ui';
import { notificationsApi, patientApi } from '../../lib/api/endpoints';
import { formatIstDate, formatIstShortDateTime, formatIstSlotRange } from '../../lib/formatDate';
import { AppointmentStatus } from '../../lib/api/types';

function statusBadgeTone(status: AppointmentStatus) {
  switch (status) {
    case 'confirmed':
    case 'completed':
      return 'success' as const;
    case 'in_progress':
    case 'booked':
      return 'cobalt' as const;
    case 'cancelled':
    case 'no_show':
      return 'danger' as const;
  }
}

export function PatientOverviewPage() {
  const { user } = useAuth();

  const appointmentsQuery = useQuery({
    queryKey: ['appointments', 'overview'],
    queryFn: () => patientApi.listAppointments({ page: 1, limit: 10 }),
  });

  const prescriptionsQuery = useQuery({
    queryKey: ['prescriptions', 'overview'],
    queryFn: () => patientApi.listPrescriptions({ page: 1, limit: 3 }),
  });

  const recordsQuery = useQuery({
    queryKey: ['records', 'overview'],
    queryFn: () => patientApi.listRecords({ page: 1, limit: 3 }),
  });

  const unreadQuery = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: () => notificationsApi.unreadCount(),
  });

  const notificationsQuery = useQuery({
    queryKey: ['notifications', 'overview'],
    queryFn: () => notificationsApi.list({ page: 1, limit: 3 }),
  });

  const appointments = appointmentsQuery.data?.appointments ?? [];
  const nextAppointment =
    appointments
      .filter((a) => ['booked', 'confirmed', 'in_progress'].includes(a.status))
      .sort((a, b) => new Date(a.slotStart).getTime() - new Date(b.slotStart).getTime())[0] ?? null;

  const latestRx = prescriptionsQuery.data?.prescriptions[0] ?? null;
  const recentNotifications = notificationsQuery.data?.notifications ?? [];
  const firstName = user?.fullName.split(/\s+/)[0] ?? 'there';

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-caption font-medium text-action">Patient Portal</p>
          <h1 className="text-display-section font-semibold text-ink-primary">
            Hello, {firstName}
          </h1>
          <p className="mt-1 text-body-sm text-ink-secondary">
            Manage upcoming visits, prescriptions, and clinical records. All times shown in IST.
          </p>
        </div>
        <Link to="/patient/doctors">
          <Button variant="primary">
            <Stethoscope className="h-4 w-4" aria-hidden="true" />
            Book consultation
          </Button>
        </Link>
      </div>

      {/* Primary Hero Consultation + Clickable KPI Cards */}
      <div className="grid gap-6 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 flex">
          {appointmentsQuery.isLoading ? (
            <div className="w-full">
              <SkeletonCard />
            </div>
          ) : appointmentsQuery.isError ? (
            <div className="w-full">
              <QueryErrorState
                title="Could not load appointments"
                error={appointmentsQuery.error}
                onRetry={() => void appointmentsQuery.refetch()}
                isRetrying={appointmentsQuery.isFetching}
              />
            </div>
          ) : nextAppointment ? (
            <Card className="hc-content-reveal w-full flex flex-col justify-between border-action/30">
              <CardHeader className="flex flex-row items-start justify-between gap-3">
                <div>
                  <Badge tone={statusBadgeTone(nextAppointment.status)}>
                    {nextAppointment.status.replace('_', ' ')}
                  </Badge>
                  <CardTitle className="mt-2">
                    {nextAppointment.doctorName ?? 'Clinic Physician'}
                  </CardTitle>
                  <CardDescription>
                    {nextAppointment.specialty ?? 'Outpatient consultation'}
                  </CardDescription>
                </div>
                <div className="rounded-control bg-action-tint p-2.5 text-action">
                  <Video className="h-5 w-5" aria-hidden="true" />
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="rounded-control border border-border-hairline bg-subtle/60 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-caption text-ink-secondary">Scheduled window</p>
                    <p className="font-mono text-body-md font-semibold text-ink-primary tabular-nums">
                      {formatIstSlotRange(nextAppointment.slotStart, nextAppointment.slotEnd)}
                    </p>
                  </div>
                  <Badge tone="neutral">
                    {nextAppointment.mode === 'video' ? 'Video visit' : 'In-clinic'}
                  </Badge>
                </div>
                {nextAppointment.reason && (
                  <p className="text-body-sm text-ink-secondary">
                    Visit reason: {nextAppointment.reason}
                  </p>
                )}
              </CardContent>
              <CardFooter className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-caption text-ink-secondary">
                  Manage or reschedule (&gt;= 2h before start)
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {nextAppointment.mode === 'video' &&
                    ['booked', 'confirmed', 'in_progress'].includes(nextAppointment.status) && (
                      <Link to={`/patient/appointments/${nextAppointment.id}/call`}>
                        <Button variant="pine" size="sm">
                          <Video className="h-4 w-4" aria-hidden="true" />
                          Join video call
                        </Button>
                      </Link>
                    )}
                  <Link to={`/patient/appointments/${nextAppointment.id}`}>
                    <Button variant="primary" size="sm">
                      View appointment
                    </Button>
                  </Link>
                </div>
              </CardFooter>
            </Card>
          ) : (
            <div className="w-full">
              <EmptyState
                icon={<Calendar className="h-6 w-6" />}
                title="No upcoming appointments"
                description="Browse verified specialists to reserve a video or in-clinic consultation slot."
                actionLabel="Find a doctor"
                onAction={() => {
                  window.location.assign('/patient/doctors');
                }}
              />
            </div>
          )}
        </div>

        <div className="hc-stagger lg:col-span-5 grid gap-4 auto-rows-fr">
          <Link
            to="/patient/appointments"
            className="hc-hover-lift group flex items-center rounded-card border border-border-hairline bg-surface p-5 shadow-card transition-colors hover:border-action/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <div className="w-full flex items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-caption font-medium text-ink-secondary">Total visits</p>
                <p
                  key={appointmentsQuery.data?.pagination.total ?? 0}
                  className="hc-kpi-value text-title-lg font-semibold tabular-nums text-ink-primary"
                >
                  {appointmentsQuery.data?.pagination.total ?? 0}
                </p>
              </div>
              <div className="flex items-center gap-2 text-ink-secondary group-hover:text-action transition-colors">
                <Calendar className="h-5 w-5" aria-hidden="true" />
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </div>
            </div>
          </Link>

          <Link
            to="/patient/prescriptions"
            className="hc-hover-lift group block rounded-card border border-border-hairline bg-surface p-5 shadow-card transition-colors hover:border-action/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-caption font-medium text-ink-secondary">Issued Prescriptions</p>
                <p
                  key={prescriptionsQuery.data?.pagination.total ?? 0}
                  className="hc-kpi-value text-title-lg font-semibold tabular-nums text-ink-primary"
                >
                  {prescriptionsQuery.data?.pagination.total ?? 0}
                </p>
              </div>
              <div className="flex items-center gap-2 text-ink-secondary group-hover:text-action transition-colors">
                <Pill className="h-5 w-5" aria-hidden="true" />
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </div>
            </div>
          </Link>

          <Link
            to="/patient/records"
            className="hc-hover-lift group block rounded-card border border-border-hairline bg-surface p-5 shadow-card transition-colors hover:border-action/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-caption font-medium text-ink-secondary">Health Records</p>
                <p
                  key={recordsQuery.data?.pagination.total ?? 0}
                  className="hc-kpi-value text-title-lg font-semibold tabular-nums text-ink-primary"
                >
                  {recordsQuery.data?.pagination.total ?? 0}
                </p>
              </div>
              <div className="flex items-center gap-2 text-ink-secondary group-hover:text-action transition-colors">
                <FileText className="h-5 w-5" aria-hidden="true" />
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </div>
            </div>
          </Link>
        </div>
      </div>

      {/* Latest Prescription + Real Notifications */}
      <div className="grid gap-6 md:grid-cols-2 items-stretch">
        {prescriptionsQuery.isLoading ? (
          <SkeletonCard />
        ) : prescriptionsQuery.isError ? (
          <QueryErrorState
            title="Could not load prescriptions"
            error={prescriptionsQuery.error}
            onRetry={() => void prescriptionsQuery.refetch()}
          />
        ) : latestRx ? (
          <Card className="flex flex-col justify-between">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Latest prescription</CardTitle>
                <Badge tone="success">Issued v{latestRx.version}</Badge>
              </div>
              <CardDescription>
                {latestRx.printMeta.doctor.fullName} •{' '}
                {latestRx.issuedAt ? formatIstDate(latestRx.issuedAt) : ''}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <p className="text-body-sm font-medium text-ink-primary">{latestRx.diagnosis}</p>
              <ul className="space-y-1 text-body-sm text-ink-secondary">
                {latestRx.items.slice(0, 2).map((item) => (
                  <li key={item.id}>
                    <span className="font-medium text-ink-primary">{item.medicationName}</span> —{' '}
                    <span className="font-mono text-caption">{item.dosage}</span> ({item.frequency})
                  </li>
                ))}
              </ul>
            </CardContent>
            <CardFooter className="flex justify-end">
              <Link to={`/patient/prescriptions/${latestRx.id}`}>
                <Button variant="secondary" size="sm">
                  View printable Rx
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </Link>
            </CardFooter>
          </Card>
        ) : (
          <EmptyState
            icon={<Pill className="h-5 w-5" />}
            title="No prescriptions issued yet"
            description="Issued digital prescriptions from your completed visits will appear here."
          />
        )}

        <Card className="flex flex-col justify-between">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Alerts &amp; Care Reminders</CardTitle>
              <Badge tone={(unreadQuery.data?.unreadCount ?? 0) > 0 ? 'cobalt' : 'neutral'}>
                {unreadQuery.data?.unreadCount ?? 0} unread
              </Badge>
            </div>
            <CardDescription>
              Visit reminders and prescription updates in IST
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {notificationsQuery.isLoading ? (
              <p className="text-caption text-ink-secondary">Loading recent alerts…</p>
            ) : notificationsQuery.isError ? (
              <QueryErrorState
                title="Could not load alerts"
                error={notificationsQuery.error}
                onRetry={() => void notificationsQuery.refetch()}
              />
            ) : recentNotifications.length === 0 ? (
              <div className="flex items-center gap-3 rounded-control border border-border-hairline bg-subtle/50 p-4">
                <Bell className="h-5 w-5 text-action shrink-0" aria-hidden="true" />
                <p className="text-body-sm text-ink-secondary">
                  Review appointment reminders, rescheduling updates, and newly issued clinical notes.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {recentNotifications.map((n) => (
                  <li key={n.id}>
                    <Link
                      to="/patient/notifications"
                      className="flex items-start justify-between gap-3 rounded-control border border-border-hairline bg-subtle/40 px-3.5 py-2.5 transition-colors hover:border-action/50 hover:bg-subtle/70"
                    >
                      <div className="min-w-0">
                        <p className="text-body-sm font-medium text-ink-primary truncate">
                          {n.title}
                        </p>
                        <p className="mt-0.5 font-mono text-caption text-ink-secondary">
                          {formatIstShortDateTime(n.createdAt)}
                        </p>
                      </div>
                      {!n.readAt && <Badge tone="cobalt">New</Badge>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
          <CardFooter className="flex items-center justify-between gap-2">
            <Link
              to="/patient/profile"
              className="text-caption font-medium text-ink-secondary hover:text-ink-primary"
            >
              Manage profile &amp; allergies
            </Link>
            <Link to="/patient/notifications">
              <Button variant="secondary" size="sm">
                Open inbox
              </Button>
            </Link>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
