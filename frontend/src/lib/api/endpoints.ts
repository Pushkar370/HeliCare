import { apiRequest } from './client';
import {
  AdminAnalytics,
  AdminDataRequest,
  AdminDoctor,
  Appointment,
  AppointmentMode,
  AppointmentStatus,
  AuditLogEntry,
  AuthResult,
  AvailabilityRule,
  ConsentStateResponse,
  ConsentType,
  DataRequestType,
  DoctorAvailabilityResponse,
  DoctorProfile,
  DoctorSlotsResponse,
  DoctorTimeOff,
  LegalNoticeResponse,
  MedicalRecord,
  MedicalReport,
  MeResponse,
  MfaSetupResponse,
  MfaStatus,
  NotificationItem,
  PaginationMeta,
  PatientDataRequest,
  PatientProfile,
  PatientSummary,
  Prescription,
  PublicDoctor,
  RecordType,
  SystemHealthSnapshot,
  VideoJoinResponse,
  VideoRoomStatus,
  HealthRuntimeStatus,
} from './types';

function toQuery(params: Record<string, string | number | boolean | undefined>): string {
  const qs = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== '') {
      qs.set(key, String(val));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

export const authApi = {
  register(payload: {
    email: string;
    password: string;
    fullName: string;
    dateOfBirth: string;
    phone?: string;
    acceptDataProcessing: true;
    acceptTelehealthTerms: true;
  }) {
    return apiRequest<AuthResult>('/api/auth/register', {
      method: 'POST',
      body: payload,
      skipAuth: true,
      skipAutoRefresh: true,
    });
  },

  login(payload: { email: string; password: string }) {
    return apiRequest<AuthResult>('/api/auth/login', {
      method: 'POST',
      body: payload,
      skipAuth: true,
      skipAutoRefresh: true,
    });
  },

  logout() {
    return apiRequest<null>('/api/auth/logout', {
      method: 'POST',
      csrfProtected: true,
      skipAutoRefresh: true,
    });
  },

  me() {
    return apiRequest<MeResponse>('/api/auth/me');
  },

  requestVerification(email: string) {
    return apiRequest<{ message: string }>('/api/auth/request-verification', {
      method: 'POST',
      body: { email },
      skipAuth: true,
      skipAutoRefresh: true,
    });
  },

  verifyEmail(token: string) {
    return apiRequest<{ message: string }>('/api/auth/verify-email', {
      method: 'POST',
      body: { token },
      skipAuth: true,
      skipAutoRefresh: true,
    });
  },

  forgotPassword(email: string) {
    return apiRequest<{ message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: { email },
      skipAuth: true,
      skipAutoRefresh: true,
    });
  },

  resetPassword(payload: { token: string; newPassword: string }) {
    return apiRequest<{ message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: payload,
      skipAuth: true,
      skipAutoRefresh: true,
    });
  },

  acceptInvite(payload: { token: string; password: string }) {
    return apiRequest<{ user: AuthResult['user'] }>('/api/auth/accept-invite', {
      method: 'POST',
      body: payload,
      skipAuth: true,
      skipAutoRefresh: true,
    });
  },

  listSessions() {
    return apiRequest<{
      sessions: Array<{
        id: string;
        familyId: string;
        ipAddress: string | null;
        userAgent: string | null;
        createdAt: string;
        lastUsedAt: string;
        expiresAt: string;
        isCurrent: boolean;
      }>;
    }>('/api/auth/sessions');
  },

  revokeSession(sessionId: string) {
    return apiRequest<{ revoked: boolean }>(`/api/auth/sessions/${sessionId}`, {
      method: 'DELETE',
    });
  },

  logoutAll() {
    return apiRequest<{ revokedCount: number }>('/api/auth/logout-all', {
      method: 'POST',
      csrfProtected: true,
    });
  },

  changePassword(payload: { currentPassword: string; newPassword: string }) {
    return apiRequest<{ changed: boolean; revokedOtherSessions: number }>(
      '/api/auth/change-password',
      {
        method: 'POST',
        body: payload,
      },
    );
  },

  completeMfaLogin(payload: { challengeToken: string; code: string }) {
    return apiRequest<{ accessToken: string; user: AuthResult['user'] }>(
      '/api/auth/mfa/challenge',
      {
        method: 'POST',
        body: payload,
        skipAuth: true,
        skipAutoRefresh: true,
      },
    );
  },

  getMfaStatus() {
    return apiRequest<MfaStatus>('/api/auth/mfa/status');
  },

  beginMfaSetup() {
    return apiRequest<MfaSetupResponse>('/api/auth/mfa/setup', {
      method: 'POST',
    });
  },

  confirmMfaSetup(code: string) {
    return apiRequest<{ enabled: boolean; recoveryCodes: string[] }>(
      '/api/auth/mfa/verify-setup',
      {
        method: 'POST',
        body: { code },
      },
    );
  },
};

