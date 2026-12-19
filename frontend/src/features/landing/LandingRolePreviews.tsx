import { CalendarCheck, CheckCircle2, FileText, Lock, ShieldCheck, Stethoscope, Video } from 'lucide-react';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '../../components/ui';

export function PatientRolePreview() {
  return (
    <Card className="h-full border-border-hairline shadow-card">
      <CardHeader className="pb-3 border-b border-border-hairline">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge tone="cobalt">Patient Workspace</Badge>
          <span className="font-mono text-caption text-ink-secondary">IST Schedule</span>
        </div>
        <CardTitle className="mt-2">Discover verified doctors &amp; lock open slots</CardTitle>
      </CardHeader>
      <CardContent className="pt-4 space-y-3 text-body-sm">
        <div className="rounded-control border border-border-hairline bg-subtle/50 p-3 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-ink-primary break-words">Dr. Ananya Rao • General Medicine</p>
            <p className="text-caption text-ink-secondary">MBBS, MD • Placeholder Profile • ₹700</p>
          </div>
          <Badge tone="pine" className="shrink-0">Verified</Badge>
        </div>
        <div className="grid grid-cols-3 gap-1.5 sm:gap-2 font-mono text-caption">
          <span className="rounded-btn border border-action bg-action text-action-on px-1.5 sm:px-2 py-1.5 text-center">
            4:00 PM
          </span>
          <span className="rounded-btn border border-border-control bg-surface text-ink-primary px-1.5 sm:px-2 py-1.5 text-center">
            4:30 PM
          </span>
          <span className="rounded-btn border border-border-hairline bg-subtle text-ink-disabled px-1.5 sm:px-2 py-1.5 text-center line-through">
            5:00 PM
          </span>
        </div>
        <p className="text-caption text-ink-secondary flex items-start gap-1.5">
          <CheckCircle2 className="h-3.5 w-3.5 text-status-success shrink-0 mt-0.5" aria-hidden="true" />
          <span>2-hour reschedule/cancel policy • Pre-call mic &amp; camera check</span>
        </p>
      </CardContent>
    </Card>
  );
}

export function DoctorRolePreview() {
  return (
    <Card className="h-full border-border-hairline shadow-card">
      <CardHeader className="pb-3 border-b border-border-hairline">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge tone="pine">
            <Stethoscope className="h-3 w-3" aria-hidden="true" />
            Doctor Workbench
          </Badge>
          <span className="font-mono text-caption text-ink-secondary">Split View</span>
        </div>
        <CardTitle className="mt-2">Chart visits alongside live video consults</CardTitle>
      </CardHeader>
      <CardContent className="pt-4 space-y-3 text-body-sm">
        <div className="grid grid-cols-3 gap-2 rounded-control border border-border-hairline bg-subtle/50 p-2.5 text-caption">
          <div className="min-w-0">
            <span className="text-ink-secondary block">BP</span>
            <span className="font-mono font-semibold text-ink-primary">118/76</span>
          </div>
          <div className="min-w-0">
            <span className="text-ink-secondary block">Pulse</span>
            <span className="font-mono font-semibold text-ink-primary">74 bpm</span>
          </div>
          <div className="min-w-0">
            <span className="text-ink-secondary block truncate">Prescription</span>
            <span className="font-mono font-semibold text-brand">Issued v1</span>
          </div>
        </div>
        <div className="rounded-control border border-border-hairline px-3 py-2 flex items-start gap-2">
          <FileText className="h-4 w-4 text-brand shrink-0 mt-0.5" aria-hidden="true" />
          <span className="text-caption font-medium text-ink-primary leading-snug">
            Issued prescriptions are immutable; corrections create v2
          </span>
        </div>
        <p className="text-caption text-ink-secondary flex items-start gap-1.5">
          <Video className="h-3.5 w-3.5 text-brand shrink-0 mt-0.5" aria-hidden="true" />
          <span>Start window gated (10m prior) • Waiting room alerts</span>
        </p>
      </CardContent>
    </Card>
  );
}

export function AdminRolePreview() {
  return (
    <Card className="h-full border-border-hairline shadow-card">
      <CardHeader className="pb-3 border-b border-border-hairline">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge tone="neutral">
            <Lock className="h-3 w-3" aria-hidden="true" />
            Admin Console
          </Badge>
          <span className="font-mono text-caption text-ink-secondary">Non-Clinical</span>
        </div>
        <CardTitle className="mt-2">License credentialing, analytics &amp; audit trails</CardTitle>
      </CardHeader>
      <CardContent className="pt-4 space-y-3 text-body-sm">
        <div className="rounded-control border border-border-hairline overflow-hidden text-caption font-mono">
          <div className="bg-subtle px-3 py-1.5 flex items-center justify-between gap-2 text-ink-secondary">
            <span>ACTION</span>
            <span>SCOPE</span>
          </div>
          <div className="divide-y divide-border-hairline bg-surface">
            <div className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
              <span className="text-ink-primary">DOCTOR_VERIFIED</span>
              <span className="text-brand">credentialing</span>
            </div>
            <div className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
              <span className="text-ink-primary">RECORD_ACCESSED</span>
              <span className="text-action">zero-PHI meta</span>
            </div>
          </div>
        </div>
        <p className="text-caption text-ink-secondary flex items-start gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-brand shrink-0 mt-0.5" aria-hidden="true" />
          <span>Admin routes exclude clinical notes &amp; diagnoses</span>
        </p>
      </CardContent>
    </Card>
  );
}

export function PatientBookingIconLine() {
  return <CalendarCheck className="h-4 w-4 text-action shrink-0" aria-hidden="true" />;
}
