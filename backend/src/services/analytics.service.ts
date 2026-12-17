import { Pool } from 'pg';

export function createAnalyticsService(pool: Pool) {
  return {
    /**
     * Aggregate-only clinic telemetry for Admins.
     * Never returns individual patient names, IDs, emails, or clinical data.
     * Active doctors strictly means user is active AND medical license is verified.
     */
    async getAdminAnalytics(days = 30) {
      const [statusRes, perDayRes, doctorsRes, patientsRes, dateBoundsRes] = await Promise.all([
        pool.query<{ status: string; count: string }>(
          `SELECT status, count(*)::text AS count
           FROM appointments
           WHERE created_at >= now() - ($1 || ' days')::interval
           GROUP BY status
           ORDER BY status ASC`,
          [days],
        ),
        pool.query<{ date: string; status: string; count: string }>(
          `SELECT to_char(slot_start AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS date,
                  status,
                  count(*)::text AS count
           FROM appointments
           WHERE slot_start >= ((date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') - ($1::int - 1) * interval '1 day') AT TIME ZONE 'Asia/Kolkata')
           GROUP BY 1, 2
           ORDER BY 1 ASC, 2 ASC`,
          [days],
        ),
        pool.query<{ active_verified_count: string }>(
          `SELECT count(*) FILTER (WHERE u.is_active = true AND d.is_verified = true)::text AS active_verified_count
           FROM doctor_profiles d
           JOIN users u ON u.id = d.user_id`,
        ),
        pool.query<{ new_patients: string }>(
          `SELECT count(*)::text AS new_patients
           FROM users
           WHERE role = 'patient' AND created_at >= now() - ($1 || ' days')::interval`,
          [days],
        ),
        pool.query<{ day_str: string }>(
          `SELECT to_char(d::date, 'YYYY-MM-DD') AS day_str
           FROM generate_series(
             (now() AT TIME ZONE 'Asia/Kolkata')::date - ($1::int - 1),
             (now() AT TIME ZONE 'Asia/Kolkata')::date,
             interval '1 day'
           ) AS d
           ORDER BY 1 ASC`,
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

      type DayEntry = {
        date: string;
        count: number;
        byStatus: {
          booked: number;
          confirmed: number;
          in_progress: number;
          completed: number;
          cancelled: number;
          no_show: number;
        };
      };

      const makeEmptyDay = (date: string): DayEntry => ({
        date,
        count: 0,
        byStatus: {
          booked: 0,
          confirmed: 0,
          in_progress: 0,
          completed: 0,
          cancelled: 0,
          no_show: 0,
        },
      });

      const dayMap = new Map<string, DayEntry>();
      for (const d of dateBoundsRes.rows) {
        dayMap.set(d.day_str, makeEmptyDay(d.day_str));
      }

      for (const row of perDayRes.rows) {
        let entry = dayMap.get(row.date);
        if (!entry) {
          entry = makeEmptyDay(row.date);
          dayMap.set(row.date, entry);
        }
        const n = Number(row.count);
        entry.count += n;
        if (row.status in entry.byStatus) {
          entry.byStatus[row.status as keyof typeof entry.byStatus] += n;
        }
      }

      const activeDoctorsCount = Number(doctorsRes.rows[0]?.active_verified_count ?? 0);

      return {
        windowDays: days,
        summary: {
          totalAppointments,
          completedCount,
          cancelledCount,
          noShowCount,
          noShowRatePct,
          activeDoctorsCount,
          verifiedDoctorsCount: activeDoctorsCount,
          newPatientsCount: Number(patientsRes.rows[0]?.new_patients ?? 0),
        },
        appointmentsByStatus: byStatus,
        appointmentsPerDay: Array.from(dayMap.values()).sort((a, b) =>
          a.date.localeCompare(b.date),
        ),
      };
    },
  };
}
