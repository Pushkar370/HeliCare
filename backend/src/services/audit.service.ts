import { Queryable } from '../db/pool.js';

export interface AuditEventInput {
  actorId: string | null;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}

export async function recordAuditLog(db: Queryable, event: AuditEventInput): Promise<void> {
  await db.query(
    `INSERT INTO audit_logs (actor_id, actor_role, action, resource_type, resource_id, ip_address, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      event.actorId,
      event.actorRole,
      event.action,
      event.resourceType,
      event.resourceId ?? null,
      event.ipAddress ?? null,
      JSON.stringify(event.metadata ?? {}),
    ],
  );
}
