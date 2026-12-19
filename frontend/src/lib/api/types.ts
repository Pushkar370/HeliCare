export type UserRole = 'patient' | 'doctor' | 'admin';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  emailVerified: boolean;
  mfaEnabled?: boolean;
  mfaSetupRequired?: boolean;
  mustChangePassword?: boolean;
}

export interface AuthResult {
  mfaRequired?: boolean;
  mfaChallengeToken?: string;
  accessToken?: string;
  user: AuthUser;
}

export interface MeResponse {
  user: AuthUser & {
    createdAt: string;
    consents: Array<{
      consent_type: string;
      policy_version: string;
      granted: boolean;
      granted_at: string;
    }>;
  };
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PublicDoctor {
  id: string;
  fullName: string;
  specialty: string;
  qualifications: string;
  licenseNumber?: string;
  experienceYears: number;
  consultationFeeInr: number;
  languages: string[];
  bio: string;
  isVerified: boolean;
}

export interface DoctorSlot {
  slotStart: string;
  slotEnd: string;
}

export interface DoctorSlotDay {
  date: string;
  slots: DoctorSlot[];
}

export interface DoctorSlotsResponse {
  doctorId: string;
  timezone: string;
  days: DoctorSlotDay[];
}

export type AppointmentStatus =
  | 'booked'
  | 'confirmed'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export type AppointmentMode = 'video' | 'in_clinic';

export interface Appointment {
  id: string;
  patientId: string;
  doctorId: string;
  doctorName?: string;
  patientName?: string;
  specialty?: string;
  slotStart: string;
  slotEnd: string;
  mode: AppointmentMode;
  status: AppointmentStatus;
  reason: string;
  cancellationReason: string | null;
  createdAt: string;
}

export interface PrescriptionItem {
  id: string;
  medicationName: string;
  dosage: string;
  frequency: string;
  duration: string;
  notes: string | null;
}

export interface Prescription {
  id: string;
  appointmentId: string;
  patientId: string;
  doctorId: string;
  status: 'draft' | 'issued';
  version: number;
  supersedesId: string | null;
  diagnosis: string;
  generalInstructions: string | null;
  issuedAt: string | null;
  createdAt: string;
  printMeta: {
    clinicName: string;
    doctor: {
      fullName: string;
      specialty: string;
      qualifications: string;
      licenseNumber: string;
    };
    patient: {
      fullName: string;
      dateOfBirth: string;
    };
    appointment: {
      slotStart: string;
      mode: string;
    };
  };
  items: PrescriptionItem[];
}

export type RecordType = 'consultation_note' | 'vitals' | 'lab_summary';

export interface MedicalRecord {
  id: string;
  patientId: string;
  doctorId: string;
  doctorName?: string;
  appointmentId: string | null;
  recordType: RecordType;
  title: string;
  diagnosis: string | null;
  clinicalNotes: string;
  vitals: Record<string, unknown> | null;
  createdAt: string;
}

export interface MedicalReport {
  id: string;
  patientId: string;
  appointmentId: string | null;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface PatientProfile {
  userId: string;
  email: string;
  fullName: string;
  dateOfBirth: string;
  gender: string | null;
  phone: string | null;
  bloodGroup: string | null;
  allergies: string | null;
  emergencyContact: string | null;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  metadata: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: Array<{ path?: string; message?: string }>;
    requestId?: string;
  };
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details: Array<{ path?: string; message?: string }>;
  public readonly requestId?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    details: Array<{ path?: string; message?: string }> = [],
    requestId?: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

// --- Phase 4B: Doctor & Admin Types ---

export interface DoctorProfile {
  id: string;
  email: string;
  fullName: string;
  isActive: boolean;
  specialty: string;
  qualifications: string;
  licenseNumber: string;
  experienceYears: number;
  consultationFeeInr: number;
  languages: string[];
  bio: string;
  isVerified: boolean;
}

export interface AvailabilityRule {
  id?: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  slotDurationMin: 15 | 20 | 30 | 45 | 60;
  isActive?: boolean;
}

export interface DoctorTimeOff {
  id: string;
  startAt: string;
  endAt: string;
  reason: string | null;
}

export interface DoctorAvailabilityResponse {
  rules: AvailabilityRule[];
  timeOff: DoctorTimeOff[];
}

export interface PatientSummary {
  userId: string;
  fullName: string;
  email: string;
  dateOfBirth: string;
  bloodGroup: string | null;
}

export interface AdminDoctor extends DoctorProfile {
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actor_id: string | null;
  actor_role: string;
  action: string;
  resource_type: string;
  resource_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface AdminAnalyticsDay {
  date: string;
  count: number;
  byStatus: Record<AppointmentStatus, number>;
}

export interface AdminAnalytics {
  windowDays: number;
  summary: {
    totalAppointments: number;
    completedCount: number;
    cancelledCount: number;
    noShowCount: number;
    noShowRatePct: number;
    activeDoctorsCount: number;
    verifiedDoctorsCount: number;
    newPatientsCount: number;
  };
  appointmentsByStatus: Array<{ status: AppointmentStatus; count: number }>;
  appointmentsPerDay: AdminAnalyticsDay[];
}

export interface VideoJoinResponse {
  provider: 'daily' | 'fake' | 'livekit';
  roomName: string;
  roomUrl: string;
  token: string;
  expiresAt: string;
  roomExpiresAt: string;
  appointmentStatus: AppointmentStatus;
  waitingRoomRequired: boolean;
  recordingEnabled: boolean;
  transcriptionEnabled: boolean;
  doctorLicenseNumber?: string;
  role: 'patient' | 'doctor';
  peerPresent: boolean;
}

export interface VideoRoomStatus {
  appointmentId: string;
  appointmentStatus: AppointmentStatus;
  mode: AppointmentMode;
  slotStart: string;
  slotEnd: string;
  joinOpensAt: string;
  joinClosesAt: string;
  withinJoinWindow: boolean;
  doctorPresent: boolean;
  patientPresent: boolean;
  waitingRoomRequired: boolean;
  recordingEnabled: boolean;
  transcriptionEnabled: boolean;
  doctorLicenseNumber?: string;
}

export interface MfaStatus {
  enabled: boolean;
  mandatoryForRole: boolean;
  setupRequired: boolean;
  enrolledAt: string | null;
  recoveryCodesRemaining: number;
}

export interface MfaSetupResponse {
  issuer: string;
  manualSecret: string;
  otpauthUrl: string;
}

export type ConsentType = 'data_processing' | 'telehealth_terms' | 'video_consultation';

export interface ConsentStateResponse {
  current: Record<
    ConsentType,
    {
      granted: boolean;
      policyVersion: string;
      updatedAt: string | null;
    }
  >;
  history: Array<{
    id: string;
    consentType: ConsentType;
    policyVersion: string;
    granted: boolean;
    grantedAt: string;
    withdrawnAt: string | null;
  }>;
}

export type DataRequestType = 'export' | 'correction' | 'erasure';

export interface PatientDataRequest {
  id: string;
  requestType: DataRequestType;
  status: 'pending' | 'processing' | 'completed' | 'rejected';
  details: string;
  fileSizeBytes: number | null;
  downloadExpiresAt: string | null;
  adminNotes: string | null;
  erasureAfter: string | null;
  anonymizedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminDataRequest extends PatientDataRequest {
  patientId: string;
  patientName: string;
  patientEmail: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
}

export interface LegalNoticeResponse {
  templateDisclaimer: string;
  clinicName: string;
  clinicAddress: string;
  grievanceOfficer: {
    name: string;
    email: string;
  };
  cookies: {
    essentialOnly: boolean;
    summary: string;
  };
  retentionDays: {
    auditLogs: number;
    notifications: number;
    expiredTokens: number;
    videoRooms: number;
    dataExports: number;
    clinicalAnonymization: number;
  };
}

export interface HealthRuntimeStatus {
  status: string;
  service: string;
  environment?: 'local' | 'demo' | 'staging' | 'production';
  demo?: boolean;
  videoSimulated?: boolean;
  timestamp: string;
}

export interface SystemHealthSnapshot {
  version: {
    appVersion: string;
    gitSha: string;
    environment: 'local' | 'demo' | 'staging' | 'production';
    nodeVersion: string;
    uptimeSeconds: number;
  };
  database: {
    connected: boolean;
    poolTotal: number;
    poolIdle: number;
    poolWaiting: number;
    poolMax: number;
  };
  jobs: {
    workerEnabled: boolean;
    ready: boolean;
    queueDepth: Record<string, { created: number; retry: number; active: number; failed: number }>;
    totalQueued: number;
    failedJobsCount: number;
    lastReminderRunAt: string | null;
    lastTokenCleanupRunAt: string | null;
    lastRetentionRunAt: string | null;
    lastRetentionStatus: 'idle' | 'ok' | 'error';
    lastDemoResetAt: string | null;
  };
  observability: {
    logLevel: string;
    sentryEnabled: boolean;
    sentryRegion: string | null;
    rateLimitStore: 'memory' | 'postgres';
    storageProvider: 'local' | 's3';
    emailProvider: string;
    videoProvider: 'fake' | 'daily' | 'livekit';
    malwareScannerConfigured: boolean;
  };
}
