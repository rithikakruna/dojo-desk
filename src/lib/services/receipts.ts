// Receipts (4.10, O21). The PDF is produced from the saved snapshot, so a retry never needs a new number.
import { getDb } from "../db";
import { AppError } from "../errors";
import { fmtDate } from "../format";
import { mixed, newDoc, rs, toBuffer } from "../pdf";
import { fileStorage, readFile, saveBytes } from "../storage";

export type Snapshot = {
  academy: { display_name: string; address: string | null; contact: string | null };
  payment_date: string;
  amount: number;
  method: string;
  reference: string | null;
  invoice_number: string;
  invoice_kind: string;
  billing_month: string | null;
  family_balance_after: number;
  lines: { student_id: string; student_name: string; admission_no: string; share: number; balance_after: number }[];
  guardians: { guardian_id: string; name: string; student_id: string }[];
};

export type ReceiptView = { number: string; snapshot: Snapshot; reversed: boolean; childShare?: { guardianName: string; studentIds: string[] } };

export async function renderReceipt(v: ReceiptView): Promise<Buffer> {
  const s = v.snapshot;
  const lines = v.childShare ? s.lines.filter((l) => v.childShare!.studentIds.includes(l.student_id)) : s.lines;
  const amount = v.childShare ? lines.reduce((a, l) => a + l.share, 0) : s.amount;

  const doc = newDoc();
  const gold = "#1d5fd1";
  const W = doc.page.width - 96;

  if (v.reversed) {
    doc.save().rotate(-30, { origin: [300, 420] }).fillColor("#c0392b").opacity(0.18).font("Helvetica-Bold").fontSize(64).text("REVERSED", 90, 380).restore();
    doc.opacity(1);
  }
  doc.fillColor("#111");
  mixed(doc, s.academy.display_name, { bold: true, size: 18, x: 48, y: 64 });
  doc.font("Helvetica").fontSize(9).fillColor("#555");
  if (s.academy.address) doc.text(s.academy.address);
  if (s.academy.contact) doc.text(s.academy.contact);
  doc.moveDown(0.8).strokeColor(gold).lineWidth(1.5).moveTo(48, doc.y).lineTo(48 + W, doc.y).stroke();
  doc.moveDown(0.8).fillColor("#111").font("Helvetica-Bold").fontSize(14).text(v.childShare ? "Payment receipt - child-share copy" : "Payment receipt");
  if (v.reversed) doc.fillColor("#c0392b").fontSize(11).text("Reversed - not valid");
  doc.moveDown(0.6);

  const row = (k: string, val: string) => {
    const y = doc.y;
    doc.font("Helvetica").fontSize(9.5).fillColor("#666").text(k, 48, y, { width: 150 });
    doc.fillColor("#111");
    mixed(doc, val, { x: 200, y, width: W - 152, size: 10 });
    doc.moveDown(0.35);
  };
  row("Receipt number", v.number);
  row("Invoice number", s.invoice_number);
  row("Payment date", fmtDate(s.payment_date));
  row(v.childShare ? "Amount (your children's share)" : "Amount received", rs(amount));
  row("Method", s.method === "Direct UPI" ? "UPI" : s.method);
  if (!v.childShare && s.reference) row("Reference", s.reference);
  
  doc.moveDown(0.8).font("Helvetica-Bold").fontSize(10).fillColor("#111").text("Student", 48);
  doc.moveDown(0.3);
  const hy = doc.y;
  doc.font("Helvetica").fontSize(8.5).fillColor("#666").text("Student", 48, hy).text("Share paid", 300, hy, { width: 100, align: "right" }).text("Balance after", 420, hy, { width: 100, align: "right" });
  doc.moveTo(48, doc.y + 2).lineTo(48 + W, doc.y + 2).strokeColor("#ddd").lineWidth(0.5).stroke();
  doc.moveDown(0.4);
  for (const l of lines) {
    const y = doc.y;
    doc.fillColor("#111");
    mixed(doc, `${l.student_name} (${l.admission_no})`, { x: 48, y, width: 240, size: 10 });
    const after = doc.y;
    doc.font("Helvetica").fontSize(10).text(rs(l.share), 300, y, { width: 100, align: "right" }).text(rs(l.balance_after), 420, y, { width: 100, align: "right" });
    doc.y = Math.max(after, doc.y);
    doc.moveDown(0.3);
  }
  if (!v.childShare) {
    doc.moveDown(0.4).font("Helvetica-Bold").fontSize(10).text(`Remaining balance on invoice: ${rs(s.family_balance_after)}`, 48);
  }
  doc.moveDown(2).font("Helvetica").fontSize(8).fillColor("#888").text("Recorded by the academy in DOJO DESK. DOJO DESK does not collect money.", 48, undefined, { width: W });
  return toBuffer(doc);
}

/** Master view: the stored original, rendered once; a reversed payment's download is marked (M4). */
export async function receiptPdfForMaster(receiptId: string): Promise<{ pdf: Buffer; number: string }> {
  const db = await getDb();
  const r = (await db.query<{ id: string; number: string; snapshot: Snapshot; pdf_path: string | null; reversed: boolean }>(
    "select r.id, r.number, r.snapshot, r.pdf_path, exists (select 1 from payment_reversals x where x.payment_id = r.payment_id) reversed from receipts r where r.id=$1",
    [receiptId],
  )).rows[0];
  if (!r) throw new AppError("NOT_FOUND", "Receipt not found.");
  // No lasting disk (online): the saved snapshot redraws the same receipt each time.
  if (!fileStorage && !r.pdf_path) return { pdf: await renderReceipt({ number: r.number, snapshot: r.snapshot, reversed: r.reversed }), number: r.number };
  if (!r.pdf_path) {
    const pdf = await renderReceipt({ number: r.number, snapshot: r.snapshot, reversed: false });
    const rel = await saveBytes("receipts", pdf, "pdf");
    await db.query("update receipts set pdf_path=$2 where id=$1 and pdf_path is null", [r.id, rel]);
    r.pdf_path = rel;
  }
  if (r.reversed) return { pdf: await renderReceipt({ number: r.number, snapshot: r.snapshot, reversed: true }), number: r.number };
  return { pdf: await readFile(r.pdf_path), number: r.number };
}
