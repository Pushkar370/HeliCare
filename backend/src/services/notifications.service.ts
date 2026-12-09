import { Pool } from 'pg';
import { Queryable } from '../db/pool.js';
import { ForbiddenError, NotFoundError } from '../lib/errors.js';
import { buildPaginationMeta, normalizePagination } from '../lib/pagination.js';

export interface CreateNotificationInput {
  userId: string;
  type: string;
  title: string;
  body: string;
  metadata?: Record<string, unknown>;
}

export async function insertNotification(
  db: Queryable,
  input: CreateNotificationInput,
): Promise<string> {
  const res = await db.query<{ id: string }>(
    `INSERT INTO notifications (user_id, type, title, body, metadata)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     RETURNING id`,
    [
      input.userId,
      input.type,
      input.title,
      input.body,
      JSON.stringify(input.metadata ?? {}),
    ],
  );
  return res.rows[0].id;
}

export function createNotificationsService(pool: Pool) {
  return {
    async listForUser(
      userId: string,
      options: { page?: number; limit?: number; unreadOnly?: boolean },
    ) {
      const { page, limit, offset } = normalizePagination(options.page, options.limit);
      const conditions = ['user_id = $1'];
      const values: unknown[] = [userId];

      if (options.unreadOnly) {
        conditions.push('read_at IS NULL');
      }

      const where = conditions.join(' AND ');
      const countRes = await pool.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM notifications WHERE ${where}`,
        values,
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const listRes = await pool.query<{
        id: string;
        type: string;
        title: string;
        body: string;
        metadata: Record<string, unknown>;
        read_at: Date | null;
        created_at: Date;
      }>(
        `SELECT id, type, title, body, metadata, read_at, created_at
         FROM notifications
         WHERE ${where}
         ORDER BY created_at DESC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, limit, offset],
      );

      return {
        notifications: listRes.rows.map((r) => ({
          id: r.id,
          type: r.type,
          title: r.title,
          body: r.body,
          metadata: r.metadata,
          readAt: r.read_at ? r.read_at.toISOString() : null,
          createdAt: r.created_at.toISOString(),
        })),
        pagination: buildPaginationMeta(page, limit, total),
      };
    },

    async getUnreadCount(userId: string) {
      const res = await pool.query<{ count: string }>(
        `SELECT count(*)::text AS count
         FROM notifications
         WHERE user_id = $1 AND read_at IS NULL`,
        [userId],
      );
      return { unreadCount: Number(res.rows[0]?.count ?? 0) };
    },

    async markRead(userId: string, notificationId: string) {
      const existing = await pool.query<{ id: string; user_id: string }>(
        'SELECT id, user_id FROM notifications WHERE id = $1',
        [notificationId],
      );
      if (!existing.rows[0]) {
        throw new NotFoundError('Notification not found');
      }
      if (existing.rows[0].user_id !== userId) {
        throw new ForbiddenError('Cannot modify another user’s notification');
      }

      const up = await pool.query<{
        id: string;
        type: string;
        title: string;
        body: string;
        read_at: Date;
      }>(
        `UPDATE notifications
         SET read_at = COALESCE(read_at, now())
         WHERE id = $1 AND user_id = $2
         RETURNING id, type, title, body, read_at`,
        [notificationId, userId],
      );
      const r = up.rows[0];
      return {
        id: r.id,
        type: r.type,
        title: r.title,
        body: r.body,
        readAt: r.read_at.toISOString(),
      };
    },

    async markAllRead(userId: string) {
      const up = await pool.query(
        `UPDATE notifications
         SET read_at = now()
         WHERE user_id = $1 AND read_at IS NULL`,
        [userId],
      );
      return { updatedCount: up.rowCount ?? 0 };
    },
  };
}
