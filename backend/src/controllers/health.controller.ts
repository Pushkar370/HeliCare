import { Request, Response } from 'express';
import { Pool } from 'pg';
import { AppEnv } from '../config/env.js';
import { ReminderScheduler } from '../jobs/reminders.js';

export function createHealthController(
  pool: Pool,
  reminderScheduler?: ReminderScheduler,
  runtimeInfo?: { environment: AppEnv['APP_ENV']; videoSimulated: boolean },
) {
  return {
    liveness(_req: Request, res: Response) {
      res.status(200).json({
        status: 'ok',
        service: 'helicare-api',
        environment: runtimeInfo?.environment ?? 'local',
        demo: runtimeInfo?.environment === 'demo',
        videoSimulated: runtimeInfo?.videoSimulated ?? false,
        timestamp: new Date().toISOString(),
      });
    },

    async readiness(_req: Request, res: Response) {
      let dbConnected = false;
      try {
        await pool.query('SELECT 1');
        dbConnected = true;
      } catch {
        dbConnected = false;
      }

      const jobsState = !reminderScheduler
        ? 'disabled'
        : reminderScheduler.isReady()
          ? 'ready'
          : 'not_ready';
      const isHealthy = dbConnected && jobsState !== 'not_ready';

      res.status(isHealthy ? 200 : 503).json({
        status: isHealthy ? 'ready' : 'not_ready',
        database: dbConnected ? 'connected' : 'disconnected',
        jobs: jobsState,
        timestamp: new Date().toISOString(),
      });
    },
  };
}
