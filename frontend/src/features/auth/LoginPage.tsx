import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, KeyRound } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { getHomePathForRole } from '../../app/RouteGuards';
import { AuthUser } from '../../lib/api/types';
import { Button, Input, getErrorMessage, useToast } from '../../components/ui';
import { AuthShell } from './AuthShell';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { login, completeMfaLogin, isDemoMode, sessionExpired, clearSessionExpired } = useAuth();
  const showDemoHints = isDemoMode || Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [serverError, setServerError] = useState<string | null>(null);

  const [mfaChallenge, setMfaChallenge] = useState<{
    token: string;
    user: AuthUser;
  } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaSubmitting, setMfaSubmitting] = useState(false);

  const fromPath = (location.state as { from?: string } | null)?.from;

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const navigateAfterAuth = (user: AuthUser) => {
    if (user.mustChangePassword) {
      pushToast({
        tone: 'warning',
        title: 'Password update required',
        description: 'Set a permanent password before configuring two-factor security.',
      });
      navigate('/change-password', { replace: true });
      return;
    }

    if (user.mfaSetupRequired) {
      pushToast({
        tone: 'warning',
        title: 'Two-factor setup required',
        description: 'Please enroll your authenticator app to secure your account.',
      });
      navigate(user.role === 'admin' ? '/admin/security' : '/doctor/profile#mfa', {
        replace: true,
      });
      return;
    }

    const defaultHome = getHomePathForRole(user.role);
    const target = fromPath && fromPath.startsWith(`/${user.role}`) ? fromPath : defaultHome;
    navigate(target, { replace: true });
  };

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    clearSessionExpired();
    try {
      const outcome = await login(values.email, values.password);
      if (outcome.mfaRequired) {
        setMfaChallenge({ token: outcome.mfaChallengeToken, user: outcome.user });
        setMfaCode('');
        return;
      }
      navigateAfterAuth(outcome.user);
    } catch (err) {
      setServerError(getErrorMessage(err));
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaChallenge) return;
    setServerError(null);
    setMfaSubmitting(true);
    try {
      const user = await completeMfaLogin(mfaChallenge.token, mfaCode.trim());
      navigateAfterAuth(user);
    } catch (err) {
      setServerError(getErrorMessage(err));
    } finally {
      setMfaSubmitting(false);
    }
  };

  if (mfaChallenge) {
    return (
      <AuthShell
        title="Two-Factor Verification"
        subtitle={`Enter the 6-digit authenticator code or a one-time recovery code for ${mfaChallenge.user.email}.`}
        footer={
          <button
            type="button"
            className="text-caption font-medium text-action hover:underline"
            onClick={() => {
              setMfaChallenge(null);
              setMfaCode('');
              setServerError(null);
            }}
          >
            Back to password sign-in
          </button>
        }
      >
        <form onSubmit={(e) => void handleMfaSubmit(e)} noValidate className="space-y-4">
          {serverError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-control border border-status-danger/30 bg-status-danger-bg px-3.5 py-2.5 text-body-sm text-status-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{serverError}</span>
            </div>
          )}

          <div className="flex items-center gap-2 rounded-control border border-border-hairline bg-subtle/40 px-3.5 py-2.5 text-caption text-ink-secondary">
            <KeyRound className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
            <span>TOTP or single-use recovery code required to finish signing in.</span>
          </div>

          <Input
            label="Authenticator or recovery code"
            autoComplete="one-time-code"
            placeholder="123456 or ABCD-EF12"
            required
            value={mfaCode}
            onChange={(e) => setMfaCode(e.target.value)}
          />

          <Button type="submit" variant="primary" className="w-full" loading={mfaSubmitting}>
            Verify and sign in
          </Button>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Sign in to Heli Care"
      subtitle="Access your appointments, prescriptions, and clinical records."
      footer={
        <span>
          New patient?{' '}
          <Link to="/register" className="font-medium text-action hover:underline">
            Create a patient account
          </Link>
        </span>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {sessionExpired && (
          <div
            role="status"
            className="rounded-control border border-status-warning/30 bg-status-warning-bg px-3.5 py-2.5 text-body-sm text-status-warning"
          >
            Your previous session expired. Sign in again to continue.
          </div>
        )}

        {serverError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-control border border-status-danger/30 bg-status-danger-bg px-3.5 py-2.5 text-body-sm text-status-danger"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{serverError}</span>
          </div>
        )}

        <Input
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="you@patient.example"
          required
          error={errors.email?.message}
          {...register('email')}
        />

        <Input
          label="Password"
          type="password"
          autoComplete="current-password"
          placeholder="Enter your password"
          required
          error={errors.password?.message}
          {...register('password')}
        />

        <div className="flex items-center justify-between text-caption">
          <Link to="/forgot-password" className="font-medium text-action hover:underline">
            Forgot password?
          </Link>
          <Link to="/verify-email" className="text-ink-secondary hover:text-ink-primary">
            Verify email
          </Link>
        </div>

        <Button type="submit" variant="primary" className="w-full" loading={isSubmitting}>
          Sign in
        </Button>

        {showDemoHints && (
          <div className="border-t border-border-hairline pt-4">
            <p className="text-caption font-medium text-ink-secondary mb-2">
              Demo synthetic accounts (password: <code className="font-mono">DemoPass!2026</code>)
            </p>
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'Patient', email: 'aarav.patel@patient.example' },
                { label: 'Doctor', email: 'dr.ananya@clinic.example' },
                { label: 'Admin', email: 'ops.admin@clinic.example' },
              ].map((demo) => (
                <Button
                  key={demo.label}
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setValue('email', demo.email);
                    setValue('password', 'DemoPass!2026');
                  }}
                >
                  {demo.label}
                </Button>
              ))}
            </div>
          </div>
        )}
      </form>
    </AuthShell>
  );
}
