import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, ArrowLeft, CalendarCheck, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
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
  SkeletonCard,
  Textarea,
  TimeSlotPicker,
  getErrorMessage,
  useToast,
} from '../../components/ui';
import { doctorsApi, patientApi } from '../../lib/api/endpoints';
import { ApiClientError, AppointmentMode } from '../../lib/api/types';
import {
  formatIstCalendarHeading,
  formatIstSlotRange,
  formatIstTimeOnly,
  getTodayIstDateStr,
} from '../../lib/formatDate';
import { cn } from '../../lib/cn';

const bookSchema = z.object({
  mode: z.enum(['video', 'in_clinic']),
  reason: z.string().trim().min(3, 'Briefly describe the reason for your consultation').max(500),
});

export function DoctorBookingPage() {
  const { doctorId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { pushToast } = useToast();

  const [startDate, setStartDate] = useState(getTodayIstDateStr());
  const [selectedDayIdx, setSelectedDayIdx] = useState(0);
  const [selectedSlotStart, setSelectedSlotStart] = useState<string | null>(null);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const doctorQuery = useQuery({
    queryKey: ['doctor', doctorId],
    queryFn: () => doctorsApi.getById(doctorId),
    enabled: Boolean(doctorId),
  });

  const slotsQuery = useQuery({
    queryKey: ['doctor-slots', doctorId, startDate],
    queryFn: () => doctorsApi.getSlots(doctorId, { date: startDate, days: 7 }),
    enabled: Boolean(doctorId),
  });

  useEffect(() => {
    setSelectedDayIdx(0);
    setSelectedSlotStart(null);
  }, [startDate]);

  useEffect(() => {
    const daysList = slotsQuery.data?.days;
    if (!daysList || daysList.length === 0) return;
    if ((daysList[selectedDayIdx]?.slots.length ?? 0) === 0) {
      const firstOpenIdx = daysList.findIndex((d) => d.slots.length > 0);
      if (firstOpenIdx !== -1 && firstOpenIdx !== selectedDayIdx) {
        setSelectedDayIdx(firstOpenIdx);
      }
    }
  }, [slotsQuery.data, selectedDayIdx]);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof bookSchema>>({
    resolver: zodResolver(bookSchema),
    defaultValues: { mode: 'video', reason: '' },
  });

  const days = slotsQuery.data?.days ?? [];
  const activeDay = days[selectedDayIdx] ?? days[0];
  const activeDaySlots = activeDay?.slots ?? [];
  const chosenSlot =
    activeDaySlots.find((s) => s.slotStart === selectedSlotStart) ?? null;

  const bookMutation = useMutation({
    mutationFn: (payload: {
      doctorId: string;
      slotStart: string;
      slotEnd: string;
      mode: AppointmentMode;
      reason: string;
      idempotencyKey: string;
    }) => patientApi.bookAppointment(payload),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['appointments'] });
      void queryClient.invalidateQueries({ queryKey: ['doctor-slots', doctorId] });
      pushToast({
        tone: 'success',
        title: 'Appointment confirmed',
        description: formatIstSlotRange(res.appointment.slotStart, res.appointment.slotEnd),
      });
      navigate(`/patient/appointments/${res.appointment.id}`);
    },
    onError: (err) => {
      if (err instanceof ApiClientError && err.status === 409) {
        setSelectedSlotStart(null);
        setIdempotencyKey(crypto.randomUUID());
        setBookingError(
          'That slot was just booked by someone else. Open slots have been refreshed—please pick another time.',
        );
        void slotsQuery.refetch();
        pushToast({
          tone: 'warning',
          title: 'Slot no longer available',
          description: 'Open times were refreshed.',
        });
        return;
      }
      setIdempotencyKey(crypto.randomUUID());
      setBookingError(getErrorMessage(err));
    },
  });

  const onSubmit = (values: z.infer<typeof bookSchema>) => {
    setBookingError(null);
    if (!chosenSlot) {
      setBookingError('Select an available consultation time slot first.');
      return;
    }
    bookMutation.mutate({
      doctorId,
      slotStart: chosenSlot.slotStart,
      slotEnd: chosenSlot.slotEnd,
      mode: values.mode,
      reason: values.reason,
      idempotencyKey,
    });
  };

  if (doctorQuery.isLoading) {
    return (
      <div className="space-y-4">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  if (doctorQuery.isError) {
    return (
      <QueryErrorState
        title="Unable to load doctor profile"
        error={doctorQuery.error}
        onRetry={() => void doctorQuery.refetch()}
      />
    );
  }

  const doctor = doctorQuery.data?.doctor;
  if (!doctor) return null;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <Link
          to="/patient/doctors"
          className="inline-flex items-center gap-1.5 text-body-sm font-medium text-ink-secondary hover:text-ink-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Find a Doctor
        </Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Left: Doctor Profile */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <div className="flex items-start justify-between gap-3">
              <div>
                <CardTitle>{doctor.fullName}</CardTitle>
                <CardDescription>
                  {doctor.specialty} • {doctor.qualifications}
                </CardDescription>
              </div>
              {doctor.isVerified && (
                <Badge tone="pine">
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  Verified
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4 text-body-sm">
            {doctor.bio && <p className="text-ink-secondary">{doctor.bio}</p>}
            <dl className="grid grid-cols-2 gap-3 rounded-control border border-border-hairline bg-subtle/50 p-3.5">
              <div>
                <dt className="text-caption text-ink-secondary">Experience</dt>
                <dd className="font-medium text-ink-primary">{doctor.experienceYears} years</dd>
              </div>
              <div>
                <dt className="text-caption text-ink-secondary">Consultation Fee</dt>
                <dd className="font-mono font-semibold text-ink-primary tabular-nums">
                  &#8377;{doctor.consultationFeeInr}
                </dd>
              </div>
              {doctor.licenseNumber && (
                <div className="col-span-2">
                  <dt className="text-caption text-ink-secondary">Medical Registration ID</dt>
                  <dd className="font-mono text-caption font-medium text-ink-primary">
                    {doctor.licenseNumber}
                  </dd>
                </div>
              )}
              <div className="col-span-2">
                <dt className="text-caption text-ink-secondary">Languages</dt>
                <dd className="mt-1 flex flex-wrap gap-1.5">
                  {doctor.languages.map((lang) => (
                    <Badge key={lang} tone="neutral">
                      {lang}
                    </Badge>
                  ))}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        {/* Right: Slot Picker & Booking Form */}
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Choose an IST appointment slot</CardTitle>
            <CardDescription>
              Times shown in Asia/Kolkata (IST). Minimum 30-minute lead time applies.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {user && !user.emailVerified && (
              <div
                role="status"
                className="rounded-control border border-status-warning/30 bg-status-warning-bg p-3.5 text-body-sm text-status-warning flex flex-wrap items-center justify-between gap-2"
              >
                <span>Verify your email before booking an appointment.</span>
                <Link to="/verify-email" className="font-semibold underline">
                  Verify email
                </Link>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2 items-end">
              <DatePicker
                label="Starting date (IST)"
                value={startDate}
                min={getTodayIstDateStr()}
                onChange={(d) => d && setStartDate(d)}
                loading={slotsQuery.isFetching}
              />
            </div>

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
                <div className="space-y-2">
                  <span className="text-caption font-medium text-ink-secondary">
                    Select day (IST calendar)
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {days.map((d, idx) => {
                      const isActive = idx === selectedDayIdx;
                      return (
                        <button
                          key={d.date}
                          type="button"
                          onClick={() => {
                            setSelectedDayIdx(idx);
                            setSelectedSlotStart(null);
                          }}
                          className={cn(
                            'hc-press rounded-control border px-3 py-1.5 text-caption font-medium',
                            isActive
                              ? 'border-action bg-action-tint text-action'
                              : 'border-border-hairline bg-surface text-ink-secondary hover:bg-subtle',
                          )}
                        >
                          <span>{formatIstCalendarHeading(d.date)}</span>
                          <span className="ml-1.5 font-mono text-caption">
                            ({d.slots.length})
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {activeDaySlots.length === 0 ? (
                  <EmptyState
                    icon={<CalendarCheck className="h-5 w-5" />}
                    title="No open slots on this date"
                    description="Try selecting another day in the 7-day strip or pick a later date."
                  />
                ) : (
                  <TimeSlotPicker
                    label={`Open slots for ${formatIstCalendarHeading(activeDay.date)} (IST)`}
                    selectedId={selectedSlotStart}
                    onSelect={(slotStart) => {
                      setSelectedSlotStart(slotStart);
                      setBookingError(null);
                    }}
                    slots={activeDaySlots.map((s) => ({
                      id: s.slotStart,
                      label: formatIstTimeOnly(s.slotStart),
                      available: true,
                    }))}
                  />
                )}
              </>
            )}

            <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4 border-t border-border-hairline pt-4">
              {bookingError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-control border border-status-danger/30 bg-status-danger-bg px-3.5 py-2.5 text-body-sm text-status-danger"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{bookingError}</span>
                </div>
              )}

              {chosenSlot && (
                <div className="rounded-control border border-action/30 bg-action-tint/50 px-3.5 py-2 text-body-sm text-ink-primary">
                  Selected slot:{' '}
                  <span className="font-mono font-semibold">
                    {formatIstSlotRange(chosenSlot.slotStart, chosenSlot.slotEnd)}
                  </span>
                </div>
              )}

              <Select
                label="Consultation mode"
                options={[
                  { value: 'video', label: 'Video consultation' },
                  { value: 'in_clinic', label: 'In-clinic visit' },
                ]}
                error={errors.mode?.message}
                {...register('mode')}
              />

              <Textarea
                label="Reason for visit"
                placeholder="Describe symptoms, follow-up topic, or questions for the doctor"
                required
                error={errors.reason?.message}
                {...register('reason')}
              />

              <Button
                type="submit"
                variant="primary"
                className="w-full"
                loading={bookMutation.isPending}
                disabled={Boolean(user && !user.emailVerified)}
              >
                Confirm appointment booking
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
