import Link from "next/link";
import { requireMaster } from "@/lib/session";
import { getDb } from "@/lib/db";
import { fmtDate, fmtMonth, istToday, rupees } from "@/lib/format";
import { ActionForm, FieldError, Submit } from "@/components/action-form";
import { Badge, Card, EmptyState, Field, Input, Notice, PageHeader, Select, statusTone } from "@/components/ui";
import { recordPaymentAction } from "@/app/actions/fees";
import { BUILT_IN_METHODS, getSettings } from "@/lib/services/settings";

// Checks the session on every request, so navigations wait for the server (the loading screen shows meanwhile).
export const instant = false;

export const metadata = { title: "Record payment" };

type Open = { id: string; number: string; student: string; billing_month: string | null; due_date: string | null; total: number; paid: number; balance: number; status: string; cancelled_at: string | null };

const OPEN_SQL = `select i.id, i.number, s.name student, i.billing_month::text, i.due_date::text, i.total::int, i.paid::int, i.balance::int, i.status, i.cancelled_at::text
  from invoice_summaries i
  join lateral (select ii.student_id from invoice_items ii where ii.invoice_id=i.id order by ii.created_at limit 1) x on true
  join students s on s.id=x.student_id`;

export default async function RecordPayment({ searchParams }: PageProps<"/fees/record">) {
  await requireMaster();
  const sp = await searchParams;
  const invoiceId = typeof sp.invoice === "string" && /^[0-9a-f-]{36}$/i.test(sp.invoice) ? sp.invoice : "";
  const student = typeof sp.student === "string" && /^[0-9a-f-]{36}$/i.test(sp.student) ? sp.student : "";
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const db = await getDb();
  const settings = await getSettings();

  if (!invoiceId) {
    const open = (await db.query<Open>(
      `${OPEN_SQL} where i.cancelled_at is null and i.balance > 0 and ($1 = '' or s.id::text = $1)
         and ($2 = '' or i.number ilike '%'||$2||'%' or s.name ilike '%'||$2||'%')
       order by i.due_date nulls first, s.name limit 200`,
      [student, q],
    )).rows;
    return (
      <>
        <PageHeader title="Record payment" description="Choose the invoice being paid." back={{ href: "/fees", label: "Fees" }} />
        <form className="mb-4 flex gap-2" role="search">
          {student && <input type="hidden" name="student" value={student} />}
          <Input name="q" defaultValue={q} placeholder="Search student or invoice number" aria-label="Search" className="max-w-sm" />
          {student && <Link href="/fees/record" className="self-center text-xs text-gold hover:underline">All students</Link>}
        </form>
        {open.length === 0 ? (
          <EmptyState title="No invoice with a balance" body={q || student ? "Nothing is owed for this search. Create the month's invoice first if needed." : "Nothing is owed right now. Create monthly invoices first."} action={<Link href="/invoices/new" className="text-sm font-medium text-gold hover:underline">Create monthly invoices</Link>} />
        ) : (
          <Card pad={false}>
            <ul className="divide-y divide-line">
              {open.map((o) => (
                <li key={o.id}>
                  <Link href={`/fees/record?invoice=${o.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm hover:bg-surface-2">
                    <span>
                      <span className="font-medium">{o.student}</span> · <span className="num text-gold">{o.number}</span>
                      <span className="block text-xs text-muted">{o.billing_month ? fmtMonth(o.billing_month) : "Opening balance"}{o.due_date && ` · due ${fmtDate(o.due_date)}`}</span>
                    </span>
                    <span className="flex items-center gap-2"><Badge tone={statusTone(o.status)}>{o.status}</Badge><span className="num font-medium">{rupees(o.balance)}</span></span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </>
    );
  }

  const inv = (await db.query<Open>(`${OPEN_SQL} where i.id=$1`, [invoiceId])).rows[0];
  if (!inv) return <><PageHeader title="Record payment" back={{ href: "/fees/record", label: "Choose invoice" }} /><Notice tone="danger">Invoice not found.</Notice></>;
  const closed = inv.cancelled_at || inv.balance <= 0;

  return (
    <>
      <PageHeader title="Record payment" description="Enter the amount received. A part payment is fine — the invoice stays Partially Paid until the full amount is received." back={{ href: "/fees/record", label: "Choose invoice" }} />
      <div className="grid gap-5 lg:grid-cols-3">
        <Card title={<span>{inv.student} · <span className="num">{inv.number}</span></span>} className="lg:col-span-1">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-muted">Month</dt><dd>{inv.billing_month ? fmtMonth(inv.billing_month) : "—"}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Due date</dt><dd>{fmtDate(inv.due_date)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Total</dt><dd className="num">{rupees(inv.total)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Paid so far</dt><dd className="num">{rupees(inv.paid)}</dd></div>
            <div className="flex justify-between border-t border-line pt-2"><dt className="font-medium">Balance due</dt><dd className="num text-lg font-semibold text-gold">{rupees(inv.balance)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Status</dt><dd><Badge tone={statusTone(inv.status)}>{inv.status}</Badge></dd></div>
          </dl>
        </Card>
        <Card title="Payment" className="lg:col-span-2">
          {closed ? <Notice tone="info">Nothing is owed on this invoice.</Notice> : (
            <ActionForm action={recordPaymentAction} className="grid gap-4 md:grid-cols-2">
              <input type="hidden" name="invoice_id" value={inv.id} />
              <Field label="Amount received (₹)" required hint={`Up to ${rupees(inv.balance)}.`}>
                <Input name="amount" inputMode="decimal" defaultValue={String(inv.balance / 100)} required /><FieldError name="amount" />
              </Field>
              <Field label="Payment date" required><Input type="date" name="payment_date" defaultValue={istToday()} max={istToday()} required /><FieldError name="payment_date" /></Field>
              <Field label="Method" required>
                <Select name="method" required defaultValue="Cash">{[...BUILT_IN_METHODS, ...settings.payment_methods.map((m) => ({ value: m, label: m }))].map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</Select><FieldError name="method" />
              </Field>
              <Field label="UPI transaction ID / reference" hint="Needed for UPI. Optional for other methods; leave empty for cash."><Input name="reference" autoComplete="off" /><FieldError name="reference" /></Field>
              <div className="md:col-span-2 flex flex-wrap items-center gap-3">
                <Submit>Save payment</Submit>
                <span className="text-xs text-faint">A receipt is created automatically. Saving twice never records the payment twice.</span>
              </div>
            </ActionForm>
          )}
        </Card>
      </div>
    </>
  );
}
