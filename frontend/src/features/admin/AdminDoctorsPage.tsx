import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { CheckCircle2, KeyRound, ShieldAlert, Stethoscope, UserCheck, UserPlus, UserX } from 'lucide-react';
import { z } from 'zod';
import { useAuth } from '../../app/AuthContext';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  Modal,
  QueryErrorState,
  SkeletonTableRows,
  Table,
  Textarea,
  getErrorMessage,
  useToast,
} from '../../components/ui';
import type { TableColumn } from '../../components/ui';
import { adminApi } from '../../lib/api/endpoints';
import type { AdminDoctor } from '../../lib/api/types';
import { formatIstDate } from '../../lib/formatDate';
import { StatusErrorPage } from '../../pages/StatusErrorPage';
import { isForbiddenError } from './adminUtils';

const onboardSchema = z.object({
  email: z.string().trim().email('Valid email address required'),
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  specialty: z.string().trim().min(2, 'Specialty is required').max(100),
  qualifications: z.string().trim().min(2, 'Qualifications required').max(200),
  licenseNumber: z.string().trim().min(3, 'Medical registration/license ID required').max(80),
  experienceYears: z.number().int().min(0, 'Cannot be negative').max(70),
  consultationFeeInr: z.number().int().min(100, 'Minimum ₹100').max(50000),
  languagesText: z.string().trim().min(2, 'Enter at least one language'),
  bio: z.string().trim().min(10, 'Short clinical bio required (min 10 chars)').max(1200),
  isVerified: z.boolean(),
});

type OnboardFormValues = z.infer<typeof onboardSchema>;

interface ConfirmDoctorAction {
  doctor: AdminDoctor;
  kind: 'verify' | 'unverify' | 'activate' | 'deactivate' | 'reset_mfa';
}

