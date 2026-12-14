"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { logWhatsappAction } from "@/app/actions/reminders";
import { cx } from "./ui";

/**
 * A normal link to wa.me (so the browser opens WhatsApp reliably) that also records "WhatsApp opened" in reminder history.
 * The message is only sent when the administrator presses Send inside WhatsApp.
 */
export function WhatsAppButton({ invoiceId, href, compact }: { invoiceId: string; href: string | null; compact?: boolean }) {
  const router = useRouter();
  const [note, setNote] = useState<string | null>(null);
  if (!href) return <span className="text-xs text-faint">No WhatsApp number</span>;
  return (
    <span className="inline-flex flex-col">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => {
          logWhatsappAction(invoiceId).then((r) => {
            setNote(r.ok ? "Opened — press Send in WhatsApp" : r.error);
            router.refresh();
          });
        }}
        className={cx(
          "inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#25d366]/40 bg-[#25d366]/10 font-medium text-[#4ade80] hover:bg-[#25d366]/20",
          compact ? "min-h-8 px-2.5 text-xs" : "min-h-10 px-4 text-sm",
        )}
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2m0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2m4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .1-1.2c0-.1-.2-.2-.5-.3" /></svg>
        WhatsApp reminder
      </a>
      {note && <span role="status" className="mt-1 text-xs text-muted">{note}</span>}
    </span>
  );
}
