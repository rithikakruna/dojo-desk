import Link from "next/link";
import { requireMaster } from "@/lib/session";
import { getDb } from "@/lib/db";
import { toAppError } from "@/lib/errors";
import { REPORTS, cellValue, runReport, type Report } from "@/lib/services/reports";
import { filtersFrom } from "@/lib/services/report-filters";
import { Card, EmptyState, Input, Notice, PageHeader, Select, cx } from "@/components/ui";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export const metadata = { title: "Reports" };

export default async function Reports({ searchParams }: PageProps<"/reports">) {
  await requireMaster();
  const sp = await searchParams;
  const def = REPORTS.find((r) => r.key === sp.key) ?? REPORTS[0];
  const f = filtersFrom((k) => sp[k]);
  const db = await getDb();
  const [students, cats] = await Promise.all([
    db.query<{ id: string; name: string }>("select id, name from students order by name"),
    db.query<{ id: string; name: string }>("select id, name from fee_categories order by name"),
  ]);
  let report: Report | null = null;
  let error: string | null = null;
  try {
    report = await runReport(def.key, f);
  } catch (e) {
    error = toAppError(e).message;
  }
  const qs = new URLSearchParams(Object.entries({ key: def.key, from: f.from, to: f.to, student: f.student ?? "", category: f.category ?? "" }).filter(([, v]) => v));
  const uses = new Set(def.uses);

  return (
    <>
      <PageHeader title="Reports" description="Figures straight from saved records. Export matches what you see." />
      <div className="grid gap-5 lg:grid-cols-4">
        <nav className="flex gap-1 overflow-x-auto lg:flex-col" aria-label="Reports">
          {REPORTS.map((r) => (
            <Link key={r.key} href={`/reports?key=${r.key}&from=${f.from}&to=${f.to}`} aria-current={r.key === def.key ? "page" : undefined}
              className={cx("shrink-0 rounded-lg px-3 py-2 text-sm", r.key === def.key ? "bg-gold-soft font-medium text-gold-strong" : "text-muted hover:bg-surface-2 hover:text-ink")}>
              {r.label}
            </Link>
          ))}
        </nav>
        <div className="space-y-4 lg:col-span-3">
          <form className="grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-end">
            <input type="hidden" name="key" value={def.key} />
            {(uses.has("from") || uses.has("to")) && <>
              <label className="text-xs text-muted">From<Input type="date" name="from" defaultValue={f.from} className="mt-1" /></label>
              <label className="text-xs text-muted">To<Input type="date" name="to" defaultValue={f.to} className="mt-1" /></label>
            </>}
            {uses.has("student") && <Select name="student" defaultValue={f.student ?? ""} aria-label="Student" className="md:w-48"><option value="">All students</option>{students.rows.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>}
            {uses.has("category") && <Select name="category" defaultValue={f.category ?? ""} aria-label="Fee category" className="md:w-44"><option value="">All fee types</option>{cats.rows.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}
            {def.uses.length > 0 && <button className="min-h-10 rounded-lg border border-line-strong bg-elevated px-4 text-sm">Apply</button>}
            <div className="col-span-2 flex gap-2 md:ml-auto">
              <a href={`/api/reports/export?${qs}&format=csv`} className="inline-flex min-h-10 items-center rounded-lg border border-line px-3 text-sm text-muted hover:text-ink">Export CSV</a>
              <a href={`/api/reports/export?${qs}&format=pdf`} className="inline-flex min-h-10 items-center rounded-lg border border-line px-3 text-sm text-muted hover:text-ink">Export PDF</a>
            </div>
          </form>
          {error ? <Notice tone="danger">{error}</Notice> : report && (
            <Card title={report.title} pad={false}>
              {report.rows.length === 0 ? <div className="p-4"><EmptyState title="No data for these filters" /></div> : (
                <table className="dd-table">
                  <thead><tr>{report.columns.map((c) => <th key={c.key} className={c.money ? "r" : undefined}>{c.label}</th>)}</tr></thead>
                  <tbody>
                    {report.rows.map((row, i) => (
                      <tr key={i}>{report!.columns.map((c, j) => <td key={c.key} data-label={j === 0 ? "" : c.label} className={cx(c.money && "r num")}>{cellValue(c, row[c.key]) || "—"}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              )}
              {report.totals && report.rows.length > 0 && (
                <div className="flex flex-wrap gap-4 border-t border-line px-4 py-2.5 text-sm">
                  {Object.entries(report.totals).map(([k, v]) => {
                    const col = report!.columns.find((c) => c.key === k);
                    return <span key={k} className="text-muted">{col?.label ?? (k === "count" ? "Count" : k)}: <span className="num text-ink">{col ? cellValue(col, v) : v}</span></span>;
                  })}
                </div>
              )}
              {report.note && <p className="border-t border-line px-4 py-2 text-xs text-faint">{report.note}</p>}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
