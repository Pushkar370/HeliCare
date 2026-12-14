import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileText,
  Lock,
  Plus,
  Printer,
  Trash2,
  Video,
} from 'lucide-react';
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
  Modal,
  QueryErrorState,
  Select,
  SkeletonCard,
  Tabs,
  Textarea,
  getErrorMessage,
  useToast,
} from '../../components/ui';
import { doctorApi } from '../../lib/api/endpoints';
import { AppointmentStatus, MedicalReport, Prescription } from '../../lib/api/types';
import {
  formatBytes,
  formatFriendlyDate,
  formatIstDateTime,
  formatIstSlotRange,
} from '../../lib/formatDate';

const ALLOWED_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  booked: ['confirmed', 'in_progress', 'cancelled'],
  confirmed: ['in_progress', 'cancelled', 'no_show'],
  in_progress: ['completed'],
  completed: [],
  cancelled: [],
  no_show: [],
};

const TRANSITION_LABELS: Array<{ status: AppointmentStatus; label: string; destructive?: boolean }> = [
  { status: 'confirmed', label: 'Confirm visit' },
  { status: 'in_progress', label: 'Start visit' },
  { status: 'completed', label: 'Mark completed' },
  { status: 'no_show', label: 'Mark no-show', destructive: true },
  { status: 'cancelled', label: 'Cancel visit', destructive: true },
];

const recordSchema = z.object({
  recordType: z.enum(['consultation_note', 'vitals', 'lab_summary']),
  title: z.string().trim().min(2, 'Enter a concise record title').max(160),
  diagnosis: z.string().trim().max(500).optional(),
  bp: z.string().trim().max(30).optional(),
  hr: z.string().trim().max(20).optional(),
  tempC: z.string().trim().max(20).optional(),
  clinicalNotes: z.string().trim().min(2, 'Enter clinical observations').max(4000),
});

const rxItemSchema = z.object({
  medicationName: z.string().trim().min(1, 'Medication required').max(160),
  dosage: z.string().trim().min(1, 'Dosage required').max(100),
  frequency: z.string().trim().min(1, 'Frequency required').max(120),
  duration: z.string().trim().min(1, 'Duration required').max(100),
  notes: z.string().trim().max(300).optional(),
});

const rxFormSchema = z.object({
  diagnosis: z.string().trim().min(2, 'Diagnosis is required').max(500),
  generalInstructions: z.string().trim().max(1000).optional(),
  items: z.array(rxItemSchema).min(1, 'Add at least one medication').max(20),
});

type RxFormValues = z.infer<typeof rxFormSchema>;

function badgeTone(status: AppointmentStatus) {
  switch (status) {
    case 'confirmed':
    case 'completed':
      return 'success' as const;
    case 'booked':
    case 'in_progress':
      return 'cobalt' as const;
    case 'cancelled':
    case 'no_show':
      return 'danger' as const;
  }
}

export function DoctorAppointmentWorkbenchPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();

  const [activeTab, setActiveTab] = useState('history');
  const [confirmTransition, setConfirmTransition] = useState<AppointmentStatus | null>(null);
  const [transitionReason, setTransitionReason] = useState('');
  const [issueConfirmRxId, setIssueConfirmRxId] = useState<string | null>(null);
  const [correctModalRx, setCorrectModalRx] = useState<Prescription | null>(null);
  const [issueCorrectionNow, setIssueCorrectionNow] = useState(true);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const aptQuery = useQuery({
    queryKey: ['doctor', 'appointment', id],
    queryFn: () => doctorApi.getAppointment(id),
    enabled: Boolean(id),
  });

  const apt = aptQuery.data?.appointment;
  const clinicalAllowed = Boolean(
    apt && ['confirmed', 'in_progress', 'completed'].includes(apt.status),
  );

  const summaryQuery = useQuery({
    queryKey: ['doctor', 'patient-summary', apt?.patientId],
    queryFn: () => doctorApi.getPatientSummary(apt!.patientId),
    enabled: clinicalAllowed && Boolean(apt?.patientId),
  });

  const recordsQuery = useQuery({
    queryKey: ['doctor', 'patient-records', apt?.patientId],
    queryFn: () => doctorApi.listPatientRecords(apt!.patientId, { page: 1, limit: 20 }),
    enabled: clinicalAllowed && Boolean(apt?.patientId),
  });

  const reportsQuery = useQuery({
    queryKey: ['doctor', 'patient-reports', apt?.patientId],
    queryFn: () => doctorApi.listPatientReports(apt!.patientId, { page: 1, limit: 20 }),
    enabled: clinicalAllowed && Boolean(apt?.patientId),
  });

  const rxListQuery = useQuery({
    queryKey: ['doctor', 'prescriptions', 'by-apt', id],
    queryFn: () => doctorApi.listPrescriptions({ appointmentId: id, page: 1, limit: 20 }),
    enabled: clinicalAllowed && Boolean(id),
  });

  const statusMutation = useMutation({
    mutationFn: (payload: { status: AppointmentStatus; cancellationReason?: string }) =>
      doctorApi.updateAppointmentStatus(id, payload),
    onSuccess: (res) => {
      setConfirmTransition(null);
      setTransitionReason('');
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'appointment', id] });
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'appointments'] });
      pushToast({
        tone: 'success',
        title: `Appointment marked ${res.appointment.status.replace('_', ' ')}`,
      });
    },
    onError: (err) => {
      pushToast({ tone: 'error', title: 'Status update failed', description: getErrorMessage(err) });
    },
  });

  // Record creation form
  const recordForm = useForm<z.infer<typeof recordSchema>>({
    resolver: zodResolver(recordSchema),
    defaultValues: {
      recordType: 'consultation_note',
      title: '',
      diagnosis: '',
      bp: '',
      hr: '',
      tempC: '',
      clinicalNotes: '',
    },
  });

  const createRecordMutation = useMutation({
    mutationFn: (vals: z.infer<typeof recordSchema>) => {
      const vitals: Record<string, string> = {};
      if (vals.bp) vitals.bp = vals.bp;
      if (vals.hr) vitals.hr = vals.hr;
      if (vals.tempC) vitals.temp_c = vals.tempC;
      return doctorApi.createRecord({
        appointmentId: id,
        recordType: vals.recordType,
        title: vals.title,
        diagnosis: vals.diagnosis || undefined,
        clinicalNotes: vals.clinicalNotes,
        vitals: Object.keys(vitals).length > 0 ? vitals : undefined,
      });
    },
    onSuccess: () => {
      recordForm.reset();
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'patient-records', apt?.patientId] });
      pushToast({ tone: 'success', title: 'Clinical record saved' });
    },
    onError: (err) => {
      pushToast({ tone: 'error', title: 'Could not save record', description: getErrorMessage(err) });
    },
  });

  // Prescription Draft / Edit Form
  const prescriptionsForApt = rxListQuery.data?.prescriptions ?? [];
  const latestRx = [...prescriptionsForApt].sort((a, b) => b.version - a.version)[0] ?? null;
  const activeDraft = prescriptionsForApt.find((p) => p.status === 'draft') ?? null;

  const rxForm = useForm<RxFormValues>({
    resolver: zodResolver(rxFormSchema),
    defaultValues: {
      diagnosis: '',
      generalInstructions: '',
      items: [{ medicationName: '', dosage: '', frequency: '', duration: '', notes: '' }],
    },
  });
  const rxItemsArray = useFieldArray({ control: rxForm.control, name: 'items' });

  useEffect(() => {
    if (activeDraft) {
      rxForm.reset({
        diagnosis: activeDraft.diagnosis,
        generalInstructions: activeDraft.generalInstructions ?? '',
        items: activeDraft.items.map((it) => ({
          medicationName: it.medicationName,
          dosage: it.dosage,
          frequency: it.frequency,
          duration: it.duration,
          notes: it.notes ?? '',
        })),
      });
    }
  }, [activeDraft?.id, rxForm]);

  const saveDraftMutation = useMutation({
    mutationFn: (vals: RxFormValues) => {
      const cleanedItems = vals.items.map((it) => ({
        medicationName: it.medicationName,
        dosage: it.dosage,
        frequency: it.frequency,
        duration: it.duration,
        notes: it.notes || undefined,
      }));
      if (activeDraft) {
        return doctorApi.updatePrescriptionDraft(activeDraft.id, {
          diagnosis: vals.diagnosis,
          generalInstructions: vals.generalInstructions || null,
          items: cleanedItems,
        });
      }
      return doctorApi.createPrescriptionDraft({
        appointmentId: id,
        diagnosis: vals.diagnosis,
        generalInstructions: vals.generalInstructions || undefined,
        items: cleanedItems,
      });
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'prescriptions'] });
      pushToast({
        tone: 'success',
        title: `Draft v${res.prescription.version} saved`,
      });
    },
    onError: (err) => {
      pushToast({ tone: 'error', title: 'Could not save prescription', description: getErrorMessage(err) });
    },
  });

  const issueMutation = useMutation({
    mutationFn: (rxId: string) => doctorApi.issuePrescription(rxId),
    onSuccess: (res) => {
      setIssueConfirmRxId(null);
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'prescriptions'] });
      pushToast({
        tone: 'success',
        title: `Prescription v${res.prescription.version} issued`,
        description: 'Locked as immutable and shared with the patient.',
      });
    },
    onError: (err) => {
      pushToast({ tone: 'error', title: 'Failed to issue prescription', description: getErrorMessage(err) });
    },
  });

  // Correction Form inside modal
  const corrForm = useForm<RxFormValues>({
    resolver: zodResolver(rxFormSchema),
    defaultValues: {
      diagnosis: '',
      generalInstructions: '',
      items: [{ medicationName: '', dosage: '', frequency: '', duration: '', notes: '' }],
    },
  });
  const corrItemsArray = useFieldArray({ control: corrForm.control, name: 'items' });

  const openCorrectionModal = (prior: Prescription) => {
    setCorrectModalRx(prior);
    setIssueCorrectionNow(true);
    corrForm.reset({
      diagnosis: prior.diagnosis,
      generalInstructions: prior.generalInstructions ?? '',
      items: prior.items.map((it) => ({
        medicationName: it.medicationName,
        dosage: it.dosage,
        frequency: it.frequency,
        duration: it.duration,
        notes: it.notes ?? '',
      })),
    });
  };

  const correctMutation = useMutation({
    mutationFn: (vals: RxFormValues) =>
      doctorApi.correctPrescription(correctModalRx!.id, {
        diagnosis: vals.diagnosis,
        generalInstructions: vals.generalInstructions || undefined,
        items: vals.items.map((it) => ({
          medicationName: it.medicationName,
          dosage: it.dosage,
          frequency: it.frequency,
          duration: it.duration,
          notes: it.notes || undefined,
        })),
        issueImmediately: issueCorrectionNow,
      }),
    onSuccess: (res) => {
      setCorrectModalRx(null);
      void queryClient.invalidateQueries({ queryKey: ['doctor', 'prescriptions'] });
      pushToast({
        tone: 'success',
        title: `Correction v${res.prescription.version} ${res.prescription.status === 'issued' ? 'issued' : 'saved as draft'}`,
      });
    },
    onError: (err) => {
      pushToast({ tone: 'error', title: 'Correction failed', description: getErrorMessage(err) });
    },
  });

  const handleDownloadReport = async (report: MedicalReport) => {
    setDownloadingId(report.id);
    try {
      const { downloadUrl } = await doctorApi.getReportDownloadUrl(report.id);
      const res = await fetch(downloadUrl, { credentials: 'include' });
      if (!res.ok) throw new Error('Could not download report file');
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = report.originalName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (err) {
      pushToast({ tone: 'error', title: 'Download failed', description: getErrorMessage(err) });
    } finally {
      setDownloadingId(null);
    }
  };

  if (aptQuery.isLoading) return <SkeletonCard />;
  if (aptQuery.isError) {
    return (
      <QueryErrorState
        title="Could not load consultation workbench"
        error={aptQuery.error}
        onRetry={() => void aptQuery.refetch()}
      />
    );
  }
  if (!apt) return null;

  const allowedNext = ALLOWED_TRANSITIONS[apt.status] ?? [];
  const patientSummary = summaryQuery.data?.patient;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/doctor"
          className="inline-flex items-center gap-1.5 text-body-sm font-medium text-ink-secondary hover:text-ink-primary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Schedule
        </Link>
        {apt.mode === 'video' && ['booked', 'confirmed', 'in_progress'].includes(apt.status) ? (
          <Link to={`/doctor/appointments/${apt.id}/call`}>
            <Button variant="pine" size="sm">
              <Video className="h-4 w-4" aria-hidden="true" />
              Join video consult
            </Button>
          </Link>
        ) : (
          <Badge tone="neutral">
            {apt.mode === 'in_clinic' ? 'In-clinic visit' : `Video closed (${apt.status.replace('_', ' ')})`}
          </Badge>
        )}
      </div>

      {/* Appointment Status & Lifecycle Bar */}
      <Card>
        <CardHeader className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={badgeTone(apt.status)}>{apt.status.replace('_', ' ')}</Badge>
              <span className="font-mono text-caption text-ink-muted">
                {formatIstSlotRange(apt.slotStart, apt.slotEnd)}
              </span>
              <Badge tone="neutral">{apt.mode === 'video' ? 'Video visit' : 'In-clinic'}</Badge>
            </div>
            <CardTitle className="pt-1">{apt.patientName ?? 'Patient'}</CardTitle>
            <CardDescription>
              Reason: {apt.reason || 'General consultation'}
            </CardDescription>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              {TRANSITION_LABELS.map((item) => {
                const nowMs = Date.now();
                const startMs = new Date(apt.slotStart).getTime();
                const endMs = new Date(apt.slotEnd).getTime();
                const opensMs = startMs - 10 * 60_000;
                const closesMs = endMs + 30 * 60_000;
                const inStartWindow = nowMs >= opensMs && nowMs <= closesMs;

                let isAllowed = allowedNext.includes(item.status);
                let reasonDisabled =
                  apt.status === item.status
                    ? `Already in '${apt.status.replace('_', ' ')}' state`
                    : allowedNext.length === 0
                      ? `Terminal state ('${apt.status.replace('_', ' ')}') allows no further transitions`
                      : item.status === 'completed' && apt.status !== 'in_progress'
                        ? 'Visit must be started (in progress) before marking completed'
                        : `Not allowed directly from '${apt.status.replace('_', ' ')}'`;

                if (isAllowed && item.status === 'in_progress' && !inStartWindow) {
                  isAllowed = false;
                  reasonDisabled =
                    nowMs < opensMs
                      ? 'Visit can start from 10 minutes before the scheduled slot time'
                      : 'Start window closed after the 30-minute post-slot grace period';
                }

                return (
                  <span
                    key={item.status}
                    title={isAllowed ? undefined : reasonDisabled}
                    className="inline-flex"
                  >
                    <Button
                      size="sm"
                      variant={
                        item.destructive
                          ? 'danger'
                          : item.status === 'completed' || item.status === 'confirmed'
                            ? 'pine'
                            : 'secondary'
                      }
                      disabled={!isAllowed}
                      aria-disabled={!isAllowed || undefined}
                      loading={statusMutation.isPending && statusMutation.variables?.status === item.status}
                      onClick={() => {
                        if (item.destructive) {
                          setTransitionReason('');
                          setConfirmTransition(item.status);
                        } else {
                          statusMutation.mutate({ status: item.status });
                        }
                      }}
                    >
                      {item.label}
                    </Button>
                  </span>
                );
              })}
            </div>
            <p className="text-caption text-ink-secondary">
              {allowedNext.length === 0
                ? `Visit is ${apt.status.replace('_', ' ')} — lifecycle complete.`
                : Date.now() < new Date(apt.slotStart).getTime() - 10 * 60_000 && allowedNext.includes('in_progress')
                  ? 'Start visit unlocks 10 minutes before the slot start time (IST).'
                  : Date.now() > new Date(apt.slotEnd).getTime() + 30 * 60_000 && allowedNext.includes('in_progress')
                    ? 'Start visit window has expired after the 30-minute post-slot grace period.'
                    : `Available transitions from ${apt.status.replace('_', ' ')}: ${allowedNext.join(', ').replace(/_/g, ' ')}.`}
            </p>
          </div>
        </CardHeader>
      </Card>

      {!clinicalAllowed ? (
        <Card className="border-status-warning/40 bg-status-warning-bg/50">
          <CardContent className="p-6 flex items-start gap-3">
            <Lock className="h-5 w-5 text-status-warning shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <h2 className="text-body-md font-semibold text-ink-primary">
                Clinical history &amp; prescribing locked for {apt.status.replace('_', ' ')} appointments
              </h2>
              <p className="text-body-sm text-ink-secondary">
                Per clinic privacy policy, a merely booked or cancelled appointment grants no access to
                patient history, uploaded reports, clinical charting, or prescriptions. Confirm or start
                this consultation above to unlock the clinical workbench.
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Tabs
          ariaLabel="Clinical workbench sections"
          activeId={activeTab}
          onChange={setActiveTab}
          items={[
            {
              id: 'history',
              label: `Patient History & Reports (${(recordsQuery.data?.records.length ?? 0) + (reportsQuery.data?.reports.length ?? 0)})`,
              content: (
                <div className="grid gap-6 lg:grid-cols-12 items-start">
                  {/* Left: Patient Summary & Uploaded Reports */}
                  <div className="lg:col-span-5 space-y-5">
                    {summaryQuery.isLoading ? (
                      <SkeletonCard />
                    ) : summaryQuery.isError ? (
                      <QueryErrorState
                        title="Could not load patient summary"
                        error={summaryQuery.error}
                        onRetry={() => void summaryQuery.refetch()}
                      />
                    ) : (
                      patientSummary && (
                        <Card>
                          <CardHeader>
                            <CardTitle>Patient Summary</CardTitle>
                            <CardDescription>Demographics &amp; contact overview</CardDescription>
                          </CardHeader>
                          <CardContent>
                            <dl className="grid grid-cols-2 gap-3 text-body-sm">
                              <div>
                                <dt className="text-caption text-ink-secondary">Name</dt>
                                <dd className="font-medium text-ink-primary">{patientSummary.fullName}</dd>
                              </div>
                              <div>
                                <dt className="text-caption text-ink-secondary">Date of Birth</dt>
                                <dd className="font-mono text-caption text-ink-primary">
                                  {formatFriendlyDate(patientSummary.dateOfBirth)}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-caption text-ink-secondary">Blood Group</dt>
                                <dd className="font-mono text-caption text-ink-primary">
                                  {patientSummary.bloodGroup ?? 'Not recorded'}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-caption text-ink-secondary">Contact</dt>
                                <dd className="text-caption text-ink-primary truncate">
                                  {patientSummary.email}
                                </dd>
                              </div>
                            </dl>
                          </CardContent>
                        </Card>
                      )
                    )}

                    <Card>
                      <CardHeader>
                        <CardTitle>Uploaded Patient Reports</CardTitle>
                        <CardDescription>Private reports (short-lived download)</CardDescription>
                      </CardHeader>
                      <CardContent>
                        {reportsQuery.isLoading ? (
                          <p className="text-caption text-ink-secondary">Loading reports…</p>
                        ) : reportsQuery.isError ? (
                          <QueryErrorState
                            title="Could not load reports"
                            error={reportsQuery.error}
                            onRetry={() => void reportsQuery.refetch()}
                          />
                        ) : (reportsQuery.data?.reports.length ?? 0) === 0 ? (
                          <EmptyState
                            icon={<FileText className="h-5 w-5" />}
                            title="No patient reports uploaded"
                            description="Patient-uploaded PDFs and scans will appear here."
                          />
                        ) : (
                          <div className="divide-y divide-border-hairline">
                            {reportsQuery.data?.reports.map((rep) => (
                              <div
                                key={rep.id}
                                className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <p className="text-body-sm font-medium text-ink-primary truncate">
                                    {rep.originalName}
                                  </p>
                                  <p className="font-mono text-caption text-ink-secondary">
                                    {formatBytes(rep.sizeBytes)} • {formatIstDateTime(rep.createdAt)}
                                  </p>
                                </div>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  loading={downloadingId === rep.id}
                                  onClick={() => void handleDownloadReport(rep)}
                                >
                                  <Download className="h-4 w-4" aria-hidden="true" />
                                  Open
                                </Button>
                              </div>
                            ))}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  </div>

                  {/* Right: Full Chronological Medical Records History */}
                  <div className="lg:col-span-7 space-y-4">
                    <h2 className="text-title-md font-semibold text-ink-primary">
                      Patient Medical History
                    </h2>
                    {recordsQuery.isLoading ? (
                      <SkeletonCard />
                    ) : recordsQuery.isError ? (
                      <QueryErrorState
                        title="Could not load medical records"
                        error={recordsQuery.error}
                        onRetry={() => void recordsQuery.refetch()}
                      />
                    ) : (recordsQuery.data?.records.length ?? 0) === 0 ? (
                      <EmptyState
                        icon={<FileText className="h-5 w-5" />}
                        title="No prior records"
                        description="Switch to Clinical Notes & Vitals to chart this visit."
                      />
                    ) : (
                      recordsQuery.data?.records.map((rec) => (
                        <Card key={rec.id}>
                          <CardHeader>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <Badge tone="cobalt">{rec.recordType.replace('_', ' ')}</Badge>
                              <span className="font-mono text-caption text-ink-secondary">
                                {formatIstDateTime(rec.createdAt)}
                              </span>
                            </div>
                            <CardTitle className="mt-2">{rec.title}</CardTitle>
                            <CardDescription>{rec.doctorName ?? 'Clinician'}</CardDescription>
                          </CardHeader>
                          <CardContent className="space-y-2.5 text-body-sm">
                            {rec.diagnosis && (
                              <p>
                                <span className="font-medium text-ink-secondary">Diagnosis: </span>
                                <span className="font-medium text-ink-primary">{rec.diagnosis}</span>
                              </p>
                            )}
                            {rec.vitals && Object.keys(rec.vitals).length > 0 && (
                              <div className="flex flex-wrap gap-2">
                                {Object.entries(rec.vitals).map(([k, v]) => (
                                  <span
                                    key={k}
                                    className="rounded-control border border-border-hairline bg-subtle px-2.5 py-1 font-mono text-caption"
                                  >
                                    {k}: {String(v)}
                                  </span>
                                ))}
                              </div>
                            )}
                            <p className="rounded-control border border-border-hairline bg-subtle/40 p-3 whitespace-pre-line text-ink-primary">
                              {rec.clinicalNotes}
                            </p>
                          </CardContent>
                        </Card>
                      ))
                    )}
                  </div>
                </div>
              ),
            },
            {
              id: 'charting',
              label: 'Write Clinical Record',
              content: (
                <Card className="max-w-3xl">
                  <CardHeader>
                    <CardTitle>Chart Consultation Note &amp; Vitals</CardTitle>
                    <CardDescription>
                      Linked directly to this appointment. Every write and read is audited without clinical text in logs.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <form
                      onSubmit={recordForm.handleSubmit((vals) => createRecordMutation.mutate(vals))}
                      noValidate
                      className="space-y-4"
                    >
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Select
                          label="Record type"
                          options={[
                            { value: 'consultation_note', label: 'Consultation note' },
                            { value: 'vitals', label: 'Vitals' },
                            { value: 'lab_summary', label: 'Lab summary' },
                          ]}
                          error={recordForm.formState.errors.recordType?.message}
                          {...recordForm.register('recordType')}
                        />
                        <Input
                          label="Record title"
                          placeholder="e.g. Cardiology Follow-Up Assessment"
                          required
                          error={recordForm.formState.errors.title?.message}
                          {...recordForm.register('title')}
                        />
                      </div>

                      <Input
                        label="Diagnosis / impression"
                        placeholder="e.g. Controlled hypertension"
                        error={recordForm.formState.errors.diagnosis?.message}
                        {...recordForm.register('diagnosis')}
                      />

                      <div className="grid gap-4 sm:grid-cols-3">
                        <Input
                          label="Blood pressure (mmHg)"
                          placeholder="120/78"
                          {...recordForm.register('bp')}
                        />
                        <Input
                          label="Heart rate (bpm)"
                          placeholder="72"
                          {...recordForm.register('hr')}
                        />
                        <Input
                          label="Temp (°C)"
                          placeholder="36.8"
                          {...recordForm.register('tempC')}
                        />
                      </div>

                      <Textarea
                        label="Clinical notes"
                        rows={4}
                        placeholder="History of present illness, examination findings, assessment, and plan"
                        required
                        error={recordForm.formState.errors.clinicalNotes?.message}
                        {...recordForm.register('clinicalNotes')}
                      />

                      <div className="flex justify-end">
                        <Button
                          type="submit"
                          variant="pine"
                          loading={createRecordMutation.isPending}
                        >
                          Save clinical record
                        </Button>
                      </div>
                    </form>
                  </CardContent>
                </Card>
              ),
            },
            {
              id: 'prescriptions',
              label: `Prescription (${prescriptionsForApt.length})`,
              content: (
                <div className="space-y-6">
                  {rxListQuery.isLoading ? (
                    <SkeletonCard />
                  ) : rxListQuery.isError ? (
                    <QueryErrorState
                      title="Could not load prescriptions"
                      error={rxListQuery.error}
                      onRetry={() => void rxListQuery.refetch()}
                    />
                  ) : null}

                  {/* Existing Issued Prescriptions (Read-Only + Print + Correction Trigger) */}
                  {prescriptionsForApt
                    .filter((p) => p.status === 'issued')
                    .sort((a, b) => b.version - a.version)
                    .map((rx) => {
                      const hasNewerVersion = prescriptionsForApt.some(
                        (other) => other.supersedesId === rx.id,
                      );
                      return (
                        <Card key={rx.id} className="border-status-success/30">
                          <CardHeader className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge tone="success">Issued v{rx.version}</Badge>
                                {rx.supersedesId && <Badge tone="warning">Correction</Badge>}
                                <span className="font-mono text-caption text-ink-secondary">
                                  {rx.issuedAt ? formatIstDateTime(rx.issuedAt) : ''}
                                </span>
                              </div>
                              <CardTitle className="mt-2">{rx.diagnosis}</CardTitle>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <Link to={`/doctor/prescriptions/${rx.id}`}>
                                <Button variant="secondary" size="sm">
                                  <Printer className="h-4 w-4" aria-hidden="true" />
                                  Print view
                                </Button>
                              </Link>
                              {!hasNewerVersion && !activeDraft && (
                                <Button
                                  variant="pine"
                                  size="sm"
                                  onClick={() => openCorrectionModal(rx)}
                                >
                                  Create correction version
                                </Button>
                              )}
                            </div>
                          </CardHeader>
                          <CardContent className="space-y-3 text-body-sm">
                            <p className="rounded-control border border-border-hairline bg-subtle/50 px-3.5 py-2 text-caption text-ink-secondary">
                              Issued prescriptions are read-only and enforced immutable at the database level.{' '}
                              {hasNewerVersion
                                ? 'Superseded by a newer version.'
                                : 'To modify medications or dosage, create a linked correction version.'}
                            </p>
                            <ul className="space-y-1.5">
                              {rx.items.map((it) => (
                                <li
                                  key={it.id}
                                  className="rounded-control border border-border-hairline bg-surface px-3.5 py-2"
                                >
                                  <span className="font-medium text-ink-primary">{it.medicationName}</span>{' '}
                                  — <span className="font-mono text-caption">{it.dosage}</span> ·{' '}
                                  {it.frequency} · {it.duration}
                                  {it.notes && (
                                    <span className="block text-caption text-ink-secondary">{it.notes}</span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          </CardContent>
                        </Card>
                      );
                    })}

                  {/* Create or Edit Draft Prescription Builder */}
                  {(activeDraft || !latestRx) && (
                    <Card>
                      <CardHeader>
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <CardTitle>
                              {activeDraft
                                ? `Edit Draft Prescription (v${activeDraft.version})`
                                : 'Draft New Prescription'}
                            </CardTitle>
                            <CardDescription>
                              Save changes as draft anytime, then issue once finalized.
                            </CardDescription>
                          </div>
                          {activeDraft && <Badge tone="warning">Draft</Badge>}
                        </div>
                      </CardHeader>
                      <CardContent>
                        <form
                          onSubmit={rxForm.handleSubmit((vals) => saveDraftMutation.mutate(vals))}
                          noValidate
                          className="space-y-5"
                        >
                          <Input
                            label="Diagnosis / impression"
                            placeholder="e.g. Acute viral upper respiratory infection"
                            required
                            error={rxForm.formState.errors.diagnosis?.message}
                            {...rxForm.register('diagnosis')}
                          />

                          <div className="space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-body-sm font-semibold text-ink-primary">
                                Medications
                              </span>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() =>
                                  rxItemsArray.append({
                                    medicationName: '',
                                    dosage: '',
                                    frequency: '',
                                    duration: '',
                                    notes: '',
                                  })
                                }
                              >
                                <Plus className="h-4 w-4" aria-hidden="true" />
                                Add medication
                              </Button>
                            </div>

                            {rxItemsArray.fields.map((field, index) => (
                              <div
                                key={field.id}
                                className="rounded-control border border-border-hairline bg-subtle/40 p-4 space-y-3"
                              >
                                <div className="flex items-center justify-between">
                                  <span className="font-mono text-caption font-semibold text-ink-secondary">
                                    Item #{index + 1}
                                  </span>
                                  {rxItemsArray.fields.length > 1 && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => rxItemsArray.remove(index)}
                                      aria-label={`Remove medication ${index + 1}`}
                                    >
                                      <Trash2 className="h-4 w-4 text-status-danger" aria-hidden="true" />
                                    </Button>
                                  )}
                                </div>
                                <div className="grid gap-3 sm:grid-cols-2">
                                  <Input
                                    label="Medication name"
                                    placeholder="e.g. Paracetamol"
                                    required
                                    error={rxForm.formState.errors.items?.[index]?.medicationName?.message}
                                    {...rxForm.register(`items.${index}.medicationName`)}
                                  />
                                  <Input
                                    label="Dosage"
                                    placeholder="e.g. 500 mg"
                                    required
                                    error={rxForm.formState.errors.items?.[index]?.dosage?.message}
                                    {...rxForm.register(`items.${index}.dosage`)}
                                  />
                                  <Input
                                    label="Frequency"
                                    placeholder="e.g. Twice daily after meals"
                                    required
                                    error={rxForm.formState.errors.items?.[index]?.frequency?.message}
                                    {...rxForm.register(`items.${index}.frequency`)}
                                  />
                                  <Input
                                    label="Duration"
                                    placeholder="e.g. 5 days"
                                    required
                                    error={rxForm.formState.errors.items?.[index]?.duration?.message}
                                    {...rxForm.register(`items.${index}.duration`)}
                                  />
                                </div>
                                <Input
                                  label="Notes (optional)"
                                  placeholder="Optional administration note"
                                  {...rxForm.register(`items.${index}.notes`)}
                                />
                              </div>
                            ))}
                          </div>

                          <Textarea
                            label="General instructions"
                            placeholder="Hydration, warning signs, and follow-up timeline"
                            {...rxForm.register('generalInstructions')}
                          />

                          <div className="flex flex-wrap justify-end gap-3 pt-2">
                            <Button
                              type="submit"
                              variant="secondary"
                              loading={saveDraftMutation.isPending}
                            >
                              {activeDraft ? 'Save draft changes' : 'Create draft prescription'}
                            </Button>
                            {activeDraft && (
                              <Button
                                type="button"
                                variant="pine"
                                onClick={() => setIssueConfirmRxId(activeDraft.id)}
                              >
                                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                Issue prescription
                              </Button>
                            )}
                          </div>
                        </form>
                      </CardContent>
                    </Card>
                  )}
                </div>
              ),
            },
          ]}
        />
      )}

      {/* Confirmation Modal for Cancel / No-show */}
      <Modal
        open={Boolean(confirmTransition)}
        onClose={() => setConfirmTransition(null)}
        title={`Confirm marking visit as ${confirmTransition?.replace('_', ' ') ?? ''}?`}
        description="This action moves the appointment into a terminal state."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirmTransition(null)}>
              Back
            </Button>
            <Button
              variant="danger"
              loading={statusMutation.isPending}
              onClick={() =>
                confirmTransition &&
                statusMutation.mutate({
                  status: confirmTransition,
                  cancellationReason: transitionReason.trim() || undefined,
                })
              }
            >
              Confirm {confirmTransition?.replace('_', ' ')}
            </Button>
          </div>
        }
      >
        <Textarea
          label="Note (optional)"
          placeholder="Optional clinic scheduling note"
          value={transitionReason}
          onChange={(e) => setTransitionReason(e.target.value)}
        />
      </Modal>

      {/* Confirmation Modal for Issuing Prescription */}
      <Modal
        open={Boolean(issueConfirmRxId)}
        onClose={() => setIssueConfirmRxId(null)}
        title="Issue digital prescription?"
        description="Once issued, this prescription is locked permanently and cannot be edited. The patient will be notified immediately."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setIssueConfirmRxId(null)}>
              Continue editing draft
            </Button>
            <Button
              variant="pine"
              loading={issueMutation.isPending}
              onClick={() => issueConfirmRxId && issueMutation.mutate(issueConfirmRxId)}
            >
              Confirm &amp; issue Rx
            </Button>
          </div>
        }
      >
        <div className="flex items-start gap-2.5 rounded-control border border-status-warning/30 bg-status-warning-bg p-3.5 text-caption text-status-warning">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Any future adjustments after issuing will require creating a linked correction version.
          </span>
        </div>
      </Modal>

      {/* Create Correction Version Modal */}
      <Modal
        open={Boolean(correctModalRx)}
        onClose={() => setCorrectModalRx(null)}
        title={`Create correction version (v${(correctModalRx?.version ?? 1) + 1})`}
        description="Creates a new prescription version linked to the prior issued prescription."
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCorrectModalRx(null)}>
              Cancel
            </Button>
            <Button
              variant="pine"
              loading={correctMutation.isPending}
              onClick={corrForm.handleSubmit((vals) => correctMutation.mutate(vals))}
            >
              {issueCorrectionNow ? 'Save & issue correction' : 'Save correction as draft'}
            </Button>
          </div>
        }
      >
        <form className="space-y-4 max-h-[65vh] overflow-y-auto pr-1" onSubmit={(e) => e.preventDefault()}>
          <Input
            label="Updated diagnosis / impression"
            required
            error={corrForm.formState.errors.diagnosis?.message}
            {...corrForm.register('diagnosis')}
          />

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-body-sm font-semibold text-ink-primary">Updated medications</span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  corrItemsArray.append({
                    medicationName: '',
                    dosage: '',
                    frequency: '',
                    duration: '',
                    notes: '',
                  })
                }
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add item
              </Button>
            </div>
            {corrItemsArray.fields.map((f, idx) => (
              <div key={f.id} className="rounded-control border border-border-hairline bg-subtle/40 p-3 space-y-2.5">
                <div className="flex justify-between items-center">
                  <span className="font-mono text-caption text-ink-secondary">Item #{idx + 1}</span>
                  {corrItemsArray.fields.length > 1 && (
                    <button
                      type="button"
                      onClick={() => corrItemsArray.remove(idx)}
                      className="text-caption text-status-danger hover:underline"
                    >
                      Remove
                    </button>
                  )}
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <Input
                    label="Medication"
                    required
                    error={corrForm.formState.errors.items?.[idx]?.medicationName?.message}
                    {...corrForm.register(`items.${idx}.medicationName`)}
                  />
                  <Input
                    label="Dosage"
                    required
                    error={corrForm.formState.errors.items?.[idx]?.dosage?.message}
                    {...corrForm.register(`items.${idx}.dosage`)}
                  />
                  <Input
                    label="Frequency"
                    required
                    error={corrForm.formState.errors.items?.[idx]?.frequency?.message}
                    {...corrForm.register(`items.${idx}.frequency`)}
                  />
                  <Input
                    label="Duration"
                    required
                    error={corrForm.formState.errors.items?.[idx]?.duration?.message}
                    {...corrForm.register(`items.${idx}.duration`)}
                  />
                </div>
              </div>
            ))}
          </div>

          <Textarea
            label="General instructions"
            {...corrForm.register('generalInstructions')}
          />

          <label className="flex items-center gap-2 text-body-sm text-ink-primary cursor-pointer">
            <input
              type="checkbox"
              checked={issueCorrectionNow}
              onChange={(e) => setIssueCorrectionNow(e.target.checked)}
              className="h-4 w-4 rounded border-border-control text-brand"
            />
            <span>Issue corrected version immediately (locks version immediately and notifies patient)</span>
          </label>
        </form>
      </Modal>
    </div>
  );
}
