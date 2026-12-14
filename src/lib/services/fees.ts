// Fees, invoices, payments and reversals (sections 4.1–4.9, O15–O20).
// Money writes go through the database functions record_payment / reverse_payment / cancel_invoice.
import { getDb, type Q } from "../db";
import { audit } from "../audit";
import { AppError, toAppError } from "../errors";
import { addDays, dueDateFor } from "../format";

export type PlanStudent = {
  student_id: string;
  family_id: string;
  name: string;
  admission_no: string;
  amount: number | null; // monthly fee in force for the month, paise
  due_date: string;
  state: "ready" | "billed" | "cancelled_before" | "no_fee";
};

const monthStart = (m: string) => `${m}-01`;
const monthEnd = (m: string) => dueDateFor(m, 31);

/** One invoice per student per month. Due date = the student's due day in the billed month (a short month uses its last day). */
export async function billingPlan(billingMonth: string, q?: Q): Promise<PlanStudent[]> {
  if (!/^\d{4}-\d{2}$/.test(billingMonth)) throw new AppError("MONTH", "Choose the month to bill.");
  q ??= await getDb();
  const { rows } = await q.query<Omit<PlanStudent, "state" | "due_date"> & { due_day: number; billed_amount: number | null; billed_due: string | null; cancelled: boolean }>(
    `select s.id student_id, m.family_id, s.name, s.admission_no, s.due_day,
            -- the fee in force at month end; for a month before the first fee was set, that first fee
            coalesce((select amount from student_fee_settings sf join fee_categories c on c.id = sf.category_id
              where sf.student_id = s.id and c.type = 'Monthly Tuition'
              order by (sf.effective_from <= $2::date) desc,
                       case when sf.effective_from <= $2::date then sf.effective_from end desc nulls last,
                       sf.effective_from, sf.created_at desc limit 1),
              (select default_fee from academy_settings limit 1)) amount, -- else the academy's default fee
            (select ii.amount from invoice_items ii
              where ii.student_id = s.id and ii.billing_month = $1::date and ii.is_tuition and ii.voided_at is null limit 1) billed_amount,
            (select i.due_date::text from invoice_items ii join invoices i on i.id = ii.invoice_id
              where ii.student_id = s.id and ii.billing_month = $1::date and ii.is_tuition and ii.voided_at is null limit 1) billed_due,
            exists (select 1 from invoices i where i.family_id = m.family_id and i.kind='tuition' and i.billing_month = $1::date and i.cancelled_at is not null) cancelled
     from students s join family_memberships m on m.student_id = s.id and m.to_date is null
     where s.status = 'Active' and s.admission_date <= $2::date
     order by s.name`,
    [monthStart(billingMonth), monthEnd(billingMonth)],
  );
  // An invoiced student shows what the invoice actually says (its amount and due date may have been changed when made).
  return rows.map(({ due_day, billed_amount, billed_due, cancelled, ...r }) => ({
    ...r,
    amount: billed_due ? billed_amount : r.amount,
    due_date: billed_due ?? dueDateFor(billingMonth, due_day),
    state: billed_due ? "billed" : r.amount === null ? "no_fee" : cancelled ? "cancelled_before" : "ready",
  }));
}

/**
 * Raises the month's invoice for every ready student (or one student). Safe to run twice or at the same time:
 * the unique index on (account, month) makes a second insert do nothing. A cancelled month is raised again only
 * when the administrator asks for a replacement for that student.
 */
export async function generateTuition(actor: string | null, billingMonth: string, onlyStudent?: string, replacement = false) {
  const db = await getDb();
  return db.tx(async (q) => {
    await q.query("select pg_advisory_xact_lock(hashtext('invoicing:' || $1))", [billingMonth]);
    const plan = await billingPlan(billingMonth, q);
    const created: string[] = [];
    for (const s of plan) {
      if (onlyStudent && s.student_id !== onlyStudent) continue;
      if (!(s.state === "ready" || (replacement && onlyStudent && s.state === "cancelled_before"))) continue;
      const id = await insertTuition(q, actor, { ...s, amount: s.amount! }, billingMonth, replacement ? "invoice.raise_replacement" : "invoice.raise");
      if (!id) continue;
      created.push(id);
    }
    return created;
  });
}

/** Inserts one monthly invoice; returns null when the student already has one for that month (unique index). */
async function insertTuition(
  q: Q,
  actor: string | null,
  s: { family_id: string; student_id: string; name: string; amount: number; due_date: string },
  billingMonth: string,
  action: string,
) {
  const no = (await q.query<{ n: number }>("select next_number('invoice','all') n")).rows[0].n;
  const inv = (await q.query<{ id: string }>(
    `insert into invoices(family_id, number, kind, billing_month, due_date) values ($1,$2,'tuition',$3,$4)
     on conflict (family_id, billing_month) where kind = 'tuition' and cancelled_at is null do nothing returning id`,
    [s.family_id, `INV-${String(no).padStart(6, "0")}`, monthStart(billingMonth), s.due_date],
  )).rows[0];
  if (!inv) return null;
  const cat = (await q.query<{ id: string }>("select id from fee_categories where type='Monthly Tuition' order by created_at limit 1")).rows[0].id;
  await q.query(
    "insert into invoice_items(invoice_id, family_id, student_id, category_id, billing_month, amount, is_tuition) values ($1,$2,$3,$4,$5,$6,true)",
    [inv.id, s.family_id, s.student_id, cat, monthStart(billingMonth), s.amount],
  );
  await audit(q, actor, action, "invoices", inv.id, undefined, { student: s.name, billing_month: billingMonth, due_date: s.due_date, total: s.amount });
  return inv.id;
}

