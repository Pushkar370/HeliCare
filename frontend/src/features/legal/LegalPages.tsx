import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Cookie, FileWarning, ShieldCheck } from 'lucide-react';
import { BrandMark } from '../../components/layouts/BrandMark';
import { Badge, Card, CardContent, CardHeader, CardTitle, SkeletonCard } from '../../components/ui';
import { privacyApi } from '../../lib/api/endpoints';

function LegalShell({
  title,
  badgeText,
  children,
}: {
  title: string;
  badgeText: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-canvas text-ink-primary flex flex-col">
      <header className="border-b border-border-hairline bg-surface">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link to="/" className="rounded-btn">
            <BrandMark />
          </Link>
          <div className="flex flex-wrap items-center gap-4 text-body-sm text-ink-secondary">
            <Link to="/legal/privacy" className="hover:text-ink-primary">Privacy</Link>
            <Link to="/legal/terms" className="hover:text-ink-primary">Terms</Link>
            <Link to="/legal/telehealth-consent" className="hover:text-ink-primary">Telehealth Consent</Link>
            <Link to="/login" className="font-medium text-action hover:underline">Sign in</Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl w-full px-4 sm:px-6 py-8 sm:py-10 space-y-6 flex-1">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-body-sm font-medium text-ink-secondary hover:text-ink-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Heli Care Home
        </Link>

        <div className="rounded-card border border-status-warning/40 bg-status-warning-bg/50 p-4 flex items-start gap-3">
          <FileWarning className="h-5 w-5 text-status-warning shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-body-sm space-y-1">
            <p className="font-semibold text-ink-primary">
              Template Document — Legal &amp; Clinic Owner Review Required
            </p>
            <p className="text-ink-secondary">
              This page is an engineering compliance template using placeholder clinic details and synthetic demo data. It does not constitute legal advice and must be reviewed and signed off by qualified legal counsel and the clinic owner prior to serving live patients.
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <Badge tone="cobalt">{badgeText}</Badge>
          <h1 className="font-serif text-display-md text-ink-primary">{title}</h1>
        </div>

        {children}
      </main>

      <footer className="border-t border-border-hairline bg-surface py-6">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 flex flex-wrap items-center justify-between gap-3 text-caption text-ink-secondary">
          <span>Heli Care • Synthetic Healthcare Showcase</span>
          <span>Essential authentication cookies only</span>
        </div>
      </footer>
    </div>
  );
}

