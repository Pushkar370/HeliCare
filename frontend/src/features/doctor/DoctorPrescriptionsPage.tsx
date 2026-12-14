import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Pill, Printer } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  EmptyState,
  QueryErrorState,
  SkeletonCard,
} from '../../components/ui';
import { doctorApi } from '../../lib/api/endpoints';
import { formatIstDate } from '../../lib/formatDate';

export function DoctorPrescriptionsPage() {
  const [page, setPage] = useState(1);

  const rxQuery = useQuery({
    queryKey: ['doctor', 'prescriptions', 'all', page],
    queryFn: () => doctorApi.listPrescriptions({ page, limit: 10 }),
  });

  const list = rxQuery.data?.prescriptions ?? [];
  const pagination = rxQuery.data?.pagination;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-caption font-medium text-brand">Authored Prescriptions</p>
        <h1 className="text-display-section font-semibold text-ink-primary">Prescriptions</h1>
        <p className="mt-1 text-body-sm text-ink-secondary">
          Review drafts, issued prescriptions, and correction versions linked to your consultations.
        </p>
      </div>

      {rxQuery.isLoading ? (
        <div className="grid gap-5 md:grid-cols-2">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : rxQuery.isError ? (
        <QueryErrorState
          title="Could not load prescriptions"
          error={rxQuery.error}
          onRetry={() => void rxQuery.refetch()}
        />
      ) : list.length === 0 ? (
        <EmptyState
          icon={<Pill className="h-6 w-6" />}
          title="No prescriptions authored yet"
          description="Open an active consultation in Schedule & Queue to draft and issue a prescription."
        />
      ) : (
        <>
          <div className="grid gap-5 md:grid-cols-2 items-stretch">
            {list.map((rx) => (
              <Card key={rx.id} className="flex flex-col justify-between">
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge tone={rx.status === 'issued' ? 'success' : 'warning'}>
                        {rx.status === 'issued' ? `Issued v${rx.version}` : `Draft v${rx.version}`}
                      </Badge>
                      {rx.supersedesId && <Badge tone="neutral">Correction</Badge>}
                    </div>
                    <span className="font-mono text-caption text-ink-secondary">
                      {rx.issuedAt ? formatIstDate(rx.issuedAt) : formatIstDate(rx.createdAt)}
                    </span>
                  </div>
                  <CardTitle className="mt-2">{rx.diagnosis}</CardTitle>
                  <CardDescription>Patient: {rx.printMeta.patient.fullName}</CardDescription>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-1.5 text-body-sm">
                    {rx.items.map((it) => (
                      <li
                        key={it.id}
                        className="rounded-control border border-border-hairline bg-subtle/40 px-3 py-2"
                      >
                        <p className="font-medium text-ink-primary">{it.medicationName}</p>
                        <p className="font-mono text-caption text-ink-secondary">
                          {it.dosage} · {it.frequency} · {it.duration}
                        </p>
                      </li>
                    ))}
                  </ul>
                </CardContent>
                <CardFooter className="flex justify-between items-center gap-2">
                  <Link
                    to={`/doctor/appointments/${rx.appointmentId}`}
                    className="text-caption font-medium text-brand hover:underline"
                  >
                    Open workbench
                  </Link>
                  <Link to={`/doctor/prescriptions/${rx.id}`}>
                    <Button variant="secondary" size="sm">
                      <Printer className="h-4 w-4" aria-hidden="true" />
                      Print view
                    </Button>
                  </Link>
                </CardFooter>
              </Card>
            ))}
          </div>

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between pt-2">
              <span className="font-mono text-caption text-ink-secondary">
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
