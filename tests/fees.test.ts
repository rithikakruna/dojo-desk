import { describe, it, expect, beforeEach } from "vitest";
import { freshDb, addStudent, invoiceOf } from "./helpers";
import { billingPlan, createInvoice, generateTuition, recordPayment, reversePayment, cancelInvoice } from "@/lib/services/fees";
import { createStudent, deleteStudent, updateStudent } from "@/lib/services/students";
import { rosterFor, saveAttendance } from "@/lib/services/classes";
import fs from "node:fs";
import { getInvoice, renderInvoice } from "@/lib/services/invoices";
import { openWhatsappReminder, reminderLists, reminderHistory } from "@/lib/services/reminders";
import { addDays, attendancePct, dueDateFor, istToday } from "@/lib/format";
import type { DB } from "@/lib/db";

let ctx: Awaited<ReturnType<typeof freshDb>>;
let db: DB;
const today = istToday();
const nextMonth = addDays(today.slice(0, 8) + "28", 7).slice(0, 7); // due dates in the future
const lastMonth = addDays(today.slice(0, 8) + "01", -1).slice(0, 7); // due dates in the past
const key = () => crypto.randomUUID();
const cash = (invoiceId: string, amount: number) => ({ requestKey: key(), invoiceId, amount, method: "Cash", reference: null, date: today });

beforeEach(async () => {
  ctx = await freshDb();
  db = ctx.db;
});

