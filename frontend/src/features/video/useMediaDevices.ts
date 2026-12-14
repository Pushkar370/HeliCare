import { useCallback, useEffect, useRef, useState } from 'react';

export type MediaCheckStatus =
  | 'checking'
  | 'ready'
  | 'no_camera_audio_only'
  | 'permission_denied'
  | 'no_devices'
  | 'unsupported';

export interface MediaDevicesState {
  status: MediaCheckStatus;
  errorDetail: string | null;
  stream: MediaStream | null;
  audioEnabled: boolean;
  videoEnabled: boolean;
  hasAudioTrack: boolean;
  hasVideoTrack: boolean;
  retryCheck: () => Promise<void>;
  toggleAudio: () => void;
  toggleVideo: () => void;
  stopAll: () => void;
}

export function playSpeakerTestTone(): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        resolve(false);
        return;
      }
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
      setTimeout(() => {
        void ctx.close().catch(() => {});
        resolve(true);
      }, 380);
    } catch {
      resolve(false);
    }
  });
}

function getDomErrorName(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    return String((err as { name: unknown }).name);
  }
  return '';
}

export function useMediaDevices(autoProbe = true): MediaDevicesState {
  const [status, setStatus] = useState<MediaCheckStatus>('checking');
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const streamRef = useRef<MediaStream | null>(null);

  const stopAll = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
      setStream(null);
    }
  }, []);

  const probeDevices = useCallback(async () => {
    stopAll();
    setStatus('checking');
    setErrorDetail(null);

    if (
      typeof window === 'undefined' ||
      !window.navigator?.mediaDevices ||
      typeof window.navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setStatus('unsupported');
      setErrorDetail(
        'Your browser does not support WebRTC camera and microphone access (getUserMedia). Try a current Chrome, Edge, Safari, or Firefox version over HTTPS.',
      );
      return;
    }

    try {
      const avStream = await window.navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: true,
      });
      streamRef.current = avStream;
      setStream(avStream);
      setAudioEnabled(true);
      setVideoEnabled(avStream.getVideoTracks().length > 0);
      setStatus(avStream.getVideoTracks().length > 0 ? 'ready' : 'no_camera_audio_only');
    } catch (err) {
      const name = getDomErrorName(err);
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        setStatus('permission_denied');
        setErrorDetail(
          'Camera or microphone permission was denied. Allow access in your browser site settings, then select Retry device check.',
        );
        return;
      }

      // Camera missing or busy: gracefully try audio-only fallback
      if (
        name === 'NotFoundError' ||
        name === 'DevicesNotFoundError' ||
        name === 'OverconstrainedError' ||
        name === 'NotReadableError'
      ) {
        try {
          const audioOnly = await window.navigator.mediaDevices.getUserMedia({
            audio: true,
            video: false,
          });
          streamRef.current = audioOnly;
          setStream(audioOnly);
          setAudioEnabled(true);
          setVideoEnabled(false);
          setStatus('no_camera_audio_only');
          setErrorDetail('No camera detected. Audio-only consultation mode is active.');
          return;
        } catch (audioErr) {
          const audioName = getDomErrorName(audioErr);
          if (audioName === 'NotAllowedError' || audioName === 'PermissionDeniedError') {
            setStatus('permission_denied');
            setErrorDetail(
              'Microphone permission was denied. Allow microphone access in browser settings to join by audio.',
            );
            return;
          }
          setStatus('no_devices');
          setErrorDetail('No working camera or microphone was detected on this device.');
          return;
        }
      }

      setStatus('no_devices');
      setErrorDetail('Unable to initialize media devices. Check hardware permissions and retry.');
    }
  }, [stopAll]);

  useEffect(() => {
    if (autoProbe) {
      void probeDevices();
    }
    return () => {
      stopAll();
    };
  }, [autoProbe, probeDevices, stopAll]);

  const toggleAudio = useCallback(() => {
    const s = streamRef.current;
    if (!s) return;
    const next = !audioEnabled;
    for (const track of s.getAudioTracks()) {
      track.enabled = next;
    }
    setAudioEnabled(next);
  }, [audioEnabled]);

  const toggleVideo = useCallback(() => {
    const s = streamRef.current;
    if (!s || s.getVideoTracks().length === 0) return;
    const next = !videoEnabled;
    for (const track of s.getVideoTracks()) {
      track.enabled = next;
    }
    setVideoEnabled(next);
  }, [videoEnabled]);

  return {
    status,
    errorDetail,
    stream,
    audioEnabled,
    videoEnabled,
    hasAudioTrack: (stream?.getAudioTracks().length ?? 0) > 0,
    hasVideoTrack: (stream?.getVideoTracks().length ?? 0) > 0,
    retryCheck: probeDevices,
    toggleAudio,
    toggleVideo,
    stopAll,
  };
}
