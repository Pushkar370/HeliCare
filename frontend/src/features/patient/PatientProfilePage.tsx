import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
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
  Select,
  SkeletonCard,
  Textarea,
  getErrorMessage,
  useToast,
} from '../../components/ui';
import { patientApi } from '../../lib/api/endpoints';
import { formatFriendlyDate } from '../../lib/formatDate';
import { MfaSettingsPanel } from '../../components/shared/MfaSettingsPanel';

const profileSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name').max(120),
  gender: z.string().trim().max(30).optional(),
  phone: z.string().trim().max(20).optional(),
  bloodGroup: z.string().trim().max(10).optional(),
  allergies: z.string().trim().max(500).optional(),
  emergencyContact: z.string().trim().max(120).optional(),
});

type ProfileFormValues = z.infer<typeof profileSchema>;

export function PatientProfilePage() {
  const { user, refreshUser } = useAuth();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [serverError, setServerError] = useState<string | null>(null);

  const profileQuery = useQuery({
    queryKey: ['patient-profile'],
    queryFn: () => patientApi.getProfile(),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      fullName: '',
      gender: '',
      phone: '',
      bloodGroup: '',
      allergies: '',
      emergencyContact: '',
    },
  });

  useEffect(() => {
    const p = profileQuery.data?.profile;
    if (!p) return;
    reset({
      fullName: p.fullName ?? '',
      gender: p.gender ?? '',
      phone: p.phone ?? '',
      bloodGroup: p.bloodGroup ?? '',
      allergies: p.allergies ?? '',
      emergencyContact: p.emergencyContact ?? '',
    });
  }, [profileQuery.data, reset]);

  const updateMutation = useMutation({
    mutationFn: (values: ProfileFormValues) =>
      patientApi.updateProfile({
        fullName: values.fullName,
        gender: values.gender ? values.gender : null,
        phone: values.phone ? values.phone : null,
        bloodGroup: values.bloodGroup ? values.bloodGroup : null,
        allergies: values.allergies ? values.allergies : null,
        emergencyContact: values.emergencyContact ? values.emergencyContact : null,
      }),
    onSuccess: async () => {
      setServerError(null);
      await queryClient.invalidateQueries({ queryKey: ['patient-profile'] });
      await refreshUser();
      pushToast({ tone: 'success', title: 'Profile saved' });
    },
    onError: (err) => setServerError(getErrorMessage(err)),
  });

  if (profileQuery.isLoading) return <SkeletonCard />;
  if (profileQuery.isError) {
    return (
      <QueryErrorState
        title="Could not load your patient profile"
        error={profileQuery.error}
        onRetry={() => void profileQuery.refetch()}
      />
    );
  }

  const profile = profileQuery.data?.profile;
  if (!profile) return null;

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <p className="text-caption font-medium text-action">Account</p>
        <h1 className="text-display-section font-semibold text-ink-primary">
          Patient profile
        </h1>
        <p className="mt-1 text-body-sm text-ink-secondary">
          Keep allergies, blood group, and emergency contact details current for treating clinicians.
        </p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Personal &amp; clinical details</CardTitle>
              <CardDescription>
                Account email: <span className="font-mono">{profile.email}</span> · DOB:{' '}
                <span className="font-mono">{formatFriendlyDate(profile.dateOfBirth)}</span>
              </CardDescription>
            </div>
            {user?.emailVerified ? (
              <Badge tone="success">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                Email verified
              </Badge>
            ) : (
              <Link to="/verify-email">
                <Badge tone="warning">Unverified email</Badge>
              </Link>
            )}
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

            <Input
              label="Full name"
              required
              error={errors.fullName?.message}
              {...register('fullName')}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label="Gender"
                options={[
                  { value: '', label: 'Prefer not to say' },
                  { value: 'Female', label: 'Female' },
                  { value: 'Male', label: 'Male' },
                  { value: 'Non-binary', label: 'Non-binary' },
                ]}
                error={errors.gender?.message}
                {...register('gender')}
              />

              <Select
                label="Blood group"
                options={[
                  { value: '', label: 'Unknown' },
                  { value: 'A+', label: 'A+' },
                  { value: 'A-', label: 'A-' },
                  { value: 'B+', label: 'B+' },
                  { value: 'B-', label: 'B-' },
                  { value: 'O+', label: 'O+' },
                  { value: 'O-', label: 'O-' },
                  { value: 'AB+', label: 'AB+' },
                  { value: 'AB-', label: 'AB-' },
                ]}
                error={errors.bloodGroup?.message}
                {...register('bloodGroup')}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Phone number"
                type="tel"
                placeholder="+91 98000 00000"
                error={errors.phone?.message}
                {...register('phone')}
              />

              <Input
                label="Emergency contact"
                placeholder="Name and relationship"
                error={errors.emergencyContact?.message}
                {...register('emergencyContact')}
              />
            </div>

            <Textarea
              label="Known allergies"
              placeholder="List medication or food allergies (or leave blank if none)"
              error={errors.allergies?.message}
              {...register('allergies')}
            />

            <div className="flex justify-end pt-2">
              <Button
                type="submit"
                variant="primary"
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

      <Card>
        <CardContent className="p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-body-sm font-semibold text-ink-primary">
              Consents, Data Export &amp; Account Closure
            </p>
            <p className="text-caption text-ink-secondary">
              View consent history, download a personal JSON archive, or submit correction/erasure requests.
            </p>
          </div>
          <Link to="/patient/privacy">
            <Button type="button" variant="secondary" size="sm">
              Open Privacy &amp; Rights
            </Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