export const privacyApi = {
  getLegalNotice() {
    return apiRequest<LegalNoticeResponse>('/api/legal/notice', {
      skipAuth: true,
      skipAutoRefresh: true,
    });
  },

  getConsents() {
    return apiRequest<ConsentStateResponse>('/api/patient/consents');
  },

  grantConsent(consentType: ConsentType, policyVersion = 'v1.0') {
    return apiRequest<ConsentStateResponse>('/api/patient/consents', {
      method: 'POST',
      body: { consentType, policyVersion },
    });
  },

  withdrawConsent(consentType: ConsentType) {
    return apiRequest<ConsentStateResponse>(`/api/patient/consents/${consentType}/withdraw`, {
      method: 'POST',
    });
  },

  listPatientDataRequests(params: { page?: number; limit?: number } = {}) {
    return apiRequest<{ requests: PatientDataRequest[]; pagination: PaginationMeta }>(
      `/api/patient/data-requests${toQuery(params)}`,
    );
  },

  createDataRequest(payload: {
    requestType: DataRequestType;
    details?: string;
    currentPassword?: string;
    totpCode?: string;
  }) {
    return apiRequest<{ request: PatientDataRequest }>('/api/patient/data-requests', {
      method: 'POST',
      body: payload,
    });
  },

  getExportDownloadUrl(requestId: string) {
    return apiRequest<{ downloadUrl: string; expiresInSeconds: number }>(
      `/api/patient/data-requests/${requestId}/download-url`,
    );
  },
};

export const doctorsApi = {
  list(params: {
    specialty?: string;
    language?: string;
    search?: string;
    maxFee?: number;
    page?: number;
    limit?: number;
  }) {
    return apiRequest<{ doctors: PublicDoctor[]; pagination: PaginationMeta }>(
      `/api/doctors${toQuery(params)}`,
    );
  },

  getById(doctorId: string) {
    return apiRequest<{ doctor: PublicDoctor }>(`/api/doctors/${doctorId}`);
  },

  getSlots(doctorId: string, params: { date?: string; days?: number } = {}) {
    return apiRequest<DoctorSlotsResponse>(
      `/api/doctors/${doctorId}/slots${toQuery(params)}`,
    );
  },
};

