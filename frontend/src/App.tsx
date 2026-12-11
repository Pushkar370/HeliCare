import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './app/AuthContext';
import { RequireRole } from './app/RouteGuards';
import { ToastProvider } from './components/ui';
import { ForgotPasswordPage } from './features/auth/ForgotPasswordPage';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { ResetPasswordPage } from './features/auth/ResetPasswordPage';
import { VerifyEmailPage } from './features/auth/VerifyEmailPage';
import { AppointmentDetailPage } from './features/patient/AppointmentDetailPage';
import { AppointmentsListPage } from './features/patient/AppointmentsListPage';
import { DoctorBookingPage } from './features/patient/DoctorBookingPage';
import { FindDoctorPage } from './features/patient/FindDoctorPage';
import { MedicalRecordsPage } from './features/patient/MedicalRecordsPage';
import { NotificationsPage } from './features/patient/NotificationsPage';
import { PatientOverviewPage } from './features/patient/PatientOverviewPage';
import { PatientProfilePage } from './features/patient/PatientProfilePage';
import { PatientShell } from './features/patient/PatientShell';
import { PrescriptionDetailPage } from './features/patient/PrescriptionDetailPage';
import { PrescriptionsPage } from './features/patient/PrescriptionsPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { DesignSystemPage } from './pages/DesignSystemPage';
import { DoctorDashboardPage } from './pages/DoctorDashboardPage';
import { LandingPage } from './pages/LandingPage';
import { StatusErrorPage } from './pages/StatusErrorPage';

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
              <Route path="/" element={<LandingPage />} />
              <Route path="/design-system" element={<DesignSystemPage />} />

              {/* Authentication & Recovery */}
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />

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
                <Route path="prescriptions" element={<PrescriptionsPage />} />
                <Route path="prescriptions/:id" element={<PrescriptionDetailPage />} />
                <Route path="records" element={<MedicalRecordsPage />} />
                <Route path="profile" element={<PatientProfilePage />} />
                <Route path="notifications" element={<NotificationsPage />} />
              </Route>

              {/* Phase 4B Role Portals (Phase 1 wireframes until Phase 4B) */}
              <Route path="/doctor" element={<DoctorDashboardPage />} />
              <Route path="/admin" element={<AdminDashboardPage />} />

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
