import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  registerSessionExpiredHandler,
  restoreAuthSession,
  setAccessToken,
} from '../lib/api/client';
import { authApi, demoApi, healthApi } from '../lib/api/endpoints';
import { AuthUser } from '../lib/api/types';
import { useToast } from '../components/ui';

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  isDemoMode: boolean;
  videoSimulated: boolean;
  sessionExpired: boolean;
  clearSessionExpired: () => void;
  login: (
    email: string,
    password: string,
  ) => Promise<{ mfaRequired: true; mfaChallengeToken: string; user: AuthUser } | { mfaRequired: false; user: AuthUser }>;
  loginDemoRole: (role: 'patient' | 'doctor' | 'admin') => Promise<AuthUser>;
  completeMfaLogin: (challengeToken: string, code: string) => Promise<AuthUser>;
  register: (payload: {
    email: string;
    password: string;
    fullName: string;
    dateOfBirth: string;
    phone?: string;
    acceptDataProcessing: true;
    acceptTelehealthTerms: true;
  }) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [isDemoMode, setIsDemoMode] = useState(() => {
    const metaEnv = (import.meta as unknown as { env?: { VITE_APP_ENV?: string } }).env;
    return metaEnv?.VITE_APP_ENV === 'demo';
  });
  const [videoSimulated, setVideoSimulated] = useState(false);

  useEffect(() => {
    let active = true;
    healthApi
      .status()
      .then((h) => {
        if (!active) return;
        if (typeof h.demo === 'boolean') setIsDemoMode(h.demo);
        if (typeof h.videoSimulated === 'boolean') setVideoSimulated(h.videoSimulated);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    restoreAuthSession()
      .then(async (restoredUser) => {
        if (!active || !restoredUser) {
          if (active) setUser(null);
          return;
        }
        try {
          const meRes = await authApi.me();
          if (active) {
            setUser({
              id: meRes.user.id,
              email: meRes.user.email,
              fullName: meRes.user.fullName,
              role: meRes.user.role,
              emailVerified: meRes.user.emailVerified,
              mfaEnabled: meRes.user.mfaEnabled,
              mfaSetupRequired: meRes.user.mfaSetupRequired,
            });
          }
        } catch {
          if (active) setUser(restoredUser);
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    registerSessionExpiredHandler(() => {
      setAccessToken(null);
      queryClient.clear();
      setUser((prev) => {
        if (prev) {
          setSessionExpired(true);
          pushToast({
            tone: 'warning',
            title: 'Session expired',
            description: 'Please sign in again to continue.',
          });
        }
        return null;
      });
    });
  }, [queryClient, pushToast]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await authApi.login({ email, password });
      if (res.mfaRequired && res.mfaChallengeToken) {
        return {
          mfaRequired: true as const,
          mfaChallengeToken: res.mfaChallengeToken,
          user: res.user,
        };
      }
      setAccessToken(res.accessToken ?? null);
      setSessionExpired(false);
      queryClient.clear();
      setUser(res.user);
      return {
        mfaRequired: false as const,
        user: res.user,
      };
    },
    [queryClient],
  );

  const loginDemoRole = useCallback(
    async (role: 'patient' | 'doctor' | 'admin') => {
      const res = await demoApi.login(role);
      setAccessToken(res.accessToken);
      setSessionExpired(false);
      queryClient.clear();
      setUser(res.user);
      return res.user;
    },
    [queryClient],
  );

  const completeMfaLogin = useCallback(
    async (challengeToken: string, code: string) => {
      const res = await authApi.completeMfaLogin({ challengeToken, code });
      setAccessToken(res.accessToken);
      setSessionExpired(false);
      queryClient.clear();
      setUser(res.user);
      return res.user;
    },
    [queryClient],
  );

  const register = useCallback(
    async (payload: {
      email: string;
      password: string;
      fullName: string;
      dateOfBirth: string;
      phone?: string;
      acceptDataProcessing: true;
      acceptTelehealthTerms: true;
    }) => {
      const res = await authApi.register(payload);
      setAccessToken(res.accessToken ?? null);
      setSessionExpired(false);
      queryClient.clear();
      setUser(res.user);
      return res.user;
    },
    [queryClient],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Clear client state even if cookie was already invalidated
    } finally {
      setAccessToken(null);
      setSessionExpired(false);
      setUser(null);
      queryClient.clear();
    }
  }, [queryClient]);

  const refreshUser = useCallback(async () => {
    try {
      const res = await authApi.me();
      setUser({
        id: res.user.id,
        email: res.user.email,
        fullName: res.user.fullName,
        role: res.user.role,
        emailVerified: res.user.emailVerified,
        mfaEnabled: res.user.mfaEnabled,
        mfaSetupRequired: res.user.mfaSetupRequired,
      });
    } catch {
      // Leave session handling to API client
    }
  }, []);

  const clearSessionExpired = useCallback(() => setSessionExpired(false), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isDemoMode,
        videoSimulated,
        sessionExpired,
        clearSessionExpired,
        login,
        loginDemoRole,
        completeMfaLogin,
        register,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return ctx;
}
