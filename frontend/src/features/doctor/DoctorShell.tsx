import { useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  CalendarClock,
  CheckCheck,
  ClipboardList,
  Pill,
} from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { SidebarRailLayout } from '../../components/layouts/SidebarRailLayout';
import { Badge, useToast } from '../../components/ui';
import { doctorApi, notificationsApi } from '../../lib/api/endpoints';
import { formatIstShortDateTime } from '../../lib/formatDate';
import { cn } from '../../lib/cn';

export function DoctorShell() {
  const { user, logout, isDemoMode } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [bellOpen, setBellOpen] = useState(false);

  const profileQuery = useQuery({
    queryKey: ['doctor', 'profile'],
    queryFn: () => doctorApi.getProfile(),
  });

  const unreadQuery = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: () => notificationsApi.unreadCount(),
    refetchInterval: 60_000,
  });

  const recentNotifsQuery = useQuery({
    queryKey: ['notifications', 'bell-preview'],
    queryFn: () => notificationsApi.list({ page: 1, limit: 5 }),
    enabled: bellOpen,
  });

  const bookedCountQuery = useQuery({
    queryKey: ['doctor', 'appointments', 'booked-badge'],
    queryFn: () => doctorApi.listAppointments({ status: 'booked', page: 1, limit: 1 }),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => notificationsApi.markRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      pushToast({ tone: 'success', title: 'All notifications marked read' });
    },
  });

  const activeId = (() => {
    const p = location.pathname;
    if (p.startsWith('/doctor/availability')) return 'availability';
    if (p.startsWith('/doctor/prescriptions')) return 'prescriptions';
    if (p.startsWith('/doctor/notifications')) return 'notifications';
    if (p.startsWith('/doctor/profile')) return 'profile';
    return 'schedule';
  })();

  const routeByNavId: Record<string, string> = {
    schedule: '/doctor',
    availability: '/doctor/availability',
    prescriptions: '/doctor/prescriptions',
    notifications: '/doctor/notifications',
    profile: '/doctor/profile',
  };

  const pendingConfirmCount = bookedCountQuery.data?.pagination.total ?? 0;

  const navItems = [
    {
      id: 'schedule',
      label: 'Schedule & Queue',
      icon: <ClipboardList className="h-4 w-4" />,
      badge: pendingConfirmCount > 0 ? String(pendingConfirmCount) : undefined,
    },
    { id: 'availability', label: 'Availability & Slots', icon: <CalendarClock className="h-4 w-4" /> },
    { id: 'prescriptions', label: 'Prescriptions', icon: <Pill className="h-4 w-4" /> },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="h-4 w-4" /> },
  ];

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const doctorProfile = profileQuery.data?.doctor;

  const bellPanel = bellOpen ? (
    <div
      role="region"
      aria-label="Recent notifications"
      className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-modal border border-border-hairline bg-surface shadow-elevated z-40"
    >
      <div className="flex items-center justify-between border-b border-border-hairline px-4 py-3">
        <span className="text-body-sm font-semibold text-ink-primary">Notifications</span>
        <button
          type="button"
          onClick={() => markAllMutation.mutate()}
          disabled={markAllMutation.isPending}
          className="inline-flex items-center gap-1 text-caption font-medium text-action hover:underline disabled:opacity-50"
        >
          <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Mark all read
        </button>
      </div>
      <div className="max-h-72 overflow-y-auto divide-y divide-border-hairline">
        {recentNotifsQuery.isLoading ? (
          <p className="p-4 text-caption text-ink-secondary">Loading notifications…</p>
        ) : recentNotifsQuery.data?.notifications.length === 0 ? (
          <p className="p-4 text-caption text-ink-secondary">No notifications yet.</p>
        ) : (
          recentNotifsQuery.data?.notifications.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => {
                if (!n.readAt) markReadMutation.mutate(n.id);
              }}
              className={cn(
                'w-full text-left px-4 py-3 hover:bg-subtle/60 transition-colors space-y-1',
                !n.readAt ? 'bg-action-tint/30' : '',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-caption font-semibold text-ink-primary truncate">{n.title}</p>
                {!n.readAt && <Badge tone="cobalt">New</Badge>}
              </div>
              <p className="text-caption text-ink-secondary line-clamp-2">{n.body}</p>
              <p className="text-caption font-mono text-ink-muted">
                {formatIstShortDateTime(n.createdAt)}
              </p>
            </button>
          ))
        )}
      </div>
      <div className="border-t border-border-hairline px-4 py-2.5 text-center">
        <Link
          to="/doctor/notifications"
          onClick={() => setBellOpen(false)}
          className="text-caption font-medium text-action hover:underline"
        >
          View all notifications
        </Link>
      </div>
    </div>
  ) : undefined;

  return (
    <SidebarRailLayout
      items={navItems}
      activeId={activeId}
      onSelect={(id) => {
        setBellOpen(false);
        navigate(routeByNavId[id] ?? '/doctor');
      }}
      clinicianName={doctorProfile?.fullName ?? user?.fullName ?? 'Clinician'}
      specialty={
        doctorProfile
          ? `${doctorProfile.specialty} • ${doctorProfile.licenseNumber}`
          : 'Loading profile…'
      }
      isVerified={doctorProfile?.isVerified ?? true}
      unreadCount={unreadQuery.data?.unreadCount ?? 0}
      onBellClick={() => setBellOpen((v) => !v)}
      bellPanel={bellPanel}
      onProfileClick={() => {
        setBellOpen(false);
        navigate('/doctor/profile');
      }}
      onLogout={handleLogout}
    >
      {isDemoMode && (
        <div
          role="status"
          className="mb-4 rounded-control border border-border-hairline bg-[#FDF3DF] px-4 py-2 text-center text-caption font-semibold text-[#1C2622]"
        >
          Demo — synthetic data only · do not enter real patient info
        </div>
      )}
      {user?.mfaSetupRequired && (
        <div
          role="status"
          className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-control border border-status-warning/40 bg-status-warning-bg px-4 py-3 text-body-sm"
        >
          <span className="text-ink-primary font-medium">
            Mandatory clinician security: enroll your TOTP authenticator app to finish securing your account.
          </span>
          <Link to="/doctor/profile#mfa" className="text-caption font-semibold text-action hover:underline">
            Enroll MFA now
          </Link>
        </div>
      )}
      <div
        key={location.pathname.endsWith('/call') ? 'doctor-call-static' : location.pathname}
        className={location.pathname.endsWith('/call') ? undefined : 'hc-route-enter'}
      >
        <Outlet />
      </div>
    </SidebarRailLayout>
  );
}
