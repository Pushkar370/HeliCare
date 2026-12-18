import { useQuery } from '@tanstack/react-query';
import { Activity, Cpu, Database, RefreshCw, ShieldCheck } from 'lucide-react';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from '../../components/ui';
import { adminApi } from '../../lib/api/endpoints';
import { formatIstShortDateTime } from '../../lib/formatDate';

function formatUptime(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m ${seconds % 60}s`;
}

export function AdminSystemHealthPage() {
  const healthQuery = useQuery({
    queryKey: ['admin', 'system-health'],
    queryFn: () => adminApi.getSystemHealth(),
    refetchInterval: 30_000,
  });

  const sys = healthQuery.data?.system;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-display-section text-ink-primary">System Health &amp; Telemetry</h1>
          <p className="text-body-sm text-ink-secondary">
            Non-sensitive runtime status: queue depth, database pool metrics, background jobs, and release version.
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          loading={healthQuery.isFetching}
          onClick={() => void healthQuery.refetch()}
        >
          Refresh metrics
        </Button>
      </div>

      {healthQuery.isLoading ? (
        <div className="grid gap-4 md:grid-cols-3">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : healthQuery.isError || !sys ? (
        <Card>
          <CardContent className="p-6 flex items-center justify-between gap-3">
            <p className="text-body-sm text-status-danger">Unable to load system health metrics.</p>
            <Button size="sm" variant="secondary" onClick={() => void healthQuery.refetch()}>
              Retry
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="h-full">
              <CardHeader>
                <CardDescription>Database Connection</CardDescription>
                <CardTitle className="flex items-center gap-2 text-title-lg">
                  <Database className="h-4 w-4 text-brand" aria-hidden="true" />
                  <Badge tone={sys.database.connected ? 'success' : 'danger'}>
                    {sys.database.connected ? 'Connected' : 'Disconnected'}
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="text-caption text-ink-secondary space-y-1 font-mono">
                <p>
                  Pool used: {sys.database.poolTotal - sys.database.poolIdle} / {sys.database.poolMax}
                </p>
                <p>
                  Idle: {sys.database.poolIdle} • Waiting: {sys.database.poolWaiting}
                </p>
              </CardContent>
            </Card>

            <Card className="h-full">
              <CardHeader>
                <CardDescription>Background Jobs (pg-boss)</CardDescription>
                <CardTitle className="flex items-center gap-2 text-title-lg">
                  <Activity className="h-4 w-4 text-brand" aria-hidden="true" />
                  <Badge tone={!sys.jobs.workerEnabled ? 'neutral' : sys.jobs.ready ? 'success' : 'warning'}>
                    {!sys.jobs.workerEnabled ? 'Worker disabled' : sys.jobs.ready ? 'Running' : 'Starting'}
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="text-caption text-ink-secondary space-y-1 font-mono">
                <p>Queued jobs: {sys.jobs.totalQueued}</p>
                <p>Failed jobs: {sys.jobs.failedJobsCount}</p>
              </CardContent>
            </Card>

            <Card className="h-full">
              <CardHeader>
                <CardDescription>Version &amp; Runtime</CardDescription>
                <CardTitle className="flex items-center gap-2 text-title-lg font-mono">
                  <Cpu className="h-4 w-4 text-brand" aria-hidden="true" />v{sys.version.appVersion}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-caption text-ink-secondary space-y-1 font-mono">
                <p>
                  Env: {sys.version.environment} • SHA: {sys.version.gitSha}
                </p>
                <p>
                  {sys.version.nodeVersion} • Up {formatUptime(sys.version.uptimeSeconds)}
                </p>
              </CardContent>
            </Card>

            <Card className="h-full">
              <CardHeader>
                <CardDescription>Adapters &amp; Guards</CardDescription>
                <CardTitle className="flex items-center gap-2 text-title-lg">
                  <ShieldCheck className="h-4 w-4 text-brand" aria-hidden="true" />
                  <Badge tone={sys.observability.sentryEnabled ? 'success' : 'neutral'}>
                    Sentry {sys.observability.sentryEnabled ? `On (${sys.observability.sentryRegion})` : 'Off'}
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="text-caption text-ink-secondary space-y-1 font-mono">
                <p>
                  Store: {sys.observability.storageProvider} • Email: {sys.observability.emailProvider}
                </p>
                <p>
                  Video: {sys.observability.videoProvider} • Limits: {sys.observability.rateLimitStore}
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Scheduled Job Runs</CardTitle>
                <CardDescription>Most recent execution timestamps observed by this instance.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-body-sm">
                <div className="flex items-center justify-between border-b border-border-hairline pb-2">
                  <span className="text-ink-secondary">Appointment reminder sweep</span>
                  <span className="font-mono text-caption text-ink-primary">
                    {sys.jobs.lastReminderRunAt ? formatIstShortDateTime(sys.jobs.lastReminderRunAt) : 'Not run yet'}
                  </span>
                </div>
                <div className="flex items-center justify-between border-b border-border-hairline pb-2">
                  <span className="text-ink-secondary">Retention cleanup job</span>
                  <span className="flex items-center gap-2 font-mono text-caption text-ink-primary">
                    <Badge
                      tone={
                        sys.jobs.lastRetentionStatus === 'ok'
                          ? 'success'
                          : sys.jobs.lastRetentionStatus === 'error'
                            ? 'danger'
                            : 'neutral'
                      }
                    >
                      {sys.jobs.lastRetentionStatus === 'idle'
                        ? sys.jobs.workerEnabled
                          ? 'Idle'
                          : 'Worker off'
                        : sys.jobs.lastRetentionStatus}
                    </Badge>
                    {sys.jobs.lastRetentionRunAt ? formatIstShortDateTime(sys.jobs.lastRetentionRunAt) : null}
                  </span>
                </div>
                <div className="flex items-center justify-between border-b border-border-hairline pb-2">
                  <span className="text-ink-secondary">Auth token cleanup</span>
                  <span className="font-mono text-caption text-ink-primary">
                    {sys.jobs.lastTokenCleanupRunAt
                      ? formatIstShortDateTime(sys.jobs.lastTokenCleanupRunAt)
                      : sys.jobs.workerEnabled
                        ? 'Not run yet'
                        : 'Worker off'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-ink-secondary">Nightly demo reset</span>
                  <span className="font-mono text-caption text-ink-primary">
                    {sys.jobs.lastDemoResetAt
                      ? formatIstShortDateTime(sys.jobs.lastDemoResetAt)
                      : sys.version.environment === 'demo'
                        ? sys.jobs.workerEnabled
                          ? 'Scheduled daily'
                          : 'Manual reset (worker off)'
                        : 'N/A (non-demo)'}
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Queue Depth by Queue</CardTitle>
                <CardDescription>Live aggregate counts from pg-boss (no job payloads shown).</CardDescription>
              </CardHeader>
              <CardContent>
                {Object.keys(sys.jobs.queueDepth).length === 0 ? (
                  <p className="text-body-sm text-ink-secondary">
                    No active or failed jobs queued in pg-boss right now.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-body-sm border-collapse">
                      <thead>
                        <tr className="border-b border-border-hairline text-caption uppercase text-ink-secondary">
                          <th className="py-2 pr-3">Queue</th>
                          <th className="py-2 px-2">Created</th>
                          <th className="py-2 px-2">Retry</th>
                          <th className="py-2 px-2">Active</th>
                          <th className="py-2 pl-2">Failed</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(sys.jobs.queueDepth).map(([name, counts]) => (
                          <tr key={name} className="border-b border-border-hairline last:border-0 font-mono text-caption">
                            <td className="py-2 pr-3 text-ink-primary">{name}</td>
                            <td className="py-2 px-2">{counts.created}</td>
                            <td className="py-2 px-2">{counts.retry}</td>
                            <td className="py-2 px-2">{counts.active}</td>
                            <td className="py-2 pl-2 text-status-danger">{counts.failed}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
