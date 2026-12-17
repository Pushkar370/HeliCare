import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  ShieldCheck,
  Stethoscope,
  UserPlus,
} from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  QueryErrorState,
  SkeletonCard,
  Table,
} from '../../components/ui';
import type { TableColumn } from '../../components/ui';
import { adminApi } from '../../lib/api/endpoints';
import type { AdminAnalyticsDay, AppointmentStatus } from '../../lib/api/types';
import { formatFriendlyDayMonth } from '../../lib/formatDate';
import { StatusErrorPage } from '../../pages/StatusErrorPage';
import { isForbiddenError } from './adminUtils';

interface StatusVisual {
  key: AppointmentStatus;
  label: string;
  fill: string;
  patternId: string;
  badgeTone: 'success' | 'cobalt' | 'pine' | 'terracotta' | 'amber' | 'danger' | 'neutral';
}

const STATUS_SERIES: StatusVisual[] = [
  { key: 'completed', label: 'Completed', fill: '#176042', patternId: 'pat-completed', badgeTone: 'success' },
  { key: 'confirmed', label: 'Confirmed', fill: '#2D6A5B', patternId: 'pat-confirmed', badgeTone: 'pine' },
  { key: 'booked', label: 'Booked', fill: '#0F5C4D', patternId: 'pat-booked', badgeTone: 'pine' },
  { key: 'in_progress', label: 'In Progress', fill: '#A64428', patternId: 'pat-in-progress', badgeTone: 'terracotta' },
  { key: 'cancelled', label: 'Cancelled', fill: '#B42318', patternId: 'pat-cancelled', badgeTone: 'danger' },
  { key: 'no_show', label: 'No Show', fill: '#8A4F00', patternId: 'pat-no-show', badgeTone: 'amber' },
];

