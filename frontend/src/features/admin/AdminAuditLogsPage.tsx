import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ShieldAlert } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  QueryErrorState,
  Select,
  SkeletonTableRows,
  Table,
} from '../../components/ui';
import type { TableColumn } from '../../components/ui';
import { adminApi } from '../../lib/api/endpoints';
import type { AuditLogEntry } from '../../lib/api/types';
import { formatIstShortDateTime } from '../../lib/formatDate';
import { StatusErrorPage } from '../../pages/StatusErrorPage';
import { isForbiddenError } from './adminUtils';

const ROLE_OPTIONS = [
  { value: '', label: 'All actor roles' },
  { value: 'patient', label: 'Patient' },
  { value: 'doctor', label: 'Doctor' },
  { value: 'admin', label: 'Admin' },
  { value: 'system', label: 'System' },
];

const SAFE_META_KEYS = new Set([
  'status',
  'previousStatus',
  'newStatus',
  'outcome',
  'reasonCode',
  'isVerified',
  'isActive',
  'version',
  'mode',
  'windowDays',
  'specialty',
]);

function formatSafeMetadata(metadata: Record<string, unknown> | undefined): string {
  if (!metadata) return '—';
  const safePairs: string[] = [];
  for (const [k, v] of Object.entries(metadata)) {
    if (!SAFE_META_KEYS.has(k)) continue;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      safePairs.push(`${k}: ${String(v)}`);
    }
  }
  return safePairs.length > 0 ? safePairs.join(' • ') : 'Recorded';
}

export function AdminAuditLogsPage() {
  const [actionFilter, setActionFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [page, setPage] = useState(1);

  const auditQuery = useQuery({
    queryKey: ['admin', 'audit-logs', actionFilter.trim(), roleFilter, page],
    queryFn: () =>
      adminApi.listAuditLogs({
        action: actionFilter.trim() || undefined,
        actorRole: roleFilter || undefined,
        page,
        limit: 15,
      }),
  });

  if (auditQuery.isError && isForbiddenError(auditQuery.error)) {
    return <StatusErrorPage status={403} />;
  }

  const columns: Array<TableColumn<AuditLogEntry>> = [
    {
      key: 'timestamp',
      header: 'Timestamp (IST)',
      render: (entry) => (
        <span className="font-mono text-caption text-ink-primary whitespace-nowrap">
          {formatIstShortDateTime(entry.created_at)}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      render: (entry) => (
        <span className="font-mono text-caption font-semibold text-ink-primary">
          {entry.action}
        </span>
      ),
    },
    {
      key: 'actor',
      header: 'Actor',
      render: (entry) => (
        <div className="flex items-center gap-2 whitespace-nowrap">
          <Badge tone={entry.actor_role === 'admin' ? 'cobalt' : entry.actor_role === 'doctor' ? 'pine' : 'neutral'}>
            {entry.actor_role}
          </Badge>
          <span className="font-mono text-caption text-ink-secondary">
            {entry.actor_id ? entry.actor_id.slice(0, 8) : 'anon'}
          </span>
        </div>
      ),
    },
    {
      key: 'resource',
      header: 'Resource',
      render: (entry) => (
        <span className="font-mono text-caption text-ink-primary whitespace-nowrap">
          {entry.resource_type}
          {entry.resource_id ? `:${entry.resource_id.slice(0, 8)}` : ''}
        </span>
      ),
    },
    {
      key: 'meta',
      header: 'Context (PHI-free)',
      render: (entry) => (
        <span className="text-caption text-ink-secondary">
          {formatSafeMetadata(entry.metadata)}
        </span>
      ),
    },
  ];

  const logs = auditQuery.data?.logs ?? [];
  const pagination = auditQuery.data?.pagination;
  const hasFilters = Boolean(actionFilter.trim() || roleFilter);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-caption font-mono uppercase tracking-[0.06em] text-ink-secondary">
          Append-Only Compliance Trail
        </p>
        <h1 className="font-serif text-display-md text-ink-primary mt-1">
          Audit Log Viewer
        </h1>
        <p className="text-body-sm text-ink-secondary mt-1">
          Immutable database ledger of authentication, role actions, and clinical access checks. Strictly free of patient health content.
        </p>
      </div>

      <Card>
        <CardContent className="pt-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <Input
              label="Filter by action code"
              placeholder="e.g. APPOINTMENT_CREATED, LOGIN"
              value={actionFilter}
              onChange={(e) => {
                setActionFilter(e.target.value);
                setPage(1);
              }}
            />
            <Select
              label="Actor role"
              options={ROLE_OPTIONS}
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setPage(1);
              }}
            />
            <div>
              <Button
                type="button"
                variant="secondary"
                disabled={!hasFilters}
                onClick={() => {
                  setActionFilter('');
                  setRoleFilter('');
                  setPage(1);
                }}
              >
                Clear filters
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recorded Events</CardTitle>
          <CardDescription>
            {pagination ? `${pagination.total} append-only audit record(s)` : 'Loading ledger…'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {auditQuery.isLoading ? (
            <SkeletonTableRows rows={6} />
          ) : auditQuery.isError ? (
            <QueryErrorState
              title="Could not load audit logs"
              error={auditQuery.error}
              onRetry={() => auditQuery.refetch()}
            />
          ) : logs.length === 0 ? (
            <EmptyState
              icon={<ShieldAlert className="h-5 w-5" />}
              title="No matching audit records"
              description="Adjust the action code or actor role filter to inspect other events."
            />
          ) : (
            <>
              <Table
                caption="Append-only security and access audit log entries"
                columns={columns}
                data={logs}
                rowKey={(row) => row.id}
              />
              {pagination && pagination.totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-border-hairline pt-4">
                  <span className="text-caption text-ink-secondary">
                    Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
                  </span>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={page >= pagination.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