describe("students", () => {
  it("needs only name and belt; numbers itself; contact is optional", async () => {
    const id = await addStudent(ctx, { fee: null, mobile: null });
    const s = (await db.query<{ admission_no: string; due_day: number; status: string }>("select admission_no, due_day, status from students where id=$1", [id])).rows[0];
    expect(s.admission_no).toMatch(/^A\d{4}$/);
    expect(s.status).toBe("Active");
    const base = { name: "X", current_belt_id: ctx.belt, monthly_fee: null, due_day: 1, contact_mobile: null, parent_name: null };
    await expect(createStudent(ctx.master, { ...base, name: " " })).rejects.toMatchObject({ field: "name" });
    await expect(createStudent(ctx.master, { ...base, current_belt_id: "" })).rejects.toMatchObject({ field: "current_belt_id" });
    await expect(createStudent(ctx.master, { ...base, contact_mobile: "12345" })).rejects.toMatchObject({ code: "MOBILE_INVALID" });
    await expect(createStudent(ctx.master, { ...base, due_day: 32 })).rejects.toMatchObject({ code: "DUE_DAY" });
  });

  it("there are no batches: every student is on one attendance list", async () => {
    const a = await addStudent(ctx, { name: "Asha" });
    const b = await addStudent(ctx, { name: "Bala" });
    const today = istToday();
    expect((await rosterFor(today)).map((r) => r.id).sort()).toEqual([a, b].sort());
    await saveAttendance(ctx.master, today, "00:00", { [a]: "Present", [b]: "Late" });
    await saveAttendance(ctx.master, today, "00:00", { [a]: "Present", [b]: "Leave" }); // a correction, not a duplicate
    expect((await db.query("select 1 from attendance_records")).rows).toHaveLength(2);
  });

  it("the migration moves students from old Morning/Evening batches into one list and keeps their history", async () => {
    const old = (await db.query<{ id: string }>("insert into batches(name) values ('Morning'),('Evening') returning id")).rows.map((r) => r.id);
    const ids = [await addStudent(ctx), await addStudent(ctx)];
    for (const [i, id] of ids.entries()) {
      await db.query("update student_batch_history set batch_id=$2, from_date='2025-01-01' where student_id=$1", [id, old[i]]);
    }
    await db.tx((q) => q.exec(fs.readFileSync("db/migrations/006_remove_batches.sql", "utf8")));
    expect((await rosterFor("2025-06-01")).map((r) => r.id).sort()).toEqual([...ids].sort()); // past dates too
    expect((await db.query("select 1 from student_batch_history where batch_id = any($1::uuid[])", [old])).rows).toHaveLength(2); // history kept
    expect((await db.query<{ n: number }>("select count(*)::int n from batches where active")).rows[0].n).toBe(1);
  });

  it("deletes a student with no fee history completely", async () => {
    const id = await addStudent(ctx);
    expect(await deleteStudent(ctx.master, id)).toBe("deleted");
    expect((await db.query("select 1 from students where id=$1", [id])).rows).toHaveLength(0);
  });

  it("keeps fee history when a student with invoices is deleted, and stops billing them", async () => {
    const id = await addStudent(ctx);
    await generateTuition(ctx.master, nextMonth);
    expect(await deleteStudent(ctx.master, id)).toBe("removed");
    expect((await db.query("select 1 from invoice_items where student_id=$1", [id])).rows).toHaveLength(1);
    const later = addDays(nextMonth + "-28", 7).slice(0, 7);
    expect((await billingPlan(later)).find((p) => p.student_id === id)).toBeUndefined();
    await expect(deleteStudent(ctx.master, id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

});

describe("monthly invoices", () => {
  it("one invoice per student per month, due on the student's own due day", async () => {
    const a = await addStudent(ctx, { fee: 100000, dueDay: 5 });
    const b = await addStudent(ctx, { fee: 80000, dueDay: 31 });
    const c = await addStudent(ctx, { fee: null });
    await generateTuition(ctx.master, nextMonth);
    expect((await invoiceOf(db, a)).due_date).toBe(`${nextMonth}-05`);
    expect((await invoiceOf(db, b)).due_date).toBe(dueDateFor(nextMonth, 31));
    expect((await invoiceOf(db, b)).total).toBe(80000);
    expect(await invoiceOf(db, c)).toBeUndefined(); // no fee, no invoice
    expect((await billingPlan(nextMonth)).find((p) => p.student_id === c)!.state).toBe("no_fee");
    expect(dueDateFor("2027-02", 31)).toBe("2027-02-28");
  });

  it("creating twice or at the same time adds nothing; a cancelled month needs an explicit replacement", async () => {
    const a = await addStudent(ctx);
    await Promise.all([generateTuition(ctx.master, nextMonth), generateTuition(ctx.master, nextMonth)]);
    await generateTuition(ctx.master, nextMonth);
    expect((await db.query("select 1 from invoice_items where student_id=$1", [a])).rows).toHaveLength(1);
    await cancelInvoice(ctx.master, (await invoiceOf(db, a)).id, "Raised by mistake");
    await generateTuition(ctx.master, nextMonth);
    expect(await invoiceOf(db, a)).toBeUndefined();
    await generateTuition(ctx.master, nextMonth, a, true);
    expect(await invoiceOf(db, a)).toBeDefined();
    const numbers = (await db.query<{ number: string }>("select number from invoices")).rows.map((r) => r.number);
    expect(new Set(numbers).size).toBe(numbers.length);
  });

  it("a fee change leaves existing invoices unchanged", async () => {
    const a = await addStudent(ctx, { fee: 100000 });
    await generateTuition(ctx.master, nextMonth);
    await updateStudent(ctx.master, a, { name: "Renamed", current_belt_id: ctx.belt, monthly_fee: 150000, due_day: 10, contact_mobile: null, parent_name: null });
    expect((await invoiceOf(db, a)).total).toBe(100000);
  });

  it("invoice PDF holds the required fields", async () => {
    const a = await addStudent(ctx, { name: "Arjun Kumar", fee: 150000 });
    await generateTuition(ctx.master, nextMonth);
    const inv = await getInvoice((await invoiceOf(db, a)).id);
    expect(inv).toMatchObject({ student_name: "Arjun Kumar", total: 150000, paid: 0, balance: 150000, status: "Unpaid" });
    expect(inv.academy.display_name).toBe("Test Dojo");
    expect(inv.number).toMatch(/^INV-\d{6}$/);
    const pdf = await renderInvoice(inv);
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
  });
});

describe("payments and statuses", () => {
  it("part payments: Partially Paid until the full amount, then Paid; a receipt for each", async () => {
    const a = await addStudent(ctx, { fee: 100000 });
    await generateTuition(ctx.master, nextMonth);
    const inv = await invoiceOf(db, a);
    expect(inv.status).toBe("Unpaid");
    await recordPayment(ctx.master, cash(inv.id, 40000));
    expect(await invoiceOf(db, a)).toMatchObject({ paid: 40000, balance: 60000, status: "Partially Paid" });
    await recordPayment(ctx.master, { ...cash(inv.id, 59999), method: "Direct UPI", reference: "UPI-1" });
    expect(await invoiceOf(db, a)).toMatchObject({ balance: 1, status: "Partially Paid" }); // never Paid while 1 paisa is owed
    await recordPayment(ctx.master, cash(inv.id, 1));
    expect(await invoiceOf(db, a)).toMatchObject({ paid: 100000, balance: 0, status: "Paid" });
    const r = (await db.query<{ number: string }>("select number from receipts order by number")).rows.map((x) => x.number);
    expect(r).toEqual(["RCT-000001", "RCT-000002", "RCT-000003"]);
  });

  it("overdue when nothing is paid after the due date; a part payment shows Partially Paid", async () => {
    const a = await addStudent(ctx, { fee: 100000, dueDay: 1 });
    await generateTuition(ctx.master, lastMonth);
    const inv = await invoiceOf(db, a);
    expect(inv.status).toBe("Overdue");
    await recordPayment(ctx.master, cash(inv.id, 50000));
    expect((await invoiceOf(db, a)).status).toBe("Partially Paid");
    await recordPayment(ctx.master, cash(inv.id, 50000));
    expect((await invoiceOf(db, a)).status).toBe("Paid");
  });

  it("accepts a payment method only if it is Cash, UPI or added in settings", async () => {
    const a = await addStudent(ctx);
    await generateTuition(ctx.master, nextMonth);
    const inv = await invoiceOf(db, a);
    await expect(recordPayment(ctx.master, { ...cash(inv.id, 100), method: "Card" })).rejects.toMatchObject({ code: "METHOD_INVALID" });
    await db.query("update academy_settings set payment_methods = '{Card}'");
    await recordPayment(ctx.master, { ...cash(inv.id, 100), method: "Card" });
    expect((await invoiceOf(db, a)).status).toBe("Partially Paid");
  });

  it("one invoice: the administrator's amount and due date; never two for the same month", async () => {
    const a = await addStudent(ctx, { fee: null });
    await expect(createInvoice(ctx.master, { student_id: a, billing_month: nextMonth, amount: 0, due_date: `${nextMonth}-05` })).rejects.toMatchObject({ field: "amount" });
    const id = await createInvoice(ctx.master, { student_id: a, billing_month: nextMonth, amount: 175000, due_date: `${nextMonth}-05` });
    const inv = await invoiceOf(db, a);
    expect(inv).toMatchObject({ id, total: 175000, due_date: `${nextMonth}-05`, status: "Unpaid" });
    await expect(createInvoice(ctx.master, { student_id: a, billing_month: nextMonth, amount: 100, due_date: `${nextMonth}-05` })).rejects.toMatchObject({ code: "ALREADY_BILLED" });
    expect((await billingPlan(nextMonth)).find((p) => p.student_id === a)).toMatchObject({ state: "billed", amount: 175000, due_date: `${nextMonth}-05` });
    expect(await generateTuition(ctx.master, nextMonth)).toHaveLength(0);
  });

  it("a student without their own fee is billed the academy default fee", async () => {
    const a = await addStudent(ctx, { fee: null });
    expect((await billingPlan(nextMonth)).find((p) => p.student_id === a)?.state).toBe("no_fee");
    await db.query("update academy_settings set default_fee = 90000");
    await generateTuition(ctx.master, nextMonth);
    expect((await invoiceOf(db, a)).total).toBe(90000);
  });

  it("refuses overpayment, zero, UPI without ID, a reused UPI ID, and records a repeated save once", async () => {
    const a = await addStudent(ctx);
    const b = await addStudent(ctx);
    await generateTuition(ctx.master, nextMonth);
    const inv = await invoiceOf(db, a);
    await expect(recordPayment(ctx.master, cash(inv.id, 100001))).rejects.toMatchObject({ code: "AMOUNT_ABOVE_BALANCE" });
    await expect(recordPayment(ctx.master, cash(inv.id, 0))).rejects.toMatchObject({ code: "AMOUNT_NOT_POSITIVE" });
    await expect(recordPayment(ctx.master, { ...cash(inv.id, 100), method: "Direct UPI" })).rejects.toMatchObject({ code: "UPI_REFERENCE_REQUIRED" });
    await recordPayment(ctx.master, { ...cash(inv.id, 100), method: "Direct UPI", reference: "UTR9" });
    await expect(recordPayment(ctx.master, { ...cash((await invoiceOf(db, b)).id, 100), method: "Direct UPI", reference: "utr9" })).rejects.toMatchObject({ code: "REFERENCE_IN_USE" });
    const same = cash(inv.id, 500);
    const [x, y] = await Promise.all([recordPayment(ctx.master, same), recordPayment(ctx.master, same)]);
    expect(x).toBe(y);
    expect((await db.query("select 1 from payments")).rows).toHaveLength(2);
  });

  it("reversal makes the amount due again, once; money records cannot be edited", async () => {
    const a = await addStudent(ctx);
    await generateTuition(ctx.master, nextMonth);
    const inv = await invoiceOf(db, a);
    const p = await recordPayment(ctx.master, cash(inv.id, 100000));
    expect((await invoiceOf(db, a)).status).toBe("Paid");
    await reversePayment(ctx.master, key(), p, "Entered twice");
    expect(await invoiceOf(db, a)).toMatchObject({ balance: 100000, status: "Unpaid" });
    await expect(reversePayment(ctx.master, key(), p, "again")).rejects.toMatchObject({ code: "ALREADY_REVERSED" });
    await expect(db.query("update payments set amount = 1 where id=$1", [p])).rejects.toThrow(/IMMUTABLE/);
    await expect(cancelInvoice(ctx.master, inv.id, "x")).rejects.toMatchObject({ code: "HAS_PAYMENT_HISTORY" });
  });
});

describe("reminders", () => {
  it("lists overdue, due today and upcoming; WhatsApp is logged as opened, never as sent", async () => {
    const late = await addStudent(ctx, { name: "Late", dueDay: 1 });
    const soon = await addStudent(ctx, { name: "Soon", dueDay: 3 });
    const none = await addStudent(ctx, { name: "NoPhone", mobile: null, dueDay: 1 });
    await generateTuition(ctx.master, lastMonth);
    const lists = await reminderLists(400); // wide window so next month's due date counts as upcoming
    expect(lists.overdue.map((r) => r.student_name).sort()).toEqual(["Late", "NoPhone", "Soon"]);
    await generateTuition(ctx.master, nextMonth, soon);
    expect((await reminderLists(400)).upcoming.map((r) => r.student_name)).toEqual(["Soon"]);

    const invLate = (await invoiceOf(db, late, lastMonth)).id;
    const href = await openWhatsappReminder(ctx.master, invLate);
    expect(href).toMatch(/^https:\/\/wa\.me\/9198\d{8}\?text=/);
    expect(decodeURIComponent(href)).toContain("overdue");
    await expect(openWhatsappReminder(ctx.master, (await invoiceOf(db, none)).id)).rejects.toMatchObject({ code: "NO_CONTACT" });
    const statuses = (await db.query<{ status: string }>("select status from notification_delivery_logs")).rows.map((r) => r.status);
    expect(statuses).toEqual(["opened"]);
    expect((await reminderHistory())[0]).toMatchObject({ student: "Late", type: "overdue" });

    await recordPayment(ctx.master, cash(invLate, 100000));
    await expect(openWhatsappReminder(ctx.master, invLate)).rejects.toMatchObject({ code: "NOTHING_DUE" });
  });
});

describe("attendance percentage", () => {
  it("counts present and late out of all but leave", () => {
    expect(attendancePct({ present: 6, late: 2, absent: 2 })).toBe("80%");
    expect(attendancePct({ present: 0, late: 0, absent: 0 })).toBe("—");
  });
});
