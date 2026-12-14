// Fee reminders. The app lists who owes money and builds a WhatsApp message; the administrator opens WhatsApp
// and presses Send there. The app records "WhatsApp opened" — it can never know whether the message was actually sent.
import { getDb, type Q } from "../db";
import { audit } from "../audit";
import { AppError } from "../errors";
import { addDays, fmtDate, fmtMonth, istToday, rupees } from "../format";

export type DueRow = {
  invoice_id: string;
  number: string;
  billing_month: string;
  due_date: string;
  balance: number;
  status: string;
  student_id: string;
  student_name: string;
  mobile: string | null;
  last_opened: string | null;
};

/** Every open invoice with money still owed, oldest due date first. */
export async function dueInvoices(q?: Q, invoiceId?: string): Promise<DueRow[]> {
  const db = q ?? (await getDb());
  return (await db.query<DueRow>(
    `select i.id invoice_id, i.number, i.billing_month::text, i.due_date::text, i.balance::int, i.status,
            s.id student_id, s.name student_name,
            (select g.mobile from guardian_student_links l join guardians g on g.id=l.guardian_id where l.student_id=s.id and l.revoked_at is null order by l.created_at limit 1) mobile,
            (select max(d.created_at)::text from notifications n join notification_delivery_logs d on d.notification_id=n.id where n.invoice_id=i.id and d.status='opened') last_opened
     from invoice_summaries i
     join lateral (select ii.student_id from invoice_items ii where ii.invoice_id=i.id limit 1) x on true
     join students s on s.id = x.student_id
     where i.cancelled_at is null and i.balance > 0 and i.due_date is not null and ($1::uuid is null or i.id = $1::uuid)
     order by i.due_date, s.name`,
    [invoiceId ?? null],
  )).rows;
}

/** Splits owed invoices into overdue, due today and upcoming (due within `days`). */
export async function reminderLists(days = 7) {
  const today = istToday();
  const until = addDays(today, days);
  const all = await dueInvoices();
  return {
    today,
    overdue: all.filter((r) => r.due_date < today),
    dueToday: all.filter((r) => r.due_date === today),
    upcoming: all.filter((r) => r.due_date > today && r.due_date <= until),
    all,
  };
}

/** One row per student with the total still owed. */
export function pendingByStudent(rows: DueRow[]) {
  const by = new Map<string, { student_id: string; student_name: string; mobile: string | null; invoices: number; balance: number; overdue: number; oldest_due: string }>();
  const today = istToday();
  for (const r of rows) {
    const cur = by.get(r.student_id) ?? { student_id: r.student_id, student_name: r.student_name, mobile: r.mobile, invoices: 0, balance: 0, overdue: 0, oldest_due: r.due_date };
    cur.invoices++;
    cur.balance += r.balance;
    if (r.due_date < today) cur.overdue += r.balance;
    if (r.due_date < cur.oldest_due) cur.oldest_due = r.due_date;
    by.set(r.student_id, cur);
  }
  return [...by.values()].sort((a, b) => b.overdue - a.overdue || b.balance - a.balance);
}

export function reminderText(academy: string, r: Pick<DueRow, "student_name" | "billing_month" | "balance" | "due_date" | "number">, today = istToday()) {
  const when = r.due_date < today ? `was due on ${fmtDate(r.due_date)} and is now overdue` : r.due_date === today ? "is due today" : `is due on ${fmtDate(r.due_date)}`;
  return `Dear Parent, this is a reminder from ${academy}. The fee of ${rupees(r.balance)} for ${r.student_name} for ${fmtMonth(r.billing_month)} (invoice ${r.number}) ${when}. Please pay by cash or UPI. Thank you.`;
}

/** wa.me link with the message filled in. `mobile` is stored as +91XXXXXXXXXX. */
export function whatsappLink(mobile: string, text: string) {
  return `https://wa.me/${mobile.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}

/**
 * Records that the administrator opened WhatsApp for this invoice and returns the link.
 * History says "WhatsApp opened"; it never claims the message was sent or delivered.
 */
export async function openWhatsappReminder(actor: string, invoiceId: string) {
  const db = await getDb();
  return db.tx(async (q) => {
    const row = (await dueInvoices(q, invoiceId))[0];
    if (!row) throw new AppError("NOTHING_DUE", "Nothing is owed on this invoice.");
    if (!row.mobile) throw new AppError("NO_CONTACT", "Add a parent mobile number to the student first.");
    const academy = (await q.query<{ display_name: string }>("select display_name from academies limit 1")).rows[0]?.display_name ?? "the academy";
    const g = (await q.query<{ id: string }>("select id from guardians where mobile=$1", [row.mobile])).rows[0];
    const text = reminderText(academy, row);
    const type = row.due_date < istToday() ? "overdue" : row.due_date === istToday() ? "due_today" : "upcoming";
    const n = (await q.query<{ id: string }>(
      `insert into notifications(guardian_id, invoice_id, type, scheduled_date, language, content) values ($1,$2,$3,$4,'en',$5)
       on conflict (guardian_id, invoice_id, type, scheduled_date) do update set content = excluded.content returning id`,
      [g.id, invoiceId, type, istToday(), JSON.stringify({ text, balance: row.balance, student: row.student_name })],
    )).rows[0];
    await q.query("insert into notification_delivery_logs(notification_id, channel, status) values ($1,'whatsapp','opened')", [n.id]);
    await audit(q, actor, "reminder.whatsapp_opened", "notifications", n.id, undefined, { invoice: row.number, balance: row.balance });
    return whatsappLink(row.mobile, text);
  });
}

export async function reminderHistory(limit = 100) {
  const db = await getDb();
  return (await db.query<{ id: string; at: string; type: string; status: string; student: string; balance: number; number: string; invoice_id: string }>(
    `select d.id, d.created_at::text at, n.type, d.status, n.content->>'student' student, (n.content->>'balance')::int balance, i.number, i.id invoice_id
     from notification_delivery_logs d join notifications n on n.id=d.notification_id join invoices i on i.id=n.invoice_id
     where d.status='opened' order by d.created_at desc limit $1`,
    [limit],
  )).rows;
}
