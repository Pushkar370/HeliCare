import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { apiRequest, getAccessToken, setAccessToken } from '../lib/api/client';
import { AuthProvider, useAuth } from './AuthContext';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function Harness() {
  const { user, isLoading, sessionExpired, login, logout } = useAuth();
  return (
    <div>
      <span data-testid="loading">{String(isLoading)}</span>
      <span data-testid="user">{user ? `${user.email}:${user.role}` : 'none'}</span>
      <span data-testid="expired">{String(sessionExpired)}</span>
      <button
        type="button"
        onClick={() => {
          void login('pat@heli.local', 'StrongPass12!');
        }}
      >
        do-login
      </button>
      <button
        type="button"
        onClick={() => {
          void logout();
        }}
      >
        do-logout
      </button>
    </div>
  );
}

function renderWithProviders(queryClient: QueryClient) {
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <Harness />
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('AuthContext & single-flight token refresh', () => {
  beforeEach(() => {
    setAccessToken(null);
  });

  it('restores session via POST /api/auth/refresh with X-CSRF-Check and loads /api/auth/me', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/auth/refresh') {
        expect(init?.method).toBe('POST');
        expect((init?.headers as Record<string, string>)['X-CSRF-Check']).toBe('1');
        expect(init?.credentials).toBe('include');
        return jsonResponse({
          accessToken: 'restored-jwt',
          user: {
            id: 'u-1',
            email: 'meera@heli.local',
            fullName: 'Meera Nair',
            role: 'patient',
            emailVerified: true,
          },
        });
      }
      if (url === '/api/auth/me') {
        expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer restored-jwt');
        return jsonResponse({
          user: {
            id: 'u-1',
            email: 'meera@heli.local',
            fullName: 'Meera Nair',
            role: 'patient',
            emailVerified: true,
            mfaEnabled: false,
            mfaSetupRequired: false,
          },
        });
      }
      return jsonResponse({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    const qc = new QueryClient();
    renderWithProviders(qc);

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });
    expect(screen.getByTestId('user')).toHaveTextContent('meera@heli.local:patient');
    expect(getAccessToken()).toBe('restored-jwt');
  });

  it('deduplicates concurrent 401 silent refreshes into a single /api/auth/refresh request', async () => {
    let refreshCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const authHeader = (init?.headers as Record<string, string> | undefined)?.Authorization;

      if (url === '/api/auth/refresh') {
        refreshCount += 1;
        await new Promise((r) => setTimeout(r, 20));
        return jsonResponse({
          accessToken: 'fresh-jwt',
          user: {
            id: 'u-1',
            email: 'meera@heli.local',
            fullName: 'Meera Nair',
            role: 'patient',
            emailVerified: true,
          },
        });
      }

      if (url.startsWith('/api/test/resource')) {
        if (authHeader === 'Bearer fresh-jwt') {
          return jsonResponse({ ok: true, url });
        }
        return jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }, 401);
      }

      return jsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    setAccessToken('stale-jwt');
    const results = await Promise.all([
      apiRequest<{ ok: boolean; url: string }>('/api/test/resource-1'),
      apiRequest<{ ok: boolean; url: string }>('/api/test/resource-2'),
      apiRequest<{ ok: boolean; url: string }>('/api/test/resource-3'),
    ]);

    expect(refreshCount).toBe(1);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(getAccessToken()).toBe('fresh-jwt');
  });

  it('triggers sessionExpired handler when silent refresh returns 401 and clears cache on logout', async () => {
    let sessionValid = true;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/auth/refresh') {
        if (!sessionValid) {
          return jsonResponse({ error: { code: 'SESSION_EXPIRED', message: 'Expired' } }, 401);
        }
        return jsonResponse({
          accessToken: 'jwt-1',
          user: {
            id: 'u-1',
            email: 'meera@heli.local',
            fullName: 'Meera Nair',
            role: 'patient',
            emailVerified: true,
          },
        });
      }
      if (url === '/api/auth/me') {
        return jsonResponse({
          user: {
            id: 'u-1',
            email: 'meera@heli.local',
            fullName: 'Meera Nair',
            role: 'patient',
            emailVerified: true,
          },
        });
      }
      if (url === '/api/protected') {
        return jsonResponse({ error: { code: 'UNAUTHORIZED', message: 'Token expired' } }, 401);
      }
      if (url === '/api/auth/logout') {
        return jsonResponse({ ok: true });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal('fetch', fetchMock);

    const qc = new QueryClient();
    qc.setQueryData(['sensitive-patient-data'], { diagnosis: 'Private' });
    renderWithProviders(qc);

    await waitFor(() => {
      expect(screen.getByTestId('user')).toHaveTextContent('meera@heli.local:patient');
    });

    sessionValid = false;
    await expect(apiRequest('/api/protected')).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });

    await waitFor(() => {
      expect(screen.getByTestId('expired')).toHaveTextContent('true');
      expect(screen.getByTestId('user')).toHaveTextContent('none');
    });
    expect(qc.getQueryData(['sensitive-patient-data'])).toBeUndefined();

    await act(async () => {
      screen.getByText('do-logout').click();
    });
    expect(getAccessToken()).toBeNull();
  });
});
