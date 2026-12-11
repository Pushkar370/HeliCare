import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Calendar, Video } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  QueryErrorState,
  Select,
  SkeletonCard,
  Table,
} from '../../components/ui';
import { patientApi } from '../../lib/api/endpoints';
import { Appointment, AppointmentStatus } from '../../lib/api/types';
import { formatIstSlotRange } from '../../lib/formatDate';

const STATUS_FILTER_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'booked', label: 'Booked' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'no_show', label: 'No show' },
];

function badgeTone(status: AppointmentStatus) {
  switch (status) {
    case 'confirmed':
    case 'completed':
      return 'success' as const;
    case 'booked':
    case 'in_progress':
      return 'cobalt' as const;
    case 'cancelled':
    case 'no_show':
      return 'danger' as const;
  }
}

export function AppointmentsListPage() {
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  const listQuery = useQuery({
    queryKey: ['appointments', 'list', { status: statusFilter, page }],
    queryFn: () =>
      patientApi.listAppointments({
        status: statusFilter || undefined,
        page,
        limit: 10,
      }),
  });

  const appointments = listQuery.data?.appointments ?? [];
  const pagination = listQuery.data?.pagination;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-caption font-medium text-action">Schedule</p>
          <h1 className="text-display-section font-semibold text-ink-primary">
            My appointments
          </h1>
          <p className="mt-1 text-body-sm text-ink-secondary">
            View consultation times (IST), cancel, or reschedule at least 2 hours before start.
          </p>
        </div>
        <Link to="/patient/doctors">
          <Button variant="primary">Book new visit</Button>
        </Link>
      </div>

      <Card>
        <CardContent className="p-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="w-full sm:w-64">
            <Select
              label="Filter by status"
              options={STATUS_FILTER_OPTIONS}
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <p className="text-caption text-ink-secondary">
            Policy: cancellations and reschedules must happen at least 2 hours prior to start (IST).
          </p>
        </CardContent>
      </Card>

      {listQuery.isLoading ? (
        <div className="space-y-3">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : listQuery.isError ? (
        <QueryErrorState
          title="Could not load your appointments"
          error={listQuery.error}
          onRetry={() => void listQuery.refetch()}
          isRetrying={listQuery.isFetching}
        />
      ) : appointments.length === 0 ? (
        <EmptyState
          icon={<Calendar className="h-6 w-6" />}
          title="No appointments found"
          description={
            statusFilter
              ? 'No appointments match the selected status filter.'
              : 'You have not booked any consultations yet.'
          }
          actionLabel={statusFilter ? 'Show all appointments' : 'Find a doctor'}
          onAction={() => {
            if (statusFilter) {
              setStatusFilter('');
            } else {
              window.location.assign('/patient/doctors');
            }
          }}
        />
      ) : (
        <>
          <Table<Appointment>
            caption="Patient appointments in IST"
            data={appointments}
            rowKey={(a) => a.id}
            columns={[
              {
                key: 'doctor',
                header: 'Doctor',
                render: (a) => (
                  <div>
                    <p className="font-medium text-ink-primary">{a.doctorName ?? 'Clinician'}</p>
                    <p className="text-caption text-ink-secondary">{a.specialty ?? ''}</p>
                  </div>
                ),
              },
              {
                key: 'time',
                header: 'Time (IST)',
                render: (a) => (
                  <span className="font-mono text-caption tabular-nums whitespace-nowrap">
                    {formatIstSlotRange(a.slotStart, a.slotEnd)}
                  </span>
                ),
              },
              {
                key: 'mode',
                header: 'Mode',
                render: (a) => (
                  <span className="inline-flex items-center gap-1.5 text-caption">
                    {a.mode === 'video' && <Video className="h-3.5 w-3.5 text-action" aria-hidden="true" />}
                    {a.mode === 'video' ? 'Video' : 'In-clinic'}
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                render: (a) => (
                  <Badge tone={badgeTone(a.status)}>{a.status.replace('_', ' ')}</Badge>
                ),
              },
              {
                key: 'actions',
                header: 'Details',
                align: 'right',
                render: (a) => (
                  <Link to={`/patient/appointments/${a.id}`}>
                    <Button variant="secondary" size="sm">
                      Manage
                    </Button>
                  </Link>
                ),
              },
            ]}
          />

          {pagination && pagination.totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-caption text-ink-secondary font-mono">
                Page {pagination.page} of {pagination.totalPages}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
