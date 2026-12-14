import { MfaSettingsPanel } from '../../components/shared/MfaSettingsPanel';

export function AdminSecurityPage() {
  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <p className="text-caption font-mono uppercase tracking-[0.06em] text-ink-secondary">
          Account Security &amp; Access Controls
        </p>
        <h1 className="font-serif text-display-md text-ink-primary mt-1">
          Administrator MFA Security
        </h1>
        <p className="text-body-sm text-ink-secondary mt-1">
          Mandatory two-factor authentication protects clinic governance actions, doctor onboarding, and erasure approvals.
        </p>
      </div>

      <MfaSettingsPanel />
    </div>
  );
}
