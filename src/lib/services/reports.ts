// Reports and exports (R21, O28). Real records only; figures come straight from database queries (AT43).
import { getDb } from "../db";
import { AppError } from "../errors";
import { attendancePct, fmtDate, fmtMonth, rupees } from "../format";
import { mixed, newDoc, rs, toBuffer } from "../pdf";

export type Filters = { from: string; to: string; student?: string; category?: string };
type Col = { key: string; label: string; money?: boolean; date?: boolean; month?: boolean };
export type Report = { title: string; columns: Col[]; rows: Record<string, unknown>[]; totals?: Record<string, number>; note?: string };

export const REPORTS: { key: string; label: string; uses: (keyof Filters)[] }[] = [
  { key: "active", label: "All students", uses: [] },
  { key: "admissions", label: "New admissions by month", uses: ["from", "to"] },
  { key: "attendance", label: "Daily attendance", uses: ["from", "to", "student"] },
  { key: "monthly_attendance", label: "Monthly attendance (with %)", uses: ["from", "to", "student"] },
  { key: "collection", label: "Monthly fee collection", uses: ["from", "to", "category"] },
  { key: "payments", label: "Payment history (all methods)", uses: ["from", "to", "student"] },
  { key: "cash", label: "Cash collection", uses: ["from", "to", "student", "category"] },
  { key: "upi", label: "UPI collection", uses: ["from", "to", "student", "category"] },
  { key: "reversed", label: "Reversed payments", uses: ["from", "to", "student"] },
  { key: "unpaid", label: "Outstanding fees", uses: ["student", "category"] },
  { key: "overdue", label: "Overdue payments", uses: ["student"] },
  { key: "grading", label: "Grading history", uses: ["from", "to", "student"] },
];

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export async function runReport(key: string, f: Filters): Promise<Report> {
  if (!isDate(f.from) || !isDate(f.to) || f.from > f.to) throw new AppError("DATES", "Choose a valid date range.");
  const db = await getDb();
  const p = [f.from, f.to, f.student || null, null, f.category || null]; // $4 was the batch filter (batches removed); kept so the numbering stays
  const q = async (sql: string) => (await db.query<Record<string, unknown>>(sql, p)).rows;
  switch (key) {
    case "active": {
      const rows = await q(`select s.admission_no, s.name, s.status, s.admission_date,
          (select name from belt_levels where id = s.current_belt_id) belt
        from students s where s.status <> 'Inactive' and $4::uuid is null and $1::date is not null and $2::date is not null and $3::uuid is null and $5::uuid is null order by s.name`);
      return { title: "All students", columns: [{ key: "admission_no", label: "No." }, { key: "name", label: "Student" }, { key: "belt", label: "Belt" }, { key: "admission_date", label: "Joined", date: true }], rows, totals: { count: rows.length } };
    }
    case "admissions": {
      const rows = await q(`select to_char(date_trunc('month', s.admission_date), 'YYYY-MM-DD') as month, count(*)::int admissions
        from students s where s.status <> 'Inactive' and s.admission_date between $1 and $2 and $4::uuid is null and $3::uuid is null and $5::uuid is null group by 1 order by 1`);
      return { title: "New admissions by month", columns: [{ key: "month", label: "Month", month: true }, { key: "admissions", label: "New admissions" }], rows, totals: { admissions: rows.reduce((a, r) => a + Number(r.admissions), 0) } };
    }
    case "attendance": {
      const rows = await q(`select a.session_date, case when a.start_time = '00:00' then 'Whole day' else to_char(a.start_time,'HH24:MI') end start_time, a.state,
          count(*) filter (where r.status='Present')::int present, count(*) filter (where r.status='Late')::int late,
          count(*) filter (where r.status='Leave')::int leave, count(*) filter (where r.status='Absent')::int absent
        from attendance_sessions a left join attendance_records r on r.session_id = a.id and ($3::uuid is null or r.student_id = $3::uuid)
        where a.session_date between $1 and $2 and $4::uuid is null and $5::uuid is null
        group by a.id order by a.session_date desc, a.start_time`);
      return { title: "Daily attendance", columns: [{ key: "session_date", label: "Date", date: true }, { key: "start_time", label: "Session" }, { key: "state", label: "State" }, { key: "present", label: "Present" }, { key: "late", label: "Late" }, { key: "leave", label: "Leave" }, { key: "absent", label: "Absent" }], rows };
    }
    case "monthly_attendance": {
      const rows = await q(`select to_char(date_trunc('month', a.session_date),'YYYY-MM-DD') as month, s.name student,
          count(*) filter (where r.status='Present')::int present, count(*) filter (where r.status='Late')::int late,
          count(*) filter (where r.status='Leave')::int leave, count(*) filter (where r.status='Absent')::int absent
        from attendance_records r join attendance_sessions a on a.id = r.session_id and a.state = 'Saved' join students s on s.id = r.student_id
        where a.session_date between $1 and $2 and ($3::uuid is null or r.student_id = $3::uuid) and $4::uuid is null and $5::uuid is null
        group by 1, s.id order by 1 desc, s.name`);
      for (const r of rows) r.pct = attendancePct(r as { present: number; late: number; absent: number });
      return {
        title: "Monthly attendance",
        columns: [{ key: "month", label: "Month", month: true }, { key: "student", label: "Student" }, { key: "present", label: "Present" }, { key: "late", label: "Late" }, { key: "leave", label: "Leave" }, { key: "absent", label: "Absent" }, { key: "pct", label: "Attendance %" }],
        rows,
        note: "Attendance % = present + late, out of present + late + absent. Leave is not counted.",
      };
    }
    case "payments": {
      const rows = await q(`select p.payment_date, rc.number receipt, i.number invoice, s.name student, case p.method when 'Direct UPI' then 'UPI' else p.method end method, p.reference,
          p.amount::bigint amount, case when exists (select 1 from payment_reversals r where r.payment_id = p.id) then 'Reversed' else '' end reversed
        from payments p join invoices i on i.id = p.invoice_id left join receipts rc on rc.payment_id = p.id
        join lateral (select ii.student_id from invoice_items ii where ii.invoice_id = i.id order by ii.created_at limit 1) x on true join students s on s.id = x.student_id
        where p.payment_date between $1 and $2 and ($3::uuid is null or s.id = $3::uuid) and $4::uuid is null and $5::uuid is null
        order by p.payment_date desc, p.created_at desc`);
      return {
        title: "Payment history",
        columns: [{ key: "payment_date", label: "Date", date: true }, { key: "student", label: "Student" }, { key: "invoice", label: "Invoice" }, { key: "receipt", label: "Receipt" }, { key: "method", label: "Method" }, { key: "reference", label: "Reference" }, { key: "amount", label: "Amount", money: true }, { key: "reversed", label: "" }],
        rows,
        totals: { amount: rows.filter((r) => !r.reversed).reduce((a, r) => a + Number(r.amount), 0) },
        note: "Total excludes reversed payments.",
      };
    }
    case "collection": {
      // M14: collections by payment date, excluding reversed payments (listed in their own report).
      const rows = await q(`select to_char(date_trunc('month', p.payment_date),'YYYY-MM-DD') as month,
          coalesce(sum(a.amount) filter (where p.method='Cash'),0)::bigint cash, coalesce(sum(a.amount) filter (where p.method='Direct UPI'),0)::bigint upi,
          coalesce(sum(a.amount) filter (where p.method not in ('Cash','Direct UPI')),0)::bigint other, coalesce(sum(a.amount),0)::bigint total
        from payments p join payment_allocations a on a.payment_id = p.id and a.reversal_id is null join invoice_items ii on ii.id = a.invoice_item_id
        where p.payment_date between $1 and $2 and not exists (select 1 from payment_reversals r where r.payment_id = p.id)
          and ($5::uuid is null or ii.category_id = $5::uuid) and $3::uuid is null and $4::uuid is null
        group by 1 order by 1`);
      return { title: "Monthly fee collection", columns: [{ key: "month", label: "Month", month: true }, { key: "cash", label: "Cash", money: true }, { key: "upi", label: "UPI", money: true }, { key: "other", label: "Other", money: true }, { key: "total", label: "Total", money: true }], rows, totals: sum(rows, ["cash", "upi", "other", "total"]), note: "By payment date. Reversed payments are excluded and listed in the Reversed payments report." };
    }
    case "cash":
    case "upi":
    case "reversed": {
      const cond = key === "reversed" ? "exists (select 1 from payment_reversals r where r.payment_id = p.id)" : `p.method = '${key === "cash" ? "Cash" : "Direct UPI"}' and not exists (select 1 from payment_reversals r where r.payment_id = p.id)`;
      const rows = await q(`select p.payment_date, rc.number receipt, i.number invoice, p.method, p.reference,
          string_agg(distinct s.name, ', ') students, sum(a.amount)::bigint amount,
          (select reason from payment_reversals r where r.payment_id = p.id) reversal_reason
        from payments p join invoices i on i.id = p.invoice_id left join receipts rc on rc.payment_id = p.id
        join payment_allocations a on a.payment_id = p.id and a.reversal_id is null join invoice_items ii on ii.id = a.invoice_item_id join students s on s.id = ii.student_id
        where ${cond} and p.payment_date between $1 and $2 and ($3::uuid is null or ii.student_id = $3::uuid) and ($5::uuid is null or ii.category_id = $5::uuid) and $4::uuid is null
        group by p.id, rc.number, i.number order by p.payment_date desc, p.created_at desc`);
      const cols: Col[] = [{ key: "payment_date", label: "Date", date: true }, { key: "receipt", label: "Receipt" }, { key: "invoice", label: "Invoice" }, { key: "students", label: "Student" }, { key: "reference", label: "UPI transaction ID" }, { key: "amount", label: "Amount", money: true }];
      if (key === "reversed") cols.push({ key: "reversal_reason", label: "Reversal reason" });
      return { title: REPORTS.find((r) => r.key === key)!.label, columns: cols, rows, totals: sum(rows, ["amount"]) };
    }
    case "unpaid": {
      const rows = await q(`select i.number, i.kind, i.billing_month, i.due_date, string_agg(distinct s.name, ', ') students,
          sum(lb.amount)::bigint total, sum(lb.paid)::bigint paid, sum(lb.balance)::bigint balance,
          (select status from invoice_summaries x where x.id = i.id) status
        from invoices i join line_balances lb on lb.invoice_id = i.id join students s on s.id = lb.student_id
        where i.cancelled_at is null and ($3::uuid is null or lb.student_id = $3::uuid) and ($5::uuid is null or lb.category_id = $5::uuid) and $4::uuid is null
          and $1::date is not null and $2::date is not null
        group by i.id having sum(lb.balance) > 0 order by i.due_date nulls first, i.number`);
      return { title: "Outstanding fees", columns: [{ key: "number", label: "Invoice" }, { key: "students", label: "Student" }, { key: "billing_month", label: "Month", month: true }, { key: "due_date", label: "Due", date: true }, { key: "total", label: "Total", money: true }, { key: "paid", label: "Paid", money: true }, { key: "balance", label: "Balance", money: true }, { key: "status", label: "Status" }], rows, totals: sum(rows, ["total", "paid", "balance"]) };
    }
    case "overdue": {
      const rows = await q(`select i.number, i.billing_month, i.due_date, (ist_today() - i.due_date) days_late, string_agg(distinct s.name, ', ') students,
          sum(lb.amount)::bigint total, sum(lb.paid)::bigint paid, sum(lb.balance)::bigint balance,
          (select status from invoice_summaries x where x.id = i.id) status
        from invoices i join line_balances lb on lb.invoice_id = i.id join students s on s.id = lb.student_id
        where i.cancelled_at is null and i.due_date < ist_today() and ($3::uuid is null or lb.student_id = $3::uuid) and $4::uuid is null
          and $1::date is not null and $2::date is not null and $5::uuid is null
        group by i.id having sum(lb.balance) > 0 order by i.due_date, i.number`);
      return {
        title: "Overdue payments",
        columns: [{ key: "number", label: "Invoice" }, { key: "students", label: "Student" }, { key: "billing_month", label: "Month", month: true }, { key: "due_date", label: "Due", date: true }, { key: "days_late", label: "Days late" }, { key: "total", label: "Total", money: true }, { key: "paid", label: "Paid", money: true }, { key: "balance", label: "Balance", money: true }, { key: "status", label: "Status" }],
        rows,
        totals: sum(rows, ["total", "paid", "balance"]),
        note: "Every invoice past its due date with money still owed, including part-paid ones.",
      };
    }
    case "grading": {
      const rows = await q(`select g.exam_date, s.name student, s.admission_no, fb.name from_belt, tb.name to_belt, g.result, g.certificate_ref
        from grading_records g join students s on s.id = g.student_id left join belt_levels fb on fb.id = g.from_belt_id left join belt_levels tb on tb.id = g.to_belt_id
        where g.exam_date between $1 and $2 and ($3::uuid is null or g.student_id = $3::uuid) and $4::uuid is null and $5::uuid is null order by g.exam_date desc`);
      return { title: "Grading history", columns: [{ key: "exam_date", label: "Exam date", date: true }, { key: "student", label: "Student" }, { key: "from_belt", label: "From" }, { key: "to_belt", label: "To" }, { key: "result", label: "Result" }, { key: "certificate_ref", label: "Certificate" }], rows };
    }
  }
  throw new AppError("UNKNOWN", "Unknown report.");
}

