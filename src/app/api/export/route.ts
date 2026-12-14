import ExcelJS from "exceljs";
import { currentMaster } from "@/lib/session";
import { getDb } from "@/lib/db";
import { audit } from "@/lib/audit";
import { istToday } from "@/lib/format";

// Full academy data export for the Master (R22). Sign-in secrets (app_auth) are never included.
const TABLES = [
  "students", "families", "family_memberships", "guardians", "guardian_student_links", "student_status_history", "student_batch_history",
  "student_fee_settings", "student_notes", "batches", "batch_schedules", "belt_levels", "attendance_sessions", "attendance_records",
  "grading_records", "calendar_events", "fee_categories", "invoices", "invoice_items", "payments", "payment_allocations", "payment_reversals",
  "receipts", "notifications", "notification_delivery_logs", "imported_invoices", "imported_payments", "job_runs", "audit_logs",
];

export async function GET() {
  const me = await currentMaster();
  if (!me) return new Response("Sign in required", { status: 401 });
  const db = await getDb();
  const wb = new ExcelJS.Workbook();
  for (const t of TABLES) {
    const rows = (await db.query<Record<string, unknown>>(`select * from ${t} order by created_at`)).rows;
    const ws = wb.addWorksheet(t.slice(0, 31));
    const cols = rows.length ? Object.keys(rows[0]) : [];
    ws.addRow(cols);
    for (const r of rows) ws.addRow(cols.map((c) => (r[c] !== null && typeof r[c] === "object" && !(r[c] instanceof Date) ? JSON.stringify(r[c]) : r[c])));
  }
  await audit(db, me.id, "data.export", "all", null);
  return new Response(new Uint8Array(await wb.xlsx.writeBuffer()), {
    headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="dojo-desk-export-${istToday()}.xlsx"`, "cache-control": "no-store" },
  });
}
