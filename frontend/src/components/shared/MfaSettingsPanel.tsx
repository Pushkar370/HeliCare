import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Copy, KeyRound, ShieldCheck } from 'lucide-react';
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
  SkeletonCard,
  getErrorMessage,
  useToast,
} from '../ui';
import { authApi } from '../../lib/api/endpoints';
import { MfaSetupResponse } from '../../lib/api/types';
import { formatIstShortDateTime } from '../../lib/formatDate';

export function MfaSettingsPanel() {
  const { refreshUser } = useAuth();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [setupData, setSetupData] = useState<MfaSetupResponse | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const mfaQuery = useQuery({
    queryKey: ['auth', 'mfa-status'],
    queryFn: () => authApi.getMfaStatus(),
  });

  const beginMutation = useMutation({
    mutationFn: () => authApi.beginMfaSetup(),
    onSuccess: (res) => {
      setSetupData(res);
      setVerifyError(null);
      setTotpCode('');
    },
    onError: (err) => {
      pushToast({
        tone: 'error',
        title: 'Could not start MFA setup',
        description: getErrorMessage(err),
      });
    },
  });

  const confirmMutation = useMutation({
    mutationFn: (code: string) => authApi.confirmMfaSetup(code),
    onSuccess: async (res) => {
      setRecoveryCodes(res.recoveryCodes);
      setSetupData(null);
      setTotpCode('');
      setVerifyError(null);
      await queryClient.invalidateQueries({ queryKey: ['auth', 'mfa-status'] });
      await refreshUser();
      pushToast({
        tone: 'success',
        title: 'Two-factor authentication enabled',
        description: 'Save your one-time recovery codes in a secure place.',
      });
    },
    onError: (err) => {
      setVerifyError(getErrorMessage(err));
    },
  });

  if (mfaQuery.isLoading) return <SkeletonCard />;
  const status = mfaQuery.data;
  if (!status) return null;

  return (
    <Card id="mfa">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-brand" aria-hidden="true" />
              Two-Factor Authentication (TOTP MFA)
            </CardTitle>
            <CardDescription>
              {status.mandatoryForRole
                ? 'Mandatory for clinician and administrator accounts at login and before sensitive actions.'
                : 'Optional extra protection using any standard TOTP authenticator app.'}
            </CardDescription>
          </div>
          <Badge tone={status.enabled ? 'success' : status.mandatoryForRole ? 'warning' : 'neutral'}>
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {status.enabled ? 'Enabled' : status.mandatoryForRole ? 'Setup required' : 'Not enabled'}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {status.enabled && (
          <div className="rounded-control border border-status-success/30 bg-status-success-bg/40 p-4 text-body-sm space-y-1">
            <p className="font-medium text-ink-primary flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-status-success shrink-0" aria-hidden="true" />
              TOTP authenticator protection is active
            </p>
            <p className="text-caption text-ink-secondary">
              Enrolled {status.enrolledAt ? formatIstShortDateTime(status.enrolledAt) : 'recently'} •{' '}
              <span className="font-mono font-medium text-ink-primary">
                {status.recoveryCodesRemaining}
              </span>{' '}
              unused recovery code{status.recoveryCodesRemaining === 1 ? '' : 's'} remaining.
            </p>
          </div>
        )}

        {recoveryCodes && (
          <div
            role="region"
            aria-label="One-time recovery codes"
            className="rounded-control border border-status-warning/40 bg-status-warning-bg/50 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-body-sm font-semibold text-ink-primary">
                Save your one-time recovery codes
              </p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(recoveryCodes.join('\n')).catch(() => {});
                  pushToast({ tone: 'info', title: 'Recovery codes copied to clipboard' });
                }}
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy codes
              </Button>
            </div>
            <p className="text-caption text-ink-secondary">
              Each code can be used once if you lose your authenticator app. Store them offline; they will not be shown again.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-caption">
              {recoveryCodes.map((code) => (
                <code
                  key={code}
                  className="rounded border border-border-hairline bg-surface px-2.5 py-1.5 text-center text-ink-primary"
                >
                  {code}
                </code>
              ))}
            </div>
          </div>
        )}

        {!status.enabled && !setupData && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-border-hairline bg-subtle/40 p-4">
            <p className="text-body-sm text-ink-secondary max-w-lg">
              {status.mandatoryForRole
                ? 'Enroll your authenticator app now so your account meets clinical & administrative MFA requirements.'
                : 'Add a 6-digit authenticator verification step when signing in to your patient portal.'}
            </p>
            <Button
              type="button"
              variant="primary"
              loading={beginMutation.isPending}
              onClick={() => beginMutation.mutate()}
            >
              Set up authenticator MFA
            </Button>
          </div>
        )}

        {!status.enabled && setupData && (
          <div className="space-y-4 rounded-control border border-border-hairline bg-subtle/30 p-4">
            <div className="space-y-2">
              <p className="text-body-sm font-semibold text-ink-primary">
                Step 1: Add account to your authenticator app
              </p>
              <p className="text-caption text-ink-secondary">
                Enter this setup key in Google Authenticator, Authy, or 1Password (Issuer:{' '}
                <span className="font-medium text-ink-primary">{setupData.issuer}</span>).
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <code
                  data-testid="mfa-manual-secret"
                  className="rounded border border-border-hairline bg-surface px-3 py-1.5 font-mono text-body-sm text-ink-primary break-all"
                >
                  {setupData.manualSecret}
                </code>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    void navigator.clipboard?.writeText(setupData.manualSecret).catch(() => {});
                    pushToast({ tone: 'info', title: 'Setup key copied' });
                  }}
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy key
                </Button>
              </div>
              <details className="text-caption text-ink-secondary">
                <summary className="cursor-pointer hover:text-ink-primary">
                  Show otpauth provisioning URI
                </summary>
                <p className="mt-1 font-mono break-all text-[11px] bg-surface p-2 rounded border border-border-hairline">
                  {setupData.otpauthUrl}
                </p>
              </details>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setVerifyError(null);
                confirmMutation.mutate(totpCode.trim());
              }}
              className="space-y-3 border-t border-border-hairline pt-4"
            >
              <p className="text-body-sm font-semibold text-ink-primary">
                Step 2: Enter the 6-digit verification code
              </p>
              {verifyError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-control border border-status-danger/30 bg-status-danger-bg px-3 py-2 text-caption text-status-danger"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{verifyError}</span>
                </div>
              )}
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-full sm:w-56">
                  <Input
                    label="6-digit authenticator code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="123456"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    required
                  />
                </div>
                <Button type="submit" variant="primary" loading={confirmMutation.isPending}>
                  Verify &amp; activate MFA
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setSetupData(null);
                    setTotpCode('');
                    setVerifyError(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