function sum(rows: Record<string, unknown>[], keys: string[]) {
  return Object.fromEntries(keys.map((k) => [k, rows.reduce((a, r) => a + Number(r[k] ?? 0), 0)]));
}

export function cellValue(c: Col, v: unknown, forExport = false): string {
  if (v === null || v === undefined) return "";
  if (c.money) return forExport ? (Number(v) / 100).toFixed(2) : rupees(Number(v));
  if (c.date) return forExport ? String(v).slice(0, 10) : fmtDate(String(v));
  if (c.month) return fmtMonth(String(v));
  return String(v);
}

/** Spreadsheet formula escaping (8.3): cells that start with = + - @ tab or CR are prefixed with an apostrophe. */
export function escapeCell(s: string) {
  const v = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function toCsv(r: Report): string {
  const lines = [r.columns.map((c) => escapeCell(c.label + (c.money ? " (INR)" : ""))).join(",")];
  for (const row of r.rows) lines.push(r.columns.map((c) => escapeCell(cellValue(c, row[c.key], true))).join(","));
  return "﻿" + lines.join("\r\n") + "\r\n"; // BOM so Excel reads Tamil names correctly
}

export async function toPdf(r: Report, academy: string, f: Filters): Promise<Buffer> {
  const doc = newDoc();
  doc.font("Helvetica").fontSize(9).fillColor("#666");
  mixed(doc, academy, { bold: true, size: 14, x: 48, y: 48 });
  doc.font("Helvetica-Bold").fontSize(12).fillColor("#111").text(r.title);
  doc.font("Helvetica").fontSize(8.5).fillColor("#666").text(`${fmtDate(f.from)} to ${fmtDate(f.to)} · generated ${fmtDate(new Date())}`);
  doc.moveDown();
  const W = doc.page.width - 96;
  const w = W / r.columns.length;
  const header = () => {
    const y = doc.y;
    r.columns.forEach((c, i) => doc.font("Helvetica-Bold").fontSize(8).fillColor("#444").text(c.label, 48 + i * w, y, { width: w - 4, align: c.money ? "right" : "left" }));
    doc.moveTo(48, doc.y + 2).lineTo(48 + W, doc.y + 2).strokeColor("#ccc").lineWidth(0.5).stroke();
    doc.moveDown(0.5);
  };
  header();
  for (const row of r.rows) {
    if (doc.y > doc.page.height - 80) {
      doc.addPage();
      header();
    }
    const y = doc.y;
    let maxY = y;
    r.columns.forEach((c, i) => {
      doc.fillColor("#111");
      mixed(doc, cellValue(c, row[c.key]).replace("₹", "Rs. "), { x: 48 + i * w, y, width: w - 4, size: 8, align: c.money ? "right" : "left" });
      maxY = Math.max(maxY, doc.y);
    });
    doc.y = maxY + 3;
  }
  if (r.totals) {
    doc.moveDown(0.5).font("Helvetica-Bold").fontSize(9).fillColor("#111");
    doc.text(Object.entries(r.totals).map(([k, v]) => `${k}: ${r.columns.find((c) => c.key === k)?.money ? rs(v) : v}`).join("    "), 48);
  }
  if (!r.rows.length) doc.font("Helvetica").fontSize(10).text("No data for these filters.", 48);
  if (r.note) doc.moveDown().font("Helvetica").fontSize(8).fillColor("#666").text(r.note, 48, undefined, { width: W });
  return toBuffer(doc);
}
