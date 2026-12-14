import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Download,
  FileEdit,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Modal,
  QueryErrorState,
  SkeletonCard,
  Tabs,
  Textarea,
  getErrorMessage,
  useToast,
} from '../../components/ui';
import { useAuth } from '../../app/AuthContext';
import { MfaSettingsPanel } from '../../components/shared/MfaSettingsPanel';
import { privacyApi } from '../../lib/api/endpoints';
import { ConsentType, DataRequestType } from '../../lib/api/types';
import { formatIstShortDateTime } from '../../lib/formatDate';

const CONSENT_LABELS: Record<
  ConsentType,
  { title: string; summary: string; impactWhenWithdrawn: string; legalLink: string }
> = {
  data_processing: {
    title: 'Clinical & Demographic Data Processing',
    summary:
      'Allows Heli Care to process your demographic profile, booking details, and consultation records.',
    impactWhenWithdrawn: 'Blocks creating new appointment bookings.',
    legalLink: '/legal/privacy',
  },
  telehealth_terms: {
    title: 'Telehealth Terms of Use',
    summary:
      'Confirms outpatient telehealth scope and non-emergency clinic conditions.',
    impactWhenWithdrawn: 'Blocks booking new appointments and joining video calls.',
    legalLink: '/legal/terms',
  },
  video_consultation: {
    title: 'Telehealth Video Consultation Consent',
    summary:
      'Captures informed consent before joining unrecorded, non-transcribed WebRTC video sessions.',
    impactWhenWithdrawn: 'Blocks joining video consultation rooms until granted again.',
    legalLink: '/legal/telehealth-consent',
  },
};

