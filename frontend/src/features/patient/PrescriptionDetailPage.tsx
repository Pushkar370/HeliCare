import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  QueryErrorState,
  SkeletonCard,
} from '../../components/ui';
import { patientApi } from '../../lib/api/endpoints';
import { formatFriendlyDate, formatIstDateTime } from '../../lib/formatDate';

export function PrescriptionDetailPage() {
  const { id = '' } = useParams();

  const rxQuery = useQuery({
    queryKey: ['prescription', id],
    queryFn: () => patientApi.getPrescription(id),
    enabled: Boolean(id),
  });

  if (rxQuery.isLoading) return <SkeletonCard />;
  if (rxQuery.isError) {
    return (
      <QueryErrorState
        title="Could not load prescription"
        error={rxQuery.error}
        onRetry={() => void rxQuery.refetch()}
      />
    );
  }

  const rx = rxQuery.data?.prescription;
  if (!rx) return null;

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/patient/prescriptions"
          className="inline-flex items-center gap-1.5 text-body-sm font-medium text-ink-secondary hover:text-ink-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Prescriptions
        </Link>
        <Button variant="primary" size="sm" onClick={() => window.print()}>
          <Printer className="h-4 w-4" aria-hidden="true" />
          Print prescription
        </Button>
      </div>

      <Card className="print-sheet mx-auto max-w-3xl">
        <CardContent className="p-6 sm:p-8 space-y-6">
          {/* Clinic & Doctor Header */}
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 border-b border-border-hairline pb-5">
            <div>
              <p className="text-caption font-semibold uppercase tracking-wide text-brand">
                {rx.printMeta.clinicName}
              </p>
              <h1 className="mt-1 text-title-lg font-semibold text-ink-primary">
                Digital Prescription
              </h1>
              <p className="font-mono text-caption text-ink-secondary mt-1">
                Rx #{rx.id.slice(0, 8)} · Version {rx.version}
              </p>
            </div>
            <div className="sm:text-right text-body-sm">
              <p className="font-semibold text-ink-primary">{rx.printMeta.doctor.fullName}</p>
              <p className="text-ink-secondary">
                {rx.printMeta.doctor.specialty} · {rx.printMeta.doctor.qualifications}
              </p>
              <p className="font-mono text-caption text-ink-secondary">
                Reg. {rx.printMeta.doctor.licenseNumber}
              </p>
            </div>
          </div>

          {/* Patient & Visit Metadata */}
          <dl className="grid gap-4 sm:grid-cols-3 rounded-control border border-border-hairline bg-subtle/40 p-4 text-body-sm">
            <div>
              <dt className="text-caption text-ink-secondary">Patient</dt>
              <dd className="font-medium text-ink-primary">{rx.printMeta.patient.fullName}</dd>
            </div>
            <div>
              <dt className="text-caption text-ink-secondary">Date of Birth</dt>
              <dd className="font-mono text-caption text-ink-primary">
                {formatFriendlyDate(rx.printMeta.patient.dateOfBirth)}
              </dd>
            </div>
            <div>
              <dt className="text-caption text-ink-secondary">Issued (IST)</dt>
              <dd className="font-mono text-caption text-ink-primary">
                {rx.issuedAt ? formatIstDateTime(rx.issuedAt) : '—'}
              </dd>
            </div>
          </dl>

          {/* Diagnosis & Version Notice */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <h2 className="text-body-sm font-semibold text-ink-secondary">Diagnosis / Impression</h2>
              {rx.supersedesId && <Badge tone="warning">Corrected version (v{rx.version})</Badge>}
            </div>
            <p className="text-body-md font-medium text-ink-primary">{rx.diagnosis}</p>
          </div>

          {/* Medication Table */}
          <div className="space-y-2">
            <h2 className="text-body-sm font-semibold text-ink-secondary">Prescribed Medications</h2>
            <div className="overflow-x-auto rounded-card border border-border-hairline">
              <table className="w-full text-left border-collapse">
                <thead className="bg-subtle border-b border-border-hairline">
                  <tr>
                    <th className="px-4 py-2.5 text-caption font-semibold text-ink-secondary">#</th>
                    <th className="px-4 py-2.5 text-caption font-semibold text-ink-secondary">
                      Medication
                    </th>
                    <th className="px-4 py-2.5 text-caption font-semibold text-ink-secondary">
                      Dosage
                    </th>
                    <th className="px-4 py-2.5 text-caption font-semibold text-ink-secondary">
                      Frequency
                    </th>
                    <th className="px-4 py-2.5 text-caption font-semibold text-ink-secondary">
                      Duration
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-hairline text-body-sm">
                  {rx.items.map((item, idx) => (
                    <tr key={item.id}>
                      <td className="px-4 py-3 font-mono text-caption text-ink-secondary">
                        {idx + 1}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-ink-primary">{item.medicationName}</p>
                        {item.notes && (
                          <p className="text-caption text-ink-secondary">{item.notes}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-caption">{item.dosage}</td>
                      <td className="px-4 py-3 text-ink-primary">{item.frequency}</td>
                      <td className="px-4 py-3 font-mono text-caption">{item.duration}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {rx.generalInstructions && (
            <div className="rounded-control border border-border-hairline bg-subtle/40 p-4 space-y-1">
              <h2 className="text-caption font-semibold text-ink-secondary">
                General Instructions
              </h2>
              <p className="text-body-sm text-ink-primary">{rx.generalInstructions}</p>
            </div>
          )}

          <p className="border-t border-border-hairline pt-4 text-caption text-ink-muted">
            Digitally issued by {rx.printMeta.doctor.fullName} ({rx.printMeta.doctor.licenseNumber}) via{' '}
            {rx.printMeta.clinicName}. Consultation timestamp:{' '}
            <span className="font-mono">{formatIstDateTime(rx.printMeta.appointment.slotStart)}</span>.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
