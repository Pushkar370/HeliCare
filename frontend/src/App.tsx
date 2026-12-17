import { lazy, Suspense } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './app/AuthContext';
import { RequireAuth, RequireRole } from './app/RouteGuards';
import { ToastProvider } from './components/ui';
import { AcceptInvitePage } from './features/auth/AcceptInvitePage';
import { ForcePasswordChangePage } from './features/auth/ForcePasswordChangePage';
import { ForgotPasswordPage } from './features/auth/ForgotPasswordPage';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { ResetPasswordPage } from './features/auth/ResetPasswordPage';
import { VerifyEmailPage } from './features/auth/VerifyEmailPage';
import { AdminAppointmentsPage } from './features/admin/AdminAppointmentsPage';
import { AdminAuditLogsPage } from './features/admin/AdminAuditLogsPage';
import { AdminAnalyticsPage } from './features/admin/AdminAnalyticsPage';
import { AdminDoctorsPage } from './features/admin/AdminDoctorsPage';
import { AdminNotificationsPage } from './features/admin/AdminNotificationsPage';
import { AdminPrivacyPage } from './features/admin/AdminPrivacyPage';
import { AdminSecurityPage } from './features/admin/AdminSecurityPage';
import { AdminShell } from './features/admin/AdminShell';
import { DoctorAppointmentWorkbenchPage } from './features/doctor/DoctorAppointmentWorkbenchPage';
import { DoctorAvailabilityPage } from './features/doctor/DoctorAvailabilityPage';
import { DoctorNotificationsPage } from './features/doctor/DoctorNotificationsPage';
import { DoctorPrescriptionPrintPage } from './features/doctor/DoctorPrescriptionPrintPage';
import { DoctorPrescriptionsPage } from './features/doctor/DoctorPrescriptionsPage';
import { DoctorProfilePage } from './features/doctor/DoctorProfilePage';
import { DoctorSchedulePage } from './features/doctor/DoctorSchedulePage';
import { DoctorShell } from './features/doctor/DoctorShell';
import { DoctorVideoCallPage } from './features/video/DoctorVideoCallPage';
import { PatientVideoCallPage } from './features/video/PatientVideoCallPage';
import { AppointmentDetailPage } from './features/patient/AppointmentDetailPage';
import { AppointmentsListPage } from './features/patient/AppointmentsListPage';
import { DoctorBookingPage } from './features/patient/DoctorBookingPage';
import { FindDoctorPage } from './features/patient/FindDoctorPage';
import { MedicalRecordsPage } from './features/patient/MedicalRecordsPage';
import { NotificationsPage } from './features/patient/NotificationsPage';
import { PatientOverviewPage } from './features/patient/PatientOverviewPage';
import { PatientPrivacyPage } from './features/patient/PatientPrivacyPage';
import { PatientProfilePage } from './features/patient/PatientProfilePage';
import { PatientShell } from './features/patient/PatientShell';
import { PrescriptionDetailPage } from './features/patient/PrescriptionDetailPage';
import { PrescriptionsPage } from './features/patient/PrescriptionsPage';
import {
  PrivacyPolicyPage,
  TelehealthConsentPage,
  TermsOfUsePage,
} from './features/legal/LegalPages';
import { DesignSystemPage } from './pages/DesignSystemPage';
import { StatusErrorPage } from './pages/StatusErrorPage';

const LandingPage = lazy(() => import('./pages/LandingPage'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        if (error && typeof error === 'object' && 'status' in error) {
          const status = (error as { status: number }).status;
          if ([400, 401, 403, 404, 409, 429].includes(status)) {
            return false;
          }
        }
        return failureCount < 1;
      },
      staleTime: 20_000,
      refetchOnWindowFocus: false,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <BrowserRouter>
          <AuthProvider>
            <Routes>
              {/* Public & Showcase */}
              <Route
                path="/"
                element={
                  <Suspense
                    fallback={
                      <div className="min-h-screen bg-canvas" aria-busy="true" aria-label="Loading Heli Care" />
                    }
                  >
                    <LandingPage />
                  </Suspense>
                }
              />
              <Route path="/design-system" element={<DesignSystemPage />} />
              <Route path="/legal/privacy" element={<PrivacyPolicyPage />} />
              <Route path="/legal/terms" element={<TermsOfUsePage />} />
              <Route path="/legal/telehealth-consent" element={<TelehealthConsentPage />} />

              {/* Authentication & Recovery */}
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/accept-invite" element={<AcceptInvitePage />} />
              <Route
                path="/change-password"
                element={
                  <RequireAuth>
                    <ForcePasswordChangePage />
                  </RequireAuth>
                }
              />

              {/* Patient Portal (Real API + Role Guard) */}
              <Route
                path="/patient"
                element={
                  <RequireRole allowedRoles={['patient']}>
                    <PatientShell />
                  </RequireRole>
                }
              >
                <Route index element={<PatientOverviewPage />} />
                <Route path="doctors" element={<FindDoctorPage />} />
                <Route path="doctors/:doctorId" element={<DoctorBookingPage />} />
                <Route path="appointments" element={<AppointmentsListPage />} />
                <Route path="appointments/:id" element={<AppointmentDetailPage />} />
                <Route path="appointments/:id/call" element={<PatientVideoCallPage />} />
                <Route path="prescriptions" element={<PrescriptionsPage />} />
                <Route path="prescriptions/:id" element={<PrescriptionDetailPage />} />
                <Route path="records" element={<MedicalRecordsPage />} />
                <Route path="privacy" element={<PatientPrivacyPage />} />
                <Route path="profile" element={<PatientProfilePage />} />
                <Route path="notifications" element={<NotificationsPage />} />
              </Route>

              {/* Doctor Portal (Real API + Role Guard) */}
              <Route
                path="/doctor"
                element={
                  <RequireRole allowedRoles={['doctor']}>
                    <DoctorShell />
                  </RequireRole>
                }
              >
                <Route index element={<DoctorSchedulePage />} />
                <Route path="appointments/:id" element={<DoctorAppointmentWorkbenchPage />} />
                <Route path="appointments/:id/call" element={<DoctorVideoCallPage />} />
                <Route path="availability" element={<DoctorAvailabilityPage />} />
                <Route path="prescriptions" element={<DoctorPrescriptionsPage />} />
                <Route path="prescriptions/:id" element={<DoctorPrescriptionPrintPage />} />
                <Route path="profile" element={<DoctorProfilePage />} />
                <Route path="notifications" element={<DoctorNotificationsPage />} />
              </Route>

              {/* Admin Portal (Real API + Role Guard) */}
              <Route
                path="/admin"
                element={
                  <RequireRole allowedRoles={['admin']}>
                    <AdminShell />
                  </RequireRole>
                }
              >
                <Route index element={<AdminAnalyticsPage />} />
                <Route path="doctors" element={<AdminDoctorsPage />} />
                <Route path="appointments" element={<AdminAppointmentsPage />} />
                <Route path="audit" element={<AdminAuditLogsPage />} />
                <Route path="privacy" element={<AdminPrivacyPage />} />
                <Route path="security" element={<AdminSecurityPage />} />
                <Route path="notifications" element={<AdminNotificationsPage />} />
              </Route>

              {/* Friendly 404 */}
              <Route path="*" element={<StatusErrorPage status={404} />} />
            </Routes>
          </AuthProvider>
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}

export default App;
