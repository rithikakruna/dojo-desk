import { currentMaster } from "@/lib/session";
import { REPORTS, runReport, toCsv, toPdf } from "@/lib/services/reports";
import { filtersFrom } from "@/lib/services/report-filters";
import { getSettings } from "@/lib/services/settings";
import { audit } from "@/lib/audit";
import { getDb } from "@/lib/db";

export async function GET(req: Request) {
  const me = await currentMaster();
  if (!me) return new Response("Sign in required", { status: 401 });
  const sp = new URL(req.url).searchParams;
  const key = sp.get("key") ?? "";
  if (!REPORTS.some((r) => r.key === key)) return new Response("Unknown report", { status: 404 });
  const f = filtersFrom((k) => sp.get(k));
  try {
    const r = await runReport(key, f);
    const db = await getDb();
    await audit(db, me.id, "report.export", "reports", null, undefined, { key, format: sp.get("format"), ...f });
    const name = `${key}-${f.from}-to-${f.to}`;
    if (sp.get("format") === "pdf") {
      const pdf = await toPdf(r, (await getSettings()).display_name, f);
      return new Response(new Uint8Array(pdf), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${name}.pdf"`, "cache-control": "no-store" } });
    }
    return new Response(toCsv(r), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}.csv"`, "cache-control": "no-store" } });
  } catch (e) {
    return new Response((e as Error).message, { status: 400 });
  }
}