export const patientApi = {
  getProfile() {
    return apiRequest<{ profile: PatientProfile }>('/api/patient/profile');
  },

  updateProfile(payload: {
    fullName?: string;
    gender?: string | null;
    phone?: string | null;
    bloodGroup?: string | null;
    allergies?: string | null;
    emergencyContact?: string | null;
  }) {
    return apiRequest<{ profile: PatientProfile }>('/api/patient/profile', {
      method: 'PATCH',
      body: payload,
    });
  },

  listAppointments(params: { status?: string; page?: number; limit?: number } = {}) {
    return apiRequest<{ appointments: Appointment[]; pagination: PaginationMeta }>(
      `/api/patient/appointments${toQuery(params)}`,
    );
  },

  getAppointment(id: string) {
    return apiRequest<{ appointment: Appointment }>(`/api/appointments/${id}`);
  },

  bookAppointment(payload: {
    doctorId: string;
    slotStart: string;
    slotEnd: string;
    mode: AppointmentMode;
    reason: string;
    idempotencyKey?: string;
  }) {
    return apiRequest<{ appointment: Appointment }>('/api/appointments', {
      method: 'POST',
      body: payload,
    });
  },

  cancelAppointment(id: string, cancellationReason?: string) {
    return apiRequest<{ appointment: Appointment }>(`/api/appointments/${id}/cancel`, {
      method: 'PATCH',
      body: cancellationReason ? { cancellationReason } : {},
    });
  },

  rescheduleAppointment(id: string, payload: { slotStart: string; slotEnd: string }) {
    return apiRequest<{ appointment: Appointment }>(`/api/appointments/${id}/reschedule`, {
      method: 'PATCH',
      body: payload,
    });
  },

  listPrescriptions(params: { page?: number; limit?: number } = {}) {
    return apiRequest<{ prescriptions: Prescription[]; pagination: PaginationMeta }>(
      `/api/patient/prescriptions${toQuery(params)}`,
    );
  },

  getPrescription(id: string) {
    return apiRequest<{ prescription: Prescription }>(`/api/prescriptions/${id}`);
  },

  listRecords(params: { page?: number; limit?: number } = {}) {
    return apiRequest<{ records: MedicalRecord[]; pagination: PaginationMeta }>(
      `/api/patient/records${toQuery(params)}`,
    );
  },

  getRecord(id: string) {
    return apiRequest<{ record: MedicalRecord }>(`/api/records/${id}`);
  },

  listReports(params: { page?: number; limit?: number } = {}) {
    return apiRequest<{ reports: MedicalReport[]; pagination: PaginationMeta }>(
      `/api/patient/reports${toQuery(params)}`,
    );
  },

  uploadReport(file: File, appointmentId?: string) {
    const formData = new FormData();
    formData.append('file', file);
    if (appointmentId) {
      formData.append('appointmentId', appointmentId);
    }
    return apiRequest<{ report: MedicalReport }>('/api/reports/upload', {
      method: 'POST',
      body: formData,
    });
  },

  getReportDownloadUrl(id: string) {
    return apiRequest<{ downloadUrl: string; expiresInSeconds: number }>(
      `/api/reports/${id}/download-url`,
    );
  },
};

export const notificationsApi = {
  list(params: { page?: number; limit?: number; unreadOnly?: boolean } = {}) {
    return apiRequest<{ notifications: NotificationItem[]; pagination: PaginationMeta }>(
      `/api/notifications${toQuery(params)}`,
    );
  },

  unreadCount() {
    return apiRequest<{ unreadCount: number }>('/api/notifications/unread-count');
  },

  markRead(id: string) {
    return apiRequest<{ notification: NotificationItem }>(`/api/notifications/${id}/read`, {
      method: 'PATCH',
    });
  },

  markAllRead() {
    return apiRequest<{ updatedCount: number }>('/api/notifications/read-all', {
      method: 'PATCH',
    });
  },
};

export interface PrescriptionItemPayload {
  medicationName: string;
  dosage: string;
  frequency: string;
  duration: string;
  notes?: string;
}

