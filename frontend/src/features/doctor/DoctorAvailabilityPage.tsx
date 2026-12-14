import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Calendar, Clock, Plus, Trash2 } from 'lucide-react';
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
  Input,
  Modal,
  QueryErrorState,
  Select,
  SkeletonCard,
  TimeSlotPicker,
  getErrorMessage,
  useToast,
} from '../../components/ui';
import { doctorApi, doctorsApi } from '../../lib/api/endpoints';
import { AvailabilityRule } from '../../lib/api/types';
import {
  formatIstCalendarHeading,
  formatIstDateTime,
  formatIstTimeOnly,
  getTodayIstDateStr,
} from '../../lib/formatDate';
import { cn } from '../../lib/cn';

const DAYS_OF_WEEK = [
  { value: '0', label: 'Sunday' },
  { value: '1', label: 'Monday' },
  { value: '2', label: 'Tuesday' },
  { value: '3', label: 'Wednesday' },
  { value: '4', label: 'Thursday' },
  { value: '5', label: 'Friday' },
  { value: '6', label: 'Saturday' },
];

const timeOffSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'HH:MM'),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, 'HH:MM'),
  reason: z.string().trim().max(250).optional(),
});

export function DoctorAvailabilityPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [rules, setRules] = useState<AvailabilityRule[]>([]);
  const [previewDate, setPreviewDate] = useState(getTodayIstDateStr());
  const [previewDayIdx, setPreviewDayIdx] = useState(0);
  const [deleteOffId, setDeleteOffId] = useState<string | null>(null);

  const availQuery = useQuery({
    queryKey: ['doctor', 'availability'],
    queryFn: () => doctorApi.getAvailability(),
  });

  useEffect(() => {
    if (availQuery.data?.rules) {
      setRules(
        availQuery.data.rules.map((r) => ({
          dayOfWeek: r.dayOfWeek,
          startTime: r.startTime.slice(0, 5),
          endTime: r.endTime.slice(0, 5),
          slotDurationMin: r.slotDurationMin,
          isActive: r.isActive ?? true,
        })),
      );
    }
  }, [availQuery.data]);

  const previewSlotsQuery = useQuery({
    queryKey: ['doctor', 'slots-preview', user?.id, previewDate],
    queryFn: () => doctorsApi.getSlots(user!.id, { date: previewDate, days: 7 }),
    enabled: Boolean(user?.id),
  });

  const saveRulesMutation = useMutation({
    mutationFn: () => doctorApi.replaceAvailability(rules),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'availability'] });
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'slots-preview'] });
      pushToast({ tone: 'success', title: 'Weekly schedule updated' });
    },
    onError: (err) => {
      pushToast({
        tone: 'error',
        title: 'Could not save schedule',
        description: getErrorMessage(err),
      });
    },
  });

  const timeOffForm = useForm<z.infer<typeof timeOffSchema>>({
    resolver: zodResolver(timeOffSchema),
    defaultValues: {
      date: getTodayIstDateStr(),
      startTime: '13:00',
      endTime: '14:00',
      reason: '',
    },
  });

  const addTimeOffMutation = useMutation({
    mutationFn: (vals: z.infer<typeof timeOffSchema>) =>
      doctorApi.addTimeOff({
        startAt: new Date(`${vals.date}T${vals.startTime}:00+05:30`).toISOString(),
        endAt: new Date(`${vals.date}T${vals.endTime}:00+05:30`).toISOString(),
        reason: vals.reason || undefined,
      }),
    onSuccess: () => {
      timeOffForm.reset({
        date: getTodayIstDateStr(),
        startTime: '13:00',
        endTime: '14:00',
        reason: '',
      });
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'availability'] });
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'slots-preview'] });
      pushToast({ tone: 'success', title: 'Time-off exception added' });
    },
    onError: (err) => {
      pushToast({ tone: 'error', title: 'Failed to add time-off', description: getErrorMessage(err) });
    },
  });

  const deleteTimeOffMutation = useMutation({
    mutationFn: (id: string) => doctorApi.deleteTimeOff(id),
    onSuccess: () => {
      setDeleteOffId(null);
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'availability'] });
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'slots-preview'] });
      pushToast({ tone: 'info', title: 'Time-off entry removed' });
    },
    onError: (err) => {
      pushToast({ tone: 'error', title: 'Could not delete time-off', description: getErrorMessage(err) });
    },
  });

  const previewDays = previewSlotsQuery.data?.days ?? [];
  const activePreviewDay = previewDays[previewDayIdx] ?? previewDays[0];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-caption font-medium text-brand">Schedule Rules</p>
        <h1 className="text-display-section font-semibold text-ink-primary">
          Availability &amp; Time-Off
        </h1>
        <p className="mt-1 text-body-sm text-ink-secondary">
          Configure weekly recurring IST clinic windows and block breaks or holidays.
        </p>
      </div>

      {availQuery.isLoading ? (
        <SkeletonCard />
      ) : availQuery.isError ? (
        <QueryErrorState
          title="Could not load availability"
          error={availQuery.error}
          onRetry={() => void availQuery.refetch()}
        />
      ) : (
        <div className="grid gap-6 xl:grid-cols-12 items-start">
          {/* Left: Recurring Schedule & Time-Off */}
          <div className="xl:col-span-7 space-y-6">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle>Weekly Recurring Rules (IST)</CardTitle>
                  <CardDescription>Rules on the same day must not overlap.</CardDescription>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setRules((prev) => [
                      ...prev,
                      { dayOfWeek: 1, startTime: '09:00', endTime: '13:00', slotDurationMin: 30, isActive: true },
                    ])
                  }
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add rule
                </Button>
              </CardHeader>
              <CardContent className="space-y-3">
                {rules.length === 0 ? (
                  <EmptyState
                    icon={<Clock className="h-5 w-5" />}
                    title="No recurring availability rules"
                    description="Add at least one clinic window so patients can book slots."
                  />
                ) : (
                  rules.map((r, idx) => (
                    <div
                      key={idx}
                      className="grid gap-3 grid-cols-1 sm:grid-cols-2 md:grid-cols-[minmax(0,1.2fr)_minmax(124px,1fr)_minmax(124px,1fr)_minmax(0,0.9fr)_auto] items-end rounded-control border border-border-hairline bg-subtle/40 p-3.5"
                    >
                      <div>
                        <Select
                          label="Day"
                          options={DAYS_OF_WEEK}
                          value={String(r.dayOfWeek)}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setRules((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, dayOfWeek: v } : row)),
                            );
                          }}
                        />
                      </div>
                      <div>
                        <Input
                          label="Start"
                          type="time"
                          value={r.startTime}
                          onChange={(e) => {
                            const v = e.target.value;
                            setRules((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, startTime: v } : row)),
                            );
                          }}
                        />
                      </div>
                      <div>
                        <Input
                          label="End"
                          type="time"
                          value={r.endTime}
                          onChange={(e) => {
                            const v = e.target.value;
                            setRules((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, endTime: v } : row)),
                            );
                          }}
                        />
                      </div>
                      <div>
                        <Select
                          label="Duration"
                          options={[
                            { value: '15', label: '15 min' },
                            { value: '20', label: '20 min' },
                            { value: '30', label: '30 min' },
                            { value: '45', label: '45 min' },
                            { value: '60', label: '60 min' },
                          ]}
                          value={String(r.slotDurationMin)}
                          onChange={(e) => {
                            const v = Number(e.target.value) as AvailabilityRule['slotDurationMin'];
                            setRules((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, slotDurationMin: v } : row)),
                            );
                          }}
                        />
                      </div>
                      <div className="flex justify-end">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Remove rule ${idx + 1}`}
                          onClick={() => setRules((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 className="h-4 w-4 text-status-danger" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}

                <div className="flex justify-end pt-2">
                  <Button
                    variant="pine"
                    loading={saveRulesMutation.isPending}
                    onClick={() => saveRulesMutation.mutate()}
                  >
                    Save weekly schedule
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Time-off Exceptions */}
            <Card>
              <CardHeader>
                <CardTitle>Time-Off Exceptions</CardTitle>
                <CardDescription>Block specific IST dates/hours from patient booking.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <form
                  onSubmit={timeOffForm.handleSubmit((vals) => addTimeOffMutation.mutate(vals))}
                  noValidate
                  className="grid gap-3 sm:grid-cols-12 items-end rounded-control border border-border-hairline bg-subtle/40 p-4"
                >
                  <div className="sm:col-span-4">
                    <Input
                      label="Date (IST)"
                      type="date"
                      required
                      error={timeOffForm.formState.errors.date?.message}
                      {...timeOffForm.register('date')}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <Input
                      label="From"
                      type="time"
                      required
                      {...timeOffForm.register('startTime')}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <Input
                      label="To"
                      type="time"
                      required
                      {...timeOffForm.register('endTime')}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Button
                      type="submit"
                      variant="secondary"
                      className="w-full"
                      loading={addTimeOffMutation.isPending}
                    >
                      Block
                    </Button>
                  </div>
                  <div className="sm:col-span-12">
                    <Input
                      label="Reason (optional)"
                      placeholder="e.g. Hospital rounds / Personal leave"
                      {...timeOffForm.register('reason')}
                    />
                  </div>
                </form>

                {(availQuery.data?.timeOff.length ?? 0) === 0 ? (
                  <p className="text-body-sm text-ink-secondary">No upcoming time-off blocks.</p>
                ) : (
                  <div className="divide-y divide-border-hairline rounded-card border border-border-hairline">
                    {availQuery.data?.timeOff.map((off) => (
                      <div key={off.id} className="flex items-center justify-between gap-3 p-3.5">
                        <div className="space-y-0.5 text-body-sm">
                          <p className="font-mono text-caption font-medium text-ink-primary">
                            {formatIstDateTime(off.startAt)} → {formatIstTimeOnly(off.endAt)}
                          </p>
                          {off.reason && <p className="text-caption text-ink-secondary">{off.reason}</p>}
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setDeleteOffId(off.id)}
                          aria-label="Remove time-off block"
                        >
                          <Trash2 className="h-4 w-4 text-status-danger" aria-hidden="true" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Right: Live Computed Slots Preview */}
          <Card className="xl:col-span-5">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Resulting Slot Preview</CardTitle>
                <Badge tone="pine">Live IST compute</Badge>
              </div>
              <CardDescription>
                Shows patient-visible open slots after removing bookings, time-off, and 30m lead time.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <DatePicker
                label="Preview starting from (IST)"
                value={previewDate}
                min={getTodayIstDateStr()}
                onChange={(d) => {
                  if (d) {
                    setPreviewDate(d);
                    setPreviewDayIdx(0);
                  }
                }}
                loading={previewSlotsQuery.isFetching}
              />

              {previewSlotsQuery.isLoading ? (
                <SkeletonCard />
              ) : previewSlotsQuery.isError ? (
                <QueryErrorState
                  title="Slot preview unavailable"
                  error={previewSlotsQuery.error}
                  onRetry={() => void previewSlotsQuery.refetch()}
                />
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {previewDays.map((d, idx) => (
                      <button
                        key={d.date}
                        type="button"
                        onClick={() => setPreviewDayIdx(idx)}
                        className={cn(
                          'hc-press rounded-control border px-2.5 py-1 text-caption font-medium',
                          idx === previewDayIdx
                            ? 'border-brand bg-brand-tint text-brand'
                            : 'border-border-hairline bg-surface text-ink-secondary hover:bg-subtle',
                        )}
                      >
                        {formatIstCalendarHeading(d.date)} ({d.slots.length})
                      </button>
                    ))}
                  </div>

                  {!activePreviewDay || activePreviewDay.slots.length === 0 ? (
                    <EmptyState
                      icon={<Calendar className="h-5 w-5" />}
                      title="No open slots on this day"
                      description="Select another day above or adjust your recurring weekly rules."
                    />
                  ) : (
                    <TimeSlotPicker
                      label={`Open slots on ${formatIstCalendarHeading(activePreviewDay.date)}`}
                      selectedId={null}
                      onSelect={() => {}}
                      slots={activePreviewDay.slots.map((s) => ({
                        id: s.slotStart,
                        label: formatIstTimeOnly(s.slotStart),
                        available: true,
                      }))}
                    />
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <Modal
        open={Boolean(deleteOffId)}
        onClose={() => setDeleteOffId(null)}
        title="Remove time-off block?"
        description="Slots during this window will become bookable again if covered by your weekly rules."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleteOffId(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={deleteTimeOffMutation.isPending}
              onClick={() => deleteOffId && deleteTimeOffMutation.mutate(deleteOffId)}
            >
              Remove block
            </Button>
          </div>
        }
      >
        <p className="text-body-sm text-ink-secondary">Are you sure you want to remove this exception?</p>
      </Modal>
    </div>
  );
}
