import { ApiClientError, ApiErrorEnvelope, AuthResult, AuthUser } from './types';

let memoryAccessToken: string | null = null;
let inFlightRefresh: Promise<AuthResult | null> | null = null;
let sessionExpiredHandler: (() => void) | null = null;

export function setAccessToken(token: string | null) {
  memoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return memoryAccessToken;
}

export function registerSessionExpiredHandler(handler: () => void) {
  sessionExpiredHandler = handler;
}

function parseErrorEnvelope(status: number, raw: unknown): ApiClientError {
  if (
    raw &&
    typeof raw === 'object' &&
    'error' in raw &&
    raw.error &&
    typeof raw.error === 'object'
  ) {
    const e = (raw as ApiErrorEnvelope).error;
    return new ApiClientError(
      status,
      typeof e.code === 'string' ? e.code : 'REQUEST_FAILED',
      typeof e.message === 'string' ? e.message : 'Request failed.',
      Array.isArray(e.details) ? e.details : [],
      e.requestId,
    );
  }
  return new ApiClientError(status, 'REQUEST_FAILED', `Request failed with status ${status}`);
}

async function performRefresh(): Promise<AuthResult | null> {
  try {
    const res = await fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'X-CSRF-Check': '1',
      },
    });
    if (!res.ok) {
      memoryAccessToken = null;
      return null;
    }
    const data = (await res.json()) as AuthResult;
    memoryAccessToken = data.accessToken ?? null;
    return data;
  } catch {
    memoryAccessToken = null;
    return null;
  }
}

/**
 * Single in-flight session refresh shared across initial app bootstrap
 * and concurrent 401 retries.
 */
export async function refreshSessionShared(): Promise<AuthResult | null> {
  if (!inFlightRefresh) {
    inFlightRefresh = performRefresh().finally(() => {
      inFlightRefresh = null;
    });
  }
  return inFlightRefresh;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  skipAuth?: boolean;
  skipAutoRefresh?: boolean;
  csrfProtected?: boolean;
  signal?: AbortSignal;
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
  _hasRetried = false,
): Promise<T> {
  const {
    method = 'GET',
    body,
    headers = {},
    skipAuth = false,
    skipAutoRefresh = false,
    csrfProtected = false,
    signal,
  } = options;

  const requestHeaders: Record<string, string> = { ...headers };
  let encodedBody: BodyInit | undefined;

  if (body instanceof FormData) {
    encodedBody = body;
  } else if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
    encodedBody = JSON.stringify(body);
  }

  if (csrfProtected) {
    requestHeaders['X-CSRF-Check'] = '1';
  }

  if (!skipAuth && memoryAccessToken) {
    requestHeaders.Authorization = `Bearer ${memoryAccessToken}`;
  }

  const res = await fetch(path, {
    method,
    credentials: 'include',
    headers: requestHeaders,
    body: encodedBody,
    signal,
  });

  if (res.status === 401 && !skipAutoRefresh && !_hasRetried) {
    const refreshed = await refreshSessionShared();
    if (refreshed?.accessToken) {
      return apiRequest<T>(path, options, true);
    }
    if (sessionExpiredHandler) {
      sessionExpiredHandler();
    }
    throw new ApiClientError(
      401,
      'SESSION_EXPIRED',
      'Your session has expired. Please sign in again.',
    );
  }

  const contentType = res.headers.get('content-type') ?? '';
  const payload = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    throw parseErrorEnvelope(res.status, payload);
  }

  return payload as T;
}

export async function restoreAuthSession(): Promise<AuthUser | null> {
  const refreshed = await refreshSessionShared();
  return refreshed?.user ?? null;
}
