import { Link, useLocation } from 'react-router-dom';
import { AlertOctagon, Lock, ShieldAlert } from 'lucide-react';
import { BrandMark } from '../components/layouts/BrandMark';
import { Button, Card, CardContent } from '../components/ui';
import { useAuth } from '../app/AuthContext';
import { getHomePathForRole } from '../app/RouteGuards';

export interface StatusErrorPageProps {
  status: 401 | 403 | 404;
}

const COPY: Record<
  401 | 403 | 404,
  { codeLabel: string; title: string; message: string; icon: typeof Lock }
> = {
  401: {
    codeLabel: 'HTTP 401 · Sign in required',
    title: 'Your session is required to open this page',
    message:
      'Sign in with your Heli Care credentials to access appointments, prescriptions, and health records.',
    icon: Lock,
  },
  403: {
    codeLabel: 'HTTP 403 · Access restricted',
    title: 'This workspace belongs to another clinical role',
    message:
      'Your account does not hold permission for this screen. Return to your portal or sign in with an authorized account.',
    icon: ShieldAlert,
  },
  404: {
    codeLabel: 'HTTP 404 · Page not found',
    title: 'We could not find that clinical route',
    message:
      'Check the web address or head back to the clinic overview or sign-in screen.',
    icon: AlertOctagon,
  },
};

export function StatusErrorPage({ status }: StatusErrorPageProps) {
  const location = useLocation();
  const { user } = useAuth();
  const meta = COPY[status];
  const Icon = meta.icon;

  return (
    <div className="min-h-screen bg-canvas text-ink-primary flex flex-col">
      <header className="border-b border-border-hairline bg-surface">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="rounded-btn focus-visible:outline-action">
            <BrandMark />
          </Link>
          <Link to="/" className="text-body-sm font-medium text-ink-secondary hover:text-ink-primary">
            Clinic overview
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-lg flex-1 items-center px-4 py-12">
        <Card className="w-full">
          <CardContent className="p-7 space-y-5">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-card bg-subtle text-brand">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="font-mono text-caption text-ink-secondary">{meta.codeLabel}</p>
            </div>

            <div className="space-y-2">
              <h1 className="text-title-lg font-semibold text-ink-primary">{meta.title}</h1>
              <p className="text-body-sm text-ink-secondary">{meta.message}</p>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              {status === 401 && (
                <Link to="/login" state={{ from: location.pathname }}>
                  <Button variant="primary">Sign in to Heli Care</Button>
                </Link>
              )}
              {status === 403 && user && (
                <Link to={getHomePathForRole(user.role)}>
                  <Button variant="primary">Go to my dashboard</Button>
                </Link>
              )}
              {status === 404 && (
                <Link to={user ? getHomePathForRole(user.role) : '/'}>
                  <Button variant="primary">
                    {user ? 'Return to dashboard' : 'Back to home'}
                  </Button>
                </Link>
              )}
              <Link to="/">
                <Button variant="secondary">Clinic home</Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