export function PatientPrivacyPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [activeTab, setActiveTab] = useState<'consents' | 'rights' | 'mfa'>('consents');
  const [withdrawTarget, setWithdrawTarget] = useState<ConsentType | null>(null);
  const [requestType, setRequestType] = useState<DataRequestType>('correction');
  const [requestDetails, setRequestDetails] = useState('');
  const [erasureModalOpen, setErasureModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportPassword, setExportPassword] = useState('');
  const [exportTotpCode, setExportTotpCode] = useState('');
  const [exportReauthError, setExportReauthError] = useState<string | null>(null);

  const consentsQuery = useQuery({
    queryKey: ['patient', 'consents'],
    queryFn: () => privacyApi.getConsents(),
  });

  const requestsQuery = useQuery({
    queryKey: ['patient', 'data-requests'],
    queryFn: () => privacyApi.listPatientDataRequests({ page: 1, limit: 20 }),
  });

  const grantMutation = useMutation({
    mutationFn: (consentType: ConsentType) => privacyApi.grantConsent(consentType, 'v1.0'),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['patient', 'consents'] });
      pushToast({ tone: 'success', title: 'Consent granted and recorded' });
    },
    onError: (err) => {
      pushToast({
        tone: 'error',
        title: 'Could not update consent',
        description: getErrorMessage(err),
      });
    },
  });

  const withdrawMutation = useMutation({
    mutationFn: (consentType: ConsentType) => privacyApi.withdrawConsent(consentType),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['patient', 'consents'] });
      setWithdrawTarget(null);
      pushToast({ tone: 'info', title: 'Consent withdrawn' });
    },
    onError: (err) => {
      pushToast({
        tone: 'error',
        title: 'Could not withdraw consent',
        description: getErrorMessage(err),
      });
    },
  });

  const dataReqMutation = useMutation({
    mutationFn: (payload: {
      requestType: DataRequestType;
      details?: string;
      currentPassword?: string;
      totpCode?: string;
    }) => privacyApi.createDataRequest(payload),
    onSuccess: (_, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['patient', 'data-requests'] });
      setRequestDetails('');
      setErasureModalOpen(false);
      setExportModalOpen(false);
      setExportPassword('');
      setExportTotpCode('');
      setExportReauthError(null);
      pushToast({
        tone: 'success',
        title:
          vars.requestType === 'export'
            ? 'Data export archive ready'
            : vars.requestType === 'correction'
              ? 'Correction request submitted'
              : 'Account closure / erasure request submitted',
      });
    },
    onError: (err, vars) => {
      const msg = getErrorMessage(err);
      if (vars.requestType === 'export') {
        setExportReauthError(msg);
      }
      pushToast({
        tone: 'error',
        title: 'Request submission failed',
        description: msg,
      });
    },
  });

  const handleDownloadExport = async (requestId: string) => {
    try {
      const { downloadUrl } = await privacyApi.getExportDownloadUrl(requestId);
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = `helicare-data-export-${requestId.slice(0, 8)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Could not download export',
        description: getErrorMessage(err),
      });
    }
  };

  if (consentsQuery.isLoading || requestsQuery.isLoading) return <SkeletonCard />;
  if (consentsQuery.isError) {
    return (
      <QueryErrorState
        title="Could not load privacy settings"
        error={consentsQuery.error}
        onRetry={() => void consentsQuery.refetch()}
      />
    );
  }

  const consents = consentsQuery.data!;
  const requests = requestsQuery.data?.requests ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-caption font-medium text-brand">DPDP Privacy Controls</p>
          <h1 className="text-display-section font-semibold text-ink-primary">
            Consent &amp; Data Rights
          </h1>
          <p className="mt-1 text-body-sm text-ink-secondary">
            Manage consent history, download your personal data archive, submit corrections, or configure TOTP security.
          </p>
        </div>
        <div className="flex flex-wrap gap-3 text-caption">
          <Link to="/legal/privacy" className="text-action hover:underline">Privacy Policy</Link>
          <Link to="/legal/terms" className="text-action hover:underline">Terms of Use</Link>
          <Link to="/legal/telehealth-consent" className="text-action hover:underline">Telehealth Notice</Link>
        </div>
      </div>

      <Tabs
        ariaLabel="Privacy and data rights sections"
        activeId={activeTab}
        onChange={(id) => setActiveTab(id as 'consents' | 'rights' | 'mfa')}
        items={[
          {
            id: 'consents',
            label: 'Consent Management',
            content: (
              <div className="space-y-6 pt-2">
                <div className="grid gap-4 md:grid-cols-3">
                  {(Object.keys(CONSENT_LABELS) as ConsentType[]).map((type) => {
                    const meta = CONSENT_LABELS[type];
                    const state = consents.current[type];
                    return (
                      <Card key={type} className="flex flex-col">
                        <CardHeader>
                          <div className="flex items-start justify-between gap-2">
                            <CardTitle className="text-body-md">{meta.title}</CardTitle>
                            <Badge tone={state.granted ? 'success' : 'neutral'}>
                              {state.granted ? 'Granted' : 'Not granted'}
                            </Badge>
                          </div>
                          <CardDescription>{meta.summary}</CardDescription>
                        </CardHeader>
                        <CardContent className="mt-auto space-y-3">
                          <p className="text-caption text-ink-secondary">
                            Version <span className="font-mono text-ink-primary">{state.policyVersion}</span>
                            {state.updatedAt && ` • Updated ${formatIstShortDateTime(state.updatedAt)}`}
                          </p>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <Link to={meta.legalLink} className="text-caption text-action hover:underline">
                              Read policy
                            </Link>
                            {state.granted ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="danger"
                                onClick={() => setWithdrawTarget(type)}
                              >
                                Withdraw
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="primary"
                                loading={grantMutation.isPending}
                                onClick={() => grantMutation.mutate(type)}
                              >
                                Grant consent
                              </Button>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>

                <Card>
                  <CardHeader>
                    <CardTitle>Versioned Consent History</CardTitle>
                    <CardDescription>
                      Timestamped audit trail of every consent acceptance and withdrawal.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-0">
                    <div
                      tabIndex={0}
                      role="region"
                      aria-label="Versioned consent history table"
                      className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-action"
                    >
                      <table className="min-w-full text-left text-body-sm">
                        <thead className="border-y border-border-hairline bg-subtle/50 text-caption text-ink-secondary">
                          <tr>
                            <th className="px-4 py-2.5 font-semibold">Consent</th>
                            <th className="px-4 py-2.5 font-semibold">Status</th>
                            <th className="px-4 py-2.5 font-semibold">Version</th>
                            <th className="px-4 py-2.5 font-semibold">Recorded (IST)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border-hairline">
                          {consents.history.map((item) => (
                            <tr key={item.id}>
                              <td className="px-4 py-2.5 font-medium text-ink-primary">
                                {CONSENT_LABELS[item.consentType]?.title ?? item.consentType}
                              </td>
                              <td className="px-4 py-2.5">
                                {item.granted ? (
                                  <span className="inline-flex items-center gap-1 text-caption font-medium text-status-success">
                                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    Granted
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-caption font-medium text-status-danger">
                                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                    Withdrawn
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-2.5 font-mono text-caption text-ink-secondary">
                                {item.policyVersion}
                              </td>
                              <td className="px-4 py-2.5 font-mono text-caption text-ink-secondary whitespace-nowrap">
                                {formatIstShortDateTime(item.withdrawnAt ?? item.grantedAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              </div>
            ),
          },
          {
            id: 'rights',
            label: 'Data Export & Rights',
            content: (
              <div className="space-y-6 pt-2">
                <div className="grid gap-5 lg:grid-cols-12">
                  <Card className="lg:col-span-5">
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2">
                        <Download className="h-5 w-5 text-brand" aria-hidden="true" />
                        Export My Personal Data
                      </CardTitle>
                      <CardDescription>
                        Generate a machine-readable JSON archive (with a human-readable summary) containing your profile, consents, appointments, prescriptions, records, and reports.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <Button
                        type="button"
                        variant="primary"
                        onClick={() => {
                          setExportReauthError(null);
                          setExportPassword('');
                          setExportTotpCode('');
                          setExportModalOpen(true);
                        }}
                      >
                        <Download className="h-4 w-4" aria-hidden="true" />
                        Export my data (JSON)
                      </Button>
                      <p className="text-caption text-ink-secondary">
                        Download links expire automatically after their configured retention window.
                      </p>
                    </CardContent>
                  </Card>

                  <Card className="lg:col-span-7">
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2">
                        <FileEdit className="h-5 w-5 text-brand" aria-hidden="true" />
                        Correction &amp; Account Closure Requests
                      </CardTitle>
                      <CardDescription>
                        Submit a correction request or ask an administrator to review account closure and post-retention anonymization.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant={requestType === 'correction' ? 'primary' : 'secondary'}
                          onClick={() => setRequestType('correction')}
                        >
                          Data correction
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={requestType === 'erasure' ? 'danger' : 'secondary'}
                          onClick={() => setRequestType('erasure')}
                        >
                          Account closure / erasure
                        </Button>
                      </div>

                      <Textarea
                        label={
                          requestType === 'correction'
                            ? 'What demographic field needs correction?'
                            : 'Reason for closure / erasure request (optional)'
                        }
                        rows={3}
                        placeholder={
                          requestType === 'correction'
                            ? 'e.g. Please update my date of birth from 1994-05-14 to 1994-05-15'
                            : 'Explain any details for our privacy administrator…'
                        }
                        value={requestDetails}
                        onChange={(e) => setRequestDetails(e.target.value)}
                      />

                      <div className="flex justify-end">
                        {requestType === 'erasure' ? (
                          <Button
                            type="button"
                            variant="danger"
                            onClick={() => setErasureModalOpen(true)}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                            Request account closure
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="primary"
                            loading={dataReqMutation.isPending}
                            onClick={() =>
                              dataReqMutation.mutate({
                                requestType: 'correction',
                                details: requestDetails,
                              })
                            }
                          >
                            Submit correction request
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                </div>

                <Card>
                  <CardHeader>
                    <CardTitle>Your Privacy Requests History</CardTitle>
                  </CardHeader>
                  <CardContent className="p-0">
                    {requests.length === 0 ? (
                      <p className="p-6 text-body-sm text-ink-secondary">
                        You have not submitted any data export, correction, or erasure requests yet.
                      </p>
                    ) : (
                      <div
                        tabIndex={0}
                        role="region"
                        aria-label="Privacy requests history table"
                        className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-action"
                      >
                        <table className="min-w-full text-left text-body-sm">
                          <thead className="border-y border-border-hairline bg-subtle/50 text-caption text-ink-secondary">
                            <tr>
                              <th className="px-4 py-2.5 font-semibold">Type</th>
                              <th className="px-4 py-2.5 font-semibold">Status</th>
                              <th className="px-4 py-2.5 font-semibold">Submitted (IST)</th>
                              <th className="px-4 py-2.5 font-semibold">Notes / Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border-hairline">
                            {requests.map((r) => (
                              <tr key={r.id}>
                                <td className="px-4 py-2.5 capitalize font-medium text-ink-primary">
                                  {r.requestType}
                                </td>
                                <td className="px-4 py-2.5">
                                  <Badge
                                    tone={
                                      r.status === 'completed'
                                        ? 'success'
                                        : r.status === 'rejected'
                                          ? 'danger'
                                          : 'warning'
                                    }
                                  >
                                    {r.status}
                                  </Badge>
                                </td>
                                <td className="px-4 py-2.5 font-mono text-caption text-ink-secondary whitespace-nowrap">
                                  {formatIstShortDateTime(r.createdAt)}
                                </td>
                                <td className="px-4 py-2.5 text-caption text-ink-secondary">
                                  {r.requestType === 'export' && r.status === 'completed' ? (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="secondary"
                                      onClick={() => void handleDownloadExport(r.id)}
                                    >
                                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                      Download archive
                                    </Button>
                                  ) : (
                                    <span>{r.adminNotes || r.details || '—'}</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            ),
          },
          {
            id: 'mfa',
            label: 'Account Security (MFA)',
            content: (
              <div className="pt-2">
                <MfaSettingsPanel />
              </div>
            ),
          },
        ]}
      />

      {/* Withdraw consent warning modal */}
      <Modal
        open={Boolean(withdrawTarget)}
        onClose={() => setWithdrawTarget(null)}
        size="sm"
        title="Withdraw consent?"
        description={withdrawTarget ? CONSENT_LABELS[withdrawTarget].title : undefined}
      >
        {withdrawTarget && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-control border border-status-warning/40 bg-status-warning-bg/50 p-3">
              <ShieldAlert className="h-5 w-5 text-status-warning shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-body-sm text-ink-primary">
                {CONSENT_LABELS[withdrawTarget].impactWhenWithdrawn} You can re-grant this consent at any time.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setWithdrawTarget(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                loading={withdrawMutation.isPending}
                onClick={() => withdrawMutation.mutate(withdrawTarget)}
              >
                Confirm withdrawal
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Erasure confirmation modal */}
      <Modal
        open={erasureModalOpen}
        onClose={() => setErasureModalOpen(false)}
        size="sm"
        title="Request account closure & anonymization"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-control border border-status-danger/30 bg-status-danger-bg/50 p-3">
            <ShieldCheck className="h-5 w-5 text-status-danger shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-body-sm text-ink-primary">
              When approved by an administrator, login access is closed immediately and direct personal identifiers are scheduled for anonymization after the statutory clinical retention period.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setErasureModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              loading={dataReqMutation.isPending}
              onClick={() =>
                dataReqMutation.mutate({
                  requestType: 'erasure',
                  details: requestDetails || 'Patient requested account closure and post-retention anonymization',
                })
              }
            >
              Submit erasure request
            </Button>
          </div>
        </div>
      </Modal>

      {/* Export re-authentication modal */}
      <Modal
        open={exportModalOpen}
        onClose={() => {
          setExportModalOpen(false);
          setExportPassword('');
          setExportTotpCode('');
          setExportReauthError(null);
        }}
        size="sm"
        title="Verify identity before data export"
        description="Confirm your password (or 6-digit MFA code if enrolled) to generate your personal data archive."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!exportPassword && !(user?.mfaEnabled && exportTotpCode.trim())) {
              setExportReauthError(
                user?.mfaEnabled
                  ? 'Enter your password or 6-digit MFA code to continue.'
                  : 'Enter your current password to continue.',
              );
              return;
            }
            dataReqMutation.mutate({
              requestType: 'export',
              currentPassword: exportPassword || undefined,
              totpCode: exportTotpCode.trim() || undefined,
            });
          }}
        >
          <Input
            label="Current password"
            type="password"
            autoComplete="current-password"
            placeholder="Enter your password"
            value={exportPassword}
            onChange={(e) => {
              setExportPassword(e.target.value);
              if (exportReauthError) setExportReauthError(null);
            }}
            error={exportReauthError ?? undefined}
          />
          {user?.mfaEnabled && (
            <Input
              label="Or 6-digit authenticator MFA code"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              value={exportTotpCode}
              onChange={(e) => {
                setExportTotpCode(e.target.value);
                if (exportReauthError) setExportReauthError(null);
              }}
            />
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setExportModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={dataReqMutation.isPending}>
              Confirm &amp; generate export
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
