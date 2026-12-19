import { useEffect, useRef, useState } from 'react';
import DailyIframe, { DailyCall, DailyParticipant } from '@daily-co/daily-js';
import {
  ConnectionState,
  DisconnectReason,
  LocalTrack,
  RemoteParticipant,
  RemoteTrack,
  RemoteTrackPublication,
  Room,
  RoomEvent,
  Track,
} from 'livekit-client';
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

function extractErrorMessage(evt: unknown, fallback = 'Unable to connect to the video room.'): string {
  if (!evt || typeof evt !== 'object') return fallback;
  const e = evt as {
    errorMsg?: unknown;
    error?: { msg?: unknown; type?: unknown };
    message?: unknown;
  };
  if (typeof e.error?.msg === 'string' && e.error.msg.trim()) return e.error.msg.trim();
  if (typeof e.errorMsg === 'string' && e.errorMsg.trim()) return e.errorMsg.trim();
  if (typeof e.message === 'string' && e.message.trim()) return e.message.trim();
  return fallback;
}

const APP_COMMIT = typeof __APP_COMMIT__ === 'string' ? __APP_COMMIT__ : 'dev';
const MEDIA_ENABLE_TIMEOUT_MS = 10_000;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s (device busy or awaiting browser permission).`));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function isTransientDeviceLockError(err: unknown): boolean {
  const name =
    err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
  return name === 'NotReadableError' || name === 'AbortError' || name === 'TrackStartError';
}

function pickBestRemoteParticipant(remotes: RemoteParticipant[]): RemoteParticipant | null {
  if (remotes.length === 0) return null;
  const withMedia = remotes.find((p) => {
    for (const pub of p.trackPublications.values()) {
      if (pub.isSubscribed && pub.track && !pub.isMuted) return true;
    }
    return false;
  });
  return withMedia ?? remotes[0];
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
  const livekitRef = useRef<Room | null>(null);
  const syncLiveKitRef = useRef<(() => void) | null>(null);
  const initializingMediaRef = useRef(false);
  const mediaRef = useRef(media);
  mediaRef.current = media;

  // Capture pre-handoff camera/mic intent on mount before `useMediaDevices` releases hardware to SDK
  const initialAudioOnRef = useRef(media.hasAudioTrack ? media.audioEnabled : true);
  const initialVideoOnRef = useRef(
    media.status === 'no_camera_audio_only'
      ? false
      : media.hasVideoTrack
        ? media.videoEnabled
        : true,
  );
  const audioOnlyFallbackRef = useRef(media.status === 'no_camera_audio_only');

  const isLiveKit = joinInfo.provider === 'livekit';
  const isDaily = joinInfo.provider === 'daily';
  const isRealProvider = isLiveKit || isDaily;

  const [isOnline, setIsOnline] = useState(true);
  const [connectionState, setConnectionState] = useState<
    'connecting' | 'connected' | 'reconnecting' | 'error'
  >(isRealProvider ? 'connecting' : 'connected');
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [mediaWarning, setMediaWarning] = useState<string | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  const [sdkRemotePresent, setSdkRemotePresent] = useState(false);
  const [sdkLocalAudio, setSdkLocalAudio] = useState(initialAudioOnRef.current);
  const [sdkLocalVideo, setSdkLocalVideo] = useState(initialVideoOnRef.current);
  const [sdkHasAudio, setSdkHasAudio] = useState(true);
  const [sdkHasVideo, setSdkHasVideo] = useState(!audioOnlyFallbackRef.current);

  // Store LiveKit SDK Track objects for official `track.attach()` / `track.detach()`,
  // and raw MediaStreamTracks for Daily / fake providers.
  const [lkLocalVideoTrack, setLkLocalVideoTrack] = useState<LocalTrack | null>(null);
  const [lkRemoteVideoTrack, setLkRemoteVideoTrack] = useState<RemoteTrack | null>(null);
  const [lkRemoteAudioTrack, setLkRemoteAudioTrack] = useState<RemoteTrack | null>(null);
  const [dailyLocalVideoTrack, setDailyLocalVideoTrack] = useState<MediaStreamTrack | null>(null);
  const [dailyRemoteVideoTrack, setDailyRemoteVideoTrack] = useState<MediaStreamTrack | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [diag, setDiag] = useState({
    remoteCount: 0,
    remoteVideoCount: 0,
    remoteAudioCount: 0,
  });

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
    return () => clearInterval(hb);
  }, [appointmentId]);

  // Online / network loss detection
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

  // Attach local video track reliably after `<video>` element mounts
  useEffect(() => {
    const el = localVideoRef.current;
    if (!el) return;
    if (isLiveKit) {
      if (lkLocalVideoTrack && sdkLocalVideo) {
        lkLocalVideoTrack.attach(el);
        void el.play().catch(() => {});
        return () => {
          lkLocalVideoTrack.detach(el);
        };
      }
      el.srcObject = null;
      return;
    }
    if (isDaily) {
      if (dailyLocalVideoTrack && sdkLocalVideo) {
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
  }, [isLiveKit, isDaily, lkLocalVideoTrack, dailyLocalVideoTrack, sdkLocalVideo, media.stream, media.videoEnabled]);

  // Attach remote video track via LiveKit `attach()` (preserves full resolution & observers)
  useEffect(() => {
    const el = remoteVideoRef.current;
    if (!el || !isRealProvider) return;
    if (isLiveKit) {
      if (lkRemoteVideoTrack) {
        lkRemoteVideoTrack.attach(el);
        void el.play().catch(() => {});
        return () => {
          lkRemoteVideoTrack.detach(el);
        };
      }
      el.srcObject = null;
      return;
    }
    if (dailyRemoteVideoTrack) {
      el.srcObject = new MediaStream([dailyRemoteVideoTrack]);
      void el.play().catch(() => {});
    } else {
      el.srcObject = null;
    }
  }, [isRealProvider, isLiveKit, lkRemoteVideoTrack, dailyRemoteVideoTrack, sdkRemotePresent]);

  // Attach remote audio track via LiveKit `attach()` with autoplay fallback detection
  useEffect(() => {
    const el = remoteAudioRef.current;
    if (!el || !isLiveKit) return;
    if (lkRemoteAudioTrack) {
      lkRemoteAudioTrack.attach(el);
      void el
        .play()
        .then(() => setAudioBlocked(false))
        .catch(() => setAudioBlocked(true));
      return () => {
        lkRemoteAudioTrack.detach(el);
      };
    }
    el.srcObject = null;
  }, [isLiveKit, lkRemoteAudioTrack]);

  // LiveKit Cloud / self-hosted WebRTC session integration when provider === 'livekit'
  useEffect(() => {
    if (!isLiveKit) return;

    let cancelled = false;
    let ownedRoom: Room | null = null;
    let reconcileTimer: ReturnType<typeof setInterval> | null = null;
    initializingMediaRef.current = true;

    setConnectionState('connecting');
    setConnectionError(null);
    setMediaWarning(null);
    setAudioBlocked(false);
    setSdkRemotePresent(false);
    setLkLocalVideoTrack(null);
    setLkRemoteVideoTrack(null);
    setLkRemoteAudioTrack(null);
    setDiag({ remoteCount: 0, remoteVideoCount: 0, remoteAudioCount: 0 });

    const syncTracksAndParticipants = (room: Room) => {
      if (cancelled) return;

      const lp = room.localParticipant;
      const camPub = lp.getTrackPublication(Track.Source.Camera);
      const camTrack = camPub?.track && !camPub.isMuted ? (camPub.track as LocalTrack) : null;

      // Avoid flickering/overwriting buttons to "off" while initial parallel device enable is still in flight
      if (!initializingMediaRef.current) {
        setSdkLocalAudio(lp.isMicrophoneEnabled);
        setSdkLocalVideo(lp.isCameraEnabled);
      } else {
        if (lp.isMicrophoneEnabled) setSdkLocalAudio(true);
        if (lp.isCameraEnabled) setSdkLocalVideo(true);
      }
      setLkLocalVideoTrack(camTrack);
      if (camTrack) setSdkHasVideo(true);

      const remotes = Array.from(room.remoteParticipants.values());
      // Defensively subscribe if any remote publication failed autoSubscribe
      for (const remote of remotes) {
        for (const pub of remote.trackPublications.values()) {
          const remotePub = pub as RemoteTrackPublication;
          if (!remotePub.isSubscribed && typeof remotePub.setSubscribed === 'function') {
            try {
              remotePub.setSubscribed(true);
            } catch {
              // ignore transient subscribe error; TrackSubscriptionFailed will notify
            }
          }
        }
      }

      setSdkRemotePresent(remotes.length > 0);
      const firstRemote = pickBestRemoteParticipant(remotes);
      if (!firstRemote) {
        setLkRemoteVideoTrack(null);
        setLkRemoteAudioTrack(null);
        setDiag({ remoteCount: 0, remoteVideoCount: 0, remoteAudioCount: 0 });
        return;
      }

      let remoteVTrack: RemoteTrack | null = null;
      let remoteATrack: RemoteTrack | null = null;
      let remoteVideoCount = 0;
      let remoteAudioCount = 0;
      for (const pub of firstRemote.trackPublications.values()) {
        if (!pub.isSubscribed || !pub.track || pub.isMuted) continue;
        if (pub.kind === Track.Kind.Video) {
          remoteVideoCount += 1;
          if (!remoteVTrack) remoteVTrack = pub.track as RemoteTrack;
        }
        if (pub.kind === Track.Kind.Audio) {
          remoteAudioCount += 1;
          if (!remoteATrack) remoteATrack = pub.track as RemoteTrack;
        }
      }

      setLkRemoteVideoTrack(remoteVTrack);
      setLkRemoteAudioTrack(remoteATrack);
      setDiag({ remoteCount: remotes.length, remoteVideoCount, remoteAudioCount });
    };

    const appendMediaWarning = (msg: string) => {
      if (cancelled) return;
      setMediaWarning((prev) => (prev ? `${prev} ${msg}` : msg));
    };

    const enableWithRetry = async (
      kind: 'camera' | 'microphone',
      fn: () => Promise<unknown>,
    ): Promise<boolean> => {
      const label = kind === 'camera' ? 'Camera' : 'Microphone';
      const runOnce = async () => {
        const raw = fn();
        raw.catch(() => {});
        const pub = await withTimeout(raw, MEDIA_ENABLE_TIMEOUT_MS, label);
        if (!pub) {
          throw new Error(`${label} returned no active track`);
        }
      };

      try {
        await runOnce();
        return true;
      } catch (err) {
        if (isTransientDeviceLockError(err)) {
          await new Promise((r) => setTimeout(r, 500));
          if (cancelled) return false;
          try {
            await runOnce();
            return true;
          } catch (retryErr) {
            appendMediaWarning(
              kind === 'camera'
                ? `Camera unavailable or busy in another app/tab (${extractErrorMessage(retryErr, 'device busy')}).`
                : `Microphone unavailable or busy (${extractErrorMessage(retryErr, 'device busy')}).`,
            );
            return false;
          }
        }
        appendMediaWarning(
          kind === 'camera'
            ? `Could not turn on camera (${extractErrorMessage(err, 'permission or hardware error')}).`
            : `Could not turn on microphone (${extractErrorMessage(err, 'permission or hardware error')}).`,
        );
        return false;
      }
    };

    const startLiveKit = async () => {
      const startAudioOn = initialAudioOnRef.current;
      const startVideoOn = initialVideoOnRef.current;
      const audioOnlyFallback = audioOnlyFallbackRef.current;

      // Release preview stream and give OS webcam drivers extra headroom on Windows to unlock cleanly
      mediaRef.current.stopAll();
      await new Promise((r) => setTimeout(r, 350));
      if (cancelled) return;

      // Disable adaptiveStream & dynacast for a 1-on-1 clinical call so full video quality
      // delivers immediately with zero stalled/paused simulcast layers.
      const room = new Room({ adaptiveStream: false, dynacast: false });
      ownedRoom = room;
      livekitRef.current = room;

      const syncAll = () => syncTracksAndParticipants(room);
      syncLiveKitRef.current = syncAll;

      room.on(RoomEvent.ConnectionStateChanged, (state) => {
        if (cancelled) return;
        if (state === ConnectionState.Connected) {
          setConnectionState('connected');
          setConnectionError(null);
          syncAll();
        } else if (state === ConnectionState.Reconnecting || state === ConnectionState.SignalReconnecting) {
          setConnectionState('reconnecting');
        } else if (state === ConnectionState.Connecting) {
          setConnectionState('connecting');
        }
      });
      room.on(RoomEvent.Connected, syncAll);
      room.on(RoomEvent.Reconnected, syncAll);
      room.on(RoomEvent.Disconnected, (reason) => {
        if (cancelled) return;
        if (reason === DisconnectReason.CLIENT_INITIATED) return;
        setConnectionState('error');
        setConnectionError('Disconnected from the video room. Select Reconnect to rejoin.');
      });
      room.on(RoomEvent.ParticipantConnected, syncAll);
      room.on(RoomEvent.ParticipantDisconnected, syncAll);
      room.on(RoomEvent.TrackPublished, syncAll);
      room.on(RoomEvent.TrackUnpublished, syncAll);
      room.on(RoomEvent.TrackSubscribed, syncAll);
      room.on(RoomEvent.TrackUnsubscribed, syncAll);
      room.on(RoomEvent.TrackSubscriptionFailed, () => {
        appendMediaWarning('A media stream failed to subscribe. Select Reconnect if video does not appear.');
      });
      room.on(RoomEvent.TrackMuted, syncAll);
      room.on(RoomEvent.TrackUnmuted, syncAll);
      room.on(RoomEvent.LocalTrackPublished, syncAll);
      room.on(RoomEvent.LocalTrackUnpublished, syncAll);
      room.on(RoomEvent.ActiveDeviceChanged, syncAll);
      room.on(RoomEvent.MediaDevicesError, (err) => {
        appendMediaWarning(extractErrorMessage(err, 'Unable to access camera or microphone.'));
      });

      try {
        await room.connect(joinInfo.roomUrl, joinInfo.token, { autoSubscribe: true });
        if (cancelled) return;

        setConnectionState('connected');
        setConnectionError(null);
        syncAll();

        // Periodically reconcile peer & track state in case any SDK event races or drops
        reconcileTimer = setInterval(syncAll, 2000);

        // Enable mic and camera independently with timeouts so a hung webcam never blocks audio or hides errors
        const jobs: Array<Promise<void>> = [];
        if (startAudioOn) {
          jobs.push(
            enableWithRetry('microphone', () => room.localParticipant.setMicrophoneEnabled(true)).then(
              (ok) => {
                if (!cancelled) {
                  setSdkHasAudio(true);
                  setSdkLocalAudio(ok);
                }
              },
            ),
          );
        }
        if (startVideoOn && !audioOnlyFallback) {
          jobs.push(
            enableWithRetry('camera', () => room.localParticipant.setCameraEnabled(true)).then(
              (ok) => {
                if (!cancelled) {
                  setSdkHasVideo(true);
                  setSdkLocalVideo(ok);
                }
              },
            ),
          );
        }

        await Promise.allSettled(jobs);
        initializingMediaRef.current = false;
        syncAll();
      } catch (err) {
        initializingMediaRef.current = false;
        if (!cancelled) {
          setConnectionState('error');
          setConnectionError(extractErrorMessage(err));
        }
      }
    };

    void startLiveKit();

    return () => {
      cancelled = true;
      initializingMediaRef.current = false;
      syncLiveKitRef.current = null;
      if (reconcileTimer) clearInterval(reconcileTimer);
      const toClose = ownedRoom;
      if (livekitRef.current === toClose) {
        livekitRef.current = null;
      }
      if (toClose) {
        void toClose.disconnect().catch(() => {});
      }
    };
  }, [isLiveKit, joinInfo.roomUrl, joinInfo.token, retryKey]);

  // Real Daily.co WebRTC session integration when provider === 'daily'
  useEffect(() => {
    if (!isDaily) return;

    let cancelled = false;
    let ownedCall: DailyCall | null = null;

    setConnectionState('connecting');
    setConnectionError(null);
    setMediaWarning(null);
    setSdkRemotePresent(false);
    setDailyRemoteVideoTrack(null);

    const startCall = async () => {
      await pendingDailyTeardown;
      if (cancelled) return;

      const existing = DailyIframe.getCallInstance();
      if (existing) {
        await existing.leave().catch(() => {});
        await existing.destroy().catch(() => {});
      }
      if (cancelled) return;

      const startAudioOn = initialAudioOnRef.current;
      const startVideoOn = initialVideoOnRef.current;
      const audioOnlyFallback = audioOnlyFallbackRef.current;
      mediaRef.current.stopAll();
      await new Promise((r) => setTimeout(r, 150));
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
          setSdkLocalAudio(Boolean(local.audio));
          setSdkLocalVideo(Boolean(local.video));
          setSdkHasAudio(
            local.tracks.audio?.state !== 'blocked' && local.tracks.audio?.state !== 'off'
              ? true
              : Boolean(local.audio || !audioOnlyFallback),
          );
          const localVTrack = local.tracks.video?.persistentTrack ?? null;
          setDailyLocalVideoTrack(localVTrack);
          if (localVTrack) setSdkHasVideo(true);
        }

        const remotes = Object.values(participants).filter(
          (p: DailyParticipant) => !p.local,
        );
        setSdkRemotePresent(remotes.length > 0);
        const firstRemote = remotes[0];
        if (!firstRemote) {
          setDailyRemoteVideoTrack(null);
          if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
          return;
        }
        const vTrack = firstRemote.tracks.video?.persistentTrack ?? null;
        const aTrack = firstRemote.tracks.audio?.persistentTrack ?? null;
        setDailyRemoteVideoTrack(vTrack);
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
        if (!cancelled) setMediaWarning(extractErrorMessage(evt));
      });
      call.on('network-connection', (evt) => {
        if (cancelled) return;
        if (evt.event === 'interrupted') setConnectionState('reconnecting');
        if (evt.event === 'connected') setConnectionState('connected');
      });
      call.on('error', (evt) => {
        if (cancelled) return;
        setConnectionState('error');
        setConnectionError(extractErrorMessage(evt));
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
          setConnectionError(extractErrorMessage(err));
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

  // Reset state cleanly for fake provider
  useEffect(() => {
    if (!isRealProvider) {
      setConnectionState('connected');
      setConnectionError(null);
      setMediaWarning(null);
    }
  }, [isRealProvider]);

  const effectiveAudioEnabled = isRealProvider ? sdkLocalAudio : media.audioEnabled;
  const effectiveVideoEnabled = isRealProvider ? sdkLocalVideo : media.videoEnabled;
  const effectiveHasAudio = isRealProvider ? sdkHasAudio : media.hasAudioTrack;
  const effectiveHasVideo = isRealProvider ? sdkHasVideo : media.hasVideoTrack;

  const handleToggleAudio = () => {
    if (isLiveKit) {
      const next = !sdkLocalAudio;
      const room = livekitRef.current;
      if (!room) {
        setMediaWarning('Still connecting to the video room. Please wait a moment.');
        return;
      }
      setSdkLocalAudio(next);
      const raw = room.localParticipant.setMicrophoneEnabled(next);
      raw.catch(() => {});
      void withTimeout(raw, MEDIA_ENABLE_TIMEOUT_MS, 'Microphone')
        .then((pub) => {
          if (next && !pub) {
            setSdkLocalAudio(false);
            setMediaWarning('Microphone could not be started.');
            return;
          }
          setSdkHasAudio(true);
          if (next) setMediaWarning(null);
          syncLiveKitRef.current?.();
        })
        .catch((err) => {
          setSdkLocalAudio(!next);
          setMediaWarning(`Could not toggle microphone (${extractErrorMessage(err, 'device busy')}).`);
        });
      return;
    }
    if (isDaily) {
      const next = !sdkLocalAudio;
      setSdkLocalAudio(next);
      dailyRef.current?.setLocalAudio(next);
      return;
    }
    media.toggleAudio();
  };

  const handleToggleVideo = () => {
    if (isLiveKit) {
      const next = !sdkLocalVideo;
      const room = livekitRef.current;
      if (!room) {
        setMediaWarning('Still connecting to the video room. Please wait a moment.');
        return;
      }
      setSdkLocalVideo(next);
      const raw = room.localParticipant.setCameraEnabled(next);
      raw.catch(() => {});
      void withTimeout(raw, MEDIA_ENABLE_TIMEOUT_MS, 'Camera')
        .then((pub) => {
          if (next && !pub) {
            setSdkLocalVideo(false);
            setMediaWarning('Camera could not be started.');
            return;
          }
          setSdkHasVideo(true);
          if (next) setMediaWarning(null);
          syncLiveKitRef.current?.();
        })
        .catch((err) => {
          setSdkLocalVideo(!next);
          setMediaWarning(`Could not toggle camera (${extractErrorMessage(err, 'device busy')}).`);
        });
      return;
    }
    if (isDaily) {
      const next = !sdkLocalVideo;
      setSdkLocalVideo(next);
      dailyRef.current?.setLocalVideo(next);
      return;
    }
    media.toggleVideo();
  };

  const remoteConnected = isRealProvider ? sdkRemotePresent : peerPresent;
  const hasRemoteVideo = isLiveKit ? Boolean(lkRemoteVideoTrack) : Boolean(dailyRemoteVideoTrack);
  const effectiveStatus = !isOnline ? 'reconnecting' : connectionState;
  const showLocalVideo = isLiveKit
    ? Boolean(lkLocalVideoTrack && sdkLocalVideo)
    : isDaily
      ? Boolean(dailyLocalVideoTrack && sdkLocalVideo)
      : Boolean(media.stream && media.hasVideoTrack && media.videoEnabled);

  const badgeTone =
    effectiveStatus === 'error'
      ? 'danger'
      : effectiveStatus === 'reconnecting'
        ? 'warning'
        : effectiveStatus === 'connecting'
          ? 'cobalt'
          : isRealProvider && !remoteConnected
            ? 'cobalt'
            : 'success';

  const badgeLabel =
    effectiveStatus === 'error'
      ? 'Connection error'
      : effectiveStatus === 'reconnecting'
        ? 'Reconnecting…'
        : effectiveStatus === 'connecting'
          ? 'Connecting…'
          : isRealProvider && !remoteConnected
            ? 'Waiting for participant'
            : 'Connected';

  return (
    <div className="w-full max-w-full min-w-0 rounded-card border border-border-hairline bg-ink-primary text-white overflow-hidden shadow-elevated">
      {/* Top Clinical Call Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-3 sm:px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Badge tone={badgeTone}>{badgeLabel}</Badge>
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

      {/* Provider Connection Error Banner (displays safe diagnostic message + reconnect) */}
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

      {/* Presence Mismatch Banner: peer is on the call page in DB, but absent from the live video room */}
      {isOnline &&
        isRealProvider &&
        effectiveStatus === 'connected' &&
        !remoteConnected &&
        peerPresent && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 bg-status-warning/15 border-b border-status-warning/35 px-4 py-2 text-caption text-[#FDE68A]"
          >
            <span className="min-w-0 break-words">
              {peerLabel} is on the consultation page but not connected to this video session yet.
              Ask them to refresh the page (Ctrl+Shift+R) or select Reconnect.
            </span>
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

      {/* Local Camera / Mic Device Warning Banner (never swallow device failures silently) */}
      {mediaWarning && effectiveStatus !== 'error' && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 bg-status-warning/20 border-b border-status-warning/40 px-4 py-2 text-caption text-[#FDE68A]"
        >
          <span className="min-w-0 break-words">{mediaWarning}</span>
          {isLiveKit && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                setMediaWarning(null);
                const room = livekitRef.current;
                if (!room) {
                  setRetryKey((k) => k + 1);
                  return;
                }
                const camRaw = room.localParticipant.setCameraEnabled(true);
                camRaw.catch(() => {});
                void withTimeout(camRaw, MEDIA_ENABLE_TIMEOUT_MS, 'Camera')
                  .then((pub) => {
                    if (!pub) {
                      setMediaWarning('Camera returned no active stream.');
                      return;
                    }
                    setSdkHasVideo(true);
                    setSdkLocalVideo(true);
                    syncLiveKitRef.current?.();
                  })
                  .catch((err) => {
                    setMediaWarning(
                      `Camera still unavailable (${extractErrorMessage(err, 'device busy')}).`,
                    );
                  });

                const micRaw = room.localParticipant.setMicrophoneEnabled(true);
                micRaw.catch(() => {});
                void withTimeout(micRaw, MEDIA_ENABLE_TIMEOUT_MS, 'Microphone')
                  .then((pub) => {
                    if (!pub) return;
                    setSdkHasAudio(true);
                    setSdkLocalAudio(true);
                    syncLiveKitRef.current?.();
                  })
                  .catch((err) => {
                    setMediaWarning((prev) =>
                      prev
                        ? `${prev} Microphone unavailable (${extractErrorMessage(err, 'device busy')}).`
                        : `Microphone unavailable (${extractErrorMessage(err, 'device busy')}).`,
                    );
                  });
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry devices
            </Button>
          )}
        </div>
      )}

      {/* Mobile Autoplay Unblock Banner */}
      {audioBlocked && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 bg-brand/30 border-b border-white/15 px-4 py-2 text-caption text-white"
        >
          <span>Your browser paused incoming audio.</span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => {
              void remoteAudioRef.current
                ?.play()
                .then(() => setAudioBlocked(false))
                .catch(() => {});
            }}
          >
            Enable call audio
          </Button>
        </div>
      )}

      {/* Main Stage (bounded height on desktop so controls + PiP stay above the fold) */}
      <div className="relative w-full aspect-[4/3] sm:aspect-[16/9] min-h-[260px] max-h-[64vh] bg-[#081018] flex items-center justify-center p-4 pb-24 sm:pb-4 overflow-hidden">
        {/* Keep audio element mounted whenever real provider is active so audio plays immediately */}
        {isRealProvider && <audio ref={remoteAudioRef} autoPlay playsInline />}

        {isRealProvider && remoteConnected && hasRemoteVideo ? (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full rounded-control object-cover"
          />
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
                        : 'Connected • Waiting for participant camera stream…'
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
            className={!effectiveVideoEnabled ? '!text-white !border-white/25 hover:!bg-white/10 hover:!border-white/40' : ''}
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

        <div className="flex flex-wrap items-center gap-2">
          {isRealProvider && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="!text-white !border-white/25 hover:!bg-white/10 hover:!border-white/40"
              onClick={() => setRetryKey((k) => k + 1)}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Reconnect
            </Button>
          )}
          <Button type="button" size="sm" variant="danger" onClick={onLeave}>
            <PhoneOff className="h-4 w-4" aria-hidden="true" />
            {leaveLabel}
          </Button>
        </div>
      </div>

      {/* Non-PHI session diagnostics bar so stale builds & peer/track mismatches are visible immediately */}
      <div
        data-testid="video-diagnostics"
        className="border-t border-white/10 bg-[#0B131C] px-3 sm:px-4 py-1.5 font-mono text-[11px] text-[#9FB0A8] flex flex-wrap items-center gap-x-3 gap-y-0.5"
      >
        <span>Room: {joinInfo.roomName}</span>
        <span>Provider: {joinInfo.provider}</span>
        <span>
          Peers: {remoteConnected ? Math.max(diag.remoteCount, isLiveKit ? 0 : 1) : 0} (DB:{' '}
          {peerPresent ? 'yes' : 'no'})
        </span>
        <span>
          Local: mic {effectiveAudioEnabled ? 'on' : 'off'} / cam {effectiveVideoEnabled ? 'on' : 'off'}
        </span>
        {isLiveKit && (
          <span>
            Remote: v{diag.remoteVideoCount} a{diag.remoteAudioCount}
          </span>
        )}
        <span>Build: {APP_COMMIT}</span>
      </div>
    </div>
  );
}
