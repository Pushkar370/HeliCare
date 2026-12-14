import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DatePicker,
  EmptyState,
  QueryErrorState,
  Select,
  SkeletonTableRows,
  Table,
} from '../../components/ui';
import type { BadgeTone, TableColumn } from '../../components/ui';
import { adminApi } from '../../lib/api/endpoints';
import type { Appointment, AppointmentStatus } from '../../lib/api/types';
import { formatIstShortDateTime, formatIstTimeOnly } from '../../lib/formatDate';
import { StatusErrorPage } from '../../pages/StatusErrorPage';
import { isForbiddenError } from './adminUtils';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'booked', label: 'Booked' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'no_show', label: 'No Show' },
];

const STATUS_BADGE: Record<AppointmentStatus, { label: string; tone: BadgeTone }> = {
  booked: { label: 'Booked', tone: 'neutral' },
  confirmed: { label: 'Confirmed', tone: 'cobalt' },
  in_progress: { label: 'In Progress', tone: 'pine' },
  completed: { label: 'Completed', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
  no_show: { label: 'No Show', tone: 'warning' },
};

export function AdminAppointmentsPage() {
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [doctorFilter, setDoctorFilter] = useState<string>('');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [page, setPage] = useState(1);

  const doctorsQuery = useQuery({
    queryKey: ['admin', 'doctors', 'filter-list'],
    queryFn: () => adminApi.listDoctors({ page: 1, limit: 50 }),
  });

  const appointmentsQuery = useQuery({
    queryKey: ['admin', 'appointments', statusFilter, doctorFilter, dateFilter, page],
    queryFn: () =>
      adminApi.listAppointments({
        status: statusFilter ? (statusFilter as AppointmentStatus) : undefined,
        doctorId: doctorFilter || undefined,
        date: dateFilter || undefined,
        page,
        limit: 12,
      }),
  });

  if (appointmentsQuery.isError && isForbiddenError(appointmentsQuery.error)) {
    return <StatusErrorPage status={403} />;
  }

  const doctorOptions = [
    { value: '', label: 'All doctors' },
    ...(doctorsQuery.data?.doctors ?? []).map((d) => ({
      value: d.id,
      label: `${d.fullName} (${d.specialty})`,
    })),
  ];

  const columns: Array<TableColumn<Appointment>> = [
    {
      key: 'id',
      header: 'Visit ID',
      render: (apt) => (
        <span className="font-mono text-caption text-ink-secondary">
          #{apt.id.slice(0, 8)}
        </span>
      ),
    },
    {
      key: 'slot',
      header: 'Scheduled (IST)',
      render: (apt) => (
        <div className="sm:min-w-[165px]">
          <p className="text-body-sm font-medium text-ink-primary">
            {formatIstShortDateTime(apt.slotStart)}
          </p>
          <p className="text-caption text-ink-secondary">
            Ends {formatIstTimeOnly(apt.slotEnd)} IST • {apt.mode === 'video' ? 'Video' : 'In-clinic'}
          </p>
        </div>
      ),
    },
    {
      key: 'doctor',
      header: 'Clinician',
      render: (apt) => (
        <div className="sm:min-w-[150px]">
          <p className="text-body-sm text-ink-primary">{apt.doctorName ?? apt.doctorId.slice(0, 8)}</p>
          {apt.specialty && <p className="text-caption text-ink-secondary">{apt.specialty}</p>}
        </div>
      ),
    },
    {
      key: 'patient',
      header: 'Patient Ref',
      render: (apt) => (
        <div className="sm:min-w-[140px]">
          <p className="text-body-sm text-ink-primary">{apt.patientName ?? 'Registered patient'}</p>
          <p className="font-mono text-caption text-ink-secondary">{apt.patientId.slice(0, 8)}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (apt) => {
        const badge = STATUS_BADGE[apt.status] ?? { label: apt.status, tone: 'neutral' as BadgeTone };
        return <Badge tone={badge.tone}>{badge.label}</Badge>;
      },
    },
  ];

  const appointments = appointmentsQuery.data?.appointments ?? [];
  const pagination = appointmentsQuery.data?.pagination;

  const hasActiveFilters = Boolean(statusFilter || doctorFilter || dateFilter);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-caption font-mono uppercase tracking-[0.06em] text-ink-secondary">
          Clinic Queue Oversight
        </p>
        <h1 className="font-serif text-display-md text-ink-primary mt-1">
          Appointments Monitor
        </h1>
        <p className="text-body-sm text-ink-secondary mt-1">
          Inspect clinic scheduling load across status, clinician, and IST visit date without opening clinical records.
        </p>
      </div>

      <Card>
        <CardContent className="pt-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
            <Select
              label="Status"
              options={STATUS_OPTIONS}
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            />
            <Select
              label="Clinician"
              options={doctorOptions}
              value={doctorFilter}
              loading={doctorsQuery.isLoading}
              onChange={(e) => {
                setDoctorFilter(e.target.value);
                setPage(1);
              }}
            />
            <DatePicker
              label="Visit date (IST)"
              value={dateFilter}
              onChange={(val) => {
                setDateFilter(val);
                setPage(1);
              }}
            />
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={!hasActiveFilters}
                onClick={() => {
                  setStatusFilter('');
                  setDoctorFilter('');
                  setDateFilter('');
                  setPage(1);
                }}
                className="w-full sm:w-auto"
              >
                Clear filters
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Scheduled & Past Visits</CardTitle>
          <CardDescription>
            {pagination ? `${pagination.total} matching appointment(s)` : 'Loading appointments…'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {appointmentsQuery.isLoading ? (
            <SkeletonTableRows rows={6} />
          ) : appointmentsQuery.isError ? (
            <QueryErrorState
              title="Could not load appointments monitor"
              error={appointmentsQuery.error}
              onRetry={() => appointmentsQuery.refetch()}
            />
          ) : appointments.length === 0 ? (
            <EmptyState
              icon={<CalendarClock className="h-5 w-5" />}
              title="No matching appointments"
              description="Try clearing one or more filters to view all clinic visits."
              actionLabel={hasActiveFilters ? 'Reset filters' : undefined}
              onAction={
                hasActiveFilters
                  ? () => {
                      setStatusFilter('');
                      setDoctorFilter('');
                      setDateFilter('');
                      setPage(1);
                    }
                  : undefined
              }
            />
          ) : (
            <>
              <Table
                caption="Paginated clinic appointments monitor"
                columns={columns}
                data={appointments}
                rowKey={(a) => a.id}
              />
              {pagination && pagination.totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-border-hairline pt-4">
                  <span className="text-caption text-ink-secondary">
                    Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
                  </span>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={page >= pagination.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
