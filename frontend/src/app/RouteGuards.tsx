import React from 'react';
import { Navigate } from 'react-router-dom';
import { UserRole } from '../lib/api/types';
import { useAuth } from './AuthContext';
import { SkeletonCard } from '../components/ui';
import { StatusErrorPage } from '../pages/StatusErrorPage';

function AuthLoadingShell() {
  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center px-4">
      <div className="w-full max-w-md space-y-4">
        <SkeletonCard />
        <p className="text-center text-caption text-ink-secondary">
          Restoring secure clinical session…
        </p>
      </div>
    </div>
  );
}

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  if (isLoading) return <AuthLoadingShell />;
  if (!user) return <StatusErrorPage status={401} />;
  return <>{children}</>;
}

export function RequireRole({
  allowedRoles,
  children,
}: {
  allowedRoles: UserRole[];
  children: React.ReactNode;
}) {
  const { user, isLoading } = useAuth();
  if (isLoading) return <AuthLoadingShell />;
  if (!user) return <StatusErrorPage status={401} />;
  if (user.mustChangePassword) return <Navigate to="/change-password" replace />;
  if (!allowedRoles.includes(user.role)) return <StatusErrorPage status={403} />;
  return <>{children}</>;
}

export function getHomePathForRole(role: UserRole): string {
  switch (role) {
    case 'patient':
      return '/patient';
    case 'doctor':
      return '/doctor';
    case 'admin':
      return '/admin';
  }
}
