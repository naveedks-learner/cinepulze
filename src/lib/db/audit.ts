export type AuditEntry = { actor: string; action: string; entity: string; entityId: string; summary: string };

export function auditStatement(db: D1Database, e: AuditEntry): D1PreparedStatement {
  return db
    .prepare('INSERT INTO audit_log (id, actor_email, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), e.actor, e.action, e.entity, e.entityId, e.summary.slice(0, 1000), new Date().toISOString());
}

export async function writeAudit(db: D1Database, e: AuditEntry): Promise<void> {
  await auditStatement(db, e).run();
}
