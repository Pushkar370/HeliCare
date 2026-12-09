import { NextFunction, Request, Response } from 'express';
import { Pool } from 'pg';

export function createHealthController(pool: Pool) {
  return {
    async check(_req: Request, res: Response, next: NextFunction) {
      try {
        await pool.query('SELECT 1');
        res.status(200).json({
          status: 'ok',
          database: 'connected',
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        next(err);
      }
    },
  };
}