/** One invoice for one student, with the amount and due date the administrator enters. */
export async function createInvoice(actor: string, i: { student_id: string; billing_month: string; amount: number | null; due_date: string | null }) {
  if (!/^\d{4}-\d{2}$/.test(i.billing_month)) throw new AppError("MONTH", "Choose the billing month.", "billing_month");
  if (i.amount === null || !Number.isInteger(i.amount) || i.amount <= 0) throw new AppError("AMOUNT", "Enter the fee amount in rupees, e.g. 1500.", "amount");
  if (!i.due_date || !/^\d{4}-\d{2}-\d{2}$/.test(i.due_date) || isNaN(Date.parse(i.due_date))) throw new AppError("BAD_DATE", "Enter the due date.", "due_date");
  const db = await getDb();
  return db.tx(async (q) => {
    await q.query("select pg_advisory_xact_lock(hashtext('invoicing:' || $1))", [i.billing_month]);
    const s = (await q.query<{ family_id: string; name: string }>(
      "select m.family_id, s.name from students s join family_memberships m on m.student_id = s.id and m.to_date is null where s.id::text = $1 and s.status = 'Active'",
      [i.student_id],
    )).rows[0];
    if (!s) throw new AppError("NOT_FOUND", "Choose a student.", "student_id");
    const id = await insertTuition(q, actor, { ...s, student_id: i.student_id, amount: i.amount!, due_date: i.due_date! }, i.billing_month, "invoice.raise");
    if (!id) throw new AppError("ALREADY_BILLED", `${s.name} already has an invoice for this month. Open it from Invoices, or cancel it first to make a new one.`, "billing_month");
    return id;
  });
}

export type Allocation = { item_id: string; student_id: string; student_name: string; billing_month: string | null; amount: number };

/** The split shown before saving (N5). Uses the same database rule as the save. */
export async function previewAllocation(invoiceId: string, amount: number): Promise<Allocation[]> {
  const db = await getDb();
  try {
    const { rows } = await db.query<Allocation>(
      `select p.o_item item_id, p.o_student student_id, s.name student_name, ii.billing_month, p.o_amount amount
       from plan_allocation($1, $2) p join students s on s.id = p.o_student join invoice_items ii on ii.id = p.o_item`,
      [invoiceId, amount],
    );
    return rows;
  } catch (e) {
    throw toAppError(e);
  }
}

export async function recordPayment(actor: string, p: { requestKey: string; invoiceId: string; amount: number; method: string; reference: string | null; date: string }) {
  const db = await getDb();
  try {
    const { rows } = await db.tx((q) =>
      q.query<{ id: string }>("select record_payment($1,$2,$3,$4,$5,$6,$7) id", [p.requestKey, p.invoiceId, p.amount, p.method, p.reference, p.date, actor]),
    );
    return rows[0].id;
  } catch (e) {
    throw toAppError(e);
  }
}

export async function reversePayment(actor: string, requestKey: string, paymentId: string, reason: string) {
  const db = await getDb();
  try {
    return (await db.tx((q) => q.query<{ id: string }>("select reverse_payment($1,$2,$3,$4) id", [requestKey, paymentId, reason, actor]))).rows[0].id;
  } catch (e) {
    throw toAppError(e);
  }
}

export async function cancelInvoice(actor: string, invoiceId: string, reason: string) {
  const db = await getDb();
  try {
    await db.tx((q) => q.query("select cancel_invoice($1,$2,$3)", [invoiceId, reason, actor]));
  } catch (e) {
    throw toAppError(e);
  }
}

export async function saveFeeCategory(actor: string, name: string, type: string) {
  const types = ["Monthly Tuition", "Grading/Examination", "Uniform", "Equipment", "Other"];
  if (!name.trim()) throw new AppError("REQUIRED", "Name is required.", "name");
  if (!types.includes(type)) throw new AppError("TYPE", "Choose a fee type.", "type");
  const db = await getDb();
  return db.tx(async (q) => {
    const r = (await q.query<{ id: string }>("insert into fee_categories(name, type) values ($1,$2) returning id", [name.trim(), type])).rows[0];
    await audit(q, actor, "fee_category.create", "fee_categories", r.id, undefined, { name, type });
  });
}

/** Lead time: invoices are raised `lead_days` before the due date, never fewer than the earliest reminder (C10). */
export function raiseDate(dueDate: string, leadDays: number) {
  return addDays(dueDate, -leadDays);
}
