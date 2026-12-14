import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, CheckCheck } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  QueryErrorState,
  SkeletonCard,
  useToast,
} from '../ui';
import { notificationsApi } from '../../lib/api/endpoints';
import { formatIstDateTime } from '../../lib/formatDate';
import { cn } from '../../lib/cn';

export function NotificationsView({ subtitle }: { subtitle?: string }) {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);

  const notifsQuery = useQuery({
    queryKey: ['notifications', 'page', { unreadOnly, page }],
    queryFn: () => notificationsApi.list({ unreadOnly, page, limit: 10 }),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => notificationsApi.markRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      pushToast({ tone: 'success', title: 'All notifications marked read' });
    },
  });

  const list = notifsQuery.data?.notifications ?? [];
  const pagination = notifsQuery.data?.pagination;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-caption font-medium text-action">Inbox</p>
          <h1 className="text-display-section font-semibold text-ink-primary">
            Notifications
          </h1>
          <p className="mt-1 text-body-sm text-ink-secondary">
            {subtitle ?? 'Clinic updates, reminders, and system alerts (IST).'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant={unreadOnly ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => {
              setUnreadOnly((v) => !v);
              setPage(1);
            }}
          >
            {unreadOnly ? 'Showing unread only' : 'Filter unread'}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            loading={markAllMutation.isPending}
            onClick={() => markAllMutation.mutate()}
          >
            <CheckCheck className="h-4 w-4" aria-hidden="true" />
            Mark all read
          </Button>
        </div>
      </div>

      {notifsQuery.isLoading ? (
        <SkeletonCard />
      ) : notifsQuery.isError ? (
        <QueryErrorState
          title="Could not load notifications"
          error={notifsQuery.error}
          onRetry={() => void notifsQuery.refetch()}
        />
      ) : list.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-6 w-6" />}
          title={unreadOnly ? 'No unread notifications' : 'No notifications yet'}
          description="Booking updates, consultation reminders, and prescription notices appear here."
          actionLabel={unreadOnly ? 'View all notifications' : undefined}
          onAction={unreadOnly ? () => setUnreadOnly(false) : undefined}
        />
      ) : (
        <>
          <div className="space-y-3">
            {list.map((n) => (
              <Card
                key={n.id}
                className={cn(!n.readAt ? 'border-action/40 bg-action-tint/15' : '')}
              >
                <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-body-md font-semibold text-ink-primary">{n.title}</h2>
                      {!n.readAt && <Badge tone="cobalt">Unread</Badge>}
                    </div>
                    <p className="text-body-sm text-ink-secondary">{n.body}</p>
                    <p className="font-mono text-caption text-ink-muted">
                      {formatIstDateTime(n.createdAt)}
                    </p>
                  </div>
                  {!n.readAt && (
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={markReadMutation.isPending}
                      onClick={() => markReadMutation.mutate(n.id)}
                      className="shrink-0"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      Mark read
                    </Button>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between">
              <span className="text-caption font-mono text-ink-secondary">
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
