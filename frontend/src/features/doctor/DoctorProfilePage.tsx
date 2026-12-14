import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  QueryErrorState,
  SkeletonCard,
  Textarea,
  getErrorMessage,
  useToast,
} from '../../components/ui';
import { doctorApi } from '../../lib/api/endpoints';
import { MfaSettingsPanel } from '../../components/shared/MfaSettingsPanel';

const doctorProfileSchema = z.object({
  specialty: z.string().trim().min(2, 'Enter your specialty').max(80),
  qualifications: z.string().trim().min(2, 'Enter your qualifications').max(160),
  consultationFeeInr: z.number().int().min(0, 'Fee cannot be negative').max(50000),
  languagesText: z.string().trim().min(1, 'List at least one language'),
  bio: z.string().trim().max(1000).optional(),
});

type DoctorProfileFormValues = z.infer<typeof doctorProfileSchema>;

export function DoctorProfilePage() {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [serverError, setServerError] = useState<string | null>(null);

  const profileQuery = useQuery({
    queryKey: ['doctor', 'profile'],
    queryFn: () => doctorApi.getProfile(),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<DoctorProfileFormValues>({
    resolver: zodResolver(doctorProfileSchema),
    defaultValues: {
      specialty: '',
      qualifications: '',
      consultationFeeInr: 700,
      languagesText: 'English',
      bio: '',
    },
  });

  useEffect(() => {
    const d = profileQuery.data?.doctor;
    if (!d) return;
    reset({
      specialty: d.specialty,
      qualifications: d.qualifications,
      consultationFeeInr: d.consultationFeeInr,
      languagesText: d.languages.join(', '),
      bio: d.bio,
    });
  }, [profileQuery.data, reset]);

  const updateMutation = useMutation({
    mutationFn: (vals: DoctorProfileFormValues) =>
      doctorApi.updateProfile({
        specialty: vals.specialty,
        qualifications: vals.qualifications,
        consultationFeeInr: vals.consultationFeeInr,
        languages: vals.languagesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        bio: vals.bio ?? '',
      }),
    onSuccess: async () => {
      setServerError(null);
      await queryClient.invalidateQueries({ queryKey: ['doctor', 'profile'] });
      pushToast({ tone: 'success', title: 'Clinician profile saved' });
    },
    onError: (err) => setServerError(getErrorMessage(err)),
  });

  if (profileQuery.isLoading) return <SkeletonCard />;
  if (profileQuery.isError) {
    return (
      <QueryErrorState
        title="Could not load doctor profile"
        error={profileQuery.error}
        onRetry={() => void profileQuery.refetch()}
      />
    );
  }

  const doc = profileQuery.data?.doctor;
  if (!doc) return null;

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <p className="text-caption font-medium text-brand">Credentials &amp; Directory</p>
        <h1 className="text-display-section font-semibold text-ink-primary">Clinician Profile</h1>
        <p className="mt-1 text-body-sm text-ink-secondary">
          Public directory details shown to patients when booking consultations.
        </p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>{doc.fullName}</CardTitle>
              <CardDescription>
                <span className="font-mono">{doc.email}</span> · License{' '}
                <span className="font-mono">{doc.licenseNumber}</span> · {doc.experienceYears} yrs exp.
              </CardDescription>
            </div>
            <Badge tone={doc.isVerified ? 'pine' : 'warning'}>
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {doc.isVerified ? 'Verified' : 'Pending verification'}
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={handleSubmit((vals) => updateMutation.mutate(vals))}
            noValidate
            className="space-y-4"
          >
            {serverError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-control border border-status-danger/30 bg-status-danger-bg px-3.5 py-2.5 text-body-sm text-status-danger"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{serverError}</span>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Specialty"
                required
                error={errors.specialty?.message}
                {...register('specialty')}
              />
              <Input
                label="Consultation Fee (INR)"
                type="number"
                required
                error={errors.consultationFeeInr?.message}
                {...register('consultationFeeInr', { valueAsNumber: true })}
              />
            </div>

            <Input
              label="Qualifications"
              required
              error={errors.qualifications?.message}
              {...register('qualifications')}
            />

            <Input
              label="Languages (comma-separated)"
              required
              hint="e.g. English, Hindi, Kannada"
              error={errors.languagesText?.message}
              {...register('languagesText')}
            />

            <Textarea
              label="Clinical Bio"
              rows={4}
              error={errors.bio?.message}
              {...register('bio')}
            />

            <div className="flex justify-end pt-2">
              <Button
                type="submit"
                variant="pine"
                disabled={!isDirty}
                loading={updateMutation.isPending}
              >
                Save profile
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <MfaSettingsPanel />
    </div>
  );
}
