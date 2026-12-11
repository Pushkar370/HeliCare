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
import { patientApi } from '../../lib/api/endpoints';
import { formatIstDate } from '../../lib/formatDate';

export function PrescriptionsPage() {
  const [page, setPage] = useState(1);

  const rxQuery = useQuery({
    queryKey: ['prescriptions', 'patient-list', page],
    queryFn: () => patientApi.listPrescriptions({ page, limit: 10 }),
  });

  const prescriptions = rxQuery.data?.prescriptions ?? [];
  const pagination = rxQuery.data?.pagination;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-caption font-medium text-action">Medications</p>
        <h1 className="text-display-section font-semibold text-ink-primary">Prescriptions</h1>
        <p className="mt-1 text-body-sm text-ink-secondary">
          View issued digital prescriptions and open print-ready sheets. Draft prescriptions are not shown.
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
          isRetrying={rxQuery.isFetching}
        />
      ) : prescriptions.length === 0 ? (
        <EmptyState
          icon={<Pill className="h-6 w-6" />}
          title="No issued prescriptions yet"
          description="After your doctor completes a visit and issues a prescription, it will appear here."
        />
      ) : (
        <>
          <div className="grid gap-5 md:grid-cols-2 items-stretch">
            {prescriptions.map((rx) => (
              <Card key={rx.id} className="flex flex-col justify-between">
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge tone="success">Issued v{rx.version}</Badge>
                      {rx.supersedesId && <Badge tone="warning">Corrected</Badge>}
                    </div>
                    <span className="font-mono text-caption text-ink-secondary">
                      {rx.issuedAt ? formatIstDate(rx.issuedAt) : ''}
                    </span>
                  </div>
                  <CardTitle className="mt-2">{rx.diagnosis}</CardTitle>
                  <CardDescription>
                    {rx.printMeta.doctor.fullName} ({rx.printMeta.doctor.specialty})
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-body-sm">
                  <ul className="space-y-1.5">
                    {rx.items.map((item) => (
                      <li
                        key={item.id}
                        className="rounded-control border border-border-hairline bg-subtle/50 px-3 py-2"
                      >
                        <p className="font-medium text-ink-primary">{item.medicationName}</p>
                        <p className="font-mono text-caption text-ink-secondary">
                          {item.dosage} · {item.frequency} · {item.duration}
                        </p>
                      </li>
                    ))}
                  </ul>
                </CardContent>
                <CardFooter className="flex justify-end">
                  <Link to={`/patient/prescriptions/${rx.id}`}>
                    <Button variant="secondary" size="sm">
                      <Printer className="h-4 w-4" aria-hidden="true" />
                      Open print view
                    </Button>
                  </Link>
                </CardFooter>
              </Card>
            ))}
          </div>

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between pt-2">
              <p className="text-caption font-mono text-ink-secondary">
                Page {pagination.page} of {pagination.totalPages}
              </p>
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
