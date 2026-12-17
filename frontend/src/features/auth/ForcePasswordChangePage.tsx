import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { getHomePathForRole } from '../../app/RouteGuards';
import { authApi } from '../../lib/api/endpoints';
import { Button, Input, getErrorMessage, useToast } from '../../components/ui';
import { AuthShell } from './AuthShell';

const schema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your temporary password'),
    newPassword: z
      .string()
      .min(10, 'New password must be at least 10 characters')
      .max(128, 'Password cannot exceed 128 characters'),
    confirmPassword: z.string().min(1, 'Confirm your new password'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

type FormValues = z.infer<typeof schema>;

export function ForcePasswordChangePage() {
  const { user, refreshUser, logout } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });

  const onSubmit = async (values: FormValues) => {
    setServerError(null);
    try {
      await authApi.changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      await refreshUser();
      pushToast({
        tone: 'success',
        title: 'Password updated',
        description: user?.mfaSetupRequired
          ? 'Please enroll your authenticator app next.'
          : undefined,
      });
      if (user?.mfaSetupRequired) {
        navigate(user.role === 'admin' ? '/admin/security' : '/doctor/profile#mfa', {
          replace: true,
        });
      } else {
        navigate(getHomePathForRole(user?.role ?? 'admin'), { replace: true });
      }
    } catch (err) {
      setServerError(getErrorMessage(err));
    }
  };

  return (
    <AuthShell
      title="Set Permanent Password"
      subtitle="Your account requires a password update before opening clinical or clinic administration tools."
      footer={
        <button
          type="button"
          className="text-caption font-medium text-action hover:underline"
          onClick={() => void logout().then(() => navigate('/login', { replace: true }))}
        >
          Sign out instead
        </button>
      }
    >
      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} noValidate className="space-y-4">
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
          label="Temporary password"
          type="password"
          autoComplete="current-password"
          required
          error={errors.currentPassword?.message}
          {...register('currentPassword')}
        />

        <Input
          label="New permanent password"
          type="password"
          autoComplete="new-password"
          required
          error={errors.newPassword?.message}
          {...register('newPassword')}
        />

        <Input
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          required
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />

        <Button type="submit" variant="primary" className="w-full" loading={isSubmitting}>
          Update password and continue
        </Button>
      </form>
    </AuthShell>
  );
}
