import type { PoolClient } from 'pg';
import { withContext } from './db';
import type { AuthContext } from '@/types';

export type AuditEntry = {
  action: string;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  ip?: string | null;
};

export async function writeAudit(client: PoolClient, ctx: AuthContext, entry: AuditEntry) {
  await client.query(
    `insert into audit_logs (user_id, actor_role, action, entity_type, entity_id, metadata, ip)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
    [
      ctx.userId,
      ctx.role,
      entry.action,
      entry.entityType ?? null,
      entry.entityId ?? null,
      JSON.stringify(entry.metadata ?? {}),
      entry.ip ?? null,
    ],
  );
}

export async function audit(ctx: AuthContext, entry: AuditEntry) {
  await withContext(ctx, (client) => writeAudit(client, ctx, entry));
}
