import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { getHomePathForRole } from '../../app/RouteGuards';
import { Button, Input, getErrorMessage, useToast } from '../../components/ui';
import { AuthShell } from './AuthShell';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { login, sessionExpired, clearSessionExpired } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [serverError, setServerError] = useState<string | null>(null);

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

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    clearSessionExpired();
    try {
      const user = await login(values.email, values.password);
      pushToast({
        tone: 'success',
        title: `Welcome back, ${user.fullName}`,
      });
      const defaultHome = getHomePathForRole(user.role);
      const target =
        fromPath && fromPath.startsWith(`/${user.role}`) ? fromPath : defaultHome;
      navigate(target, { replace: true });
    } catch (err) {
      setServerError(getErrorMessage(err));
    }
  };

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

        <div className="flex flex-wrap items-center justify-between gap-2 text-caption">
          <Link to="/forgot-password" className="font-medium text-action hover:underline">
            Forgot password?
          </Link>
          <Link to="/verify-email" className="font-medium text-ink-secondary hover:text-ink-primary">
            Verify email address
          </Link>
        </div>

        <Button type="submit" variant="primary" className="w-full" loading={isSubmitting}>
          Sign in
        </Button>

        <div className="border-t border-border-hairline pt-4">
          <button
            type="button"
            onClick={() => {
              setValue('email', 'aarav.patel@patient.example', { shouldValidate: true });
              setValue('password', 'DemoPass!2026', { shouldValidate: true });
            }}
            className="text-caption font-medium text-ink-secondary hover:text-action underline"
          >
            Use synthetic demo patient credentials
          </button>
        </div>
      </form>
    </AuthShell>
  );
}
