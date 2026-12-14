"use server";
import { requireMaster } from "@/lib/session";
import { act, dateField, opt, req, str } from "@/lib/action";
import { AppError } from "@/lib/errors";
import { toPaise } from "@/lib/format";
import { getDb } from "@/lib/db";
import * as F from "@/lib/services/fees";

export async function generateAction(fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    const month = req(fd, "billing_month", "Billing month");
    const ids = await F.generateTuition(me.id, month, opt(fd, "student_id") ?? undefined, fd.get("replacement") === "on");
    return {
      message: ids.length ? `${ids.length} invoice${ids.length > 1 ? "s" : ""} created` : "No new invoice was needed. Every student with a fee already has an invoice for this month.",
      redirect: ids.length === 1 && opt(fd, "student_id") ? `/invoices/${ids[0]}` : undefined,
    };
  });
}

export async function createInvoiceAction(fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    const id = await F.createInvoice(me.id, {
      student_id: req(fd, "student_id", "Student"),
      billing_month: req(fd, "billing_month", "Billing month"),
      amount: toPaise(str(fd, "amount")),
      due_date: dateField(fd, "due_date", "Due date"),
    });
    return { message: "Invoice created", redirect: `/invoices/${id}` };
  });
}

export async function recordPaymentAction(fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    const amount = toPaise(str(fd, "amount"));
    if (amount === null || amount <= 0) throw new AppError("AMOUNT", "Enter the amount received in rupees, e.g. 1500.", "amount");
    const invoiceId = req(fd, "invoice_id", "Invoice");
    const id = await F.recordPayment(me.id, {
      requestKey: req(fd, "request_key", "Request"),
      invoiceId,
      amount,
      method: req(fd, "method", "Payment method"),
      reference: opt(fd, "reference"),
      date: dateField(fd, "payment_date", "Payment date")!,
    });
    const db = await getDb();
    const r = (await db.query<{ id: string; number: string }>("select id, number from receipts where payment_id=$1", [id])).rows[0];
    // Leave the form after saving so a second tap cannot record the same money twice.
    return { message: `Payment recorded${r ? ` · receipt ${r.number}` : ""}`, redirect: `/invoices/${invoiceId}?paid=${id}` };
  });
}

export async function reversePaymentAction(fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    await F.reversePayment(me.id, req(fd, "request_key", "Request"), req(fd, "payment_id", "Payment"), req(fd, "reason", "Reason"));
    return { message: "Payment reversed. The balance is due again." };
  });
}

export async function cancelInvoiceAction(fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    await F.cancelInvoice(me.id, req(fd, "invoice_id", "Invoice"), req(fd, "reason", "Reason"));
    return { message: "Invoice cancelled" };
  });
}

export async function saveFeeCategoryAction(fd: FormData) {
  const me = await requireMaster();
  return act(async () => {
    await F.saveFeeCategory(me.id, str(fd, "name"), str(fd, "type"));
    return { message: "Fee category added" };
  });
}
