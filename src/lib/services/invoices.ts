// Invoice details and the printable / downloadable invoice PDF.
import { getDb } from "../db";
import { AppError } from "../errors";
import { fmtDate, fmtMonth } from "../format";
import { mixed, newDoc, rs, toBuffer } from "../pdf";

export type InvoiceView = {
  id: string;
  number: string;
  kind: string;
  billing_month: string | null;
  due_date: string | null;
  invoice_date: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
  total: number;
  paid: number;
  balance: number;
  status: string;
  student_id: string;
  student_name: string;
  admission_no: string;
  academy: { display_name: string; address: string | null; contact: string | null };
  payments: { id: string; payment_date: string; amount: number; method: string; reference: string | null; receipt_id: string | null; receipt_no: string | null; reversed: boolean }[];
};

export async function getInvoice(id: string): Promise<InvoiceView> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new AppError("NOT_FOUND", "Invoice not found.");
  const db = await getDb();
  const inv = (await db.query<Omit<InvoiceView, "academy" | "payments">>(
    `select i.id, i.number, i.kind, i.billing_month::text, i.due_date::text, (i.created_at at time zone 'Asia/Kolkata')::date::text invoice_date,
            i.cancelled_at::text, i.cancel_reason, i.total::int, i.paid::int, i.balance::int, i.status,
            s.id student_id, s.name student_name, s.admission_no
     from invoice_summaries i
     join lateral (select ii.student_id from invoice_items ii where ii.invoice_id=i.id order by ii.created_at limit 1) x on true
     join students s on s.id=x.student_id
     where i.id=$1`,
    [id],
  )).rows[0];
  if (!inv) throw new AppError("NOT_FOUND", "Invoice not found.");
  const academy = (await db.query<InvoiceView["academy"]>("select display_name, address, contact from academies limit 1")).rows[0] ?? { display_name: "Academy", address: null, contact: null };
  const payments = (await db.query<InvoiceView["payments"][number]>(
    `select p.id, p.payment_date::text, p.amount::int, p.method, p.reference, r.id receipt_id, r.number receipt_no,
            exists (select 1 from payment_reversals x where x.payment_id=p.id) reversed
     from payments p left join receipts r on r.payment_id=p.id where p.invoice_id=$1 order by p.payment_date, p.created_at`,
    [id],
  )).rows;
  return { ...inv, academy, payments };
}

export const methodLabel = (m: string) => (m === "Direct UPI" ? "UPI" : m);

export async function renderInvoice(v: InvoiceView): Promise<Buffer> {
  const doc = newDoc();
  const blue = "#1d5fd1";
  const W = doc.page.width - 96;
  doc.fillColor("#0f2341");
  mixed(doc, v.academy.display_name, { bold: true, size: 18, x: 48, y: 48 });
  doc.font("Helvetica").fontSize(9).fillColor("#4a5f7d");
  if (v.academy.address) doc.text(v.academy.address);
  if (v.academy.contact) doc.text(v.academy.contact);
  doc.font("Helvetica-Bold").fontSize(22).fillColor(blue).text("INVOICE", 48, 48, { width: W, align: "right" });
  doc.font("Helvetica").fontSize(10).fillColor("#0f2341").text(v.number, 48, 76, { width: W, align: "right" });
  doc.y = Math.max(doc.y, 110);
  doc.moveDown(0.6).strokeColor(blue).lineWidth(1.5).moveTo(48, doc.y).lineTo(48 + W, doc.y).stroke();
  doc.moveDown(1);

  const row = (k: string, val: string, bold = false) => {
    const y = doc.y;
    doc.font("Helvetica").fontSize(9.5).fillColor("#4a5f7d").text(k, 48, y, { width: 150 });
    doc.fillColor("#0f2341");
    mixed(doc, val, { x: 200, y, width: W - 152, size: 10.5, bold });
    doc.moveDown(0.4);
  };
  row("Invoice number", v.number);
  row("Student", `${v.student_name} (${v.admission_no})`, true);
  row("Billing month", v.billing_month ? fmtMonth(v.billing_month) : "Opening balance");
  row("Invoice date", fmtDate(v.invoice_date));
  row("Due date", v.due_date ? fmtDate(v.due_date) : "-");
  row("Payment status", v.status);

  doc.moveDown(0.8);
  const box = doc.y;
  doc.roundedRect(48, box, W, 78, 6).fillAndStroke("#f4f8fd", "#dbe5f1");
  const col = (label: string, val: string, i: number, color = "#0f2341") => {
    const x = 48 + 16 + i * (W / 3);
    doc.font("Helvetica").fontSize(9).fillColor("#4a5f7d").text(label, x, box + 16, { width: W / 3 - 24 });
    doc.font("Helvetica-Bold").fontSize(15).fillColor(color).text(val, x, box + 34, { width: W / 3 - 24 });
  };
  col("Total amount", rs(v.total), 0);
  col("Amount paid", rs(v.paid), 1, "#12804f");
  col("Remaining balance", rs(v.balance), 2, v.balance > 0 ? "#c22f39" : "#12804f");
  doc.y = box + 96;

  doc.font("Helvetica-Bold").fontSize(11).fillColor("#0f2341").text("Payments received", 48);
  doc.moveDown(0.3);
  const live = v.payments.filter((p) => !p.reversed);
  if (!live.length) {
    doc.font("Helvetica").fontSize(9.5).fillColor("#4a5f7d").text("No payment received yet.", 48);
  } else {
    const hy = doc.y;
    doc.font("Helvetica").fontSize(8.5).fillColor("#4a5f7d").text("Date", 48, hy).text("Method", 150, hy).text("Receipt", 300, hy).text("Amount", 420, hy, { width: W - 372, align: "right" });
    doc.moveTo(48, doc.y + 2).lineTo(48 + W, doc.y + 2).strokeColor("#dbe5f1").lineWidth(0.5).stroke();
    doc.moveDown(0.4);
    for (const p of live) {
      const y = doc.y;
      doc.font("Helvetica").fontSize(10).fillColor("#0f2341").text(fmtDate(p.payment_date), 48, y).text(methodLabel(p.method), 150, y).text(p.receipt_no ?? "-", 300, y).text(rs(p.amount), 420, y, { width: W - 372, align: "right" });
      doc.moveDown(0.3);
    }
  }
  if (v.cancelled_at) {
    doc.moveDown(1).font("Helvetica-Bold").fontSize(11).fillColor("#c22f39").text(`Cancelled${v.cancel_reason ? `: ${v.cancel_reason}` : ""}`, 48);
  }
  doc.moveDown(2).font("Helvetica").fontSize(8).fillColor("#5f7391").text("Payment by cash or UPI to the academy. This invoice was generated by DOJO DESK.", 48, undefined, { width: W });
  return toBuffer(doc);
}
