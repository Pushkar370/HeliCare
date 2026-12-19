import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Mic,
  MicOff,
  RefreshCw,
  ShieldCheck,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  QueryErrorState,
  SkeletonCard,
  getErrorMessage,
  useToast,
} from '../../components/ui';
import { patientApi, privacyApi, videoApi } from '../../lib/api/endpoints';
import { ApiClientError, VideoJoinResponse } from '../../lib/api/types';
import { formatIstShortDateTime, formatIstSlotRange } from '../../lib/formatDate';
import { playSpeakerTestTone, useMediaDevices } from './useMediaDevices';
import { VideoCallStage } from './VideoCallStage';

type PatientCallStage = 'device_check' | 'waiting_room' | 'in_call' | 'post_call';

export function PatientVideoCallPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const promotingRef = useRef(false);

  const [stage, setStage] = useState<PatientCallStage>('device_check');
  const [joinInfo, setJoinInfo] = useState<VideoJoinResponse | null>(null);
  const [joinError, setJoinError] = useState<{ code: string; message: string } | null>(null);
  const [speakerTested, setSpeakerTested] = useState(false);

  const media = useMediaDevices(
    stage === 'device_check' ||
      stage === 'waiting_room' ||
      (stage === 'in_call' && (!joinInfo || joinInfo.provider === 'fake')),
  );

  const aptQuery = useQuery({
    queryKey: ['appointment', id],
    queryFn: () => patientApi.getAppointment(id),
    enabled: Boolean(id),
  });

  const statusQuery = useQuery({
    queryKey: ['video', 'status', id],
    queryFn: () => videoApi.status(id),
    enabled: Boolean(id),
    refetchInterval: stage === 'waiting_room' || stage === 'in_call' ? 1500 : false,
    refetchOnWindowFocus: true,
  });

  const consentsQuery = useQuery({
    queryKey: ['patient', 'consents'],
    queryFn: () => privacyApi.getConsents(),
  });

  const grantVideoConsentMutation = useMutation({
    mutationFn: () => privacyApi.grantConsent('video_consultation', 'v1.0'),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['patient', 'consents'] });
      setJoinError(null);
      pushToast({ tone: 'success', title: 'Video consultation consent recorded' });
    },
    onError: (err) => {
      pushToast({
        tone: 'error',
        title: 'Could not save video consent',
        description: getErrorMessage(err),
      });
    },
  });

  useEffect(() => {
    if (previewVideoRef.current && media.stream) {
      previewVideoRef.current.srcObject = media.stream;
    }
  }, [media.stream, media.videoEnabled, stage]);

  const joinMutation = useMutation({
    mutationFn: () => videoApi.join(id),
    onSuccess: (res) => {
      setJoinError(null);
      setJoinInfo(res);
      if (res.waitingRoomRequired) {
        setStage('waiting_room');
      } else {
        setStage('in_call');
      }
    },
    onError: (err) => {
      if (err instanceof ApiClientError) {
        setJoinError({ code: err.code, message: err.message });
      } else {
        setJoinError({ code: 'UNKNOWN', message: getErrorMessage(err) });
      }
    },
  });

  // Automatically promote patient from Waiting Room to In-Call once doctor starts visit
  useEffect(() => {
    if (stage !== 'waiting_room') return;
    const s = statusQuery.data;
    if (!s) return;
    if (s.appointmentStatus === 'in_progress') {
      if (promotingRef.current) return;
      promotingRef.current = true;
      void videoApi
        .join(id)
        .then((res) => {
          setJoinInfo(res);
          setStage('in_call');
          pushToast({
            tone: 'success',
            title: 'Consultation started',
            description: 'Your doctor is ready. Connected to video room.',
          });
        })
        .catch(() => {
          promotingRef.current = false;
        });
    } else if (['completed', 'cancelled', 'no_show'].includes(s.appointmentStatus)) {
      media.stopAll();
      setStage('post_call');
    }
  }, [stage, statusQuery.data, id, media, pushToast]);

  // Automatically end patient call screen when doctor marks appointment completed
  useEffect(() => {
    if (stage !== 'in_call') return;
    const s = statusQuery.data;
    if (s && ['completed', 'cancelled', 'no_show'].includes(s.appointmentStatus)) {
      void videoApi.leave(id).catch(() => {});
      media.stopAll();
      setStage('post_call');
      pushToast({
        tone: 'info',
        title: 'Consultation completed',
        description: 'Your clinician has ended the visit.',
      });
    }
  }, [stage, statusQuery.data, id, media, pushToast]);

  // Keep presence alive while in waiting room
  useEffect(() => {
    if (stage !== 'waiting_room' || !id) return;
    const hb = setInterval(() => {
      void videoApi.heartbeat(id).catch(() => {});
    }, 15_000);
    return () => clearInterval(hb);
  }, [stage, id]);

  const handleLeave = async () => {
    await videoApi.leave(id).catch(() => {});
    media.stopAll();
    setStage('post_call');
  };

  if (aptQuery.isLoading) return <SkeletonCard />;
  if (aptQuery.isError) {
    return (
      <QueryErrorState
        title="Could not load consultation details"
        error={aptQuery.error}
        onRetry={() => void aptQuery.refetch()}
      />
    );
  }

  const apt = aptQuery.data?.appointment;
  if (!apt) return null;

  const roomStatus = statusQuery.data;
  const terminalOrInvalid =
    apt.mode !== 'video' || ['completed', 'cancelled', 'no_show'].includes(apt.status);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={`/patient/appointments/${id}`}
          className="inline-flex items-center gap-1.5 text-body-sm font-medium text-ink-secondary hover:text-ink-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Appointment
        </Link>
        <Badge tone="neutral">
          {formatIstSlotRange(apt.slotStart, apt.slotEnd)}
        </Badge>
      </div>

      {/* Unsupported browser */}
      {media.status === 'unsupported' && stage !== 'post_call' && (
        <Card className="border-status-danger/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-status-danger">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              Browser unsupported for video consultations
            </CardTitle>
            <CardDescription>{media.errorDetail}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => navigate(`/patient/appointments/${id}`)}>
              Return to appointment details
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Join window closed / not yet open / invalid status */}
      {(joinError || (terminalOrInvalid && stage === 'device_check')) && (
        <Card className="border-status-warning/40 bg-status-warning-bg/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-ink-primary">
              <Clock className="h-5 w-5 text-status-warning" aria-hidden="true" />
              {joinError?.code === 'JOIN_WINDOW_NOT_OPEN'
                ? 'Join window is not open yet'
                : joinError?.code === 'JOIN_WINDOW_CLOSED'
                  ? 'Join window has closed'
                  : 'Video consultation unavailable'}
            </CardTitle>
            <CardDescription>
              {joinError?.message ??
                (apt.mode !== 'video'
                  ? 'This visit is an in-clinic appointment.'
                  : `Appointment status is currently '${apt.status.replace('_', ' ')}'.`)}
            </CardDescription>
          </CardHeader>
          {roomStatus && (
            <CardContent className="space-y-3 text-body-sm text-ink-secondary">
              <p>
                Telehealth room window:{' '}
                <span className="font-mono text-ink-primary">
                  {formatIstShortDateTime(roomStatus.joinOpensAt)}
                </span>{' '}
                to{' '}
                <span className="font-mono text-ink-primary">
                  {formatIstShortDateTime(roomStatus.joinClosesAt)}
                </span>
              </p>
              <div className="flex flex-wrap gap-2">
                {joinError && !terminalOrInvalid && (
                  <Button
                    variant="secondary"
                    loading={joinMutation.isPending}
                    onClick={() => {
                      setJoinError(null);
                      joinMutation.mutate();
                    }}
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    Retry join
                  </Button>
                )}
                <Button variant="secondary" onClick={() => navigate(`/patient/appointments/${id}`)}>
                  Back to appointment
                </Button>
              </div>
            </CardContent>
          )}
        </Card>
      )}

      {/* Stage 1: Pre-call Device Check */}
      {stage === 'device_check' && !terminalOrInvalid && media.status !== 'unsupported' && (
        <div className="grid gap-6 lg:grid-cols-12 items-start">
          <Card className="lg:col-span-7">
            <CardHeader>
              <CardTitle>Pre-call Device Check</CardTitle>
              <CardDescription>
                Verify your camera, microphone, and speakers before entering the waiting room with{' '}
                {apt.doctorName ?? 'your doctor'}.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="relative aspect-video rounded-control border border-border-hairline bg-ink-primary overflow-hidden flex items-center justify-center">
                {media.stream && media.hasVideoTrack && media.videoEnabled ? (
                  <video
                    ref={previewVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className="h-full w-full object-cover -scale-x-100"
                  />
                ) : (
                  <div className="text-center text-white/80 space-y-2 p-4">
                    <VideoOff className="h-8 w-8 mx-auto text-[#B8C6BF]" aria-hidden="true" />
                    <p className="text-body-sm font-medium">
                      {media.status === 'checking'
                        ? 'Checking camera & microphone…'
                        : media.status === 'no_camera_audio_only'
                          ? 'Audio-only fallback (no camera found)'
                          : media.status === 'permission_denied'
                            ? 'Camera / microphone access blocked'
                            : 'Camera preview off'}
                    </p>
                  </div>
                )}
              </div>

              {(media.status === 'permission_denied' || media.status === 'no_devices') && (
                <div
                  role="alert"
                  className="rounded-control border border-status-danger/30 bg-status-danger-bg p-3.5 text-body-sm text-status-danger space-y-2"
                >
                  <p className="font-semibold">Device access required</p>
                  <p className="text-caption">{media.errorDetail}</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => void media.retryCheck()}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Retry device check
                  </Button>
                </div>
              )}

              {media.status === 'no_camera_audio_only' && (
                <div
                  role="status"
                  className="rounded-control border border-status-warning/30 bg-status-warning-bg p-3.5 text-body-sm text-status-warning"
                >
                  <p className="font-semibold">Audio-only mode active</p>
                  <p className="text-caption">
                    No webcam was found, so your consultation will proceed cleanly with audio only.
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  type="button"
                  size="sm"
                  variant={media.audioEnabled ? 'secondary' : 'danger'}
                  disabled={!media.hasAudioTrack}
                  onClick={media.toggleAudio}
                >
                  {media.audioEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                  {media.audioEnabled ? 'Microphone ready' : 'Microphone muted'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={media.videoEnabled ? 'secondary' : 'ghost'}
                  disabled={!media.hasVideoTrack}
                  onClick={media.toggleVideo}
                >
                  {media.videoEnabled ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
                  {media.videoEnabled ? 'Camera ready' : 'Camera off'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    const ok = await playSpeakerTestTone();
                    setSpeakerTested(ok);
                    pushToast({
                      tone: ok ? 'success' : 'warning',
                      title: ok ? 'Speaker chime played' : 'Could not play audio chime',
                    });
                  }}
                >
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                  {speakerTested ? 'Speaker chime tested' : 'Test speaker'}
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle>{apt.doctorName ?? 'Clinician'}</CardTitle>
              <CardDescription>
                {apt.specialty ?? 'Telehealth Video Consultation'}
                {(roomStatus?.doctorLicenseNumber ?? joinInfo?.doctorLicenseNumber) && (
                  <>
                    {' • '}Reg.{' '}
                    <span className="font-mono">
                      {roomStatus?.doctorLicenseNumber ?? joinInfo?.doctorLicenseNumber}
                    </span>
                  </>
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-control border border-border-hairline bg-subtle/50 p-3.5 text-caption text-ink-secondary space-y-1.5">
                <div className="flex items-center gap-2 font-medium text-ink-primary">
                  <ShieldCheck className="h-4 w-4 text-brand" aria-hidden="true" />
                  <span>This call is not recorded</span>
                </div>
                <p>
                  Video rooms are private and encrypted. Audio/video recording and automated transcription are disabled by default.
                </p>
              </div>

              {consentsQuery.data && !consentsQuery.data.current.video_consultation.granted && (
                <div
                  role="region"
                  aria-label="Telehealth video consultation consent"
                  className="rounded-control border border-status-warning/40 bg-status-warning-bg/50 p-3.5 space-y-2.5 text-caption"
                >
                  <p className="font-semibold text-ink-primary">
                    Telehealth Video Consultation Consent Required
                  </p>
                  <p className="text-ink-secondary">
                    Before joining your first video call, review and accept our{' '}
                    <Link
                      to="/legal/telehealth-consent"
                      target="_blank"
                      className="text-action hover:underline font-medium"
                    >
                      Telemedicine Consent Notice (Template)
                    </Link>
                    .
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="pine"
                    loading={grantVideoConsentMutation.isPending}
                    onClick={() => grantVideoConsentMutation.mutate()}
                  >
                    Grant Telehealth Video Consent
                  </Button>
                </div>
              )}

              {roomStatus && !roomStatus.withinJoinWindow && (
                <p className="text-caption text-status-warning font-medium">
                  Join opens 10 minutes before your slot ({formatIstShortDateTime(roomStatus.joinOpensAt)}).
                </p>
              )}

              <Button
                type="button"
                variant="primary"
                className="w-full"
                loading={joinMutation.isPending}
                disabled={
                  media.status === 'permission_denied' ||
                  media.status === 'no_devices' ||
                  Boolean(consentsQuery.data && !consentsQuery.data.current.video_consultation.granted) ||
                  (roomStatus ? !roomStatus.withinJoinWindow : false)
                }
                onClick={() => joinMutation.mutate()}
              >
                <Video className="h-4 w-4" aria-hidden="true" />
                Enter consultation
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Stage 2: Waiting Room */}
      {stage === 'waiting_room' && joinInfo && (
        <Card className="max-w-2xl mx-auto">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge tone="cobalt">Waiting room</Badge>
              <span className="font-mono text-caption text-ink-secondary">
                {formatIstSlotRange(apt.slotStart, apt.slotEnd)}
              </span>
            </div>
            <CardTitle className="pt-2">
              {roomStatus?.doctorPresent
                ? `${apt.doctorName ?? 'Your doctor'} is in the consultation room`
                : `Waiting for ${apt.doctorName ?? 'your doctor'} to start the visit`}
            </CardTitle>
            <CardDescription>
              {roomStatus?.doctorPresent
                ? 'Connecting automatically as soon as your doctor admits you and starts the visit. '
                : 'Keep this page open. You will enter the live video consultation automatically as soon as your clinician joins and starts the session. '}
              {(roomStatus?.doctorLicenseNumber ?? joinInfo.doctorLicenseNumber) && (
                <span className="font-mono text-ink-primary">
                  Clinician Reg. {roomStatus?.doctorLicenseNumber ?? joinInfo.doctorLicenseNumber}
                </span>
              )}{' '}
              • This call is not recorded.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="relative aspect-video rounded-control border border-border-hairline bg-ink-primary overflow-hidden flex items-center justify-center">
              {media.stream && media.hasVideoTrack && media.videoEnabled ? (
                <video
                  ref={previewVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className="h-full w-full object-cover -scale-x-100"
                />
              ) : (
                <p className="text-body-sm text-white/80">
                  {media.status === 'no_camera_audio_only' ? 'Audio-only ready' : 'Camera paused'}
                </p>
              )}
              <span className="inline-flex items-center gap-2 absolute top-3 left-3 rounded-full bg-black/65 px-3 py-1 text-caption font-medium text-white">
                <span className="hc-wait-pulse inline-block h-2 w-2 rounded-full bg-hero-accent" aria-hidden="true" />
                Checking in • Connected to waiting room
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant={media.audioEnabled ? 'secondary' : 'danger'}
                  disabled={!media.hasAudioTrack}
                  onClick={media.toggleAudio}
                >
                  {media.audioEnabled ? 'Mute mic' : 'Unmute mic'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!media.hasVideoTrack}
                  onClick={media.toggleVideo}
                >
                  {media.videoEnabled ? 'Camera on' : 'Camera off'}
                </Button>
              </div>
              <Button variant="danger" size="sm" onClick={() => void handleLeave()}>
                Leave waiting room
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Stage 3: Live In-Call Screen */}
      {stage === 'in_call' && joinInfo && (
        <VideoCallStage
          appointmentId={id}
          joinInfo={joinInfo}
          media={media}
          peerLabel={apt.doctorName ?? 'Treating Physician'}
          selfLabel="You"
          peerPresent={roomStatus?.doctorPresent ?? joinInfo.peerPresent}
          onLeave={() => void handleLeave()}
          leaveLabel="Leave call"
        />
      )}

      {/* Stage 4: Post-call Screen */}
      {stage === 'post_call' && (
        <Card className="max-w-xl mx-auto">
          <CardHeader>
            <div className="flex items-center gap-2 text-status-success">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              <span className="text-body-sm font-semibold">Consultation session ended</span>
            </div>
            <CardTitle className="pt-1">Call Summary</CardTitle>
            <CardDescription>
              Consultation with {apt.doctorName ?? 'your doctor'} ({formatIstSlotRange(apt.slotStart, apt.slotEnd)}).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-body-sm text-ink-secondary">
              Any prescriptions or visit notes issued by your clinician will appear in your patient portal and notifications.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <Link to={`/patient/appointments/${id}`}>
                <Button variant="primary" size="sm">View appointment</Button>
              </Link>
              <Link to="/patient/prescriptions">
                <Button variant="secondary" size="sm">View prescriptions</Button>
              </Link>
              <Link to="/patient/records">
                <Button variant="secondary" size="sm">View records</Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