export function AdminDoctorsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [page, setPage] = useState(1);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmDoctorAction | null>(null);
  const [adminPassword, setAdminPassword] = useState('');
  const [adminTotpCode, setAdminTotpCode] = useState('');
  const [reauthError, setReauthError] = useState<string | null>(null);
  const [devInviteInfo, setDevInviteInfo] = useState<{
    doctorName: string;
    expiresAt: string;
    token?: string;
  } | null>(null);

  const doctorsQuery = useQuery({
    queryKey: ['admin', 'doctors', page],
    queryFn: () => adminApi.listDoctors({ page, limit: 10 }),
  });

  const form = useForm<OnboardFormValues>({
    resolver: zodResolver(onboardSchema),
    defaultValues: {
      email: '',
      fullName: '',
      specialty: '',
      qualifications: 'MBBS, MD',
      licenseNumber: '',
      experienceYears: 5,
      consultationFeeInr: 700,
      languagesText: 'English, Hindi',
      bio: '',
      isVerified: false,
    },
  });

  const inviteMutation = useMutation({
    mutationFn: (values: OnboardFormValues) =>
      adminApi.createDoctor({
        email: values.email,
        fullName: values.fullName,
        specialty: values.specialty,
        qualifications: values.qualifications,
        licenseNumber: values.licenseNumber,
        experienceYears: values.experienceYears,
        consultationFeeInr: values.consultationFeeInr,
        languages: values.languagesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        bio: values.bio,
        isVerified: values.isVerified,
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'doctors'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'analytics'] });
      setInviteOpen(false);
      form.reset();
      setDevInviteInfo({
        doctorName: res.doctor.fullName,
        expiresAt: res.expiresAt,
        token: res.inviteToken,
      });
      pushToast({
        tone: 'success',
        title: `Invited ${res.doctor.fullName}`,
        description: res.inviteToken
          ? 'Dev-only invite token returned for local setup.'
          : 'Single-use invite link queued via email provider.',
      });
    },
    onError: (err) => {
      pushToast({
        tone: 'error',
        title: 'Could not onboard doctor',
        description: getErrorMessage(err),
      });
    },
  });

  const verifyMutation = useMutation({
    mutationFn: ({ id, isVerified }: { id: string; isVerified: boolean }) =>
      adminApi.verifyDoctor(id, isVerified),
    onSuccess: (_, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'doctors'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'analytics'] });
      setConfirmAction(null);
      pushToast({
        tone: 'success',
        title: vars.isVerified ? 'Doctor verified' : 'Doctor verification revoked',
      });
    },
    onError: (err) => {
      pushToast({
        tone: 'error',
        title: 'Verification update failed',
        description: getErrorMessage(err),
      });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({
      id,
      isActive,
      currentPassword,
      totpCode,
    }: {
      id: string;
      isActive: boolean;
      currentPassword?: string;
      totpCode?: string;
    }) => adminApi.setDoctorStatus(id, isActive, currentPassword, totpCode),
    onSuccess: (_, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'doctors'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'analytics'] });
      setConfirmAction(null);
      setAdminPassword('');
      setAdminTotpCode('');
      setReauthError(null);
      pushToast({
        tone: 'success',
        title: vars.isActive ? 'Doctor account reactivated' : 'Doctor account deactivated',
      });
    },
    onError: (err) => {
      const msg = getErrorMessage(err);
      setReauthError(msg);
      pushToast({
        tone: 'error',
        title: 'Status update failed',
        description: msg,
      });
    },
  });

  const resetMfaMutation = useMutation({
    mutationFn: ({
      id,
      currentPassword,
      totpCode,
    }: {
      id: string;
      currentPassword: string;
      totpCode?: string;
    }) => adminApi.resetDoctorMfa(id, currentPassword, totpCode),
    onSuccess: () => {
      setConfirmAction(null);
      setAdminPassword('');
      setAdminTotpCode('');
      setReauthError(null);
      pushToast({
        tone: 'success',
        title: 'Clinician MFA reset',
        description: 'Existing sessions were revoked and re-enrollment is required on next login.',
      });
    },
    onError: (err) => {
      const msg = getErrorMessage(err);
      setReauthError(msg);
      pushToast({
        tone: 'error',
        title: 'MFA reset failed',
        description: msg,
      });
    },
  });

  if (doctorsQuery.isError && isForbiddenError(doctorsQuery.error)) {
    return <StatusErrorPage status={403} />;
  }

  const columns: Array<TableColumn<AdminDoctor>> = [
    {
      key: 'doctor',
      header: 'Clinician',
      render: (doc) => (
        <div className="sm:min-w-[180px]">
          <p className="font-medium text-ink-primary">{doc.fullName}</p>
          <p className="text-caption text-ink-secondary break-all">{doc.email}</p>
        </div>
      ),
    },
    {
      key: 'specialty',
      header: 'Specialty & License',
      render: (doc) => (
        <div className="sm:min-w-[160px]">
          <p className="text-body-sm text-ink-primary">{doc.specialty}</p>
          <p className="font-mono text-caption text-ink-secondary">{doc.licenseNumber}</p>
        </div>
      ),
    },
    {
      key: 'fee',
      header: 'Fee / Exp',
      render: (doc) => (
        <span className="font-mono text-caption text-ink-primary whitespace-nowrap">
          ₹{doc.consultationFeeInr} • {doc.experienceYears}y
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (doc) => (
        <div className="flex flex-wrap gap-1.5">
          <Badge tone={doc.isVerified ? 'success' : 'warning'}>
            {doc.isVerified ? 'Verified' : 'Pending verify'}
          </Badge>
          <Badge tone={doc.isActive ? 'pine' : 'danger'}>
            {doc.isActive ? 'Active' : 'Inactive'}
          </Badge>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (doc) => (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant={doc.isVerified ? 'secondary' : 'primary'}
            onClick={() =>
              setConfirmAction({
                doctor: doc,
                kind: doc.isVerified ? 'unverify' : 'verify',
              })
            }
          >
            {doc.isVerified ? 'Revoke verify' : 'Verify'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={doc.isActive ? 'danger' : 'secondary'}
            onClick={() =>
              setConfirmAction({
                doctor: doc,
                kind: doc.isActive ? 'deactivate' : 'activate',
              })
            }
          >
            {doc.isActive ? 'Deactivate' : 'Reactivate'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() =>
              setConfirmAction({
                doctor: doc,
                kind: 'reset_mfa',
              })
            }
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            Reset MFA
          </Button>
        </div>
      ),
    },
  ];

  const doctors = doctorsQuery.data?.doctors ?? [];
  const pagination = doctorsQuery.data?.pagination;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-caption font-mono uppercase tracking-[0.06em] text-ink-secondary">
            Clinician Roster & Credentialing
          </p>
          <h1 className="font-serif text-display-md text-ink-primary mt-1">
            Doctors Directory
          </h1>
          <p className="text-body-sm text-ink-secondary mt-1">
            Onboard clinicians via single-use expiring invite links, verify medical licenses, and manage active status.
          </p>
        </div>
        <Button type="button" variant="primary" onClick={() => setInviteOpen(true)}>
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          Onboard doctor
        </Button>
      </div>

      {devInviteInfo && (
        <Card className="border-status-success/40 bg-status-success/5">
          <CardContent className="pt-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-body-sm font-semibold text-ink-primary">
                <CheckCircle2 className="h-4 w-4 text-status-success" aria-hidden="true" />
                <span>Invitation sent for {devInviteInfo.doctorName}</span>
              </div>
              <p className="text-caption text-ink-secondary">
                Expires {formatIstDate(devInviteInfo.expiresAt)}.{' '}
                {devInviteInfo.token
                  ? 'Dev-only token flag is enabled on the server:'
                  : 'Invite tokens are hidden from the UI by policy and delivered via the configured email adapter.'}
              </p>
              {devInviteInfo.token && (
                <p className="font-mono text-caption text-ink-primary break-all rounded bg-surface px-2.5 py-1.5 border border-border-hairline">
                  Dev invite token: {devInviteInfo.token}
                </p>
              )}
            </div>
            <Button type="button" size="sm" variant="ghost" onClick={() => setDevInviteInfo(null)}>
              Dismiss
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Registered Clinicians</CardTitle>
          <CardDescription>
            {pagination ? `${pagination.total} clinician(s) in system` : 'Loading roster…'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {doctorsQuery.isLoading ? (
            <SkeletonTableRows rows={5} />
          ) : doctorsQuery.isError ? (
            <QueryErrorState
              title="Could not load doctors directory"
              error={doctorsQuery.error}
              onRetry={() => doctorsQuery.refetch()}
            />
          ) : doctors.length === 0 ? (
            <EmptyState
              icon={<Stethoscope className="h-5 w-5" />}
              title="No doctors onboarded yet"
              description="Send an invitation to onboard your first clinic doctor."
              actionLabel="Onboard doctor"
              onAction={() => setInviteOpen(true)}
            />
          ) : (
            <>
              <Table
                caption="Clinic doctors roster with verification and active status controls"
                columns={columns}
                data={doctors}
                rowKey={(d) => d.id}
              />

              {pagination && pagination.totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-border-hairline pt-4">
                  <span className="text-caption text-ink-secondary">
                    Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
                  </span>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={page >= pagination.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Onboard Doctor Modal */}
      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        size="lg"
        title="Onboard a new clinician"
        description="Creates an inactive clinician profile and emails a single-use, expiring set-password invitation."
      >
        <form
          onSubmit={form.handleSubmit((vals) => inviteMutation.mutate(vals))}
          className="space-y-4"
          noValidate
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Full name"
              required
              placeholder="Dr. Meera Nair"
              error={form.formState.errors.fullName?.message}
              {...form.register('fullName')}
            />
            <Input
              label="Work email"
              type="email"
              required
              placeholder="dr.meera@clinic.example"
              error={form.formState.errors.email?.message}
              {...form.register('email')}
            />
            <Input
              label="Specialty"
              required
              placeholder="Dermatology"
              error={form.formState.errors.specialty?.message}
              {...form.register('specialty')}
            />
            <Input
              label="Medical license number"
              required
              placeholder="MCI-48210"
              error={form.formState.errors.licenseNumber?.message}
              {...form.register('licenseNumber')}
            />
            <Input
              label="Qualifications"
              required
              placeholder="MBBS, MD (Dermatology)"
              error={form.formState.errors.qualifications?.message}
              {...form.register('qualifications')}
            />
            <Input
              label="Languages (comma-separated)"
              required
              placeholder="English, Hindi, Malayalam"
              error={form.formState.errors.languagesText?.message}
              {...form.register('languagesText')}
            />
            <Input
              label="Experience (years)"
              type="number"
              min={0}
              max={70}
              required
              error={form.formState.errors.experienceYears?.message}
              {...form.register('experienceYears', { valueAsNumber: true })}
            />
            <Input
              label="Consultation fee (INR)"
              type="number"
              min={100}
              max={50000}
              required
              error={form.formState.errors.consultationFeeInr?.message}
              {...form.register('consultationFeeInr', { valueAsNumber: true })}
            />
          </div>

          <Textarea
            label="Clinical bio"
            rows={3}
            required
            placeholder="Areas of focus, hospital background, and patient care approach…"
            error={form.formState.errors.bio?.message}
            {...form.register('bio')}
          />

          <label className="flex items-center gap-2.5 text-body-sm text-ink-primary cursor-pointer">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-border-control text-accent-pine focus:ring-action"
              {...form.register('isVerified')}
            />
            <span>Mark license as pre-verified immediately</span>
          </label>

          <div className="flex justify-end gap-2 pt-2 border-t border-border-hairline">
            <Button type="button" variant="secondary" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={inviteMutation.isPending}>
              Send clinician invite
            </Button>
          </div>
        </form>
      </Modal>

      {/* Sensitive Action Confirmation Modal */}
      <Modal
        open={Boolean(confirmAction)}
        onClose={() => {
          setConfirmAction(null);
          setAdminPassword('');
          setAdminTotpCode('');
          setReauthError(null);
        }}
        size="sm"
        title={
          confirmAction?.kind === 'verify'
            ? 'Verify clinician license'
            : confirmAction?.kind === 'unverify'
              ? 'Revoke verification'
              : confirmAction?.kind === 'deactivate'
                ? 'Deactivate clinician account'
                : confirmAction?.kind === 'reset_mfa'
                  ? 'Reset clinician TOTP MFA'
                  : 'Reactivate clinician account'
        }
        description={confirmAction?.doctor.fullName}
      >
        {confirmAction && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-control border border-border-hairline bg-subtle/50 p-3">
              {confirmAction.kind === 'deactivate' ||
              confirmAction.kind === 'unverify' ||
              confirmAction.kind === 'reset_mfa' ? (
                <ShieldAlert className="h-5 w-5 shrink-0 text-status-danger mt-0.5" aria-hidden="true" />
              ) : confirmAction.kind === 'verify' ? (
                <UserCheck className="h-5 w-5 shrink-0 text-status-success mt-0.5" aria-hidden="true" />
              ) : (
                <UserX className="h-5 w-5 shrink-0 text-accent-pine mt-0.5" aria-hidden="true" />
              )}
              <p className="text-body-sm text-ink-secondary">
                {confirmAction.kind === 'verify' &&
                  `Confirm that ${confirmAction.doctor.fullName} (${confirmAction.doctor.licenseNumber}) has valid credentials. Verified active doctors appear in public patient discovery.`}
                {confirmAction.kind === 'unverify' &&
                  `Revoking verification removes ${confirmAction.doctor.fullName} from public patient booking until re-verified.`}
                {confirmAction.kind === 'deactivate' &&
                  `Deactivating ${confirmAction.doctor.fullName} blocks sign-in and prevents new patient bookings immediately.`}
                {confirmAction.kind === 'reset_mfa' &&
                  `Resetting MFA clears ${confirmAction.doctor.fullName}'s TOTP secret & recovery codes, revokes active sessions, and audits this action.`}
                {confirmAction.kind === 'activate' &&
                  `Reactivating ${confirmAction.doctor.fullName} restores sign-in access for their clinician workspace.`}
              </p>
            </div>

            {(confirmAction.kind === 'deactivate' || confirmAction.kind === 'reset_mfa') && (
              <div className="space-y-3">
                <Input
                  label="Confirm your admin password"
                  type="password"
                  autoComplete="current-password"
                  required
                  placeholder="Enter your password to confirm"
                  value={adminPassword}
                  onChange={(e) => {
                    setAdminPassword(e.target.value);
                    if (reauthError) setReauthError(null);
                  }}
                  error={reauthError ?? undefined}
                />
                {user?.mfaEnabled && (
                  <Input
                    label="6-digit authenticator code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    placeholder="123456"
                    value={adminTotpCode}
                    onChange={(e) => {
                      setAdminTotpCode(e.target.value);
                      if (reauthError) setReauthError(null);
                    }}
                  />
                )}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setConfirmAction(null);
                  setAdminPassword('');
                  setAdminTotpCode('');
                  setReauthError(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant={
                  confirmAction.kind === 'deactivate' ||
                  confirmAction.kind === 'unverify' ||
                  confirmAction.kind === 'reset_mfa'
                    ? 'danger'
                    : 'primary'
                }
                loading={
                  verifyMutation.isPending ||
                  statusMutation.isPending ||
                  resetMfaMutation.isPending
                }
                onClick={() => {
                  if (confirmAction.kind === 'verify' || confirmAction.kind === 'unverify') {
                    verifyMutation.mutate({
                      id: confirmAction.doctor.id,
                      isVerified: confirmAction.kind === 'verify',
                    });
                  } else if (
                    confirmAction.kind === 'deactivate' ||
                    confirmAction.kind === 'reset_mfa'
                  ) {
                    if (!adminPassword) {
                      setReauthError('Please enter your admin password to confirm.');
                      return;
                    }
                    if (user?.mfaEnabled && !adminTotpCode.trim()) {
                      setReauthError('Enter your 6-digit MFA code to authorize this action.');
                      return;
                    }
                    if (confirmAction.kind === 'deactivate') {
                      statusMutation.mutate({
                        id: confirmAction.doctor.id,
                        isActive: false,
                        currentPassword: adminPassword,
                        totpCode: adminTotpCode.trim() || undefined,
                      });
                    } else {
                      resetMfaMutation.mutate({
                        id: confirmAction.doctor.id,
                        currentPassword: adminPassword,
                        totpCode: adminTotpCode.trim() || undefined,
                      });
                    }
                  } else {
                    statusMutation.mutate({
                      id: confirmAction.doctor.id,
                      isActive: true,
                    });
                  }
                }}
              >
                Confirm change
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
