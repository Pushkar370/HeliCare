import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, KeyRound } from 'lucide-react';
import { z } from 'zod';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, getErrorMessage, useToast } from '../../components/ui';
import { authApi } from '../../lib/api/endpoints';

const inviteSchema = z
  .object({
    token: z.string().trim().min(10, 'Valid invite token required'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password is too long'),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

type InviteFormValues = z.infer<typeof inviteSchema>;

export function AcceptInvitePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const [completed, setCompleted] = useState(false);

  const form = useForm<InviteFormValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: {
      token: searchParams.get('token') ?? '',
      password: '',
      confirmPassword: '',
    },
  });

  const acceptMutation = useMutation({
    mutationFn: (values: InviteFormValues) =>
      authApi.acceptInvite({ token: values.token, password: values.password }),
    onSuccess: () => {
      setCompleted(true);
      pushToast({
        tone: 'success',
        title: 'Clinician account activated',
        description: 'You can now sign in with your email and new password.',
      });
    },
    onError: (err) => {
      pushToast({
        tone: 'error',
        title: 'Could not activate invite',
        description: getErrorMessage(err),
      });
    },
  });

  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <Link to="/" className="inline-flex items-center gap-2 font-semibold text-ink-primary">
            <span className="flex h-8 w-8 items-center justify-center rounded-btn bg-accent-pine text-white font-serif text-lg">
              +
            </span>
            <span>Heli Care</span>
          </Link>
          <h1 className="font-serif text-display-md text-ink-primary">
            Activate Clinician Account
          </h1>
          <p className="text-body-sm text-ink-secondary">
            Set your password using your single-use clinician onboarding token.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-accent-pine" aria-hidden="true" />
              Set Clinician Password
            </CardTitle>
            <CardDescription>
              Invitations are single-use and expire after the configured window.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {completed ? (
              <div className="space-y-4 text-center py-2">
                <CheckCircle2 className="h-8 w-8 text-status-success mx-auto" aria-hidden="true" />
                <p className="text-body-md font-medium text-ink-primary">
                  Your clinician account is ready.
                </p>
                <Button type="button" variant="primary" className="w-full" onClick={() => navigate('/login')}>
                  Continue to sign in
                </Button>
              </div>
            ) : (
              <form
                onSubmit={form.handleSubmit((vals) => acceptMutation.mutate(vals))}
                className="space-y-4"
                noValidate
              >
                <Input
                  label="Invite token"
                  required
                  placeholder="Paste single-use invite token"
                  error={form.formState.errors.token?.message}
                  {...form.register('token')}
                />
                <Input
                  label="New password"
                  type="password"
                  required
                  autoComplete="new-password"
                  error={form.formState.errors.password?.message}
                  {...form.register('password')}
                />
                <Input
                  label="Confirm password"
                  type="password"
                  required
                  autoComplete="new-password"
                  error={form.formState.errors.confirmPassword?.message}
                  {...form.register('confirmPassword')}
                />
                <Button type="submit" variant="primary" className="w-full" loading={acceptMutation.isPending}>
                  Activate account
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
