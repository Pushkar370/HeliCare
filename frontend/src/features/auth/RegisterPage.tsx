import { useId, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { Button, Input, getErrorMessage, useToast } from '../../components/ui';
import { AuthShell } from './AuthShell';

const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter your full name (at least 2 characters)').max(120),
    email: z.string().trim().email('Enter a valid email address').max(254),
    dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Select a valid date of birth'),
    phone: z.string().trim().max(20).optional(),
    password: z.string().min(10, 'Password must be at least 10 characters').max(128),
    confirmPassword: z.string().min(1, 'Confirm your password'),
    acceptDataProcessing: z.boolean().refine((v) => v === true, {
      message: 'Please accept data processing consent to create an account',
    }),
    acceptTelehealthTerms: z.boolean().refine((v) => v === true, {
      message: 'Please accept telehealth terms to continue',
    }),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

type RegisterFormValues = z.infer<typeof registerSchema>;

export function RegisterPage() {
  const { register: registerPatient, isDemoMode } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const dpErrId = useId();
  const termsErrId = useId();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      fullName: '',
      email: '',
      dateOfBirth: '',
      phone: '',
      password: '',
      confirmPassword: '',
      acceptDataProcessing: false,
      acceptTelehealthTerms: false,
    },
  });

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError(null);
    try {
      await registerPatient({
        email: values.email,
        password: values.password,
        fullName: values.fullName,
        dateOfBirth: values.dateOfBirth,
        phone: values.phone ? values.phone : undefined,
        acceptDataProcessing: true,
        acceptTelehealthTerms: true,
      });
      pushToast({
        tone: 'info',
        title: 'Patient account created',
        description: 'Verify your email address before booking an appointment.',
      });
      navigate('/patient', { replace: true });
    } catch (err) {
      setServerError(getErrorMessage(err));
    }
  };

  return (
    <AuthShell
      title="Create a patient account"
      subtitle="Register to discover doctors, manage visits, and store records securely."
      maxWidth="lg"
      footer={
        <span>
          Already registered?{' '}
          <Link to="/login" className="font-medium text-action hover:underline">
            Sign in
          </Link>
        </span>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {isDemoMode && (
          <div
            role="status"
            className="rounded-control border border-border-hairline bg-[#FDF3DF] px-4 py-3 text-body-sm text-ink-primary space-y-1.5"
          >
            <p className="font-semibold">Public registration is disabled in this synthetic demo.</p>
            <p className="text-caption text-ink-secondary">
              Use one-click access from{' '}
              <Link to="/#try-demo" className="font-semibold text-action hover:underline">
                Try the demo
              </Link>{' '}
              or{' '}
              <Link to="/login" className="font-semibold text-action hover:underline">
                sign in with a seeded account
              </Link>
              .
            </p>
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
          label="Full name"
          autoComplete="name"
          placeholder="e.g. Meera Nair"
          required
          error={errors.fullName?.message}
          {...register('fullName')}
        />

        <Input
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="you@patient.example"
          required
          error={errors.email?.message}
          {...register('email')}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Date of birth"
            type="date"
            required
            error={errors.dateOfBirth?.message}
            {...register('dateOfBirth')}
          />

          <Input
            label="Phone number"
            type="tel"
            autoComplete="tel"
            placeholder="+91 98000 00000"
            hint="Optional for account recovery"
            error={errors.phone?.message}
            {...register('phone')}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Password"
            type="password"
            autoComplete="new-password"
            placeholder="Minimum 10 characters"
            required
            error={errors.password?.message}
            {...register('password')}
          />

          <Input
            label="Confirm password"
            type="password"
            autoComplete="new-password"
            placeholder="Repeat password"
            required
            error={errors.confirmPassword?.message}
            {...register('confirmPassword')}
          />
        </div>

        <fieldset className="space-y-3 rounded-control border border-border-hairline bg-subtle/40 p-4">
          <legend className="px-1 text-caption font-semibold text-ink-primary">
            Required Patient Consents (DPDP Act v1.0)
          </legend>

          <div>
            <label className="flex items-start gap-2.5 text-body-sm text-ink-primary cursor-pointer">
              <input
                type="checkbox"
                aria-invalid={Boolean(errors.acceptDataProcessing) || undefined}
                aria-describedby={errors.acceptDataProcessing ? dpErrId : undefined}
                className="mt-1 h-4 w-4 rounded border-border-control text-action focus:ring-action"
                {...register('acceptDataProcessing')}
              />
              <span>
                I consent to Heli Care processing my demographic and clinical data for appointments and medical records per the{' '}
                <Link to="/legal/privacy" target="_blank" className="text-action underline underline-offset-2 hover:text-action/80">
                  Privacy Policy (Template)
                </Link>
                .
              </span>
            </label>
            {errors.acceptDataProcessing && (
              <p id={dpErrId} role="alert" className="mt-1 text-caption font-medium text-status-danger">
                {errors.acceptDataProcessing.message}
              </p>
            )}
          </div>

          <div>
            <label className="flex items-start gap-2.5 text-body-sm text-ink-primary cursor-pointer">
              <input
                type="checkbox"
                aria-invalid={Boolean(errors.acceptTelehealthTerms) || undefined}
                aria-describedby={errors.acceptTelehealthTerms ? termsErrId : undefined}
                className="mt-1 h-4 w-4 rounded border-border-control text-action focus:ring-action"
                {...register('acceptTelehealthTerms')}
              />
              <span>
                I accept the{' '}
                <Link to="/legal/terms" target="_blank" className="text-action underline underline-offset-2 hover:text-action/80">
                  Terms of Use (Template)
                </Link>{' '}
                and understand Heli Care is not for acute emergencies.
              </span>
            </label>
            {errors.acceptTelehealthTerms && (
              <p id={termsErrId} role="alert" className="mt-1 text-caption font-medium text-status-danger">
                {errors.acceptTelehealthTerms.message}
              </p>
            )}
          </div>
        </fieldset>

        <Button type="submit" variant="primary" className="w-full" loading={isSubmitting}>
          Create patient account
        </Button>
      </form>
    </AuthShell>
  );
}
