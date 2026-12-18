import { useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Calendar,
  CheckCheck,
  FileText,
  Home,
  Pill,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { TopNavLayout } from '../../components/layouts/TopNavLayout';
import { Badge, Button, useToast } from '../../components/ui';
import { notificationsApi, patientApi } from '../../lib/api/endpoints';
import { formatIstShortDateTime } from '../../lib/formatDate';
import { cn } from '../../lib/cn';

export function PatientShell() {
  const { user, logout, isDemoMode } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [bellOpen, setBellOpen] = useState(false);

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

  const upcomingCountQuery = useQuery({
    queryKey: ['appointments', 'badge-count'],
    queryFn: () => patientApi.listAppointments({ status: 'booked', page: 1, limit: 1 }),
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
    if (p.startsWith('/patient/doctors')) return 'doctors';
    if (p.startsWith('/patient/appointments')) return 'appointments';
    if (p.startsWith('/patient/prescriptions')) return 'prescriptions';
    if (p.startsWith('/patient/records')) return 'records';
    if (p.startsWith('/patient/privacy')) return 'privacy';
    if (p.startsWith('/patient/profile')) return 'profile';
    if (p.startsWith('/patient/notifications')) return 'notifications';
    return 'overview';
  })();

  const routeByNavId: Record<string, string> = {
    overview: '/patient',
    doctors: '/patient/doctors',
    appointments: '/patient/appointments',
    prescriptions: '/patient/prescriptions',
    records: '/patient/records',
    privacy: '/patient/privacy',
  };

  const bookedCount = upcomingCountQuery.data?.pagination.total ?? 0;

  const navItems = [
    { id: 'overview', label: 'Overview', icon: <Home className="h-4 w-4" /> },
    { id: 'doctors', label: 'Find a Doctor', icon: <Stethoscope className="h-4 w-4" /> },
    {
      id: 'appointments',
      label: 'Appointments',
      icon: <Calendar className="h-4 w-4" />,
      badge: bookedCount > 0 ? String(bookedCount) : undefined,
    },
    { id: 'prescriptions', label: 'Prescriptions', icon: <Pill className="h-4 w-4" /> },
    { id: 'records', label: 'Health Records', icon: <FileText className="h-4 w-4" /> },
    { id: 'privacy', label: 'Privacy & Rights', icon: <ShieldCheck className="h-4 w-4" /> },
  ];

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const verificationBanner =
    user && !user.emailVerified ? (
      <div className="border-b border-status-warning/30 bg-status-warning-bg/70">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-2.5 text-body-sm text-status-warning">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Verify your email address before booking an appointment with a clinic doctor.
            </span>
          </div>
          <Link to="/verify-email">
            <Button size="sm" variant="secondary">
              Verify email now
            </Button>
          </Link>
        </div>
      </div>
    ) : undefined;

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
          to="/patient/notifications"
          onClick={() => setBellOpen(false)}
          className="text-caption font-medium text-action hover:underline"
        >
          View all notifications
        </Link>
      </div>
    </div>
  ) : undefined;

  return (
    <TopNavLayout
      items={navItems}
      activeId={activeId}
      onSelect={(id) => {
        setBellOpen(false);
        navigate(routeByNavId[id] ?? '/patient');
      }}
      userLabel={user?.fullName ?? 'Patient'}
      unreadCount={unreadQuery.data?.unreadCount ?? 0}
      onBellClick={() => setBellOpen((v) => !v)}
      bellPanel={bellPanel}
      onProfileClick={() => {
        setBellOpen(false);
        navigate('/patient/profile');
      }}
      onLogout={handleLogout}
      banner={
        isDemoMode || verificationBanner ? (
          <div className="space-y-2">
            {isDemoMode && (
              <div
                role="status"
                className="rounded-control border border-border-hairline bg-[#FDF3DF] px-4 py-2 text-center text-caption font-semibold text-[#1C2622]"
              >
                Demo — synthetic data only · do not enter real patient info
              </div>
            )}
            {verificationBanner}
          </div>
        ) : undefined
      }
    >
      <div
        key={location.pathname.endsWith('/call') ? 'patient-call-static' : location.pathname}
        className={location.pathname.endsWith('/call') ? undefined : 'hc-route-enter'}
      >
        <Outlet />
      </div>
    </TopNavLayout>
  );
}
