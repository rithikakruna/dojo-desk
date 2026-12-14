import Link from "next/link";
import { requireMaster } from "@/lib/session";
import { getDb } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { EmptyState, PageHeader, Select } from "@/components/ui";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export const metadata = { title: "Audit history" };

export default async function AuditPage({ searchParams }: PageProps<"/settings/audit">) {
  await requireMaster();
  const sp = await searchParams;
  const table = typeof sp.table === "string" ? sp.table : "";
  const page = Math.max(1, Number(sp.page) || 1);
  const db = await getDb();
  const tables = (await db.query<{ table_name: string }>("select distinct table_name from audit_logs order by 1")).rows.map((r) => r.table_name);
  const rows = (await db.query<{ id: string; created_at: string; action: string; table_name: string; row_id: string | null; actor: string | null; before: unknown; after: unknown }>(
    `select a.id, a.created_at, a.action, a.table_name, a.row_id, coalesce(m.name, case when a.actor_id is null then 'System' end) actor, a.before, a.after
     from audit_logs a left join master_profiles m on m.id = a.actor_id
     where ($1 = '' or a.table_name = $1) order by a.created_at desc limit 51 offset $2`,
    [table, (page - 1) * 50],
  )).rows;
  return (
    <>
      <PageHeader title="Audit history" description="Every change, with who made it and when. Entries cannot be edited or deleted." back={{ href: "/settings", label: "Settings" }} />
      <form className="mb-4 flex gap-2">
        <Select name="table" defaultValue={table} className="max-w-60">
          <option value="">All records</option>
          {tables.map((t) => <option key={t}>{t}</option>)}
        </Select>
        <button className="rounded-lg border border-line-strong px-4 text-sm">Filter</button>
      </form>
      {rows.length === 0 ? <EmptyState title="Nothing recorded yet" /> : (
        <div className="space-y-2">
          {rows.slice(0, 50).map((r) => (
            <details key={r.id} className="rounded-lg border border-line bg-surface px-4 py-2.5 text-sm">
              <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium">{r.action}</span>
                <span className="text-xs text-faint">{r.table_name}</span>
                <span className="ml-auto text-xs text-muted">{r.actor ?? "—"} · {fmtDateTime(r.created_at)}</span>
              </summary>
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                <pre className="overflow-x-auto rounded bg-surface-2 p-2 text-xs text-muted">{r.before ? JSON.stringify(r.before, null, 1) : "—"}</pre>
                <pre className="overflow-x-auto rounded bg-surface-2 p-2 text-xs text-ink">{r.after ? JSON.stringify(r.after, null, 1) : "—"}</pre>
              </div>
            </details>
          ))}
        </div>
      )}
      <div className="mt-4 flex gap-3 text-sm">
        {page > 1 && <Link className="text-gold" href={`?table=${table}&page=${page - 1}`}>← Newer</Link>}
        {rows.length > 50 && <Link className="text-gold" href={`?table=${table}&page=${page + 1}`}>Older →</Link>}
      </div>
    </>
  );
}
