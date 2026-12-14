import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert } from 'lucide-react';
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
  Modal,
  QueryErrorState,
  SkeletonCard,
  Textarea,
  getErrorMessage,
  useToast,
} from '../../components/ui';
import { adminApi } from '../../lib/api/endpoints';
import { AdminDataRequest } from '../../lib/api/types';
import { formatIstShortDateTime } from '../../lib/formatDate';
import { StatusErrorPage } from '../../pages/StatusErrorPage';
import { isForbiddenError } from './adminUtils';

export function AdminPrivacyPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<{
    req: AdminDataRequest;
    decision: 'completed' | 'rejected';
  } | null>(null);
  const [adminNotes, setAdminNotes] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');

  const reqQuery = useQuery({
    queryKey: ['admin', 'data-requests', page],
    queryFn: () => adminApi.listDataRequests({ page, limit: 15 }),
  });

  const reviewMutation = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error('No request selected');
      return adminApi.reviewDataRequest(selected.req.id, {
        status: selected.decision,
        adminNotes: adminNotes || undefined,
        currentPassword: currentPassword || undefined,
        totpCode: totpCode || undefined,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'data-requests'] });
      setSelected(null);
      setAdminNotes('');
      setCurrentPassword('');
      setTotpCode('');
      pushToast({ tone: 'success', title: 'Privacy request updated' });
    },
    onError: (err) => {
      pushToast({
        tone: 'error',
        title: 'Could not update request',
        description: getErrorMessage(err),
      });
    },
  });

  if (reqQuery.isLoading) return <SkeletonCard />;
  if (reqQuery.isError) {
    if (isForbiddenError(reqQuery.error)) return <StatusErrorPage status={403} />;
    return (
      <QueryErrorState
        title="Could not load data rights queue"
        error={reqQuery.error}
        onRetry={() => void reqQuery.refetch()}
      />
    );
  }

  const requests = reqQuery.data?.requests ?? [];
  const pagination = reqQuery.data?.pagination;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-caption font-mono uppercase tracking-[0.06em] text-ink-secondary">
          DPDP Governance (Non-Clinical)
        </p>
        <h1 className="font-serif text-display-md text-ink-primary mt-1">
          Patient Data Rights Queue
        </h1>
        <p className="text-body-sm text-ink-secondary mt-1">
          Review correction and account closure requests without exposing clinical records or diagnoses.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Submitted Requests</CardTitle>
          <CardDescription>
            Approving an erasure request closes login immediately and schedules personal identifier anonymization after the configured clinical retention window.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {requests.length === 0 ? (
            <p className="p-6 text-body-sm text-ink-secondary">No patient data requests found.</p>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-label="Patient data requests queue"
              className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-action"
            >
              <table className="min-w-full text-left text-body-sm">
                <thead className="border-y border-border-hairline bg-subtle/50 text-caption text-ink-secondary">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Patient</th>
                    <th className="px-4 py-2.5 font-semibold">Type</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold">Details</th>
                    <th className="px-4 py-2.5 font-semibold">Submitted (IST)</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-hairline">
                  {requests.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-ink-primary">{r.patientName}</p>
                        <p className="text-caption text-ink-secondary break-all">{r.patientEmail}</p>
                      </td>
                      <td className="px-4 py-3 capitalize font-medium text-ink-primary">
                        {r.requestType}
                      </td>
                      <td className="px-4 py-3">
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
                      <td className="px-4 py-3 text-caption text-ink-secondary max-w-xs">
                        {r.details || r.adminNotes || '—'}
                      </td>
                      <td className="px-4 py-3 font-mono text-caption text-ink-secondary whitespace-nowrap">
                        {formatIstShortDateTime(r.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {r.status === 'pending' && r.requestType !== 'export' ? (
                          <div className="inline-flex flex-wrap gap-2 justify-end">
                            <Button
                              type="button"
                              size="sm"
                              variant={r.requestType === 'erasure' ? 'danger' : 'primary'}
                              onClick={() => setSelected({ req: r, decision: 'completed' })}
                            >
                              Approve
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() => setSelected({ req: r, decision: 'rejected' })}
                            >
                              Reject
                            </Button>
                          </div>
                        ) : (
                          <span className="text-caption text-ink-secondary">
                            {r.anonymizedAt ? 'Anonymized' : 'Processed'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-border-hairline px-4 py-3 text-caption text-ink-secondary">
              <span>Page {pagination.page} of {pagination.totalPages}</span>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Previous
                </Button>
                <Button size="sm" variant="secondary" disabled={page >= pagination.totalPages} onClick={() => setPage((p) => p + 1)}>
                  Next
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Modal
        open={Boolean(selected)}
        onClose={() => {
          setSelected(null);
          setCurrentPassword('');
          setTotpCode('');
          setAdminNotes('');
        }}
        size="sm"
        title={
          selected?.decision === 'completed'
            ? `Approve ${selected.req.requestType} request`
            : `Reject ${selected?.req.requestType ?? ''} request`
        }
        description={selected?.req.patientName}
      >
        {selected && (
          <div className="space-y-4">
            {selected.req.requestType === 'erasure' && selected.decision === 'completed' && (
              <div className="flex items-start gap-2.5 rounded-control border border-status-danger/30 bg-status-danger-bg/40 p-3">
                <ShieldAlert className="h-5 w-5 text-status-danger shrink-0 mt-0.5" aria-hidden="true" />
                <p className="text-caption text-ink-primary">
                  Requires administrator re-authentication. Disables login immediately and schedules identifier anonymization after statutory retention.
                </p>
              </div>
            )}

            <Textarea
              label="Administrator notes"
              rows={2}
              value={adminNotes}
              onChange={(e) => setAdminNotes(e.target.value)}
              placeholder="Document resolution details…"
            />

            {selected.req.requestType === 'erasure' && selected.decision === 'completed' && (
              <>
                <Input
                  label="Confirm admin password"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
                {user?.mfaEnabled && (
                  <Input
                    label="6-digit authenticator code"
                    inputMode="numeric"
                    required
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                  />
                )}
              </>
            )}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setSelected(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant={selected.decision === 'completed' ? 'primary' : 'danger'}
                loading={reviewMutation.isPending}
                onClick={() => reviewMutation.mutate()}
              >
                Confirm {selected.decision === 'completed' ? 'approval' : 'rejection'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
