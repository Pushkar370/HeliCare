import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { authApi } from '../../lib/api/endpoints';
import { Button, Input, getErrorMessage } from '../../components/ui';
import { AuthShell } from './AuthShell';

const forgotSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
});

export function ForgotPasswordPage() {
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof forgotSchema>>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (values: z.infer<typeof forgotSchema>) => {
    setServerError(null);
    try {
      const res = await authApi.forgotPassword(values.email);
      setSubmittedMsg(res.message);
    } catch (err) {
      setServerError(getErrorMessage(err));
    }
  };

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter your email address and we will send a single-use reset token if the account exists."
      footer={
        <span>
          Remembered it?{' '}
          <Link to="/login" className="font-medium text-action hover:underline">
            Back to Sign in
          </Link>
        </span>
      }
    >
      {submittedMsg ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-control border border-status-success/30 bg-status-success-bg p-4 text-status-success">
            <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-body-sm text-ink-primary">{submittedMsg}</p>
          </div>
          <Link to="/reset-password" className="block">
            <Button variant="primary" className="w-full">
              Enter reset token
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
            label="Email address"
            type="email"
            autoComplete="email"
            placeholder="you@patient.example"
            required
            error={errors.email?.message}
            {...register('email')}
          />

          <Button type="submit" variant="primary" className="w-full" loading={isSubmitting}>
            Send reset instructions
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
