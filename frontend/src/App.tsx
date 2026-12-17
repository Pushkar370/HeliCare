import { lazy, Suspense } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './app/AuthContext';
import { RequireAuth, RequireRole } from './app/RouteGuards';
import { ToastProvider } from './components/ui';
import { StatusErrorPage } from './pages/StatusErrorPage';

const LandingPage = lazy(() => import('./pages/LandingPage'));
const DesignSystemPage = lazy(() =>
  import('./pages/DesignSystemPage').then((m) => ({ default: m.DesignSystemPage })),
);
const LoginPage = lazy(() =>
  import('./features/auth/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('./features/auth/RegisterPage').then((m) => ({ default: m.RegisterPage })),
);
const VerifyEmailPage = lazy(() =>
  import('./features/auth/VerifyEmailPage').then((m) => ({ default: m.VerifyEmailPage })),
);
const ForgotPasswordPage = lazy(() =>
  import('./features/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })),
);
const ResetPasswordPage = lazy(() =>
  import('./features/auth/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })),
);
const AcceptInvitePage = lazy(() =>
  import('./features/auth/AcceptInvitePage').then((m) => ({ default: m.AcceptInvitePage })),
);
const ForcePasswordChangePage = lazy(() =>
  import('./features/auth/ForcePasswordChangePage').then((m) => ({ default: m.ForcePasswordChangePage })),
);
const PatientShell = lazy(() =>
  import('./features/patient/PatientShell').then((m) => ({ default: m.PatientShell })),
);
const PatientOverviewPage = lazy(() =>
  import('./features/patient/PatientOverviewPage').then((m) => ({ default: m.PatientOverviewPage })),
);
const FindDoctorPage = lazy(() =>
  import('./features/patient/FindDoctorPage').then((m) => ({ default: m.FindDoctorPage })),
);
const DoctorBookingPage = lazy(() =>
  import('./features/patient/DoctorBookingPage').then((m) => ({ default: m.DoctorBookingPage })),
);
const AppointmentsListPage = lazy(() =>
  import('./features/patient/AppointmentsListPage').then((m) => ({ default: m.AppointmentsListPage })),
);
const AppointmentDetailPage = lazy(() =>
  import('./features/patient/AppointmentDetailPage').then((m) => ({ default: m.AppointmentDetailPage })),
);
const PrescriptionsPage = lazy(() =>
  import('./features/patient/PrescriptionsPage').then((m) => ({ default: m.PrescriptionsPage })),
);
const PrescriptionDetailPage = lazy(() =>
  import('./features/patient/PrescriptionDetailPage').then((m) => ({ default: m.PrescriptionDetailPage })),
);
const MedicalRecordsPage = lazy(() =>
  import('./features/patient/MedicalRecordsPage').then((m) => ({ default: m.MedicalRecordsPage })),
);
const PatientPrivacyPage = lazy(() =>
  import('./features/patient/PatientPrivacyPage').then((m) => ({ default: m.PatientPrivacyPage })),
);
const PatientProfilePage = lazy(() =>
  import('./features/patient/PatientProfilePage').then((m) => ({ default: m.PatientProfilePage })),
);
const NotificationsPage = lazy(() =>
  import('./features/patient/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
);
const DoctorShell = lazy(() =>
  import('./features/doctor/DoctorShell').then((m) => ({ default: m.DoctorShell })),
);
const DoctorSchedulePage = lazy(() =>
  import('./features/doctor/DoctorSchedulePage').then((m) => ({ default: m.DoctorSchedulePage })),
);
const DoctorAppointmentWorkbenchPage = lazy(() =>
  import('./features/doctor/DoctorAppointmentWorkbenchPage').then((m) => ({ default: m.DoctorAppointmentWorkbenchPage })),
);
const DoctorAvailabilityPage = lazy(() =>
  import('./features/doctor/DoctorAvailabilityPage').then((m) => ({ default: m.DoctorAvailabilityPage })),
);
const DoctorPrescriptionsPage = lazy(() =>
  import('./features/doctor/DoctorPrescriptionsPage').then((m) => ({ default: m.DoctorPrescriptionsPage })),
);
const DoctorPrescriptionPrintPage = lazy(() =>
  import('./features/doctor/DoctorPrescriptionPrintPage').then((m) => ({ default: m.DoctorPrescriptionPrintPage })),
);
const DoctorProfilePage = lazy(() =>
  import('./features/doctor/DoctorProfilePage').then((m) => ({ default: m.DoctorProfilePage })),
);
const DoctorNotificationsPage = lazy(() =>
  import('./features/doctor/DoctorNotificationsPage').then((m) => ({ default: m.DoctorNotificationsPage })),
);
const AdminShell = lazy(() =>
  import('./features/admin/AdminShell').then((m) => ({ default: m.AdminShell })),
);
const AdminDoctorsPage = lazy(() =>
  import('./features/admin/AdminDoctorsPage').then((m) => ({ default: m.AdminDoctorsPage })),
);
const AdminAppointmentsPage = lazy(() =>
  import('./features/admin/AdminAppointmentsPage').then((m) => ({ default: m.AdminAppointmentsPage })),
);
const AdminAuditLogsPage = lazy(() =>
  import('./features/admin/AdminAuditLogsPage').then((m) => ({ default: m.AdminAuditLogsPage })),
);
const AdminPrivacyPage = lazy(() =>
  import('./features/admin/AdminPrivacyPage').then((m) => ({ default: m.AdminPrivacyPage })),
);
const AdminSecurityPage = lazy(() =>
  import('./features/admin/AdminSecurityPage').then((m) => ({ default: m.AdminSecurityPage })),
);
const AdminNotificationsPage = lazy(() =>
  import('./features/admin/AdminNotificationsPage').then((m) => ({ default: m.AdminNotificationsPage })),
);
const PatientVideoCallPage = lazy(() =>
  import('./features/video/PatientVideoCallPage').then((m) => ({ default: m.PatientVideoCallPage })),
);
const DoctorVideoCallPage = lazy(() =>
  import('./features/video/DoctorVideoCallPage').then((m) => ({ default: m.DoctorVideoCallPage })),
);
const AdminAnalyticsPage = lazy(() =>
  import('./features/admin/AdminAnalyticsPage').then((m) => ({ default: m.AdminAnalyticsPage })),
);
const AdminSystemHealthPage = lazy(() =>
  import('./features/admin/AdminSystemHealthPage').then((m) => ({ default: m.AdminSystemHealthPage })),
);
const PrivacyPolicyPage = lazy(() =>
  import('./features/legal/LegalPages').then((m) => ({ default: m.PrivacyPolicyPage })),
);
const TermsOfUsePage = lazy(() =>
  import('./features/legal/LegalPages').then((m) => ({ default: m.TermsOfUsePage })),
);
const TelehealthConsentPage = lazy(() =>
  import('./features/legal/LegalPages').then((m) => ({ default: m.TelehealthConsentPage })),
);

const RouteFallback = (
  <div className="min-h-screen bg-canvas" aria-busy="true" aria-label="Loading view" />
);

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
            <Suspense fallback={RouteFallback}>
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
                <Route path="system" element={<AdminSystemHealthPage />} />
                <Route path="notifications" element={<AdminNotificationsPage />} />
              </Route>

              {/* Friendly 404 */}
              <Route path="*" element={<StatusErrorPage status={404} />} />
              </Routes>
            </Suspense>
          </AuthProvider>
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}

export default App;