export function AdminAnalyticsPage() {
  const [days, setDays] = useState<number>(30);
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');

  const analyticsQuery = useQuery({
    queryKey: ['admin', 'analytics', days],
    queryFn: () => adminApi.getAnalytics(days),
  });

  if (analyticsQuery.isError && isForbiddenError(analyticsQuery.error)) {
    return <StatusErrorPage status={403} />;
  }

  const analytics = analyticsQuery.data?.analytics;
  const perDay = analytics?.appointmentsPerDay ?? [];
  const maxDayTotal = Math.max(1, ...perDay.map((d) => d.count));

  const dailyColumns: Array<TableColumn<AdminAnalyticsDay>> = [
    {
      key: 'date',
      header: 'Date (IST)',
      render: (row) => <span className="font-mono text-caption text-ink-primary">{formatFriendlyDayMonth(row.date)} ({row.date})</span>,
    },
    {
      key: 'completed',
      header: 'Completed',
      render: (row) => <span className="font-mono text-ink-primary">{row.byStatus.completed ?? 0}</span>,
    },
    {
      key: 'confirmed',
      header: 'Confirmed',
      render: (row) => <span className="font-mono text-ink-primary">{row.byStatus.confirmed ?? 0}</span>,
    },
    {
      key: 'booked',
      header: 'Booked',
      render: (row) => <span className="font-mono text-ink-primary">{row.byStatus.booked ?? 0}</span>,
    },
    {
      key: 'in_progress',
      header: 'In Progress',
      render: (row) => <span className="font-mono text-ink-primary">{row.byStatus.in_progress ?? 0}</span>,
    },
    {
      key: 'cancelled',
      header: 'Cancelled',
      render: (row) => <span className="font-mono text-ink-primary">{row.byStatus.cancelled ?? 0}</span>,
    },
    {
      key: 'no_show',
      header: 'No Show',
      render: (row) => <span className="font-mono text-ink-primary">{row.byStatus.no_show ?? 0}</span>,
    },
    {
      key: 'total',
      header: 'Total',
      render: (row) => <span className="font-mono font-semibold text-ink-primary">{row.count}</span>,
    },
  ];

  const statusMap = new Map<AppointmentStatus, number>(
    (analytics?.appointmentsByStatus ?? []).map((item) => [item.status, item.count]),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <p className="text-caption font-mono uppercase tracking-[0.06em] text-ink-secondary">
            Aggregate Clinic Telemetry
          </p>
          <h1 className="font-serif text-display-md text-ink-primary mt-1">
            Operations Analytics
          </h1>
          <p className="text-body-sm text-ink-secondary mt-1">
            De-identified appointment, clinician capacity, and attendance metrics. Zero patient records exposed.
          </p>
        </div>

        <div role="group" aria-label="Analytics reporting window" className="inline-flex rounded-control border border-border-hairline bg-surface p-1 gap-1">
          {[7, 30, 90].map((d) => (
            <Button
              key={d}
              type="button"
              size="sm"
              variant={days === d ? 'primary' : 'ghost'}
              aria-pressed={days === d}
              onClick={() => setDays(d)}
            >
              {d} days
            </Button>
          ))}
        </div>
      </div>

      {analyticsQuery.isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : analyticsQuery.isError ? (
        <QueryErrorState
          title="Could not load clinic analytics"
          error={analyticsQuery.error}
          onRetry={() => analyticsQuery.refetch()}
        />
      ) : analytics ? (
        <>
          <div className="hc-stagger grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardDescription>Total appointments</CardDescription>
                  <Activity className="h-4 w-4 text-accent-pine" aria-hidden="true" />
                </div>
                <CardTitle className="font-mono text-display-md text-ink-primary mt-2">
                  <span key={analytics.summary.totalAppointments} className="hc-kpi-value">
                    {analytics.summary.totalAppointments}
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-caption text-ink-secondary">
                  {analytics.summary.completedCount} completed • {analytics.summary.cancelledCount} cancelled
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardDescription>Active doctors</CardDescription>
                  <Stethoscope className="h-4 w-4 text-action" aria-hidden="true" />
                </div>
                <CardTitle className="font-mono text-display-md text-ink-primary mt-2">
                  <span key={analytics.summary.activeDoctorsCount} className="hc-kpi-value">
                    {analytics.summary.activeDoctorsCount}
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-caption text-ink-secondary">
                  Active &amp; license-verified clinicians available for booking
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardDescription>New patients</CardDescription>
                  <UserPlus className="h-4 w-4 text-status-success" aria-hidden="true" />
                </div>
                <CardTitle className="font-mono text-display-md text-ink-primary mt-2">
                  <span key={analytics.summary.newPatientsCount} className="hc-kpi-value">
                    {analytics.summary.newPatientsCount}
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-caption text-ink-secondary">
                  Registered in last {analytics.windowDays} days
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardDescription>No-show rate</CardDescription>
                  <ShieldCheck className="h-4 w-4 text-status-warning" aria-hidden="true" />
                </div>
                <CardTitle className="font-mono text-display-md text-ink-primary mt-2">
                  <span key={analytics.summary.noShowRatePct} className="hc-kpi-value">
                    {analytics.summary.noShowRatePct.toFixed(1)}%
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-caption text-ink-secondary">
                  {analytics.summary.noShowCount} no-show visits in window
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            <Card className="xl:col-span-2">
              <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <CardTitle>Appointments per day by status</CardTitle>
                  <CardDescription>
                    Daily IST breakdown across booked, confirmed, active, completed, cancelled, and no-show states.
                  </CardDescription>
                </div>
                <div role="group" aria-label="Daily appointments view format" className="inline-flex rounded-control border border-border-hairline bg-surface p-1 gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant={viewMode === 'chart' ? 'primary' : 'ghost'}
                    aria-pressed={viewMode === 'chart'}
                    onClick={() => setViewMode('chart')}
                  >
                    Chart
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={viewMode === 'table' ? 'primary' : 'ghost'}
                    aria-pressed={viewMode === 'table'}
                    onClick={() => setViewMode('table')}
                  >
                    Data table
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {perDay.length === 0 ? (
                  <EmptyState
                    icon={<BarChart3 className="h-5 w-5" />}
                    title="No appointments in selected window"
                    description={`There are no appointment events recorded in the last ${analytics.windowDays} days.`}
                  />
                ) : viewMode === 'chart' ? (
                  <>
                    <div className="flex flex-wrap gap-3 text-caption text-ink-primary">
                      {STATUS_SERIES.map((series) => (
                        <div key={series.key} className="inline-flex items-center gap-1.5">
                          <svg width="14" height="14" className="shrink-0 rounded-[2px]" aria-hidden="true">
                            <defs>
                              <pattern id={`lg-${series.patternId}`} width="6" height="6" patternUnits="userSpaceOnUse">
                                <rect width="6" height="6" fill={series.fill} />
                                {series.key === 'confirmed' && <path d="M0,6 L6,0" stroke="#FFFFFF" strokeWidth="1.2" opacity="0.55" />}
                                {series.key === 'booked' && <circle cx="3" cy="3" r="1" fill="#FFFFFF" opacity="0.65" />}
                                {series.key === 'in_progress' && <line x1="0" y1="3" x2="6" y2="3" stroke="#FFFFFF" strokeWidth="1.2" opacity="0.6" />}
                                {series.key === 'cancelled' && <path d="M0,0 L6,6 M6,0 L0,6" stroke="#FFFFFF" strokeWidth="1" opacity="0.55" />}
                                {series.key === 'no_show' && <line x1="3" y1="0" x2="3" y2="6" stroke="#FFFFFF" strokeWidth="1.2" opacity="0.65" />}
                              </pattern>
                            </defs>
                            <rect width="14" height="14" fill={`url(#lg-${series.patternId})`} rx="2" />
                          </svg>
                          <span>{series.label}</span>
                        </div>
                      ))}
                    </div>

                    <div
                      tabIndex={0}
                      role="region"
                      aria-label="Appointments per day stacked bar chart"
                      className="w-full overflow-x-auto pb-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-action"
                    >
                      {(() => {
                        const svgWidth = 820;
                        const chartLeft = 36;
                        const chartRight = 804;
                        const chartWidth = chartRight - chartLeft;
                        const step = chartWidth / Math.max(1, perDay.length);
                        const barWidth = Math.max(5, Math.min(34, step * 0.68));
                        const tickEvery = perDay.length <= 10 ? 1 : perDay.length <= 35 ? 5 : 15;
                        return (
                          <svg
                            role="img"
                            aria-label={`Full-width stacked bar chart showing ${perDay.length} days of appointments by status`}
                            viewBox={`0 0 ${svgWidth} 230`}
                            className="w-full h-60"
                          >
                            <defs>
                              {STATUS_SERIES.map((series) => (
                                <pattern
                                  key={series.patternId}
                                  id={series.patternId}
                                  width="6"
                                  height="6"
                                  patternUnits="userSpaceOnUse"
                                >
                                  <rect width="6" height="6" fill={series.fill} />
                                  {series.key === 'confirmed' && (
                                    <path d="M0,6 L6,0" stroke="#FFFFFF" strokeWidth="1.2" opacity="0.45" />
                                  )}
                                  {series.key === 'booked' && (
                                    <circle cx="3" cy="3" r="1" fill="#FFFFFF" opacity="0.55" />
                                  )}
                                  {series.key === 'in_progress' && (
                                    <line x1="0" y1="3" x2="6" y2="3" stroke="#FFFFFF" strokeWidth="1.2" opacity="0.5" />
                                  )}
                                  {series.key === 'cancelled' && (
                                    <path d="M0,0 L6,6 M6,0 L0,6" stroke="#FFFFFF" strokeWidth="1" opacity="0.45" />
                                  )}
                                  {series.key === 'no_show' && (
                                    <line x1="3" y1="0" x2="3" y2="6" stroke="#FFFFFF" strokeWidth="1.2" opacity="0.55" />
                                  )}
                                </pattern>
                              ))}
                            </defs>

                            {[0, 0.5, 1].map((frac) => {
                              const y = 180 - frac * 144;
                              const tickVal = Math.round(maxDayTotal * frac);
                              return (
                                <g key={frac}>
                                  <line
                                    x1={chartLeft}
                                    y1={y}
                                    x2={chartRight}
                                    y2={y}
                                    stroke="#E1E8E4"
                                    strokeWidth="1"
                                  />
                                  <text
                                    x={chartLeft - 8}
                                    y={y + 4}
                                    textAnchor="end"
                                    fill="#4A5952"
                                    fontSize="11"
                                    fontFamily="ui-monospace, monospace"
                                  >
                                    {tickVal}
                                  </text>
                                </g>
                              );
                            })}

                            {perDay.map((day, idx) => {
                              const centerX = chartLeft + idx * step + step / 2;
                              const x = centerX - barWidth / 2;
                              let currentY = 180;
                              const showTick =
                                idx % tickEvery === 0 || idx === perDay.length - 1;
                              return (
                                <g key={day.date}>
                                  {day.count === 0 ? (
                                    <rect
                                      x={x}
                                      y={178}
                                      width={barWidth}
                                      height={2}
                                      fill="#CBD5E1"
                                    >
                                      <title>{`${formatFriendlyDayMonth(day.date)} — 0 appointments`}</title>
                                    </rect>
                                  ) : (
                                    STATUS_SERIES.map((series) => {
                                      const val = day.byStatus[series.key] ?? 0;
                                      if (val <= 0) return null;
                                      const h = Math.max((val / maxDayTotal) * 144, 3);
                                      currentY -= h;
                                      return (
                                        <rect
                                          key={series.key}
                                          x={x}
                                          y={currentY}
                                          width={barWidth}
                                          height={h}
                                          fill={`url(#${series.patternId})`}
                                          rx="1"
                                          className="hc-chart-bar"
                                          style={{ animationDelay: `${Math.min(idx * 18, 220)}ms` }}
                                        >
                                          <title>
                                            {`${formatFriendlyDayMonth(day.date)} — ${series.label}: ${val}`}
                                          </title>
                                        </rect>
                                      );
                                    })
                                  )}
                                  {showTick && (
                                    <text
                                      x={centerX}
                                      y="200"
                                      textAnchor="middle"
                                      fill="#111C18"
                                      fontSize="10.5"
                                      fontFamily="ui-monospace, monospace"
                                    >
                                      {formatFriendlyDayMonth(day.date)}
                                    </text>
                                  )}
                                  {day.count > 0 && (
                                    <text
                                      x={centerX}
                                      y={Math.max(18, currentY - 6)}
                                      textAnchor="middle"
                                      fill="#111C18"
                                      fontSize="11"
                                      fontWeight="600"
                                      fontFamily="ui-monospace, monospace"
                                    >
                                      {day.count}
                                    </text>
                                  )}
                                </g>
                              );
                            })}
                          </svg>
                        );
                      })()}
                    </div>

                    <details className="rounded-control border border-border-hairline bg-subtle/40 px-3 py-2">
                      <summary className="cursor-pointer text-caption font-medium text-ink-primary">
                        Screen-reader & accessible daily breakdown table ({perDay.length} days)
                      </summary>
                      <div className="mt-3">
                        <Table
                          caption="Appointments per day by status"
                          columns={dailyColumns}
                          data={perDay}
                          rowKey={(r) => r.date}
                        />
                      </div>
                    </details>
                  </>
                ) : (
                  <Table
                    caption="Appointments per day by status"
                    columns={dailyColumns}
                    data={perDay}
                    rowKey={(r) => r.date}
                  />
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Status distribution</CardTitle>
                <CardDescription>
                  Share of all {analytics.summary.totalAppointments} appointments in window.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {analytics.summary.totalAppointments === 0 ? (
                  <EmptyState
                    icon={<Activity className="h-5 w-5" />}
                    title="No status counts"
                    description="Status bars will populate as visits are scheduled or completed."
                  />
                ) : (
                  <ul className="space-y-3" aria-label="Appointment counts by status">
                    {STATUS_SERIES.map((series) => {
                      const count = statusMap.get(series.key) ?? 0;
                      const pct =
                        analytics.summary.totalAppointments > 0
                          ? Math.round((count / analytics.summary.totalAppointments) * 100)
                          : 0;
                      return (
                        <li key={series.key} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-body-sm">
                            <span className="font-medium text-ink-primary">{series.label}</span>
                            <span className="font-mono text-caption text-ink-primary">
                              {count} ({pct}%)
                            </span>
                          </div>
                          <div
                            className="h-2.5 w-full overflow-hidden rounded-full bg-subtle"
                            role="progressbar"
                            aria-valuenow={pct}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`${series.label}: ${count} appointments (${pct}%)`}
                          >
                            <div
                              className="h-full w-full origin-left rounded-full transition-transform duration-200 ease-out-ui"
                              style={{
                                transform: `scaleX(${Math.max(0, Math.min(1, pct / 100))})`,
                                backgroundColor: series.fill,
                              }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}
