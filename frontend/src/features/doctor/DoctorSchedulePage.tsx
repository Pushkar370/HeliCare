import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Calendar, ClipboardList, Video } from 'lucide-react';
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
  QueryErrorState,
  Select,
  SkeletonCard,
} from '../../components/ui';
import { doctorApi } from '../../lib/api/endpoints';
import { Appointment, AppointmentStatus } from '../../lib/api/types';
import { formatIstSlotRange, getTodayIstDateStr } from '../../lib/formatDate';
import { cn } from '../../lib/cn';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'booked', label: 'Booked (pending confirm)' },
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

export function DoctorSchedulePage() {
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const apptsQuery = useQuery({
    queryKey: ['doctor', 'appointments', 'list', { status: statusFilter, date: dateFilter, page }],
    queryFn: () =>
      doctorApi.listAppointments({
        status: statusFilter || undefined,
        date: dateFilter || undefined,
        page,
        limit: 10,
      }),
  });

  const appointments = apptsQuery.data?.appointments ?? [];
  const pagination = apptsQuery.data?.pagination;
  const activeApt: Appointment | null =
    appointments.find((a) => a.id === selectedId) ?? appointments[0] ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-caption font-medium text-brand">Clinician Queue</p>
          <h1 className="text-display-section font-semibold text-ink-primary">
            Schedule &amp; Consultation Queue
          </h1>
          <p className="mt-1 text-body-sm text-ink-secondary">
            Filter today&apos;s and upcoming visits in IST. Open any visit to chart records and issue prescriptions.
          </p>
        </div>
        {activeApt && activeApt.mode === 'video' && ['booked', 'confirmed', 'in_progress'].includes(activeApt.status) ? (
          <Link to={`/doctor/appointments/${activeApt.id}/call`}>
            <Button variant="pine" size="sm">
              <Video className="h-4 w-4" aria-hidden="true" />
              Open active video room
            </Button>
          </Link>
        ) : (
          <span className="text-caption text-ink-secondary">
            Select an active video visit below to enter its consultation room.
          </span>
        )}
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4 sm:p-5 grid gap-4 sm:grid-cols-12 items-end">
          <div className="sm:col-span-4">
            <Select
              label="Status"
              options={STATUS_OPTIONS}
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="sm:col-span-4">
            <DatePicker
              label="Date filter (IST)"
              value={dateFilter}
              onChange={(d) => {
                setDateFilter(d);
                setPage(1);
              }}
            />
          </div>
          <div className="sm:col-span-4 flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setDateFilter(getTodayIstDateStr());
                setPage(1);
              }}
            >
              Today (IST)
            </Button>
            {(statusFilter || dateFilter) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setStatusFilter('');
                  setDateFilter('');
                  setPage(1);
                }}
              >
                Reset
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {apptsQuery.isLoading ? (
        <div className="grid gap-5 xl:grid-cols-12">
          <div className="xl:col-span-5">
            <SkeletonCard />
          </div>
          <div className="xl:col-span-7">
            <SkeletonCard />
          </div>
        </div>
      ) : apptsQuery.isError ? (
        <QueryErrorState
          title="Could not load consultation schedule"
          error={apptsQuery.error}
          onRetry={() => void apptsQuery.refetch()}
          isRetrying={apptsQuery.isFetching}
        />
      ) : appointments.length === 0 ? (
        <EmptyState
          icon={<Calendar className="h-6 w-6" />}
          title="No appointments match your filters"
          description="Clear date or status filters to view all scheduled visits."
          actionLabel={statusFilter || dateFilter ? 'Show all visits' : undefined}
          onAction={
            statusFilter || dateFilter
              ? () => {
                  setStatusFilter('');
                  setDateFilter('');
                  setPage(1);
                }
              : undefined
          }
        />
      ) : (
        <div className="grid gap-5 xl:grid-cols-12 items-start">
          {/* Left Split Pane: Queue List */}
          <div className="xl:col-span-5 space-y-3 hc-stagger hc-content-reveal">
            {appointments.map((apt) => {
              const selected = apt.id === activeApt?.id;
              return (
                <button
                  key={apt.id}
                  type="button"
                  onClick={() => setSelectedId(apt.id)}
                  className={cn(
                    'hc-press w-full text-left rounded-card border p-4 transition-colors space-y-2',
                    selected
                      ? 'border-brand bg-brand-tint/40 shadow-card'
                      : 'border-border-hairline bg-surface hover:border-border-control',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-caption font-semibold text-brand tabular-nums">
                      {formatIstSlotRange(apt.slotStart, apt.slotEnd)}
                    </span>
                    <Badge tone={badgeTone(apt.status)}>{apt.status.replace('_', ' ')}</Badge>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-ink-primary truncate">
                      {apt.patientName ?? 'Patient'}
                    </p>
                    <span className="text-caption text-ink-secondary shrink-0">
                      {apt.mode === 'video' ? 'Video' : 'In-clinic'}
                    </span>
                  </div>
                  {apt.reason && (
                    <p className="text-body-sm text-ink-secondary line-clamp-2">{apt.reason}</p>
                  )}
                </button>
              );
            })}

            {pagination && pagination.totalPages > 1 && (
              <div className="flex items-center justify-between pt-2">
                <span className="font-mono text-caption text-ink-secondary">
                  Page {pagination.page} of {pagination.totalPages}
                </span>
                <div className="flex gap-2">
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
          </div>

          {/* Right Split Pane: Focused Appointment Summary */}
          {activeApt && (
            <Card className="xl:col-span-7">
              <CardHeader className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Badge tone={badgeTone(activeApt.status)}>
                      {activeApt.status.replace('_', ' ')}
                    </Badge>
                    <span className="font-mono text-caption text-ink-muted">
                      APT-{activeApt.id.slice(0, 8)}
                    </span>
                  </div>
                  <CardTitle className="mt-2">{activeApt.patientName ?? 'Patient'}</CardTitle>
                  <CardDescription>
                    {formatIstSlotRange(activeApt.slotStart, activeApt.slotEnd)} •{' '}
                    {activeApt.mode === 'video' ? 'Video consult' : 'In-clinic'}
                  </CardDescription>
                </div>
                {activeApt.mode === 'video' && ['booked', 'confirmed', 'in_progress'].includes(activeApt.status) ? (
                  <Link to={`/doctor/appointments/${activeApt.id}/call`}>
                    <Button variant="pine" size="sm">
                      <Video className="h-4 w-4" aria-hidden="true" />
                      Join video consult
                    </Button>
                  </Link>
                ) : (
                  <Badge tone="neutral">
                    {activeApt.mode === 'in_clinic' ? 'In-clinic visit' : `Visit ${activeApt.status.replace('_', ' ')}`}
                  </Badge>
                )}
              </CardHeader>

              <CardContent className="space-y-4 text-body-sm">
                <div className="rounded-control border border-border-hairline bg-subtle/50 p-4 space-y-1">
                  <p className="text-caption font-medium text-ink-secondary">Visit Reason</p>
                  <p className="text-ink-primary">{activeApt.reason || 'General follow-up'}</p>
                </div>

                {activeApt.status === 'booked' && (
                  <p className="rounded-control border border-status-warning/30 bg-status-warning-bg px-3.5 py-2.5 text-caption text-status-warning">
                    This visit is still in <strong>booked</strong> state. Confirm or start the
                    consultation in the workbench before reading full patient history or issuing prescriptions.
                  </p>
                )}
              </CardContent>

              <CardFooter className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-caption text-ink-secondary">
                  Status updates, SOAP notes, reports, &amp; prescriptions
                </span>
                <Link to={`/doctor/appointments/${activeApt.id}`}>
                  <Button variant="pine">
                    <ClipboardList className="h-4 w-4" aria-hidden="true" />
                    Open workbench
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </Link>
              </CardFooter>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