export function PrivacyPolicyPage() {
  const noticeQuery = useQuery({
    queryKey: ['legal', 'notice'],
    queryFn: () => privacyApi.getLegalNotice(),
  });

  const info = noticeQuery.data;

  return (
    <LegalShell title="Privacy Policy & DPDP Data Notice" badgeText="Template v1.0 • Privacy & Data Protection">
      {noticeQuery.isLoading ? (
        <SkeletonCard />
      ) : (
        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>1. Data Fiduciary &amp; Grievance Officer (Placeholders)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-body-sm text-ink-secondary">
              <p>
                <span className="font-medium text-ink-primary">Clinic / Data Fiduciary:</span>{' '}
                {info?.clinicName ?? 'Heli Care Outpatient Clinic (Template Showcase)'}
              </p>
              <p>
                <span className="font-medium text-ink-primary">Registered Address:</span>{' '}
                {info?.clinicAddress ?? '[Placeholder: Registered clinic address]'}
              </p>
              <p>
                <span className="font-medium text-ink-primary">Grievance / DPDP Officer:</span>{' '}
                {info?.grievanceOfficer.name ?? '[Placeholder: Appointed Officer]'} (
                <span className="font-mono text-ink-primary">
                  {info?.grievanceOfficer.email ?? 'privacy-officer@clinic.example'}
                </span>
                )
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Cookie className="h-5 w-5 text-brand" aria-hidden="true" />
                2. Strictly Essential Cookies Only
              </CardTitle>
            </CardHeader>
            <CardContent className="text-body-sm text-ink-secondary space-y-2">
              <p>
                {info?.cookies.summary ??
                  'Only essential first-party authentication cookies (hc_refresh) are used. No advertising, cross-site tracking, or third-party analytics cookies are set.'}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>3. Purpose of Processing, Rights &amp; Retention Schedule</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-body-sm text-ink-secondary">
              <p>
                Under India&apos;s Digital Personal Data Protection (DPDP) Act framework (subject to counsel sign-off), patients may view and withdraw consents, request a machine-readable JSON export of their data, request correction of inaccurate profile fields, or request account closure and post-retention anonymization from their Patient Privacy &amp; Data Rights page.
              </p>
              {info && (
                <div
                  tabIndex={0}
                  role="region"
                  aria-label="Data retention periods table"
                  className="overflow-x-auto rounded-control border border-border-hairline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-action"
                >
                  <table className="min-w-full text-left text-caption">
                    <thead className="bg-subtle/60 text-ink-primary">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Category</th>
                        <th className="px-3 py-2 font-semibold">Configured Retention (Days)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-hairline">
                      <tr><td className="px-3 py-2">Audit log ledger (append-only archive threshold)</td><td className="px-3 py-2 font-mono">{info.retentionDays.auditLogs} days</td></tr>
                      <tr><td className="px-3 py-2">Clinical records before anonymization of closed accounts</td><td className="px-3 py-2 font-mono">{info.retentionDays.clinicalAnonymization} days</td></tr>
                      <tr><td className="px-3 py-2">In-app notifications</td><td className="px-3 py-2 font-mono">{info.retentionDays.notifications} days</td></tr>
                      <tr><td className="px-3 py-2">Video room presence metadata</td><td className="px-3 py-2 font-mono">{info.retentionDays.videoRooms} days</td></tr>
                      <tr><td className="px-3 py-2">Expired/revoked tokens &amp; generated export files</td><td className="px-3 py-2 font-mono">{info.retentionDays.expiredTokens} / {info.retentionDays.dataExports} days</td></tr>
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </LegalShell>
  );
}

export function TermsOfUsePage() {
  return (
    <LegalShell title="Terms of Use" badgeText="Template v1.0 • Platform Terms">
      <Card>
        <CardContent className="p-6 space-y-4 text-body-sm text-ink-secondary leading-relaxed">
          <p>
            <strong className="text-ink-primary">1. Non-Emergency Scope:</strong> Heli Care is designed for scheduled outpatient consultations and follow-ups. It must NOT be used for medical emergencies, acute trauma, chest pain, or life-threatening conditions.
          </p>
          <p>
            <strong className="text-ink-primary">2. Clinician Verification:</strong> Registered medical practitioners display their medical council registration numbers on public profiles, prescriptions, and consultation rooms (placeholder clinic validation applies prior to production launch).
          </p>
          <p>
            <strong className="text-ink-primary">3. Account Security:</strong> Patients may optionally enable TOTP two-factor authentication; clinician and administrator accounts require mandatory MFA enrollment.
          </p>
        </CardContent>
      </Card>
    </LegalShell>
  );
}

export function TelehealthConsentPage() {
  return (
    <LegalShell title="Telemedicine Video Consultation Consent" badgeText="Template v1.0 • Telehealth Notice">
      <Card>
        <CardContent className="p-6 space-y-4 text-body-sm text-ink-secondary leading-relaxed">
          <div className="flex items-start gap-2.5 rounded-control border border-brand/30 bg-brand-tint/30 p-3.5">
            <ShieldCheck className="h-5 w-5 text-brand shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-ink-primary">
              <strong className="font-semibold">No Recording or Transcription:</strong> Heli Care video consultation rooms disable cloud recording and automated transcription by default.
            </p>
          </div>
          <p>
            <strong className="text-ink-primary">1. Informed Consent:</strong> By granting video-consultation consent prior to joining your call, you acknowledge that remote assessment has physical examination limitations and your treating doctor may advise an in-clinic evaluation whenever clinically necessary.
          </p>
          <p>
            <strong className="text-ink-primary">2. Right to Withdraw:</strong> You may withdraw your video-consultation consent at any time from Patient Privacy &amp; Data Rights. Withdrawing video consent blocks joining future video calls until re-granted without deleting prior medical documentation.
          </p>
        </CardContent>
      </Card>
    </LegalShell>
  );
}
