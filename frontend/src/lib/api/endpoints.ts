import { apiRequest } from './client';
import {
  Appointment,
  AppointmentMode,
  AuthResult,
  DoctorSlotsResponse,
  MedicalRecord,
  MedicalReport,
  MeResponse,
  NotificationItem,
  PaginationMeta,
  PatientProfile,
  Prescription,
  PublicDoctor,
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
