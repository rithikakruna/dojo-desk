import { io } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMaster } from "@/lib/session";
import { getDb } from "@/lib/db";
import { fmtDate, fmtDateTime, fmtMonth, rupees } from "@/lib/format";
import { getInvoice, methodLabel } from "@/lib/services/invoices";
import { reminderText, whatsappLink } from "@/lib/services/reminders";
import { ActionForm, FieldError, Submit } from "@/components/action-form";
import { WhatsAppButton } from "@/components/whatsapp-button";
import { Badge, Card, Field, Input, LinkButton, Notice, PageHeader, statusTone } from "@/components/ui";
import { cancelInvoiceAction, reversePaymentAction } from "@/app/actions/fees";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export async function generateMetadata({ params }: PageProps<"/invoices/[id]">) {
  await io(); // titles come from the database, read per request
  const { id } = await params;
  const db = await getDb();
  return { title: `Invoice ${(await db.query<{ number: string }>("select number from invoices where id::text=$1", [id])).rows[0]?.number ?? ""}` };
}

export default async function InvoicePage({ params, searchParams }: PageProps<"/invoices/[id]">) {
  await requireMaster();
  const { id } = await params;
  const { paid } = await searchParams;
  const inv = await getInvoice(id).catch(() => null);
  if (!inv) notFound();
  const db = await getDb();
  const mobile = (await db.query<{ mobile: string }>("select g.mobile from guardian_student_links l join guardians g on g.id=l.guardian_id where l.student_id=$1 and l.revoked_at is null order by l.created_at limit 1", [inv.student_id])).rows[0]?.mobile;
  const wa = mobile && inv.balance > 0 && !inv.cancelled_at && inv.due_date
    ? whatsappLink(mobile, reminderText(inv.academy.display_name, { student_name: inv.student_name, billing_month: inv.billing_month ?? inv.invoice_date, balance: inv.balance, due_date: inv.due_date, number: inv.number }))
    : null;
  const justPaid = inv.payments.find((p) => p.id === paid && !p.reversed); // no "recorded" banner once it is reversed
  const canCancel = !inv.cancelled_at && inv.payments.length === 0;

  return (
    <>
      <PageHeader
        title={<span className="num">Invoice {inv.number}</span>}
        description={<><Link href={`/students/${inv.student_id}?tab=fees`} className="text-gold hover:underline">{inv.student_name}</Link>{inv.billing_month && ` · ${fmtMonth(inv.billing_month)}`}</>}
        back={{ href: "/invoices", label: "Invoices" }}
        actions={
          <>
            <a href={`/api/invoices/${inv.id}/pdf`} target="_blank" className="inline-flex min-h-10 items-center rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium hover:border-gold hover:text-gold-strong">Print</a>
            <a href={`/api/invoices/${inv.id}/pdf?download=1`} className="inline-flex min-h-10 items-center rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium hover:border-gold hover:text-gold-strong">Download PDF</a>
            {inv.balance > 0 && !inv.cancelled_at && <LinkButton variant="primary" href={`/fees/record?invoice=${inv.id}`}>Record payment</LinkButton>}
          </>
        }
      />
      {justPaid && (
        <div className="mb-5">
          <Notice tone="success">
            Payment of {rupees(justPaid.amount)} recorded.{justPaid.receipt_id && <> <a className="font-medium underline underline-offset-2" target="_blank" href={`/api/receipts/${justPaid.receipt_id}/pdf`}>Print receipt {justPaid.receipt_no}</a> · <a className="font-medium underline underline-offset-2" href={`/api/receipts/${justPaid.receipt_id}/pdf?download=1`}>Download</a></>}
          </Notice>
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <section className="shadow-card rounded-xl border border-line bg-surface p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-gold pb-4">
              <div>
                <p className="text-lg font-semibold">{inv.academy.display_name}</p>
                {inv.academy.address && <p className="text-xs text-muted">{inv.academy.address}</p>}
                {inv.academy.contact && <p className="text-xs text-muted">{inv.academy.contact}</p>}
              </div>
              <div className="text-right">
                <p className="text-xl font-bold tracking-wide text-gold">INVOICE</p>
                <p className="num text-sm">{inv.number}</p>
              </div>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm md:grid-cols-3">
              {([
                ["Student", inv.student_name],
                ["Billing month", inv.billing_month ? fmtMonth(inv.billing_month) : "—"],
                ["Invoice date", fmtDate(inv.invoice_date)],
                ["Due date", fmtDate(inv.due_date)],
                ["Payment status", <Badge key="s" tone={statusTone(inv.status)}>{inv.status}</Badge>],
              ] as [string, React.ReactNode][]).map(([k, v]) => <div key={k}><dt className="text-xs text-faint">{k}</dt><dd className="mt-0.5 font-medium">{v}</dd></div>)}
            </dl>
            <div className="mt-5 grid grid-cols-3 gap-3 rounded-lg border border-line bg-surface-2 p-4">
              <div><p className="text-xs text-faint">Total amount</p><p className="num mt-1 text-lg font-semibold">{rupees(inv.total)}</p></div>
              <div><p className="text-xs text-faint">Amount paid</p><p className="num mt-1 text-lg font-semibold text-success">{rupees(inv.paid)}</p></div>
              <div><p className="text-xs text-faint">Remaining balance</p><p className={`num mt-1 text-lg font-semibold ${inv.balance > 0 ? "text-danger" : "text-success"}`}>{rupees(inv.balance)}</p></div>
            </div>
            {inv.cancelled_at && <div className="mt-4"><Notice tone="warning">Cancelled {fmtDateTime(inv.cancelled_at)}{inv.cancel_reason ? ` · ${inv.cancel_reason}` : ""}</Notice></div>}
          </section>

          <Card title="Payment history" pad={false}>
            {inv.payments.length ? (
              <table className="dd-table">
                <thead><tr><th>Date</th><th>Method</th><th className="r">Amount</th><th>Receipt</th><th></th></tr></thead>
                <tbody>
                  {inv.payments.map((p) => (
                    <tr key={p.id}>
                      <td data-label="" className="num">{fmtDate(p.payment_date)}{p.reversed && <> <Badge tone="danger">Reversed</Badge></>}</td>
                      <td data-label="Method" className="text-muted">{methodLabel(p.method)}{p.reference && ` · ${p.reference}`}</td>
                      <td data-label="Amount" className="r num">{rupees(p.amount)}</td>
                      <td data-label="Receipt">{p.receipt_id ? <span className="whitespace-nowrap"><a className="num text-gold hover:underline" href={`/api/receipts/${p.receipt_id}/pdf`} target="_blank">{p.receipt_no}</a> <a className="text-xs text-muted hover:text-gold" href={`/api/receipts/${p.receipt_id}/pdf?download=1`} aria-label={`Download receipt ${p.receipt_no}`}>↓</a></span> : "—"}</td>
                      <td data-label="">
                        {!p.reversed && (
                          <details>
                            <summary className="cursor-pointer text-xs text-faint hover:text-danger">Reverse</summary>
                            <ActionForm action={reversePaymentAction} confirm="Reverse this payment? The amount becomes due again. The original record is kept." className="mt-2 space-y-2">
                              <input type="hidden" name="payment_id" value={p.id} />
                              <Input name="reason" placeholder="Reason (e.g. entered twice)" required />
                              <Submit variant="danger">Reverse payment</Submit>
                            </ActionForm>
                          </details>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="px-4 py-3 text-sm text-muted">No payments yet.</p>}
          </Card>
        </div>
        <div className="space-y-5">
          {inv.balance > 0 && !inv.cancelled_at && (
            <Card title="Fee reminder">
              <WhatsAppButton invoiceId={inv.id} href={wa ?? null} />
              <p className="mt-2 text-xs text-faint">Opens WhatsApp with the message filled in. It is sent only when you press Send in WhatsApp.</p>
              {!mobile && <p className="mt-2 text-xs"><Link href={`/students/${inv.student_id}?tab=fees`} className="text-gold hover:underline">Add the parent&apos;s WhatsApp number</Link></p>}
            </Card>
          )}
          {canCancel && (
            <Card title="Cancel invoice">
              <ActionForm action={cancelInvoiceAction} confirm="Cancel this invoice? It stays in the records as cancelled." className="space-y-3">
                <input type="hidden" name="invoice_id" value={inv.id} />
                <Field label="Reason" required><Input name="reason" required /><FieldError name="reason" /></Field>
                <Submit variant="danger">Cancel invoice</Submit>
                <p className="text-xs text-faint">Only invoices with no payments can be cancelled.</p>
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
