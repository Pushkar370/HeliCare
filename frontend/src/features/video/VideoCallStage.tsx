import { useEffect, useRef, useState } from 'react';
import DailyIframe, { DailyCall, DailyParticipant } from '@daily-co/daily-js';
import {
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  User,
  Video,
  VideoOff,
  WifiOff,
} from 'lucide-react';
import { Badge, Button } from '../../components/ui';
import { videoApi } from '../../lib/api/endpoints';
import { VideoJoinResponse } from '../../lib/api/types';
import { MediaDevicesState } from './useMediaDevices';

interface VideoCallStageProps {
  appointmentId: string;
  joinInfo: VideoJoinResponse;
  media: MediaDevicesState;
  peerLabel: string;
  selfLabel: string;
  peerPresent: boolean;
  onLeave: () => void;
  leaveLabel?: string;
}

/**
 * Serializes async Daily call-object teardown across React StrictMode remounts and reconnects
 * so `DailyIframe.createCallObject` never hits "Duplicate DailyIframe instances are not allowed".
 */
let pendingDailyTeardown: Promise<void> = Promise.resolve();

function extractDailyErrorMessage(evt: unknown): string {
  if (!evt || typeof evt !== 'object') return 'Unable to connect to the video room.';
  const e = evt as {
    errorMsg?: unknown;
    error?: { msg?: unknown; type?: unknown };
    message?: unknown;
  };
  if (typeof e.error?.msg === 'string' && e.error.msg.trim()) return e.error.msg.trim();
  if (typeof e.errorMsg === 'string' && e.errorMsg.trim()) return e.errorMsg.trim();
  if (typeof e.message === 'string' && e.message.trim()) return e.message.trim();
  return 'Unable to connect to the video room.';
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60)
    .toString()
    .padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export function VideoCallStage({
  appointmentId,
  joinInfo,
  media,
  peerLabel,
  selfLabel,
  peerPresent,
  onLeave,
  leaveLabel = 'Leave call',
}: VideoCallStageProps) {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const dailyRef = useRef<DailyCall | null>(null);
  const mediaRef = useRef(media);
  mediaRef.current = media;
  // Capture pre-handoff camera/mic intent on mount before `useMediaDevices` releases hardware to Daily
  const initialAudioOnRef = useRef(media.hasAudioTrack ? media.audioEnabled : true);
  const initialVideoOnRef = useRef(
    media.status === 'no_camera_audio_only'
      ? false
      : media.hasVideoTrack
        ? media.videoEnabled
        : true,
  );
  const audioOnlyFallbackRef = useRef(media.status === 'no_camera_audio_only');

  const isDaily = joinInfo.provider === 'daily';

  const [isOnline, setIsOnline] = useState(true);
  const [connectionState, setConnectionState] = useState<
    'connecting' | 'connected' | 'reconnecting' | 'error'
  >(isDaily ? 'connecting' : 'connected');
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [dailyRemotePresent, setDailyRemotePresent] = useState(false);
  const [dailyLocalAudio, setDailyLocalAudio] = useState(media.audioEnabled);
  const [dailyLocalVideo, setDailyLocalVideo] = useState(media.hasVideoTrack && media.videoEnabled);
  const [dailyHasAudio, setDailyHasAudio] = useState(media.hasAudioTrack);
  const [dailyHasVideo, setDailyHasVideo] = useState(media.hasVideoTrack);
  const [dailyLocalVideoTrack, setDailyLocalVideoTrack] = useState<MediaStreamTrack | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Elapsed consultation timer + presence heartbeat (15s)
  useEffect(() => {
    const t = setInterval(() => setElapsedSec((prev) => prev + 1), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const beat = () => {
      void videoApi.heartbeat(appointmentId).catch(() => {});
    };
    const hb = setInterval(beat, 15_000);
    return () => {
      clearInterval(hb);
    };
  }, [appointmentId]);

  // Online / network loss detection (trusts live API reachability over navigator.onLine on localhost/intranet)
  useEffect(() => {
    const onOffline = () => setIsOnline(false);
    const onOnline = () => setIsOnline(true);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Attach local MediaStream to preview video (Daily track when Daily owns hardware, probe stream for fake provider)
  useEffect(() => {
    const el = localVideoRef.current;
    if (!el) return;
    if (isDaily) {
      if (dailyLocalVideoTrack && dailyLocalVideo) {
        el.srcObject = new MediaStream([dailyLocalVideoTrack]);
        void el.play().catch(() => {});
      } else {
        el.srcObject = null;
      }
      return;
    }
    if (media.stream) {
      el.srcObject = media.stream;
    }
  }, [isDaily, dailyLocalVideoTrack, dailyLocalVideo, media.stream, media.videoEnabled]);

  // Real Daily.co WebRTC session integration when provider === 'daily'
  useEffect(() => {
    if (!isDaily) {
      setConnectionState('connected');
      setConnectionError(null);
      return;
    }

    let cancelled = false;
    let ownedCall: DailyCall | null = null;

    setConnectionState('connecting');
    setConnectionError(null);
    setDailyRemotePresent(false);

    const startCall = async () => {
      // Wait for any previous Daily instance teardown (StrictMode remount / retry)
      await pendingDailyTeardown;
      if (cancelled) return;

      const existing = DailyIframe.getCallInstance();
      if (existing) {
        await existing.leave().catch(() => {});
        await existing.destroy().catch(() => {});
      }
      if (cancelled) return;

      // Release preview stream so Daily owns camera/mic exclusively (zero dual getUserMedia lock)
      const startAudioOn = initialAudioOnRef.current;
      const startVideoOn = initialVideoOnRef.current;
      const audioOnlyFallback = audioOnlyFallbackRef.current;
      mediaRef.current.stopAll();
      await new Promise((r) => setTimeout(r, 0));
      if (cancelled) return;

      // `avoidEval: true` loads Daily's call machine via <script> tag so strict CSP needs NO 'unsafe-eval'
      const call = DailyIframe.createCallObject({
        dailyConfig: { avoidEval: true },
      });
      ownedCall = call;
      dailyRef.current = call;

      const syncParticipants = () => {
        if (cancelled) return;
        const participants = call.participants();
        const local = participants.local;
        if (local) {
          setDailyLocalAudio(Boolean(local.audio));
          setDailyLocalVideo(Boolean(local.video));
          setDailyHasAudio(
            local.tracks.audio?.state !== 'blocked' && local.tracks.audio?.state !== 'off'
              ? true
              : Boolean(local.audio || !audioOnlyFallback),
          );
          const localVTrack = local.tracks.video?.persistentTrack ?? null;
          setDailyLocalVideoTrack(localVTrack);
          if (localVTrack) setDailyHasVideo(true);
        }

        const remotes = Object.values(participants).filter(
          (p: DailyParticipant) => !p.local,
        );
        setDailyRemotePresent(remotes.length > 0);
        const firstRemote = remotes[0];
        if (!firstRemote) {
          if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
          if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
          return;
        }
        const vTrack = firstRemote.tracks.video?.persistentTrack;
        const aTrack = firstRemote.tracks.audio?.persistentTrack;
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = vTrack ? new MediaStream([vTrack]) : null;
          if (vTrack) void remoteVideoRef.current.play().catch(() => {});
        }
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = aTrack ? new MediaStream([aTrack]) : null;
          if (aTrack) void remoteAudioRef.current.play().catch(() => {});
        }
      };

      call.on('joined-meeting', () => {
        if (cancelled) return;
        setConnectionState('connected');
        setConnectionError(null);
        syncParticipants();
      });
      call.on('participant-joined', syncParticipants);
      call.on('participant-updated', syncParticipants);
      call.on('participant-left', syncParticipants);
      call.on('track-started', syncParticipants);
      call.on('track-stopped', syncParticipants);
      call.on('camera-error', (evt) => {
        if (cancelled) return;
        setConnectionError(extractDailyErrorMessage(evt));
      });
      call.on('network-connection', (evt) => {
        if (cancelled) return;
        if (evt.event === 'interrupted') setConnectionState('reconnecting');
        if (evt.event === 'connected') setConnectionState('connected');
      });
      call.on('error', (evt) => {
        if (cancelled) return;
        setConnectionState('error');
        setConnectionError(extractDailyErrorMessage(evt));
      });

      try {
        await call.join({
          url: joinInfo.roomUrl,
          token: joinInfo.token,
          startAudioOff: !startAudioOn,
          startVideoOff: !startVideoOn,
          ...(audioOnlyFallback ? { videoSource: false } : {}),
        });
      } catch (err) {
        if (!cancelled) {
          setConnectionState('error');
          setConnectionError(extractDailyErrorMessage(err));
        }
      }
    };

    void startCall();

    return () => {
      cancelled = true;
      const toClose = ownedCall;
      if (dailyRef.current === toClose) {
        dailyRef.current = null;
      }
      if (toClose) {
        pendingDailyTeardown = pendingDailyTeardown
          .then(async () => {
            await toClose.leave().catch(() => {});
            await toClose.destroy().catch(() => {});
          })
          .catch(() => {});
      }
    };
  }, [isDaily, joinInfo.roomUrl, joinInfo.token, retryKey]);

  const effectiveAudioEnabled = isDaily ? dailyLocalAudio : media.audioEnabled;
  const effectiveVideoEnabled = isDaily ? dailyLocalVideo : media.videoEnabled;
  const effectiveHasAudio = isDaily ? dailyHasAudio : media.hasAudioTrack;
  const effectiveHasVideo = isDaily ? dailyHasVideo : media.hasVideoTrack;

  const handleToggleAudio = () => {
    if (isDaily) {
      const next = !dailyLocalAudio;
      setDailyLocalAudio(next);
      dailyRef.current?.setLocalAudio(next);
      return;
    }
    media.toggleAudio();
  };

  const handleToggleVideo = () => {
    if (isDaily) {
      const next = !dailyLocalVideo;
      setDailyLocalVideo(next);
      dailyRef.current?.setLocalVideo(next);
      return;
    }
    media.toggleVideo();
  };

  const remoteConnected = isDaily ? dailyRemotePresent : peerPresent;
  const effectiveStatus = !isOnline ? 'reconnecting' : connectionState;
  const showLocalVideo = isDaily
    ? Boolean(dailyLocalVideoTrack && dailyLocalVideo)
    : Boolean(media.stream && media.hasVideoTrack && media.videoEnabled);

  return (
    <div className="w-full max-w-full min-w-0 rounded-card border border-border-hairline bg-ink-primary text-white overflow-hidden shadow-elevated">
      {/* Top Clinical Call Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-3 sm:px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Badge
            tone={
              effectiveStatus === 'connected'
                ? 'success'
                : effectiveStatus === 'reconnecting'
                  ? 'warning'
                  : effectiveStatus === 'error'
                    ? 'danger'
                    : 'cobalt'
            }
          >
            {effectiveStatus === 'connected'
              ? 'Connected'
              : effectiveStatus === 'reconnecting'
                ? 'Reconnecting…'
                : effectiveStatus === 'error'
                  ? 'Connection error'
                  : 'Connecting…'}
          </Badge>
          <span className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/10 px-2.5 py-0.5 text-caption text-[#E2ECE7] max-w-full">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-hero-accent" aria-hidden="true" />
            <span className="truncate sm:whitespace-normal">
              This call is not recorded or transcribed
              {joinInfo.doctorLicenseNumber ? ` • Reg. ${joinInfo.doctorLicenseNumber}` : ''}
            </span>
          </span>
          {joinInfo.provider === 'fake' && (
            <Badge tone="warning">Simulated video call (local/demo)</Badge>
          )}
        </div>
        <div className="flex items-center gap-2 font-mono text-caption text-[#D7DFDA] tabular-nums">
          <span>{formatTimer(elapsedSec)}</span>
        </div>
      </div>

      {/* Offline / Reconnecting Banner */}
      {!isOnline && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 bg-status-warning/20 border-b border-status-warning/40 px-4 py-2.5 text-caption text-[#FDE68A]"
        >
          <div className="flex items-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Network connection lost. Attempting to reconnect your consultation stream…</span>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              void fetch('/api/health', { cache: 'no-store' })
                .then((res) => {
                  if (res.ok) setIsOnline(true);
                })
                .catch(() => setIsOnline(false));
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </Button>
        </div>
      )}

      {/* Daily Connection Error Banner (displays safe diagnostic message + retry) */}
      {isOnline && effectiveStatus === 'error' && connectionError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 bg-status-danger/20 border-b border-status-danger/40 px-4 py-2.5 text-caption text-[#FECACA]"
        >
          <span className="min-w-0 break-words">{connectionError}</span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => setRetryKey((k) => k + 1)}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Reconnect
          </Button>
        </div>
      )}

      {/* Main Stage */}
      <div className="relative aspect-[4/3] sm:aspect-[16/9] min-h-[260px] bg-[#081018] flex items-center justify-center p-4 pb-24 sm:pb-6">
        {isDaily && remoteConnected ? (
          <>
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className="h-full w-full rounded-control object-cover"
            />
            <audio ref={remoteAudioRef} autoPlay />
          </>
        ) : (
          <div className="text-center space-y-3 max-w-sm">
            <div className="mx-auto flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-full border border-white/20 bg-white/10">
              <User className="h-7 w-7 sm:h-8 sm:w-8 text-hero-accent" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-body-md font-semibold text-white">{peerLabel}</p>
              <p className="text-caption text-[#B8C6BF]">
                {effectiveStatus === 'error'
                  ? 'Could not establish video connection. Select Reconnect above to try again.'
                  : effectiveStatus === 'connecting'
                    ? 'Connecting to private video room…'
                    : remoteConnected
                      ? joinInfo.provider === 'fake'
                        ? 'Connected in encrypted session (Local WebRTC preview)'
                        : 'Connected in session'
                      : 'Waiting for participant to join the video room…'}
              </p>
            </div>
          </div>
        )}

        {/* Picture-in-Picture Local Camera Tile */}
        <div className="absolute bottom-3 right-3 w-28 sm:w-44 aspect-video rounded-control border border-white/25 bg-[#121D29] overflow-hidden shadow-card flex items-center justify-center">
          {showLocalVideo ? (
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="h-full w-full object-cover -scale-x-100"
            />
          ) : (
            <div className="flex flex-col items-center gap-1 px-2 text-center">
              <VideoOff className="h-4 w-4 text-[#B8C6BF]" aria-hidden="true" />
              <span className="text-[11px] text-[#B8C6BF]">
                {media.status === 'no_camera_audio_only' ? 'Audio only' : 'Camera off'}
              </span>
            </div>
          )}
          <span className="absolute bottom-1 left-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[11px] font-medium text-white">
            {selfLabel}
          </span>
        </div>
      </div>

      {/* Audio-only / Permission info notice inside call */}
      {media.status === 'no_camera_audio_only' && (
        <div className="border-t border-white/10 bg-white/5 px-4 py-2 text-caption text-[#E2ECE7]">
          Audio-only fallback active: {media.errorDetail}
        </div>
      )}

      {/* Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-[#0F1924] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={effectiveAudioEnabled ? 'secondary' : 'danger'}
            aria-pressed={!effectiveAudioEnabled}
            disabled={!effectiveHasAudio}
            onClick={handleToggleAudio}
          >
            {effectiveAudioEnabled ? (
              <>
                <Mic className="h-4 w-4" aria-hidden="true" />
                Mute
              </>
            ) : (
              <>
                <MicOff className="h-4 w-4" aria-hidden="true" />
                Unmute
              </>
            )}
          </Button>

          <Button
            type="button"
            size="sm"
            variant={effectiveVideoEnabled ? 'secondary' : 'ghost'}
            aria-pressed={!effectiveVideoEnabled}
            disabled={!effectiveHasVideo}
            title={!effectiveHasVideo ? 'No camera detected (audio-only mode)' : undefined}
            className={!effectiveVideoEnabled ? 'text-white border border-white/25 hover:bg-white/10' : ''}
            onClick={handleToggleVideo}
          >
            {effectiveVideoEnabled ? (
              <>
                <Video className="h-4 w-4" aria-hidden="true" />
                Camera on
              </>
            ) : (
              <>
                <VideoOff className="h-4 w-4" aria-hidden="true" />
                Camera off
              </>
            )}
          </Button>
        </div>

        <Button type="button" size="sm" variant="danger" onClick={onLeave}>
          <PhoneOff className="h-4 w-4" aria-hidden="true" />
          {leaveLabel}
        </Button>
      </div>
    </div>
  );
}
