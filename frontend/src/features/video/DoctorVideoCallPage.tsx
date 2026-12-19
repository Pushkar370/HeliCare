import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Lock,
  PhoneOff,
  Play,
  RefreshCw,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Modal,
  QueryErrorState,
  SkeletonCard,
  Textarea,
  getErrorMessage,
  useToast,
} from '../../components/ui';
import { doctorApi, videoApi } from '../../lib/api/endpoints';
import { ApiClientError, VideoJoinResponse } from '../../lib/api/types';
import { formatFriendlyDate, formatIstSlotRange } from '../../lib/formatDate';
import { useMediaDevices } from './useMediaDevices';
import { VideoCallStage } from './VideoCallStage';

const quickNoteSchema = z.object({
  title: z.string().trim().min(2, 'Title is required').max(160),
  diagnosis: z.string().trim().max(500).optional(),
  bp: z.string().trim().max(30).optional(),
  hr: z.string().trim().max(20).optional(),
  clinicalNotes: z.string().trim().min(2, 'Clinical note is required').max(4000),
});

type QuickNoteValues = z.infer<typeof quickNoteSchema>;

export function DoctorVideoCallPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [joinInfo, setJoinInfo] = useState<VideoJoinResponse | null>(null);
  const [joinError, setJoinError] = useState<{ code: string; message: string } | null>(null);
  const [endVisitOpen, setEndVisitOpen] = useState(false);
  const autoJoinedRef = useRef(false);

  // Only run local preview capture for the fake/local provider; let LiveKit/Daily own hardware directly once joined
  const media = useMediaDevices(joinInfo?.provider === 'fake');

  const aptQuery = useQuery({
    queryKey: ['doctor', 'appointment', id],
    queryFn: () => doctorApi.getAppointment(id),
    enabled: Boolean(id),
  });

  const apt = aptQuery.data?.appointment;
  const clinicalAllowed = Boolean(
    apt && ['confirmed', 'in_progress', 'completed'].includes(apt.status),
  );

  const summaryQuery = useQuery({
    queryKey: ['doctor', 'patient-summary', apt?.patientId],
    queryFn: () => doctorApi.getPatientSummary(apt!.patientId),
    enabled: Boolean(apt?.patientId && clinicalAllowed),
  });

  const statusQuery = useQuery({
    queryKey: ['video', 'status', id],
    queryFn: () => videoApi.status(id),
    enabled: Boolean(id),
    refetchInterval: joinInfo ? 2000 : false,
  });

  const joinMutation = useMutation({
    mutationFn: () => videoApi.join(id),
    onSuccess: (res) => {
      setJoinError(null);
      setJoinInfo(res);
    },
    onError: (err) => {
      if (err instanceof ApiClientError) {
        setJoinError({ code: err.code, message: err.message });
      } else {
        setJoinError({ code: 'UNKNOWN', message: getErrorMessage(err) });
      }
    },
  });

  useEffect(() => {
    if (!id || !apt || apt.mode !== 'video') return;
    if (autoJoinedRef.current) return;
    if (['booked', 'confirmed', 'in_progress'].includes(apt.status) && !joinInfo && !joinMutation.isPending && !joinError) {
      autoJoinedRef.current = true;
      joinMutation.mutate();
    }
  }, [id, apt, joinInfo, joinMutation, joinError]);

  const statusMutation = useMutation({
    mutationFn: (status: 'in_progress' | 'completed') =>
      doctorApi.updateAppointmentStatus(id, { status }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'appointment', id] });
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'appointments'] });
      void queryClient.invalidateQueries({ queryKey: ['video', 'status', id] });
      pushToast({
        tone: 'success',
        title:
          res.appointment.status === 'in_progress'
            ? 'Consultation started — patient admitted'
            : 'Visit ended and marked completed',
      });
    },
    onError: (err) => {
      pushToast({
        tone: 'error',
        title: 'Status update failed',
        description: getErrorMessage(err),
      });
    },
  });

  const noteForm = useForm<QuickNoteValues>({
    resolver: zodResolver(quickNoteSchema),
    defaultValues: {
      title: 'Video Consultation Note',
      diagnosis: '',
      bp: '',
      hr: '',
      clinicalNotes: '',
    },
  });

  const saveNoteMutation = useMutation({
    mutationFn: (vals: QuickNoteValues) => {
      const vitals: Record<string, unknown> = {};
      if (vals.bp) vitals.bp = vals.bp;
      if (vals.hr) vitals.hr = Number(vals.hr) || vals.hr;
      return doctorApi.createRecord({
        appointmentId: id,
        recordType: 'consultation_note',
        title: vals.title,
        diagnosis: vals.diagnosis || undefined,
        vitals: Object.keys(vitals).length > 0 ? vitals : undefined,
        clinicalNotes: vals.clinicalNotes,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'patient-records', apt?.patientId] });
      noteForm.reset({
        title: 'Video Consultation Note',
        diagnosis: '',
        bp: '',
        hr: '',
        clinicalNotes: '',
      });
      pushToast({ tone: 'success', title: 'Quick clinical note saved' });
    },
    onError: (err) => {
      pushToast({
        tone: 'error',
        title: 'Could not save clinical note',
        description: getErrorMessage(err),
      });
    },
  });

  const handleEndVisitAndComplete = async () => {
    if (apt?.status === 'in_progress') {
      await statusMutation.mutateAsync('completed');
    }
    await videoApi.leave(id).catch(() => {});
    media.stopAll();
    setEndVisitOpen(false);
    navigate(`/doctor/appointments/${id}`);
  };

  const handleLeaveRoomOnly = async () => {
    await videoApi.leave(id).catch(() => {});
    media.stopAll();
    navigate(`/doctor/appointments/${id}`);
  };

  if (aptQuery.isLoading) return <SkeletonCard />;
  if (aptQuery.isError) {
    return (
      <QueryErrorState
        title="Could not load clinician call workspace"
        error={aptQuery.error}
        onRetry={() => void aptQuery.refetch()}
      />
    );
  }
  if (!apt) return null;

  const patientSummary = summaryQuery.data?.patient;
  const patientWaiting = Boolean(statusQuery.data?.patientPresent);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={`/doctor/appointments/${id}`}
          className="inline-flex items-center gap-1.5 text-body-sm font-medium text-ink-secondary hover:text-ink-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Appointment Workbench
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {(statusQuery.data?.doctorLicenseNumber ?? joinInfo?.doctorLicenseNumber) && (
            <Badge tone="pine">
              Reg. {statusQuery.data?.doctorLicenseNumber ?? joinInfo?.doctorLicenseNumber}
            </Badge>
          )}
          <Badge tone="neutral">{formatIstSlotRange(apt.slotStart, apt.slotEnd)}</Badge>
          {apt.status !== 'in_progress' && apt.status !== 'completed' && (
            <Button
              size="sm"
              variant="pine"
              loading={statusMutation.isPending}
              onClick={() => statusMutation.mutate('in_progress')}
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              Start visit &amp; admit patient
            </Button>
          )}
          {apt.status === 'in_progress' && (
            <Button
              size="sm"
              variant="pine"
              onClick={() => setEndVisitOpen(true)}
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              End visit &amp; mark completed
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Left: Clinician Video Call Stage */}
        <div className="min-w-0 lg:col-span-7 space-y-4">
          {joinError ? (
            <Card className="border-status-warning/40 bg-status-warning-bg/40">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5 text-status-warning" aria-hidden="true" />
                  Cannot open video room
                </CardTitle>
                <CardDescription>{joinError.message}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => joinMutation.mutate()}>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Retry join
                </Button>
                <Button size="sm" variant="ghost" onClick={() => navigate(`/doctor/appointments/${id}`)}>
                  Return to workbench
                </Button>
              </CardContent>
            </Card>
          ) : joinInfo ? (
            <VideoCallStage
              appointmentId={id}
              joinInfo={joinInfo}
              media={media}
              peerLabel={apt.patientName ?? 'Patient'}
              selfLabel="You (Clinician)"
              peerPresent={patientWaiting}
              onLeave={() => void handleLeaveRoomOnly()}
              leaveLabel="Leave room"
            />
          ) : (
            <SkeletonCard />
          )}

          {apt.status !== 'in_progress' && apt.status !== 'completed' && (
            <Card className="border-status-warning/50 bg-status-warning-bg/70">
              <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-body-sm font-semibold text-ink-primary">
                    {patientWaiting
                      ? `${apt.patientName ?? 'Patient'} is waiting in the waiting room`
                      : `Visit status: ${apt.status.replace('_', ' ')}`}
                  </p>
                  <p className="text-caption text-ink-secondary">
                    {patientWaiting
                      ? 'Click Start visit to admit the patient into this live video call and unlock charting.'
                      : 'Start the visit to admit the patient when they arrive and unlock charting.'}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="pine"
                  loading={statusMutation.isPending}
                  onClick={() => statusMutation.mutate('in_progress')}
                >
                  Start visit
                </Button>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Right: Patient Summary & Quick Clinical Note Split Panel */}
        <div className="min-w-0 lg:col-span-5 space-y-5">
          {!clinicalAllowed ? (
            <Card className="border-status-warning/40 bg-status-warning-bg/40">
              <CardContent className="p-5 flex items-start gap-3">
                <Lock className="h-5 w-5 text-status-warning shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <h2 className="text-body-md font-semibold text-ink-primary">
                    Patient summary &amp; charting locked
                  </h2>
                  <p className="text-caption text-ink-secondary">
                    Start the visit above to unlock patient summary, medical history, and clinical note entry.
                  </p>
                </div>
              </CardContent>
            </Card>
          ) : (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>{patientSummary?.fullName ?? apt.patientName ?? 'Patient'}</CardTitle>
                  <CardDescription>
                    Visit reason: {apt.reason || 'Telehealth consultation'}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {patientSummary ? (
                    <dl className="grid grid-cols-2 gap-3 text-body-sm">
                      <div>
                        <dt className="text-caption text-ink-secondary">Date of Birth</dt>
                        <dd className="font-mono text-caption text-ink-primary">
                          {formatFriendlyDate(patientSummary.dateOfBirth)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-caption text-ink-secondary">Blood Group</dt>
                        <dd className="font-mono text-caption text-ink-primary">
                          {patientSummary.bloodGroup ?? 'Not recorded'}
                        </dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-caption text-ink-secondary">Contact</dt>
                        <dd className="text-caption text-ink-primary truncate">
                          {patientSummary.email}
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <p className="text-caption text-ink-secondary">Loading patient summary…</p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <ClipboardList className="h-4 w-4 text-brand" aria-hidden="true" />
                    Quick Clinical Note
                  </CardTitle>
                  <CardDescription>
                    Save consultation findings directly to the patient&apos;s chart while on the call.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form
                    onSubmit={noteForm.handleSubmit((vals) => saveNoteMutation.mutate(vals))}
                    noValidate
                    className="space-y-3"
                  >
                    <Input
                      label="Note title"
                      required
                      error={noteForm.formState.errors.title?.message}
                      {...noteForm.register('title')}
                    />
                    <Input
                      label="Diagnosis / impression"
                      placeholder="e.g. Viral pharyngitis"
                      {...noteForm.register('diagnosis')}
                    />
                    <div className="grid grid-cols-2 gap-3">
                      <Input label="BP (mmHg)" placeholder="120/78" {...noteForm.register('bp')} />
                      <Input label="Heart rate" placeholder="74" {...noteForm.register('hr')} />
                    </div>
                    <Textarea
                      label="Clinical notes"
                      rows={4}
                      required
                      placeholder="Key symptoms, assessment, and advice discussed during the call…"
                      error={noteForm.formState.errors.clinicalNotes?.message}
                      {...noteForm.register('clinicalNotes')}
                    />
                    <div className="flex flex-wrap justify-between gap-2 pt-1">
                      <Link to={`/doctor/appointments/${id}`}>
                        <Button type="button" size="sm" variant="secondary">
                          Full workbench &amp; Rx
                        </Button>
                      </Link>
                      <Button type="submit" size="sm" variant="pine" loading={saveNoteMutation.isPending}>
                        Save note
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            </>
          )}
        </div>
      </div>

      {/* End Visit & Mark Completed Confirmation Modal */}
      <Modal
        open={endVisitOpen}
        onClose={() => setEndVisitOpen(false)}
        title="End visit and mark completed?"
        description="Closes the video session for both participants and finalizes this consultation in the clinical queue."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEndVisitOpen(false)}>
              Stay in call
            </Button>
            <Button
              variant="pine"
              loading={statusMutation.isPending}
              onClick={() => void handleEndVisitAndComplete()}
            >
              <PhoneOff className="h-4 w-4" aria-hidden="true" />
              Confirm end &amp; complete
            </Button>
          </div>
        }
      >
        <p className="text-body-sm text-ink-secondary">
          You can still issue prescriptions and open the printable prescription sheet from the appointment workbench afterward.
        </p>
      </Modal>
    </div>
  );
}
