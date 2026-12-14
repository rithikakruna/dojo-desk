import type { Q } from "./db";

/** Append-only audit entry (AT03). actor = master_profiles.id, or null for the system. */
export async function audit(q: Q, actor: string | null, action: string, table: string, rowId: string | null, before?: unknown, after?: unknown) {
  await q.query("insert into audit_logs(actor_id, action, table_name, row_id, before, after) values ($1,$2,$3,$4,$5,$6)", [
    actor,
    action,
    table,
    rowId,
    before === undefined ? null : JSON.stringify(before),
    after === undefined ? null : JSON.stringify(after),
  ]);
}
