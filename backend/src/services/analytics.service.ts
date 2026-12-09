import { Pool } from 'pg';

export function createAnalyticsService(pool: Pool) {
  return {
    /**
     * Aggregate-only clinic telemetry for Admins.
     * Never returns individual patient names, IDs, emails, or clinical data.
     */
    async getAdminAnalytics(days = 30) {
      const [statusRes, perDayRes, doctorsRes, patientsRes] = await Promise.all([
        pool.query<{ status: string; count: string }>(
          `SELECT status, count(*)::text AS count
           FROM appointments
           WHERE created_at >= now() - ($1 || ' days')::interval
           GROUP BY status
           ORDER BY status ASC`,
          [days],
        ),
        pool.query<{ date: string; count: string }>(
          `SELECT to_char(slot_start AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS date,
                  count(*)::text AS count
           FROM appointments
           WHERE slot_start >= now() - ($1 || ' days')::interval
           GROUP BY 1
           ORDER BY 1 ASC`,
          [days],
        ),
        pool.query<{ active_count: string; verified_count: string }>(
          `SELECT count(*) FILTER (WHERE u.is_active = true)::text AS active_count,
                  count(*) FILTER (WHERE u.is_active = true AND d.is_verified = true)::text AS verified_count
           FROM doctor_profiles d
           JOIN users u ON u.id = d.user_id`,
        ),
        pool.query<{ new_patients: string }>(
          `SELECT count(*)::text AS new_patients
           FROM users
           WHERE role = 'patient' AND created_at >= now() - ($1 || ' days')::interval`,
          [days],
        ),
      ]);

      const byStatus = statusRes.rows.map((r) => ({
        status: r.status,
        count: Number(r.count),
      }));
      const countOf = (s: string) => byStatus.find((x) => x.status === s)?.count ?? 0;
      const totalAppointments = byStatus.reduce((acc, x) => acc + x.count, 0);
      const completedCount = countOf('completed');
      const cancelledCount = countOf('cancelled');
      const noShowCount = countOf('no_show');
      const finishedDenominator = completedCount + noShowCount;
      const noShowRatePct =
        finishedDenominator > 0
          ? Math.round((noShowCount / finishedDenominator) * 1000) / 10
          : 0;

      return {
        windowDays: days,
        summary: {
          totalAppointments,
          completedCount,
          cancelledCount,
          noShowCount,
          noShowRatePct,
          activeDoctorsCount: Number(doctorsRes.rows[0]?.active_count ?? 0),
          verifiedDoctorsCount: Number(doctorsRes.rows[0]?.verified_count ?? 0),
          newPatientsCount: Number(patientsRes.rows[0]?.new_patients ?? 0),
        },
        appointmentsByStatus: byStatus,
        appointmentsPerDay: perDayRes.rows.map((r) => ({
          date: r.date,
          count: Number(r.count),
        })),
      };
    },
  };
}
