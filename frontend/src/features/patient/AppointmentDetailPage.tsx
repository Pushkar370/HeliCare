import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, CalendarClock, Clock, Info, Video, XCircle } from 'lucide-react';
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
  Modal,
  QueryErrorState,
  SkeletonCard,
  Textarea,
  TimeSlotPicker,
  getErrorMessage,
  useToast,
} from '../../components/ui';
import { doctorsApi, patientApi } from '../../lib/api/endpoints';
import { ApiClientError, AppointmentStatus } from '../../lib/api/types';
import {
  formatIstCalendarHeading,
  formatIstDateTime,
  formatIstSlotRange,
  formatIstTimeOnly,
  getTodayIstDateStr,
  hoursUntil,
} from '../../lib/formatDate';
import { cn } from '../../lib/cn';

const cancelSchema = z.object({
  cancellationReason: z.string().trim().max(300, 'Reason must be under 300 characters').optional(),
});

function statusTone(status: AppointmentStatus) {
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

export function AppointmentDetailPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [cancelOpen, setCancelOpen] = useState(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState(getTodayIstDateStr());
  const [selectedDayIdx, setSelectedDayIdx] = useState(0);
  const [selectedSlotStart, setSelectedSlotStart] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const aptQuery = useQuery({
    queryKey: ['appointment', id],
    queryFn: () => patientApi.getAppointment(id),
    enabled: Boolean(id),
  });

  const apt = aptQuery.data?.appointment;

  const slotsQuery = useQuery({
    queryKey: ['reschedule-slots', apt?.doctorId, rescheduleDate],
    queryFn: () => doctorsApi.getSlots(apt!.doctorId, { date: rescheduleDate, days: 7 }),
    enabled: Boolean(rescheduleOpen && apt?.doctorId),
  });

  const cancelForm = useForm<z.infer<typeof cancelSchema>>({
    resolver: zodResolver(cancelSchema),
    defaultValues: { cancellationReason: '' },
  });

  const cancelMutation = useMutation({
    mutationFn: (reason?: string) => patientApi.cancelAppointment(id, reason),
    onSuccess: () => {
      setCancelOpen(false);
      setModalError(null);
      void queryClient.invalidateQueries({ queryKey: ['appointment', id] });
      void queryClient.invalidateQueries({ queryKey: ['appointments'] });
      pushToast({ tone: 'info', title: 'Appointment cancelled' });
    },
    onError: (err) => setModalError(getErrorMessage(err)),
  });

  const rescheduleMutation = useMutation({
    mutationFn: (payload: { slotStart: string; slotEnd: string }) =>
      patientApi.rescheduleAppointment(id, payload),
    onSuccess: (res) => {
      setRescheduleOpen(false);
      setModalError(null);
      setSelectedSlotStart(null);
      void queryClient.invalidateQueries({ queryKey: ['appointment', id] });
      void queryClient.invalidateQueries({ queryKey: ['appointments'] });
      pushToast({
        tone: 'success',
        title: 'Appointment rescheduled',
        description: formatIstSlotRange(res.appointment.slotStart, res.appointment.slotEnd),
      });
    },
    onError: (err) => {
      if (err instanceof ApiClientError && err.status === 409) {
        setSelectedSlotStart(null);
        setModalError('That slot was taken. Open times have been refreshed.');
        void slotsQuery.refetch();
        return;
      }
      setModalError(getErrorMessage(err));
    },
  });

  if (aptQuery.isLoading) return <SkeletonCard />;
  if (aptQuery.isError) {
    return (
      <QueryErrorState
        title="Could not load appointment details"
        error={aptQuery.error}
        onRetry={() => void aptQuery.refetch()}
      />
    );
  }
  if (!apt) return null;

  const isModifiableStatus = apt.status === 'booked' || apt.status === 'confirmed';
  const remainingHours = hoursUntil(apt.slotStart);
  const withinCutoff = remainingHours < 2;
  const canModify = isModifiableStatus && !withinCutoff;

  const slotDays = slotsQuery.data?.days ?? [];
  const effectiveDayIdx =
    (slotDays[selectedDayIdx]?.slots.length ?? 0) > 0
      ? selectedDayIdx
      : Math.max(
          0,
          slotDays.findIndex((d) => d.slots.length > 0),
        );
  const activeDay = slotDays[effectiveDayIdx] ?? slotDays[0];
  const activeSlots = activeDay?.slots ?? [];
  const chosenSlot = activeSlots.find((s) => s.slotStart === selectedSlotStart) ?? null;

  return (
    <div className="space-y-6">
      <Link
        to="/patient/appointments"
        className="inline-flex items-center gap-1.5 text-body-sm font-medium text-ink-secondary hover:text-ink-primary"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Appointments
      </Link>

      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Badge tone={statusTone(apt.status)}>{apt.status.replace('_', ' ')}</Badge>
              <span className="font-mono text-caption text-ink-muted">
                ID: {apt.id.slice(0, 8)}
              </span>
            </div>
            <CardTitle className="mt-2">{apt.doctorName ?? 'Clinic Physician'}</CardTitle>
            <CardDescription>{apt.specialty ?? 'Consultation'}</CardDescription>
          </div>

          <div className="flex flex-wrap gap-2">
            {apt.mode === 'video' && ['booked', 'confirmed', 'in_progress'].includes(apt.status) && (
              <Link to={`/patient/appointments/${apt.id}/call`}>
                <Button variant="pine" size="sm">
                  <Video className="h-4 w-4" aria-hidden="true" />
                  Join video call
                </Button>
              </Link>
            )}
            {isModifiableStatus && (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!canModify}
                  onClick={() => {
                    setModalError(null);
                    setRescheduleOpen(true);
                  }}
                >
                  <CalendarClock className="h-4 w-4" aria-hidden="true" />
                  Reschedule
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  disabled={!canModify}
                  onClick={() => {
                    setModalError(null);
                    setCancelOpen(true);
                  }}
                >
                  <XCircle className="h-4 w-4" aria-hidden="true" />
                  Cancel visit
                </Button>
              </>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          <dl className="grid gap-4 sm:grid-cols-2 rounded-control border border-border-hairline bg-subtle/50 p-4 text-body-sm">
            <div>
              <dt className="text-caption text-ink-secondary">Scheduled Time (IST)</dt>
              <dd className="mt-1 font-mono font-semibold text-ink-primary tabular-nums">
                {formatIstSlotRange(apt.slotStart, apt.slotEnd)}
              </dd>
            </div>
            <div>
              <dt className="text-caption text-ink-secondary">Consultation Mode</dt>
              <dd className="mt-1 font-medium text-ink-primary">
                {apt.mode === 'video' ? 'Video consultation' : 'In-clinic consultation'}
              </dd>
            </div>
            <div>
              <dt className="text-caption text-ink-secondary">Reason for Visit</dt>
              <dd className="mt-1 text-ink-primary">{apt.reason || 'General follow-up'}</dd>
            </div>
            <div>
              <dt className="text-caption text-ink-secondary">Booked On (IST)</dt>
              <dd className="mt-1 font-mono text-caption text-ink-primary">
                {formatIstDateTime(apt.createdAt)}
              </dd>
            </div>
            {apt.cancellationReason && (
              <div className="sm:col-span-2">
                <dt className="text-caption text-ink-secondary">Cancellation Note</dt>
                <dd className="mt-1 text-status-danger">{apt.cancellationReason}</dd>
              </div>
            )}
          </dl>

          {isModifiableStatus && (
            <div className="flex items-start gap-2.5 rounded-control border border-border-hairline bg-surface p-3.5 text-caption text-ink-secondary">
              <Info className="h-4 w-4 shrink-0 text-action mt-0.5" aria-hidden="true" />
              <p>
                <strong className="font-semibold text-ink-primary">2-Hour Policy:</strong>{' '}
                Patients may cancel or reschedule appointments up to 2 hours before the scheduled
                start time (IST).{' '}
                {withinCutoff
                  ? 'Because this visit begins in less than 2 hours, online cancel and reschedule actions are locked.'
                  : `You have approximately ${Math.floor(remainingHours)} hours remaining before this window closes.`}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Cancel Modal */}
      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel this appointment?"
        description="Once cancelled, your slot is released immediately so other patients can book."
        error={modalError ?? undefined}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCancelOpen(false)}>
              Keep appointment
            </Button>
            <Button
              variant="danger"
              loading={cancelMutation.isPending}
              onClick={cancelForm.handleSubmit((vals) =>
                cancelMutation.mutate(vals.cancellationReason || undefined),
              )}
            >
              Confirm cancellation
            </Button>
          </div>
        }
      >
        <form className="space-y-3" onSubmit={(e) => e.preventDefault()}>
          <Textarea
            label="Reason for cancellation (optional)"
            placeholder="Optional note for clinic scheduling"
            error={cancelForm.formState.errors.cancellationReason?.message}
            {...cancelForm.register('cancellationReason')}
          />
        </form>
      </Modal>

      {/* Reschedule Modal */}
      <Modal
        open={rescheduleOpen}
        onClose={() => setRescheduleOpen(false)}
        title="Reschedule appointment"
        description="Choose a new open IST slot with your doctor."
        size="lg"
        error={modalError ?? undefined}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRescheduleOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!chosenSlot}
              loading={rescheduleMutation.isPending}
              onClick={() => {
                if (!chosenSlot) return;
                rescheduleMutation.mutate({
                  slotStart: chosenSlot.slotStart,
                  slotEnd: chosenSlot.slotEnd,
                });
              }}
            >
              Confirm new time
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <DatePicker
            label="Starting date (IST)"
            value={rescheduleDate}
            min={getTodayIstDateStr()}
            onChange={(d) => {
              if (d) {
                setRescheduleDate(d);
                setSelectedDayIdx(0);
                setSelectedSlotStart(null);
              }
            }}
            loading={slotsQuery.isFetching}
          />

          {slotsQuery.isLoading ? (
            <SkeletonCard />
          ) : slotsQuery.isError ? (
            <QueryErrorState
              title="Could not load open slots"
              error={slotsQuery.error}
              onRetry={() => void slotsQuery.refetch()}
            />
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {slotDays.map((d, idx) => (
                  <button
                    key={d.date}
                    type="button"
                    onClick={() => {
                      setSelectedDayIdx(idx);
                      setSelectedSlotStart(null);
                    }}
                    className={cn(
                      'hc-press rounded-control border px-2.5 py-1 text-caption font-medium',
                      idx === effectiveDayIdx
                        ? 'border-action bg-action-tint text-action'
                        : 'border-border-hairline bg-surface text-ink-secondary hover:bg-subtle',
                    )}
                  >
                    {formatIstCalendarHeading(d.date)} ({d.slots.length})
                  </button>
                ))}
              </div>

              {activeSlots.length === 0 ? (
                <EmptyState
                  icon={<Clock className="h-5 w-5" />}
                  title="No slots available on this date"
                  description="Pick another date above to reschedule."
                />
              ) : (
                <TimeSlotPicker
                  label={`Open slots on ${formatIstCalendarHeading(activeDay.date)} (IST)`}
                  selectedId={selectedSlotStart}
                  onSelect={(slotStart) => {
                    setSelectedSlotStart(slotStart);
                    setModalError(null);
                  }}
                  slots={activeSlots.map((s) => ({
                    id: s.slotStart,
                    label: formatIstTimeOnly(s.slotStart),
                    available: true,
                  }))}
                />
              )}
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
