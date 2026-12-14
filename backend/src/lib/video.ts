import crypto from 'node:crypto';
import { AppError } from './errors.js';

export type VideoProviderName = 'daily' | 'fake' | 'livekit';

export interface VideoRoomInfo {
  provider: VideoProviderName;
  roomName: string;
  roomUrl: string;
  expiresAt: Date;
}

export interface CreateParticipantTokenInput {
  roomName: string;
  userId: string;
  userName: string;
  role: 'patient' | 'doctor';
  expiresAt: Date;
}

export interface VideoProvider {
  readonly name: VideoProviderName;
  ensurePrivateRoom(input: { appointmentId: string; expiresAt: Date }): Promise<VideoRoomInfo>;
  createParticipantToken(input: CreateParticipantTokenInput): Promise<string>;
}

/**
 * Daily.co REST API adapter.
 * Recording and transcription are explicitly disabled by default for telehealth privacy.
 * Free-tier limits: 10,000 free participant-minutes/month; private rooms set `exp` and
 * `eject_at_room_exp` so active room pools stay bounded cleanly.
 */
export class DailyVideoProvider implements VideoProvider {
  public readonly name = 'daily' as const;
  private readonly apiKey: string;
  private readonly baseUrl = 'https://api.daily.co/v1';

  constructor(apiKey: string) {
    if (!apiKey.trim()) {
      throw new Error('DAILY_API_KEY is required when VIDEO_PROVIDER=daily');
    }
    this.apiKey = apiKey.trim();
  }

  private async dailyRequest<T>(path: string, init: RequestInit): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }
    if (!res.ok) {
      const errMsg = typeof parsed.info === 'string' ? parsed.info : `Daily API error (${res.status})`;
      throw new AppError(502, 'VIDEO_PROVIDER_ERROR', errMsg);
    }
    return parsed as T;
  }

  async ensurePrivateRoom(input: { appointmentId: string; expiresAt: Date }): Promise<VideoRoomInfo> {
    const roomName = `hc-${input.appointmentId.replace(/-/g, '').slice(0, 20)}`;
    const expEpoch = Math.floor(input.expiresAt.getTime() / 1000);

    try {
      const created = await this.dailyRequest<{ name: string; url: string }>('/rooms', {
        method: 'POST',
        body: JSON.stringify({
          name: roomName,
          privacy: 'private',
          properties: {
            exp: expEpoch,
            eject_at_room_exp: true,
            enable_chat: true,
            enable_screenshare: false,
            enable_prejoin_ui: false,
            // Recording and transcription remain disabled by default
          },
        }),
      });

      return {
        provider: 'daily',
        roomName: created.name,
        roomUrl: created.url,
        expiresAt: input.expiresAt,
      };
    } catch (err) {
      if (err instanceof AppError && err.message.toLowerCase().includes('already exists')) {
        const existing = await this.dailyRequest<{ name: string; url: string }>(
          `/rooms/${encodeURIComponent(roomName)}`,
          { method: 'GET' },
        );
        return {
          provider: 'daily',
          roomName: existing.name,
          roomUrl: existing.url,
          expiresAt: input.expiresAt,
        };
      }
      throw err;
    }
  }

  async createParticipantToken(input: CreateParticipantTokenInput): Promise<string> {
    const expEpoch = Math.floor(input.expiresAt.getTime() / 1000);
    const created = await this.dailyRequest<{ token: string }>('/meeting-tokens', {
      method: 'POST',
      body: JSON.stringify({
        properties: {
          room_name: input.roomName,
          user_id: input.userId,
          user_name: input.userName,
          is_owner: input.role === 'doctor',
          enable_screenshare: input.role === 'doctor',
          start_video_off: false,
          start_audio_off: false,
          exp: expEpoch,
        },
      }),
    });
    return created.token;
  }
}

/**
 * Deterministic in-process provider for local development, CI, and Playwright E2E calls.
 * Produces short-lived HMAC-signed participant tokens without external network requests.
 */
export class FakeVideoProvider implements VideoProvider {
  public readonly name = 'fake' as const;
  private readonly signingSecret: string;

  constructor(signingSecret = 'fake-video-dev-signing-secret') {
    this.signingSecret = signingSecret;
  }

  async ensurePrivateRoom(input: { appointmentId: string; expiresAt: Date }): Promise<VideoRoomInfo> {
    const roomName = `hc-${input.appointmentId.replace(/-/g, '').slice(0, 20)}`;
    return {
      provider: 'fake',
      roomName,
      roomUrl: `https://fake-video.local/rooms/${roomName}`,
      expiresAt: input.expiresAt,
    };
  }

  async createParticipantToken(input: CreateParticipantTokenInput): Promise<string> {
    const payload = Buffer.from(
      JSON.stringify({
        room: input.roomName,
        sub: input.userId,
        role: input.role,
        exp: Math.floor(input.expiresAt.getTime() / 1000),
      }),
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.signingSecret)
      .update(payload)
      .digest('base64url');
    return `fake_${payload}.${sig}`;
  }
}