export const doctorApi = {
  getProfile() {
    return apiRequest<{ doctor: DoctorProfile }>('/api/doctor/profile');
  },

  updateProfile(payload: {
    specialty?: string;
    qualifications?: string;
    consultationFeeInr?: number;
    languages?: string[];
    bio?: string;
  }) {
    return apiRequest<{ doctor: DoctorProfile }>('/api/doctor/profile', {
      method: 'PATCH',
      body: payload,
    });
  },

  getAvailability() {
    return apiRequest<DoctorAvailabilityResponse>('/api/doctor/availability');
  },

  replaceAvailability(rules: AvailabilityRule[]) {
    return apiRequest<DoctorAvailabilityResponse>('/api/doctor/availability', {
      method: 'PUT',
      body: { rules },
    });
  },

  addTimeOff(payload: { startAt: string; endAt: string; reason?: string }) {
    return apiRequest<{ timeOff: DoctorTimeOff }>('/api/doctor/time-off', {
      method: 'POST',
      body: payload,
    });
  },

  deleteTimeOff(id: string) {
    return apiRequest<null>(`/api/doctor/time-off/${id}`, {
      method: 'DELETE',
    });
  },

  listAppointments(params: { status?: string; date?: string; page?: number; limit?: number } = {}) {
    return apiRequest<{ appointments: Appointment[]; pagination: PaginationMeta }>(
      `/api/doctor/appointments${toQuery(params)}`,
    );
  },

  getAppointment(id: string) {
    return apiRequest<{ appointment: Appointment }>(`/api/appointments/${id}`);
  },

  updateAppointmentStatus(
    id: string,
    payload: { status: AppointmentStatus; cancellationReason?: string },
  ) {
    return apiRequest<{ appointment: Appointment }>(`/api/doctor/appointments/${id}/status`, {
      method: 'PATCH',
      body: payload,
    });
  },

  getPatientSummary(patientId: string) {
    return apiRequest<{ patient: PatientSummary }>(`/api/patients/${patientId}/summary`);
  },

  listPatientRecords(patientId: string, params: { page?: number; limit?: number } = {}) {
    return apiRequest<{ records: MedicalRecord[]; pagination: PaginationMeta }>(
      `/api/doctor/patients/${patientId}/records${toQuery(params)}`,
    );
  },

  listPatientReports(patientId: string, params: { page?: number; limit?: number } = {}) {
    return apiRequest<{ reports: MedicalReport[]; pagination: PaginationMeta }>(
      `/api/doctor/patients/${patientId}/reports${toQuery(params)}`,
    );
  },

  getReportDownloadUrl(reportId: string) {
    return apiRequest<{ downloadUrl: string; expiresInSeconds: number }>(
      `/api/reports/${reportId}/download-url`,
    );
  },

  createRecord(payload: {
    appointmentId: string;
    recordType: RecordType;
    title: string;
    diagnosis?: string;
    clinicalNotes: string;
    vitals?: Record<string, unknown>;
  }) {
    return apiRequest<{ record: MedicalRecord }>('/api/doctor/records', {
      method: 'POST',
      body: payload,
    });
  },

  listPrescriptions(params: { appointmentId?: string; page?: number; limit?: number } = {}) {
    return apiRequest<{ prescriptions: Prescription[]; pagination: PaginationMeta }>(
      `/api/doctor/prescriptions${toQuery(params)}`,
    );
  },

  getPrescription(id: string) {
    return apiRequest<{ prescription: Prescription }>(`/api/prescriptions/${id}`);
  },

  createPrescriptionDraft(payload: {
    appointmentId: string;
    diagnosis: string;
    generalInstructions?: string;
    items: PrescriptionItemPayload[];
  }) {
    return apiRequest<{ prescription: Prescription }>('/api/doctor/prescriptions', {
      method: 'POST',
      body: payload,
    });
  },

  updatePrescriptionDraft(
    id: string,
    payload: {
      diagnosis?: string;
      generalInstructions?: string | null;
      items?: PrescriptionItemPayload[];
    },
  ) {
    return apiRequest<{ prescription: Prescription }>(`/api/doctor/prescriptions/${id}`, {
      method: 'PATCH',
      body: payload,
    });
  },

  issuePrescription(id: string) {
    return apiRequest<{ prescription: Prescription }>(`/api/doctor/prescriptions/${id}/issue`, {
      method: 'POST',
    });
  },

  correctPrescription(
    id: string,
    payload: {
      diagnosis: string;
      generalInstructions?: string;
      items: PrescriptionItemPayload[];
      issueImmediately?: boolean;
    },
  ) {
    return apiRequest<{ prescription: Prescription }>(`/api/doctor/prescriptions/${id}/correct`, {
      method: 'POST',
      body: payload,
    });
  },
};

