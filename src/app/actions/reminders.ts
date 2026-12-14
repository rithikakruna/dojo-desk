"use server";
import { requireMaster } from "@/lib/session";
import { act } from "@/lib/action";
import { openWhatsappReminder } from "@/lib/services/reminders";

/** Logs that WhatsApp was opened for this invoice. It does not (and cannot) confirm the message was sent. */
export async function logWhatsappAction(invoiceId: string) {
  const me = await requireMaster();
  return act(async () => {
    await openWhatsappReminder(me.id, invoiceId);
    return { message: "WhatsApp opened. Press Send in WhatsApp to deliver the message." };
  });
}
