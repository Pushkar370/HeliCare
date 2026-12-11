import React, { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileText, Upload } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  QueryErrorState,
  SkeletonCard,
  Tabs,
  getErrorMessage,
  useToast,
} from '../../components/ui';
import { patientApi } from '../../lib/api/endpoints';
import { MedicalReport, RecordType } from '../../lib/api/types';
import { formatBytes, formatIstDateTime } from '../../lib/formatDate';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg']);

function recordTypeLabel(type: RecordType): string {
  switch (type) {
    case 'consultation_note':
      return 'Consultation note';
    case 'vitals':
      return 'Vitals';
    case 'lab_summary':
      return 'Lab summary';
  }
}

export function MedicalRecordsPage() {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [tab, setTab] = useState('records');
  const [recordsPage, setRecordsPage] = useState(1);
  const [reportsPage, setReportsPage] = useState(1);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const fileInputId = useId();
  const fileErrId = useId();

  const recordsQuery = useQuery({
    queryKey: ['patient-records', recordsPage],
    queryFn: () => patientApi.listRecords({ page: recordsPage, limit: 10 }),
  });

  const reportsQuery = useQuery({
    queryKey: ['patient-reports', reportsPage],
    queryFn: () => patientApi.listReports({ page: reportsPage, limit: 10 }),
  });

  const uploadMutation = useMutation({
    mutationFn: (file: File) => patientApi.uploadReport(file),
    onSuccess: () => {
      setSelectedFile(null);
      setFileError(null);
      const inputEl = document.getElementById(fileInputId) as HTMLInputElement | null;
      if (inputEl) inputEl.value = '';
      void queryClient.invalidateQueries({ queryKey: ['patient-reports'] });
      pushToast({
        tone: 'success',
        title: 'Report uploaded securely',
        description: 'Accessible only via authorized download requests.',
      });
    },
    onError: (err) => {
      setFileError(getErrorMessage(err));
    },
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileError(null);
    const f = e.target.files?.[0] ?? null;
    if (!f) {
      setSelectedFile(null);
      return;
    }
    if (!ALLOWED_TYPES.has(f.type)) {
      setSelectedFile(null);
      setFileError('Only PDF, PNG, or JPEG medical reports are allowed.');
      return;
    }
    if (f.size <= 0 || f.size > MAX_UPLOAD_BYTES) {
      setSelectedFile(null);
      setFileError('File size must be between 1 byte and 5 MB.');
      return;
    }
    setSelectedFile(f);
  };

  const handleUploadSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setFileError('Choose a PDF, PNG, or JPEG file first.');
      return;
    }
    uploadMutation.mutate(selectedFile);
  };

  const handleDownloadReport = async (report: MedicalReport) => {
    setDownloadingId(report.id);
    try {
      const { downloadUrl } = await patientApi.getReportDownloadUrl(report.id);
      const res = await fetch(downloadUrl, { credentials: 'include' });
      if (!res.ok) {
        throw new Error('Could not download report file');
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = report.originalName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Download failed',
        description: getErrorMessage(err),
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const records = recordsQuery.data?.records ?? [];
  const recordsPag = recordsQuery.data?.pagination;
  const reports = reportsQuery.data?.reports ?? [];
  const reportsPag = reportsQuery.data?.pagination;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-caption font-medium text-action">Clinical History</p>
        <h1 className="text-display-section font-semibold text-ink-primary">
          Medical records &amp; reports
        </h1>
        <p className="mt-1 text-body-sm text-ink-secondary">
          Review consultation summaries from your doctors and securely upload lab reports.
        </p>
      </div>

      <Tabs
        ariaLabel="Medical records and reports sections"
        activeId={tab}
        onChange={setTab}
        items={[
          {
            id: 'records',
            label: `Clinical Notes (${recordsPag?.total ?? 0})`,
            content: (
              <div className="space-y-4">
                {recordsQuery.isLoading ? (
                  <div className="space-y-3">
                    <SkeletonCard />
                    <SkeletonCard />
                  </div>
                ) : recordsQuery.isError ? (
                  <QueryErrorState
                    title="Could not load medical records"
                    error={recordsQuery.error}
                    onRetry={() => void recordsQuery.refetch()}
                  />
                ) : records.length === 0 ? (
                  <EmptyState
                    icon={<FileText className="h-6 w-6" />}
                    title="No medical records recorded yet"
                    description="Notes and vitals recorded during consultations appear here."
                  />
                ) : (
                  <>
                    <div className="space-y-4">
                      {records.map((rec) => (
                        <Card key={rec.id}>
                          <CardHeader className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge tone="cobalt">{recordTypeLabel(rec.recordType)}</Badge>
                                <span className="font-mono text-caption text-ink-secondary">
                                  {formatIstDateTime(rec.createdAt)}
                                </span>
                              </div>
                              <CardTitle className="mt-2">{rec.title}</CardTitle>
                              <CardDescription>
                                Recorded by {rec.doctorName ?? 'Treating Physician'}
                              </CardDescription>
                            </div>
                          </CardHeader>
                          <CardContent className="space-y-3 text-body-sm">
                            {rec.diagnosis && (
                              <p>
                                <span className="font-medium text-ink-secondary">Diagnosis: </span>
                                <span className="text-ink-primary font-medium">{rec.diagnosis}</span>
                              </p>
                            )}
                            {rec.vitals && Object.keys(rec.vitals).length > 0 && (
                              <div className="flex flex-wrap gap-2">
                                {Object.entries(rec.vitals).map(([k, v]) => (
                                  <span
                                    key={k}
                                    className="rounded-control border border-border-hairline bg-subtle px-2.5 py-1 font-mono text-caption text-ink-primary"
                                  >
                                    {k}: {String(v)}
                                  </span>
                                ))}
                              </div>
                            )}
                            <p className="rounded-control border border-border-hairline bg-subtle/40 p-3.5 text-ink-primary whitespace-pre-line">
                              {rec.clinicalNotes}
                            </p>
                          </CardContent>
                        </Card>
                      ))}
                    </div>

                    {recordsPag && recordsPag.totalPages > 1 && (
                      <div className="flex items-center justify-between">
                        <span className="text-caption font-mono text-ink-secondary">
                          Page {recordsPag.page} of {recordsPag.totalPages}
                        </span>
                        <div className="flex gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={recordsPag.page <= 1}
                            onClick={() => setRecordsPage((p) => Math.max(1, p - 1))}
                          >
                            Previous
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={recordsPag.page >= recordsPag.totalPages}
                            onClick={() => setRecordsPage((p) => p + 1)}
                          >
                            Next
                          </Button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            ),
          },
          {
            id: 'reports',
            label: `Uploaded Reports (${reportsPag?.total ?? 0})`,
            content: (
              <div className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle>Upload lab or diagnostic report</CardTitle>
                    <CardDescription>
                      Accepted formats: PDF, PNG, or JPEG up to 5 MB. Files are stored privately
                      and accessed only through temporary authorized downloads.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <form onSubmit={handleUploadSubmit} className="space-y-4">
                      <div>
                        <label
                          htmlFor={fileInputId}
                          className="block text-body-sm font-medium text-ink-primary mb-1.5"
                        >
                          Select report file
                        </label>
                        <input
                          id={fileInputId}
                          type="file"
                          accept=".pdf,image/png,image/jpeg"
                          onChange={handleFileChange}
                          aria-invalid={Boolean(fileError) || undefined}
                          aria-describedby={fileError ? fileErrId : undefined}
                          className="block w-full text-body-sm text-ink-secondary file:mr-3 file:rounded-btn file:border file:border-border-hairline file:bg-subtle file:px-3 file:py-2 file:text-body-sm file:font-medium file:text-ink-primary hover:file:bg-border-hairline/40"
                        />
                        {fileError && (
                          <p
                            id={fileErrId}
                            role="alert"
                            className="mt-1.5 text-caption font-medium text-status-danger"
                          >
                            {fileError}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="text-caption text-ink-secondary font-mono">
                          {selectedFile
                            ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
                            : 'No file selected'}
                        </span>
                        <Button
                          type="submit"
                          variant="primary"
                          size="sm"
                          loading={uploadMutation.isPending}
                        >
                          <Upload className="h-4 w-4" aria-hidden="true" />
                          Upload report
                        </Button>
                      </div>
                    </form>
                  </CardContent>
                </Card>

                {reportsQuery.isLoading ? (
                  <SkeletonCard />
                ) : reportsQuery.isError ? (
                  <QueryErrorState
                    title="Could not load uploaded reports"
                    error={reportsQuery.error}
                    onRetry={() => void reportsQuery.refetch()}
                  />
                ) : reports.length === 0 ? (
                  <EmptyState
                    icon={<FileText className="h-6 w-6" />}
                    title="No reports uploaded yet"
                    description="Upload lab PDFs or scan images above so your treating doctor can review them."
                  />
                ) : (
                  <>
                    <div className="divide-y divide-border-hairline rounded-card border border-border-hairline bg-surface">
                      {reports.map((rep) => (
                        <div
                          key={rep.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4"
                        >
                          <div className="min-w-0 space-y-1">
                            <p className="text-body-sm font-semibold text-ink-primary truncate">
                              {rep.originalName}
                            </p>
                            <p className="font-mono text-caption text-ink-secondary">
                              {rep.mimeType} · {formatBytes(rep.sizeBytes)} ·{' '}
                              {formatIstDateTime(rep.createdAt)}
                            </p>
                          </div>
                          <Button
                            variant="secondary"
                            size="sm"
                            loading={downloadingId === rep.id}
                            onClick={() => void handleDownloadReport(rep)}
                            className="shrink-0"
                          >
                            <Download className="h-4 w-4" aria-hidden="true" />
                            Download
                          </Button>
                        </div>
                      ))}
                    </div>

                    {reportsPag && reportsPag.totalPages > 1 && (
                      <div className="flex items-center justify-between">
                        <span className="text-caption font-mono text-ink-secondary">
                          Page {reportsPag.page} of {reportsPag.totalPages}
                        </span>
                        <div className="flex gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={reportsPag.page <= 1}
                            onClick={() => setReportsPage((p) => Math.max(1, p - 1))}
                          >
                            Previous
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={reportsPag.page >= reportsPag.totalPages}
                            onClick={() => setReportsPage((p) => p + 1)}
                          >
                            Next
                          </Button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