export const adminApi = {
  listDoctors(params: { page?: number; limit?: number } = {}) {
    return apiRequest<{ doctors: AdminDoctor[]; pagination: PaginationMeta }>(
      `/api/admin/doctors${toQuery(params)}`,
    );
  },

  createDoctor(payload: {
    email: string;
    fullName: string;
    specialty: string;
    qualifications: string;
    licenseNumber: string;
    experienceYears: number;
    consultationFeeInr: number;
    languages?: string[];
    bio?: string;
    isVerified?: boolean;
    inviteExpiresHours?: number;
  }) {
    return apiRequest<{ doctor: AdminDoctor; expiresAt: string; inviteToken?: string }>(
      '/api/admin/doctors',
      {
        method: 'POST',
        body: payload,
      },
    );
  },

  verifyDoctor(doctorId: string, isVerified: boolean) {
    return apiRequest<{ doctorId: string; isVerified: boolean }>(
      `/api/admin/doctors/${doctorId}/verify`,
      {
        method: 'PATCH',
        body: { isVerified },
      },
    );
  },

  setDoctorStatus(
    doctorId: string,
    isActive: boolean,
    currentPassword?: string,
    totpCode?: string,
  ) {
    const body: Record<string, unknown> = { isActive };
    if (currentPassword !== undefined && currentPassword !== '') body.currentPassword = currentPassword;
    if (totpCode !== undefined && totpCode !== '') body.totpCode = totpCode;
    return apiRequest<{ doctorId: string; isActive: boolean }>(
      `/api/admin/doctors/${doctorId}/status`,
      {
        method: 'PATCH',
        body,
      },
    );
  },

  resetDoctorMfa(doctorId: string, currentPassword: string, totpCode?: string) {
    return apiRequest<{ doctorId: string; reset: boolean }>(
      `/api/admin/doctors/${doctorId}/mfa-reset`,
      {
        method: 'POST',
        body: totpCode ? { currentPassword, totpCode } : { currentPassword },
      },
    );
  },

  listDataRequests(params: {
    status?: string;
    requestType?: DataRequestType;
    page?: number;
    limit?: number;
  } = {}) {
    return apiRequest<{ requests: AdminDataRequest[]; pagination: PaginationMeta }>(
      `/api/admin/data-requests${toQuery(params)}`,
    );
  },

  reviewDataRequest(
    requestId: string,
    payload: {
      status: 'completed' | 'rejected';
      adminNotes?: string;
      currentPassword?: string;
      totpCode?: string;
    },
  ) {
    return apiRequest<{ id: string; status: string; erasureAfter: string | null }>(
      `/api/admin/data-requests/${requestId}`,
      {
        method: 'PATCH',
        body: payload,
      },
    );
  },

  listAppointments(params: {
    status?: string;
    doctorId?: string;
    patientId?: string;
    date?: string;
    page?: number;
    limit?: number;
  } = {}) {
    return apiRequest<{ appointments: Appointment[]; pagination: PaginationMeta }>(
      `/api/admin/appointments${toQuery(params)}`,
    );
  },

  listAuditLogs(params: {
    action?: string;
    actorRole?: string;
    page?: number;
    limit?: number;
  } = {}) {
    return apiRequest<{ logs: AuditLogEntry[]; pagination: PaginationMeta }>(
      `/api/admin/audit-logs${toQuery(params)}`,
    );
  },

  getAnalytics(days = 30) {
    return apiRequest<{ analytics: AdminAnalytics }>(`/api/admin/analytics${toQuery({ days })}`);
  },

  getSystemHealth() {
    return apiRequest<{ system: SystemHealthSnapshot }>('/api/admin/system-health');
  },
};

export const demoApi = {
  login(role: 'patient' | 'doctor' | 'admin') {
    return apiRequest<{ accessToken: string; user: AuthResult['user']; demo: true }>('/api/demo/login', {
      method: 'POST',
      body: { role },
      skipAuth: true,
      skipAutoRefresh: true,
    });
  },
};

export const healthApi = {
  status() {
    return apiRequest<HealthRuntimeStatus>('/api/health', {
      skipAuth: true,
      skipAutoRefresh: true,
    });
  },
};

export const videoApi = {
  join(appointmentId: string) {
    return apiRequest<VideoJoinResponse>(`/api/appointments/${appointmentId}/video/join`, {
      method: 'POST',
    });
  },

  status(appointmentId: string) {
    return apiRequest<VideoRoomStatus>(`/api/appointments/${appointmentId}/video/status`);
  },

  leave(appointmentId: string) {
    return apiRequest<{ ok: boolean }>(`/api/appointments/${appointmentId}/video/leave`, {
      method: 'POST',
    });
  },

  heartbeat(appointmentId: string) {
    return apiRequest<{ ok: boolean; doctorPresent: boolean; patientPresent: boolean }>(
      `/api/appointments/${appointmentId}/video/heartbeat`,
      { method: 'POST' },
    );
  },
};
