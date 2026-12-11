import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { authApi } from '../../lib/api/endpoints';
import { Button, Input, getErrorMessage, useToast } from '../../components/ui';
import { AuthShell } from './AuthShell';

const verifySchema = z.object({
  token: z.string().trim().min(16, 'Enter the full verification token sent to your email'),
});

const resendSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
});

export function VerifyEmailPage() {
  const { user, refreshUser } = useAuth();
  const { pushToast } = useToast();
  const [verified, setVerified] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState<string | null>(null);

  const verifyForm = useForm<z.infer<typeof verifySchema>>({
    resolver: zodResolver(verifySchema),
    defaultValues: { token: '' },
  });

  const resendForm = useForm<z.infer<typeof resendSchema>>({
    resolver: zodResolver(resendSchema),
    defaultValues: { email: user?.email ?? '' },
  });

  const handleVerify = async (values: z.infer<typeof verifySchema>) => {
    setVerifyError(null);
    try {
      await authApi.verifyEmail(values.token);
      await refreshUser();
      setVerified(true);
      pushToast({
        tone: 'success',
        title: 'Email verified',
        description: 'You can now book appointments with clinic doctors.',
      });
    } catch (err) {
      setVerifyError(getErrorMessage(err));
    }
  };

  const handleResend = async (values: z.infer<typeof resendSchema>) => {
    setResendMessage(null);
    try {
      const res = await authApi.requestVerification(values.email);
      setResendMessage(res.message);
    } catch (err) {
      setVerifyError(getErrorMessage(err));
    }
  };

  return (
    <AuthShell
      title="Verify your email address"
      subtitle="Email verification is required before booking clinic or video appointments."
      footer={
        user ? (
          <Link to="/patient" className="font-medium text-action hover:underline">
            Return to Patient Portal
          </Link>
        ) : (
          <Link to="/login" className="font-medium text-action hover:underline">
            Back to Sign in
          </Link>
        )
      }
    >
      <div className="space-y-6">
        {verified ? (
          <div className="rounded-control border border-status-success/30 bg-status-success-bg p-4 space-y-3">
            <div className="flex items-start gap-2.5 text-status-success">
              <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="text-body-md font-semibold">Email address confirmed</p>
                <p className="text-body-sm text-ink-primary mt-0.5">
                  Your account is cleared to book appointments.
                </p>
              </div>
            </div>
            <Link to={user ? '/patient/doctors' : '/login'} className="block">
              <Button variant="primary" className="w-full">
                {user ? 'Find a doctor' : 'Continue to sign in'}
              </Button>
            </Link>
          </div>
        ) : (
          <form onSubmit={verifyForm.handleSubmit(handleVerify)} noValidate className="space-y-4">
            {verifyError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-control border border-status-danger/30 bg-status-danger-bg px-3.5 py-2.5 text-body-sm text-status-danger"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{verifyError}</span>
              </div>
            )}

            <Input
              label="Verification token"
              placeholder="Paste the single-use verification token from your email"
              required
              error={verifyForm.formState.errors.token?.message}
              {...verifyForm.register('token')}
            />

            <Button
              type="submit"
              variant="primary"
              className="w-full"
              loading={verifyForm.formState.isSubmitting}
            >
              Confirm email address
            </Button>
          </form>
        )}

        <div className="border-t border-border-hairline pt-5 space-y-3">
          <p className="text-body-sm font-medium text-ink-primary">Need a fresh verification link?</p>
          {resendMessage && (
            <p
              role="status"
              className="rounded-control border border-border-hairline bg-subtle px-3 py-2 text-caption text-ink-primary"
            >
              {resendMessage}
            </p>
          )}
          <form onSubmit={resendForm.handleSubmit(handleResend)} noValidate className="space-y-3">
            <Input
              label="Account email"
              type="email"
              placeholder="you@patient.example"
              required
              error={resendForm.formState.errors.email?.message}
              {...resendForm.register('email')}
            />
            <Button
              type="submit"
              variant="secondary"
              className="w-full"
              loading={resendForm.formState.isSubmitting}
            >
              Send verification email
            </Button>
          </form>
        </div>
      </div>
    </AuthShell>
  );
}
