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

  const [isOnline, setIsOnline] = useState(true);
  const [connectionState, setConnectionState] = useState<
    'connecting' | 'connected' | 'reconnecting' | 'error'
  >(joinInfo.provider === 'fake' ? 'connected' : 'connecting');
  const [dailyRemotePresent, setDailyRemotePresent] = useState(false);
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

  // Attach local MediaStream to preview video
  useEffect(() => {
    if (localVideoRef.current && media.stream) {
      localVideoRef.current.srcObject = media.stream;
    }
  }, [media.stream, media.videoEnabled]);

  // Real Daily.co WebRTC session integration when provider === 'daily'
  useEffect(() => {
    if (joinInfo.provider !== 'daily') {
      setConnectionState(isOnline ? 'connected' : 'reconnecting');
      return;
    }

    let active = true;
    const call = DailyIframe.createCallObject({
      url: joinInfo.roomUrl,
      token: joinInfo.token,
    });
    dailyRef.current = call;

    const syncRemoteTracks = () => {
      const participants = call.participants();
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
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = aTrack ? new MediaStream([aTrack]) : null;
      }
    };

    call.on('joined-meeting', () => {
      if (active) setConnectionState('connected');
      syncRemoteTracks();
    });
    call.on('participant-joined', syncRemoteTracks);
    call.on('participant-updated', syncRemoteTracks);
    call.on('participant-left', syncRemoteTracks);
    call.on('track-started', syncRemoteTracks);
    call.on('track-stopped', syncRemoteTracks);
    call.on('network-connection', (evt) => {
      if (!active) return;
      if (evt.event === 'interrupted') setConnectionState('reconnecting');
      if (evt.event === 'connected') setConnectionState('connected');
    });
    call.on('error', () => {
      if (active) setConnectionState('error');
    });

    void call.join().catch(() => {
      if (active) setConnectionState('error');
    });

    return () => {
      active = false;
      void call.leave().catch(() => {});
      void call.destroy().catch(() => {});
      dailyRef.current = null;
    };
  }, [joinInfo.provider, joinInfo.roomUrl, joinInfo.token, isOnline]);

  // Sync audio/video toggles into Daily call object when active
  const handleToggleAudio = () => {
    media.toggleAudio();
    if (dailyRef.current) {
      dailyRef.current.setLocalAudio(!media.audioEnabled);
    }
  };

  const handleToggleVideo = () => {
    media.toggleVideo();
    if (dailyRef.current) {
      dailyRef.current.setLocalVideo(!media.videoEnabled);
    }
  };

  const remoteConnected = joinInfo.provider === 'daily' ? dailyRemotePresent : peerPresent;
  const effectiveStatus = !isOnline ? 'reconnecting' : connectionState;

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

      {/* Main Stage */}
      <div className="relative aspect-[4/3] sm:aspect-[16/9] min-h-[260px] bg-[#081018] flex items-center justify-center p-4 pb-24 sm:pb-6">
        {joinInfo.provider === 'daily' && remoteConnected ? (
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
                {remoteConnected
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
          {media.stream && media.hasVideoTrack && media.videoEnabled ? (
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
            variant={media.audioEnabled ? 'secondary' : 'danger'}
            aria-pressed={!media.audioEnabled}
            disabled={!media.hasAudioTrack}
            onClick={handleToggleAudio}
          >
            {media.audioEnabled ? (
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
            variant={media.videoEnabled ? 'secondary' : 'ghost'}
            aria-pressed={!media.videoEnabled}
            disabled={!media.hasVideoTrack}
            title={!media.hasVideoTrack ? 'No camera detected (audio-only mode)' : undefined}
            className={!media.videoEnabled ? 'text-white border border-white/25 hover:bg-white/10' : ''}
            onClick={handleToggleVideo}
          >
            {media.videoEnabled ? (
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
