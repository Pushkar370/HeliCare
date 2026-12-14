import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { authApi } from '../../lib/api/endpoints';
import { Button, Input, getErrorMessage } from '../../components/ui';
import { AuthShell } from './AuthShell';

const resetSchema = z
  .object({
    token: z.string().trim().min(16, 'Enter the single-use reset token from your email'),
    newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
    confirmPassword: z.string().min(1, 'Confirm your new password'),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

export function ResetPasswordPage() {
  const [doneMsg, setDoneMsg] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof resetSchema>>({
    resolver: zodResolver(resetSchema),
    defaultValues: { token: '', newPassword: '', confirmPassword: '' },
  });

  const onSubmit = async (values: z.infer<typeof resetSchema>) => {
    setServerError(null);
    try {
      const res = await authApi.resetPassword({
        token: values.token,
        newPassword: values.newPassword,
      });
      setDoneMsg(
        res.message ??
          'Your password has been updated. All existing sessions have been signed out.',
      );
    } catch (err) {
      setServerError(getErrorMessage(err));
    }
  };

  return (
    <AuthShell
      title="Set a new password"
      subtitle="All existing sessions will be signed out after your password is updated."
      footer={
        <Link to="/login" className="font-medium text-action hover:underline">
          Back to Sign in
        </Link>
      }
    >
      {doneMsg ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-control border border-status-success/30 bg-status-success-bg p-4 text-status-success">
            <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-body-sm text-ink-primary">{doneMsg}</p>
          </div>
          <Link to="/login" className="block">
            <Button variant="primary" className="w-full">
              Sign in with new password
            </Button>
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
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
            label="Reset token"
            placeholder="Paste single-use reset token"
            required
            error={errors.token?.message}
            {...register('token')}
          />

          <Input
            label="New password"
            type="password"
            autoComplete="new-password"
            placeholder="Minimum 8 characters"
            required
            error={errors.newPassword?.message}
            {...register('newPassword')}
          />

          <Input
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            placeholder="Repeat new password"
            required
            error={errors.confirmPassword?.message}
            {...register('confirmPassword')}
          />

          <Button type="submit" variant="primary" className="w-full" loading={isSubmitting}>
            Update password
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
